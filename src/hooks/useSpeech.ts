import { useCallback, useRef, useState } from "react";
import type { AudioPlayer } from "../engine/audioPlayer";
import type { ChimeraEngine } from "../engine/chimeraEngine";
import type { RenderRequest } from "../engine/renderInput";
import { alignNotes } from "../lang";
import type { SynthesisPhase, SynthesisResult, VoiceSettings } from "../types/voice";

const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

/**
 * Render request → engine → audio buffer → player.
 *
 * Only one synthesis runs at a time: a new request aborts the previous one, and playback is
 * stopped before new audio is loaded, so two utterances never overlap.
 */
export function useSpeech(engine: ChimeraEngine | null, player: AudioPlayer) {
  const [phase, setPhase] = useState<SynthesisPhase>("idle");
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<SynthesisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** The render in flight, so an identical request (e.g. Download during Speak) joins it. */
  const pendingRef = useRef<{ key: string; promise: Promise<SynthesisResult | null> } | null>(null);
  // A ref mirrors `result` so callbacks always see the latest value without re-creating.
  const resultRef = useRef<SynthesisResult | null>(null);

  const synthesize = useCallback(
    async (request: RenderRequest, settings: VoiceSettings): Promise<SynthesisResult | null> => {
      if (request.error || !request.input) {
        setError(request.error ?? "Nothing to render.");
        setPhase("error");
        return null;
      }
      if (!engine?.ready) {
        setError("The engine is still loading.");
        setPhase("error");
        return null;
      }

      const { key, input } = request;
      // The same render is already running: wait for it instead of restarting it.
      if (pendingRef.current?.key === key) return pendingRef.current.promise;

      // A different request supersedes the one in flight (even on a cache hit).
      abortRef.current?.abort();
      abortRef.current = null;
      pendingRef.current = null;
      // Deterministic engine: the same input and options give the same samples. Reuse them.
      if (resultRef.current?.key === key) {
        player.load(resultRef.current.audio, resultRef.current.sampleRate);
        setError(null);
        setPhase("done");
        return resultRef.current;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      player.stop();
      setPhase("synthesizing");
      setProgress(0);
      setError(null);

      const run = async (): Promise<SynthesisResult | null> => {
        try {
          const started = performance.now();
          const out = await engine.synthesize(input, settings, { signal: controller.signal, onProgress: setProgress });
          const prepared = request.prepared && input.kind !== "text" && input.kind !== "song" ? request.prepared : undefined;
          const lang = input.kind === "text" || input.kind === "song" ? "en" : prepared!.lang;
          const next: SynthesisResult = {
            audio: out.audio,
            sampleRate: out.sampleRate,
            durationSec: out.audio.length / out.sampleRate,
            renderMs: performance.now() - started,
            text: request.text,
            settings,
            key,
            score: out.score,
            telemetry: out.telemetry,
            lang,
            prepared,
            notes: prepared ? alignNotes(out.score, prepared) : undefined,
            perf: input.kind === "song" || input.kind === "sung" ? "sing" : "speak",
            basis: request.basis,
            basePitch: out.basePitch,
            handles: out.handles,
            edits: input.kind === "text" || input.kind === "draft" ? (input.edits ?? {}) : {},
            melody: input.kind === "song" || input.kind === "sung" ? input.tune.notes : undefined,
          };
          player.load(out.audio, out.sampleRate);
          resultRef.current = next;
          setResult(next);
          setPhase("done");
          return next;
        } catch (err) {
          if (isAbort(err)) return null; // replaced by a newer request or cancelled
          setError(err instanceof Error ? err.message : String(err));
          setPhase("error");
          return null;
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null;
            pendingRef.current = null; // this render was the pending one
          }
        }
      };
      const promise = run();
      pendingRef.current = { key, promise };
      return promise;
    },
    [engine, player],
  );

  /** Synthesize (or reuse) and play from `from` seconds; the result, or null if none was rendered. Call from a click handler. */
  const speak = useCallback(
    async (request: RenderRequest, settings: VoiceSettings, from = 0) => {
      player.unlock(); // must run before the first await: autoplay policy
      const rendered = await synthesize(request, settings);
      if (!rendered) return null;
      try {
        await player.play(Math.max(0, Math.min(from, rendered.durationSec - 0.05)));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return rendered;
    },
    [player, synthesize],
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    pendingRef.current = null;
    setPhase(resultRef.current ? "done" : "idle");
  }, []);

  const clearError = useCallback(() => setError(null), []);
  const reportError = useCallback((message: string) => setError(message), []);

  return { phase, progress, result, error, synthesize, speak, cancel, clearError, reportError };
}

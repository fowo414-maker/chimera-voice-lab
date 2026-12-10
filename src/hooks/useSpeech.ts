import { useCallback, useRef, useState } from "react";
import type { AudioPlayer } from "../engine/audioPlayer";
import type { ChimeraEngine } from "../engine/chimeraEngine";
import { renderKey } from "../engine/voiceOptions";
import { alignNotes, type InputLanguage } from "../lang";
import type { SynthesisPhase, SynthesisResult, VoiceSettings } from "../types/voice";
import { checkText } from "../utils/text";

const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

/**
 * Text → engine → audio buffer → player.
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
    async (rawText: string, settings: VoiceSettings, lang: InputLanguage = "en"): Promise<SynthesisResult | null> => {
      const check = checkText(rawText, lang);
      if (check.error) {
        setError(check.error);
        setPhase("error");
        return null;
      }
      if (!engine?.ready) {
        setError("The engine is still loading.");
        setPhase("error");
        return null;
      }

      const key = renderKey(check.text, settings, lang);
      // The same render is already running: wait for it instead of restarting it.
      if (pendingRef.current?.key === key) return pendingRef.current.promise;

      // A different request supersedes the one in flight (even on a cache hit).
      abortRef.current?.abort();
      abortRef.current = null;
      pendingRef.current = null;
      // Deterministic engine: the same text and options give the same samples. Reuse them.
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
          const { audio, sampleRate, score, telemetry } = await engine.synthesize(check.text, settings, {
            signal: controller.signal,
            onProgress: setProgress,
            draft: check.prepared?.draft,
          });
          const next: SynthesisResult = {
            audio,
            sampleRate,
            durationSec: audio.length / sampleRate,
            renderMs: performance.now() - started,
            text: check.text,
            settings,
            key,
            score,
            telemetry,
            lang,
            prepared: check.prepared,
            notes: check.prepared ? alignNotes(score, check.prepared) : undefined,
          };
          player.load(audio, sampleRate);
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

  /** Synthesize (or reuse) and play from the start. Call from a click handler. */
  const speak = useCallback(
    async (text: string, settings: VoiceSettings, lang: InputLanguage = "en") => {
      player.unlock(); // must run before the first await: autoplay policy
      const rendered = await synthesize(text, settings, lang);
      if (!rendered) return;
      try {
        await player.play(0);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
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

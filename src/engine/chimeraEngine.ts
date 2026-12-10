import type { ScoreDraft } from "../lang/types";
import type { Score } from "chimera-kit";
// Vite turns these imports into URLs of files copied into the build.
// Passing them explicitly makes asset loading independent of how the bundler moves modules.
import wasmUrl from "chimera-kit/chimera.wasm?url";
import dictionaryUrl from "chimera-kit/cmudict.txt.gz?url";
import type { VoiceSettings } from "../types/voice";
import type { FromWorker, ToWorker } from "./chimera.worker";
// `?worker` bundles our own worker script (and the chimera-kit code it imports) as its own file.
import ChimeraWorker from "./chimera.worker?worker";
import { TelemetryTrack } from "./telemetry/telemetryTrack";
import { toSynthRequest } from "./voiceOptions";

const INIT_TIMEOUT_MS = 20_000;

export type EngineErrorKind = "unsupported" | "load" | "synthesis";

export class EngineError extends Error {
  readonly kind: EngineErrorKind;
  constructor(message: string, kind: EngineErrorKind) {
    super(message);
    this.name = "EngineError";
    this.kind = kind;
  }
}

export interface SynthesizeOptions {
  signal?: AbortSignal;
  /** Called after each batch with the seconds of audio computed so far. */
  onProgress?: (renderedSeconds: number) => void;
  /** A score from our Korean / IPA front end; without it `text` is read as English by chimera-kit. */
  draft?: ScoreDraft;
}

/** One rendering: the audio, the score it was rendered from, and the airway states along it. */
export interface SynthesisOutput {
  audio: Float32Array;
  sampleRate: number;
  score: Score;
  telemetry: TelemetryTrack;
}

/** Returns a reason this browser cannot run the engine, or null. */
export function checkBrowserSupport(): string | null {
  if (typeof WebAssembly !== "object") return "This browser does not support WebAssembly.";
  if (typeof Worker !== "function") return "This browser does not support Web Workers.";
  if (typeof AudioContext !== "function") return "This browser does not support the Web Audio API.";
  return null;
}

/** "chimera-kit: nothing to say: ..." → "Nothing to say: ..." (URLs are left as they are). */
function readable(message: string): string {
  const trimmed = message.replace(/^chimera-kit:\s*/, "");
  return /^[a-z]+:\/\//.test(trimmed) ? trimmed : trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

interface Job {
  score: Score | null;
  audio: Float32Array[];
  samples: number;
  telemetry: TelemetryTrack;
  onProgress?: (seconds: number) => void;
  resolve: (output: SynthesisOutput) => void;
  reject: (error: Error) => void;
}

/**
 * Owns the speech engine running in our Web Worker (see chimera.worker.ts).
 *
 * Lifecycle: `init()` → any number of `synthesize()` → `dispose()`.
 * The WASM airway simulation runs in the worker, so the page stays responsive while a long
 * sentence renders; audio and airway states stream back in batches (transferred, not copied).
 */
export class ChimeraEngine {
  #worker: Worker | null = null;
  #sampleRate = 0;
  #disposed = false;
  #nextId = 1;
  #jobs = new Map<number, Job>();
  /** Rejects a load in progress (dispose during init settles it at once). */
  #abortInit: ((error: Error) => void) | null = null;

  get ready(): boolean {
    return this.#sampleRate > 0 && this.#worker !== null;
  }

  get sampleRate(): number {
    if (!this.ready) throw new EngineError("The engine is not loaded yet.", "load");
    return this.#sampleRate;
  }

  async init(): Promise<void> {
    const unsupported = checkBrowserSupport();
    if (unsupported) throw new EngineError(unsupported, "unsupported");

    // Absolute URLs: the worker resolves relative URLs against its own script location.
    const absolute = (url: string) => new URL(url, window.location.href).href;
    const worker = new ChimeraWorker();
    this.#worker = worker;
    let sampleRate: number;
    try {
      sampleRate = await new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Timed out while loading the engine.")), INIT_TIMEOUT_MS);
        this.#abortInit = (error) => {
          clearTimeout(timer);
          reject(error);
        };
        worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
          if (data.type !== "ready" && data.type !== "error") return;
          clearTimeout(timer);
          if (data.type === "ready") resolve(data.sampleRate);
          else reject(new Error(data.message));
        };
        worker.onerror = (e) => {
          clearTimeout(timer);
          e.preventDefault();
          reject(new Error(e.message || "the engine worker failed to start"));
        };
        worker.postMessage({ type: "open", wasm: absolute(wasmUrl), dictionary: absolute(dictionaryUrl) } satisfies ToWorker);
      });
    } catch (error) {
      this.#abortInit = null;
      worker.terminate();
      if (this.#worker === worker) this.#worker = null;
      if (this.#disposed) throw new EngineError("The engine was closed while loading.", "load");
      throw new EngineError(`Could not load the CHIMERA WebAssembly engine (${readable(error instanceof Error ? error.message : String(error))}).`, "load");
    }
    this.#abortInit = null;
    if (this.#disposed) {
      worker.terminate(); // disposed while loading (e.g. the component unmounted)
      throw new EngineError("The engine was closed while loading.", "load");
    }
    this.#sampleRate = sampleRate;
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.#receive(data);
    worker.onerror = (e) => {
      e.preventDefault();
      this.#failAll(e.message || "the engine worker crashed");
    };
  }

  /**
   * Renders `text` with `settings`: the audio, the score it was rendered from (phoneme timing)
   * and its airway states. `signal` cancels: the worker stops between batches.
   */
  synthesize(text: string, settings: VoiceSettings, { signal, onProgress, draft }: SynthesizeOptions = {}): Promise<SynthesisOutput> {
    const worker = this.#worker;
    if (!worker || !this.ready) return Promise.reject(new EngineError("The engine is not loaded yet.", "load"));
    if (signal?.aborted) return Promise.reject(new DOMException("Synthesis cancelled.", "AbortError"));
    const id = this.#nextId++;
    return new Promise<SynthesisOutput>((resolve, reject) => {
      this.#jobs.set(id, { score: null, audio: [], samples: 0, telemetry: new TelemetryTrack(this.#sampleRate), onProgress, resolve, reject });
      signal?.addEventListener(
        "abort",
        () => {
          if (!this.#jobs.delete(id)) return;
          worker.postMessage({ type: "cancel", id } satisfies ToWorker);
          reject(new DOMException("Synthesis cancelled.", "AbortError"));
        },
        { once: true },
      );
      worker.postMessage({ type: "synth", id, text, draft, request: toSynthRequest(settings) } satisfies ToWorker);
    });
  }

  /** Stops the worker and frees the WASM memory. The engine cannot be used afterwards. */
  dispose(): void {
    this.#disposed = true;
    this.#abortInit?.(new Error("the engine was closed"));
    this.#failAll("the engine was closed");
    this.#worker?.terminate(); // also covers a worker that is still loading
    this.#worker = null;
    this.#sampleRate = 0;
  }

  #receive(data: FromWorker): void {
    if (data.type === "ready") return;
    if (data.type === "error" && data.id === undefined) {
      this.#failAll(data.message);
      return;
    }
    const job = this.#jobs.get(data.id!);
    if (!job) return; // cancelled: late messages are dropped
    switch (data.type) {
      case "score":
        job.score = data.score;
        break;
      case "batch":
        job.audio.push(data.audio);
        job.samples += data.audio.length;
        job.telemetry.addBatch(data.frames, data.frameLengths, data.frameEnds);
        job.onProgress?.(job.samples / this.#sampleRate);
        break;
      case "done": {
        this.#jobs.delete(data.id);
        if (!job.score) {
          job.reject(new EngineError("The engine returned no score.", "synthesis"));
          return;
        }
        const audio = new Float32Array(job.samples);
        let offset = 0;
        for (const part of job.audio) {
          audio.set(part, offset);
          offset += part.length;
        }
        job.telemetry.finish();
        job.resolve({ audio, sampleRate: this.#sampleRate, score: job.score, telemetry: job.telemetry });
        break;
      }
      case "error":
        this.#jobs.delete(data.id!);
        job.reject(new EngineError(readable(data.message), "synthesis"));
        break;
    }
  }

  #failAll(message: string): void {
    for (const job of this.#jobs.values()) job.reject(new EngineError(readable(message), "synthesis"));
    this.#jobs.clear();
  }
}

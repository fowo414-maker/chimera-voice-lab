/// <reference lib="webworker" />
/**
 * The speech engine's own Web Worker.
 *
 * chimera-kit's bundled worker (createWorkerVoice) cannot forward the `airway` callback ("not
 * available through a worker"), so this worker runs the public main-thread API (`createVoice`)
 * off the page's thread instead and posts back both the audio and the airway states.
 *
 * Per request:
 *   1. voice.plan(text)    → Score: IPA sounds with exact t0/t1, words, pitch curve
 *      (or a song, or a score from our Korean / IPA front end; then the pitch graph's edits)
 *   2. voice.stream(score) → audio chunks; after each chunk `airway(state)` gives the tube +
 *                            geometry state (a fresh copy: chimera-kit slices it out of wasm memory)
 * Rendering the planned score (not the text) makes the phoneme timeline exact by construction:
 * the score's timing is honoured to the sample (verified: 2.138 s score → 2.138 s audio).
 */
import { type BodySpec, createVoice, type Curve, type Mood, type Score, type Voice } from "chimera-kit";
import type { Melody } from "../lang/song";
import type { ScoreDraft } from "../lang/types";
import type { PitchHandle, SpeechEdits } from "./pitchEdit";
import { countSyllables, planInput } from "./planInput";

export interface SynthRequest {
  body: BodySpec;
  rate: number;
  delivery?: Mood;
  intensity?: number;
}

/** What to render. */
export type SynthInput =
  /** English, planned by chimera-kit; `edits`: the pitch graph's changes. */
  | { kind: "text"; text: string; edits?: SpeechEdits }
  /** Korean / IPA speech from our front end (pitch as a ratio to the voice's own). */
  | { kind: "draft"; draft: ScoreDraft; edits?: SpeechEdits }
  /** English lyrics on notes, planned by chimera-kit's song planner (rests inserted by us). */
  | { kind: "song"; lyrics: string; tune: Melody; bpm: number; vibrato: number }
  /** Korean / IPA lyrics on notes, built by our song builder (pitch in Hz). */
  | { kind: "sung"; draft: ScoreDraft; tune: Melody; bpm: number };

export type ToWorker =
  | { type: "open"; wasm: string; dictionary: string }
  | { type: "synth"; id: number; input: SynthInput; request: SynthRequest }
  | { type: "cancel"; id: number }
  /** How many syllables chimera-kit's song planner finds in English lyrics. */
  | { type: "syllables"; id: number; lyrics: string };

export type FromWorker =
  | { type: "ready"; sampleRate: number }
  /** The score to be rendered; `base`: its pitch before the graph's edits; `handles`: what can be moved. */
  | { type: "score"; id: number; score: Score; base: Curve; handles: PitchHandle[] }
  | { type: "syllables"; id: number; count?: number; error?: string }
  | {
      type: "batch";
      id: number;
      /** Mono samples of this batch's chunks, back to back. */
      audio: Float32Array;
      /** The batch's airway states, back to back. */
      frames: Float32Array;
      /** Length of each state in `frames`. */
      frameLengths: Uint32Array;
      /** For each state: the sample index (from the utterance start) at which it was taken. */
      frameEnds: Float64Array;
    }
  | { type: "done"; id: number; samples: number }
  | { type: "error"; id?: number; message: string };

/** Samples per chunk: one airway state per chunk → 48000/512 ≈ 94 states per second. */
export const CHUNK = 512;
/** Chunks per message (~170 ms of audio): fewer, larger messages; cancellation is checked between. */
const BATCH = 16;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: FromWorker, transfer: Transferable[] = []) => scope.postMessage(message, transfer);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^chimera-kit:\s*/, "");

let voice: Voice | null = null;
const cancelled = new Set<number>();
/** Requests received and not finished yet: only these can be cancelled (no stale ids kept). */
const pending = new Set<number>();
let queue = Promise.resolve();
/** Lets queued `cancel` messages arrive between batches (the render loop is synchronous). */
const yieldToEvents = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

scope.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === "cancel") {
    if (pending.has(data.id)) cancelled.add(data.id);
    return;
  }
  if (data.type === "synth") pending.add(data.id);
  queue = queue.then(() => handle(data));
};

async function handle(data: ToWorker): Promise<void> {
  if (data.type === "open") {
    try {
      voice = await createVoice({ wasm: data.wasm, dictionary: data.dictionary });
      post({ type: "ready", sampleRate: voice.sampleRate });
    } catch (e) {
      post({ type: "error", message: message(e) });
    }
    return;
  }
  if (data.type === "synth") await synth(data.id, data.input, data.request);
  if (data.type === "syllables") post({ type: "syllables", id: data.id, ...(voice ? countSyllables(voice, data.lyrics) : { error: "the engine is not loaded" }) });
}

async function synth(id: number, input: SynthInput, request: SynthRequest): Promise<void> {
  if (cancelled.delete(id)) {
    pending.delete(id);
    return;
  }
  try {
    if (!voice) throw new Error("the engine is not loaded");
    const { score, base, handles } = planInput(voice, input, request);
    post({ type: "score", id, score, base, handles });

    let audio: Float32Array[] = [];
    let frames: Float32Array[] = [];
    let ends: number[] = [];
    let samples = 0;
    let pendingState: Float32Array | null = null;
    // A score already carries its rate and style; only the body is given again.
    const chunks = voice.stream(score, { body: request.body, chunkSize: CHUNK, airway: (state) => (pendingState = state) });

    const flush = () => {
      if (audio.length === 0) return;
      const audioOut = concat(audio);
      const framesOut = concat(frames);
      post(
        { type: "batch", id, audio: audioOut, frames: framesOut, frameLengths: Uint32Array.from(frames, (f) => f.length), frameEnds: Float64Array.from(ends) },
        [audioOut.buffer, framesOut.buffer],
      );
      audio = [];
      frames = [];
      ends = [];
    };

    for (const chunk of chunks) {
      samples += chunk.length;
      audio.push(chunk);
      if (pendingState) {
        frames.push(pendingState);
        ends.push(samples);
        pendingState = null;
      }
      if (audio.length >= BATCH) {
        flush();
        await yieldToEvents();
        if (cancelled.delete(id)) return; // leaving the loop frees the utterance
      }
    }
    flush();
    post({ type: "done", id, samples });
  } catch (e) {
    post({ type: "error", id, message: message(e) });
  } finally {
    cancelled.delete(id);
    pending.delete(id);
  }
}

function concat(parts: Float32Array[]): Float32Array<ArrayBuffer> {
  let length = 0;
  for (const p of parts) length += p.length;
  const out = new Float32Array(length);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

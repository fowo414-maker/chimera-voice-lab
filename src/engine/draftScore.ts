import { type BodySpec, deliver, rate, type Score, type Voice } from "chimera-kit";
import type { ScoreDraft } from "../lang/types";

/**
 * The speaking pitch (Hz) the engine's own planner gives `body`: the median of the pitch curve it
 * plans for a reference sentence. It follows the body, its pitch setting and the physical fields
 * exactly as English does (measured: male 112 Hz, female 205, child 250; pitch +5 → ×2^(5/12)).
 */
const cache = new Map<string, number>();
export function speakingPitch(voice: Voice, body: BodySpec): number {
  const key = JSON.stringify(body);
  let f0 = cache.get(key);
  if (f0 === undefined) {
    const values = voice.plan("Hello there, how are you today?", { body }).pitch.map((p) => p[1]).sort((a, b) => a - b);
    f0 = values[values.length >> 1];
    cache.set(key, f0);
  }
  return f0;
}

export interface DraftOptions {
  body: BodySpec;
  rate: number;
  delivery?: Parameters<typeof deliver>[0];
  intensity?: number;
}

/**
 * A draft from our Korean / IPA front end → the score the engine renders: pitch ratios to Hz,
 * then chimera-kit's own speed transform, then its mood (the order voice.plan uses for English).
 */
export function scoreFromDraft(voice: Voice, draft: ScoreDraft, options: DraftOptions): Score {
  const f0 = speakingPitch(voice, options.body);
  let score: Score = { duration: draft.duration, sounds: draft.sounds, words: draft.words, pitch: draft.pitch.map(([t, r]) => [t, r * f0]) };
  if (options.rate !== 1) score = rate(options.rate)(score);
  return options.delivery ? deliver(options.delivery, options.intensity ?? 1)(score) : score;
}

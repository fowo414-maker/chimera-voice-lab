import { type BodySpec, type Curve, deliver, rate, type Score, type Voice } from "chimera-kit";
import type { ScoreDraft } from "../lang/types";

interface Reference {
  /** Hz: the median of the pitch curve the engine's planner gives this body. */
  f0: number;
  /** The body's own tension, as the planner writes it into a score. */
  tension: Curve | undefined;
}

/** Small: one entry per body setting tried (each costs one English plan). */
const MAX_CACHED = 32;
const cache = new Map<string, Reference>();

/**
 * What the engine's own planner does for `body`, read from its plan of a reference sentence: the
 * speaking pitch (median of the pitch curve) and the body's tension. The pitch follows the body,
 * its pitch setting and the physical fields exactly as English does (measured: male 112 Hz, female
 * 205, child 250; pitch +5 → ×2^(5/12)).
 */
function reference(voice: Voice, body: BodySpec): Reference {
  const key = JSON.stringify(body);
  let ref = cache.get(key);
  if (!ref) {
    const plan = voice.plan("Hello there, how are you today?", { body });
    const values = plan.pitch.map((p) => p[1]).sort((a, b) => a - b);
    ref = { f0: values[values.length >> 1], tension: plan.tension };
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
    cache.set(key, ref);
  }
  return ref;
}

export const speakingPitch = (voice: Voice, body: BodySpec) => reference(voice, body).f0;

export interface DraftOptions {
  body: BodySpec;
  rate: number;
  delivery?: Parameters<typeof deliver>[0];
  intensity?: number;
}

/** After the last sound the planner keeps the breath on this long, then stops it (as in its plans). */
const BREATH_TAIL = 0.056;

/**
 * A draft from our Korean / IPA front end → the score the engine renders: pitch ratios to Hz,
 * then chimera-kit's own speed transform, then its mood (the order voice.plan uses for English).
 *
 * A mood scales the score's `tension` and `breath` curves. A score without them would be scaled
 * from the engine's neutral values and, as "a score's tension wins", silence the body's tension
 * and breathiness settings. So, with a mood only, the draft gets the curves the English planner
 * writes: the body's tension, and the breath on from 10 ms until just after the last sound.
 * Without a mood nothing is added, and the score renders exactly as verified.
 */
export function scoreFromDraft(voice: Voice, draft: ScoreDraft, options: DraftOptions): Score {
  const ref = reference(voice, options.body);
  // a sung draft has its pitch in Hz already (the melody's), and its vibrato
  let score: Score = {
    duration: draft.duration,
    sounds: draft.sounds,
    words: draft.words,
    pitch: draft.absolute ? draft.pitch : draft.pitch.map(([t, r]) => [t, r * ref.f0]),
    ...(draft.vibrato ? { vibrato: draft.vibrato } : {}),
  };
  if (options.delivery) {
    const last = [...draft.sounds].reverse().find((s) => s.sound !== "_");
    const stop = Math.min(draft.duration, (last?.t1 ?? 0) + BREATH_TAIL);
    score = {
      ...score,
      ...(ref.tension ? { tension: ref.tension } : {}),
      breath: [[0, 0], [0.01, 1], [stop, 1], [Math.min(draft.duration, stop + 0.01), 0]],
    };
  }
  // a song keeps its tempo: chimera-kit's songs ignore the speed setting too
  if (options.rate !== 1 && !draft.absolute) score = rate(options.rate)(score);
  return options.delivery ? deliver(options.delivery, options.intensity ?? 1)(score) : score;
}

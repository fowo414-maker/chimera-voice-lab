import type { Curve, Sound, WordSpan } from "chimera-kit";
import type { RuleId } from "./korean/hangul";

/** What the text box holds. English goes to chimera-kit's own planner; the others to ours. */
export type InputLanguage = "en" | "ko" | "ipa";

/**
 * A score before the voice is known: chimera-kit's `Score` with the pitch as a *ratio* to the
 * voice's own speaking pitch (1 = the body's usual level). The worker multiplies it by the pitch
 * the engine's planner uses for the same body, so the body and pitch settings apply as in English.
 */
export interface ScoreDraft {
  duration: number;
  sounds: Sound[];
  words: WordSpan[];
  /** [seconds, ratio to the speaking pitch]; with `absolute`, [seconds, Hz] */
  pitch: Curve;
  /** A sung draft: the melody sets the pitch in Hz, and the speed setting doesn't apply. */
  absolute?: boolean;
  /** Vibrato depth in cents (a sung draft). */
  vibrato?: Curve;
}

/** Where one engine sound came from, for the inspector and the pronunciation view. */
export interface SoundNote {
  /** What was written: a Hangul letter (ㅈ), or the IPA the user typed. */
  grapheme: string;
  /** The sound the pronunciation calls for, in IPA. */
  target: string;
  /** The sound the engine is asked for (differs from `target` only for a substitute). */
  engine: string;
  /** Set when `engine` stands in for a sound this engine build lacks. */
  substitute?: boolean;
  /**
   * What this engine sound does for its consonant: the closure, an added [h] that makes the
   * aspiration of ㅋ ㅌ ㅍ ㅊ, or a brief [ʔ] that makes ㄲ ㄸ ㅃ ㅉ unaspirated.
   */
  role?: "aspiration" | "tense-release";
  /** Korean only: lax / aspirated / tense. */
  laryngeal?: "lax" | "aspirated" | "tense";
  /** Pronunciation rules that changed this syllable. */
  rules?: RuleId[];
  /** The syllable as written and as pronounced (Korean only). */
  syllable?: { written: string; sounded: string };
}

export interface Issue {
  level: "error" | "warning";
  message: string;
}

/** One word as the pronunciation view shows it. */
export interface WordView {
  written: string;
  /** Hangul as pronounced (궁물) — Korean only. */
  sounded?: string;
  /** IPA of what the pronunciation calls for. */
  ipa: string;
  /** IPA of what the engine is asked to say (substitutes in place). */
  engineIpa: string;
  rules: { id: RuleId; detail: string }[];
  substitutes: string[];
}

/** Text read by one of our front ends, ready for the engine. */
export interface Prepared {
  lang: Exclude<InputLanguage, "en">;
  draft: ScoreDraft;
  /** One per draft sound (null for silences). */
  notes: (SoundNote | null)[];
  words: WordView[];
  issues: Issue[];
}

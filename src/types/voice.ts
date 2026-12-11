import type { Curve, Mood, Note, Score } from "chimera-kit";
import type { PitchHandle, SpeechEdits } from "../engine/pitchEdit";
import type { Performance } from "../engine/renderInput";
import type { TelemetryTrack } from "../engine/telemetry/telemetryTrack";
import type { InputLanguage, Prepared, SoundNote } from "../lang";

/** The three calibrated bodies of CHIMERA's continuous voice space. */
export type BodyPreset = "male" | "female" | "child";

/**
 * Physical fields of chimera-kit's `BodySpec` exposed by the lab.
 * Voice source (glottis): breathiness, tension, brightness, fry, roughness.
 * Anatomy (vocal tract): size, throat.
 */
export type PhysicalParam =
  | "tension"
  | "breathiness"
  | "fry"
  | "roughness"
  | "brightness"
  | "size"
  | "throat";

/**
 * `null` means "use the body's own calibrated value": the field is not sent to the engine.
 * The engine keeps the per-body defaults inside the WASM, so the UI cannot know them and
 * does not invent one.
 */
export type PhysicalOverrides = Record<PhysicalParam, number | null>;

/** Everything the user can set. Converted to engine options in `engine/voiceOptions.ts`. */
export interface VoiceSettings {
  body: BodyPreset;
  /** Semitones relative to the body's own speaking pitch (BodySpec.pitch). */
  pitch: number;
  /** Speaking-rate multiplier (SpeakOptions.rate). */
  rate: number;
  /** A named delivery from chimera-kit's MOODS. */
  mood: Mood;
  /** How far to take the mood: 0 neutral, 1 as defined, 2 doubled. */
  intensity: number;
  physical: PhysicalOverrides;
}

export type EngineStatus = "loading" | "ready" | "error";

export type SynthesisPhase = "idle" | "synthesizing" | "done" | "error";

export type PlaybackState = "stopped" | "playing" | "paused";

/** One finished rendering, with the inputs that produced it. */
export interface SynthesisResult {
  audio: Float32Array;
  sampleRate: number;
  durationSec: number;
  /** Wall-clock time the engine took to compute the audio. */
  renderMs: number;
  text: string;
  settings: VoiceSettings;
  /** Identity of (text, engine options); equal keys produce identical audio. */
  key: string;
  /** The plan the audio was rendered from: sounds (IPA, exact t0/t1), words, pitch curve. */
  score: Score;
  /** The engine's airway states along the audio. */
  telemetry: TelemetryTrack;
  /** How the text was read: English by chimera-kit's planner, Korean / IPA by ours. */
  lang: InputLanguage;
  /** Korean / IPA: our front end's reading of the text. */
  prepared?: Prepared;
  /** Korean / IPA: where each sound of `score` came from (aligned with score.sounds). */
  notes?: (SoundNote | null)[];
  /** Spoken or sung. */
  perf: Performance;
  /** The text / lyrics the pitch graph's handles belong to (see renderInput.basisOf). */
  basis: string;
  /** The score's pitch before the pitch graph's edits. */
  basePitch: Curve;
  /** What the pitch graph can move: one per syllable (speech) or per note (song). */
  handles: PitchHandle[];
  /** Speech: the pitch graph's changes rendered (pitch, lengths, pauses). */
  edits: SpeechEdits;
  /** Singing: the notes sung. */
  melody?: Note[];
}

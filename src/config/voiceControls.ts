import { MOODS, type Mood } from "chimera-kit";
import type { BodyPreset, PhysicalParam, VoiceSettings } from "../types/voice";

/**
 * UI metadata for each control. Ranges come from chimera-kit's type docs
 * (BodySpec, SpeakOptions, deliver); nothing here is invented engine behaviour.
 */

export interface RangeControl {
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
}

export const BODY_OPTIONS: { value: BodyPreset; label: string; hint: string }[] = [
  { value: "male", label: "Male", hint: "Adult male airway" },
  { value: "female", label: "Female", hint: "Adult female airway" },
  { value: "child", label: "Child", hint: "Child airway" },
];

const signed = (v: number, digits: number) => `${v > 0 ? "+" : ""}${v.toFixed(digits)}`;

/** BodySpec.pitch accepts -24..24 semitones; ±12 (one octave) keeps speech usable. */
export const PITCH_CONTROL: RangeControl = {
  min: -12,
  max: 12,
  step: 0.5,
  format: (v) => `${signed(v, 1)} st`,
};

/** SpeakOptions.rate: a multiplier, up to 4. */
export const RATE_CONTROL: RangeControl = {
  min: 0.5,
  max: 2,
  step: 0.05,
  format: (v) => `${v.toFixed(2)}×`,
};

/** deliver(mood, intensity): 0 changes nothing, 1 is as written, 2 doubles it. */
export const INTENSITY_CONTROL: RangeControl = {
  min: 0,
  max: 2,
  step: 0.1,
  format: (v) => v.toFixed(1),
};

export interface PhysicalControl extends RangeControl {
  key: PhysicalParam;
  label: string;
  description: string;
  group: "source" | "anatomy";
  /** Where the slider starts when the override is switched on (not the body's default). */
  initial: number;
}

const unit = (v: number) => v.toFixed(2);
const times = (v: number) => `${v.toFixed(2)}×`;

export const PHYSICAL_CONTROLS: PhysicalControl[] = [
  { key: "tension", label: "Vocal fold tension", description: "0 lax → 1 pressed", group: "source", min: 0, max: 1, step: 0.01, initial: 0.5, format: unit },
  { key: "breathiness", label: "Breathiness", description: "0 clean → 1 breathy", group: "source", min: 0, max: 1, step: 0.01, initial: 0.3, format: unit },
  { key: "fry", label: "Vocal fry", description: "0 none → 1 creaky", group: "source", min: 0, max: 1, step: 0.01, initial: 0.3, format: unit },
  { key: "roughness", label: "Roughness", description: "0 steady → 1 rough", group: "source", min: 0, max: 1, step: 0.01, initial: 0.3, format: unit },
  { key: "brightness", label: "Brightness", description: "0 dark → 1 bright", group: "source", min: 0, max: 1, step: 0.01, initial: 0.5, format: unit },
  { key: "size", label: "Airway size", description: "Tract lengths & widths. >1 bigger, darker", group: "anatomy", min: 0.7, max: 1.3, step: 0.01, initial: 1, format: times },
  { key: "throat", label: "Throat length", description: "Pharynx length vs. mouth", group: "anatomy", min: 0.7, max: 1.3, step: 0.01, initial: 1, format: times },
];

/** Every mood chimera-kit defines, in its own order (neutral first). */
export const MOOD_OPTIONS = Object.keys(MOODS) as Mood[];

export const DEFAULT_SETTINGS: VoiceSettings = {
  body: "female",
  pitch: 0,
  rate: 1,
  mood: "neutral",
  intensity: 1,
  physical: {
    tension: null,
    breathiness: null,
    fry: null,
    roughness: null,
    brightness: null,
    size: null,
    throat: null,
  },
};

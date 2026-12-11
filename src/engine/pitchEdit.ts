import { type Curve, type Score, valueAt } from "chimera-kit";
import type { Melody } from "../lang/song";
import { isVowelPhone } from "../lang/inventory";

/**
 * One place on the pitch graph that can be moved: a syllable's vowel when speaking, a note's
 * vowel when singing. Times are the rendered score's.
 */
export interface PitchHandle {
  t0: number;
  t1: number;
  /** Singing: the note's MIDI pitch, its length in beats, where it ends (its beats run out) and the rest after it (beats). */
  midi?: number;
  beats?: number;
  end?: number;
  rest?: number;
}

/** The engine takes pitch from 20 to 2000 Hz (measured: it refuses a score outside that). */
export const MIN_HZ = 40;
export const MAX_HZ = 1500;
/** Notes a song may use: C2 to E6 (all inside the engine's range). */
export const MIN_MIDI = 36;
export const MAX_MIDI = 88;
/** How far a spoken syllable can be moved, in semitones. */
export const MAX_OFFSET = 12;

export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** 60 → "C4" (a fractional MIDI rounds to the nearest note). */
export function noteName(midi: number): string {
  const m = Math.round(midi);
  return `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
}

/**
 * chimera-kit's English planner splits a diphthong into two vowel sounds ("go" → g o u): these
 * pairs are one syllable, so one handle.
 */
const DIPHTHONG_TAIL: Record<string, string[]> = { o: ["u", "ʊ"], a: ["ɪ", "ʊ", "i"], e: ["i", "ɪ"], ɔ: ["ɪ", "i"] };

/**
 * The syllables of a spoken score, one handle each: every vowel sound (with `joinDiphthongs`, an
 * English diphthong's two sounds together — within a word only: "saw it" is two syllables, and
 * must stay two when a pause goes between them, or every later edit would move a syllable).
 */
export function vowelHandles(score: Score, joinDiphthongs: boolean): PitchHandle[] {
  const out: PitchHandle[] = [];
  const wordStarts = (score.words ?? []).map((w) => w.t0);
  let prev: string | null = null;
  for (const s of score.sounds) {
    if (!isVowelPhone(s.sound)) {
      prev = null;
      continue;
    }
    const last = out[out.length - 1];
    const newWord = wordStarts.some((t) => Math.abs(t - s.t0) < 1e-6);
    if (joinDiphthongs && prev && last && !newWord && Math.abs(last.t1 - s.t0) < 1e-6 && DIPHTHONG_TAIL[prev]?.includes(s.sound)) {
      last.t1 = s.t1;
      prev = null; // a diphthong has two parts, not three
      continue;
    }
    out.push({ t0: s.t0, t1: s.t1 });
    prev = s.sound;
  }
  return out;
}

/**
 * The voice follows a pitch change 30–55 ms late (measured on this engine), so a moved syllable
 * takes its new pitch this long before its vowel starts: short syllables then reach it too.
 */
export const EDIT_LEAD = 0.04;

/** Two touching vowels (오이, "go eat") change pitch over this long, at their boundary. */
const MIN_SLIDE = 0.02;

/**
 * Moves `curve` by `offsets[k]` semitones over handle k: flat across the handle's vowel (from
 * EDIT_LEAD before it), a straight slide between two handles (through the consonants), the
 * nearest handle's offset before the first and after the last. A handle past the end of
 * `offsets` stays where it was. Zero offsets give the curve back unchanged.
 *
 * Where two vowels are closer than the lead (or touch), the slide is centred on the gap and
 * takes MIN_SLIDE, so each vowel still holds its own offset.
 */
export function applyOffsets(curve: Curve, handles: PitchHandle[], offsets: readonly number[]): Curve {
  const n = handles.length;
  if (n === 0 || offsets.slice(0, n).every((o) => !o)) return curve;
  const off = (k: number) => offsets[k] ?? 0;
  // each handle's flat part
  const from = handles.map((h) => h.t0 - EDIT_LEAD);
  const to = handles.map((h) => h.t1);
  for (let k = 1; k < n; k++) {
    if (from[k] >= to[k - 1] + MIN_SLIDE) continue;
    const c = (handles[k - 1].t1 + handles[k].t0) / 2;
    to[k - 1] = Math.max(from[k - 1], Math.min(to[k - 1], c - MIN_SLIDE / 2));
    from[k] = Math.min(to[k], Math.max(c + MIN_SLIDE / 2, from[k]));
  }
  const offsetAt = (t: number): number => {
    if (t <= to[0]) return off(0);
    for (let k = 0; k < n; k++) {
      if (t >= from[k] && t <= to[k]) return off(k);
      if (k + 1 < n && t > to[k] && t < from[k + 1]) {
        const f = (t - to[k]) / (from[k + 1] - to[k]);
        return off(k) * (1 - f) + off(k + 1) * f;
      }
    }
    return off(n - 1);
  };
  const times = new Set(curve.map((p) => p[0]));
  for (let k = 0; k < n; k++) {
    times.add(from[k]);
    times.add(to[k]);
  }
  const end = curve[curve.length - 1]?.[0] ?? 0;
  const out: Curve = [];
  for (const t of [...times].filter((t) => t >= 0 && t <= end).sort((a, b) => a - b)) {
    if (out.length && t - out[out.length - 1][0] < 1e-4) continue;
    const v = (valueAt(curve, t) ?? 0) * 2 ** (offsetAt(t) / 12);
    out.push([t, Math.min(MAX_HZ, Math.max(MIN_HZ, v))]);
  }
  return out;
}

/**
 * The notes of a sung score, one handle each. Both chimera-kit's song planner and ours put each
 * note's vowel on its beat (verified on kit's plans), so beat k is the first vowel's start plus
 * the beats before it; the handle runs from there to the end of the vowel (or the next beat).
 */
export function noteHandles(score: Score, tune: Pick<Melody, "notes" | "rests">, bpm: number): PitchHandle[] {
  const first = score.sounds.find((s) => isVowelPhone(s.sound));
  if (!first) return [];
  const spb = 60 / bpm;
  const out: PitchHandle[] = [];
  let beat = first.t0;
  for (const [k, note] of tune.notes.entries()) {
    const next = beat + note.beats * spb;
    const rest = tune.rests[k] ?? 0;
    let t1 = next;
    const start = score.sounds.findIndex((s) => s.t1 > beat + 1e-4);
    for (let i = start; i >= 0 && i < score.sounds.length; i++) {
      const s = score.sounds[i];
      if (s.t0 >= next - 1e-4) break;
      if (!isVowelPhone(s.sound)) {
        t1 = Math.max(beat + 0.02, Math.min(t1, s.t0));
        break;
      }
    }
    out.push({ t0: beat, t1, midi: note.midi, beats: note.beats, end: next, rest });
    beat = next + rest * spb;
  }
  return out;
}

/**
 * A time in `before` → the same place in `after`, a transform of it (speed, mood) that keeps
 * every sound in order: found by the sound it falls in.
 */
export function warpTime(before: Score, after: Score, t: number): number {
  if (before.sounds.length !== after.sounds.length) return (t * after.duration) / Math.max(1e-9, before.duration);
  for (let i = 0; i < before.sounds.length; i++) {
    const a = before.sounds[i];
    if (t <= a.t1 + 1e-9) {
      const b = after.sounds[i];
      const f = a.t1 > a.t0 ? Math.max(0, Math.min(1, (t - a.t0) / (a.t1 - a.t0))) : 0;
      return b.t0 + f * (b.t1 - b.t0);
    }
  }
  return after.duration;
}

/**
 * What the pitch graph changes in speech, per syllable (handle) and per word. Lists stop at the
 * last change; a missing entry is "as planned".
 */
export interface SpeechEdits {
  /** Semitones per syllable. */
  pitch?: number[];
  /** Length factor per syllable's vowel (1: as planned). */
  length?: number[];
  /** Seconds of silence after each word. */
  pause?: number[];
}

/** Syllable lengths: from 0.4× to 4× the planned vowel. */
export const MIN_LENGTH = 0.4;
export const MAX_LENGTH = 4;
/** Longest pause the graph inserts after a word (s). */
export const MAX_PAUSE = 3;

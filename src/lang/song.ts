import type { Curve, Note, Sound, WordSpan } from "chimera-kit";
import { melody } from "chimera-kit/singing";
import { MAX_MIDI, MIN_MIDI, midiToHz, noteName } from "../engine/pitchEdit";
import { ipaSyllables } from "./ipaFrontEnd";
import { koreanSyllables } from "./korean/koreanFrontEnd";
import type { Issue, Prepared, ScoreDraft, SoundNote, WordView } from "./types";

/** One engine sound of a sung syllable, with its spoken length (a guide; the melody sets time). */
export interface SungSound {
  sound: string;
  dur: number;
  note: SoundNote | null;
}

/** A syllable to sing on one note: its consonants before the beat, its vowel, its consonants after. */
export interface SungUnit {
  onset: SungSound[];
  vowel: SungSound;
  coda: SungSound[];
  /** Index of the lyric word it belongs to. */
  word: number;
  /** `~` or `-` in the lyrics: the previous vowel held onto one more note. */
  hold?: boolean;
}

export interface SongSettings {
  /** Notes as text: "C4:1 D4:0.5 E4:2" (pitch and beats), chimera-kit's melody notation. */
  melody: string;
  bpm: number;
  /** Vibrato depth on held notes, in cents. */
  vibrato: number;
}

export const MIN_BPM = 30;
export const MAX_BPM = 300;

/** A melody: the notes sung, and the rests (in beats) before the first note and after each note. */
export interface Melody {
  notes: Note[];
  /** rests[k]: beats of silence after note k (0: none). */
  rests: number[];
  /** Beats of silence before the first note. */
  lead: number;
}

/** A rest in melody text: r, rest, _, - or ~ (chimera-kit's rest marks), with an optional length (r:2). */
const REST = /^(r|rest|_|-|~)(?::(.*))?$/i;
const restBeats = (token: string): number | null | undefined => {
  const m = REST.exec(token);
  if (!m) return undefined;
  if (m[2] === undefined) return 1;
  const b = Number(m[2]);
  return /^(\d+\.?\d*|\.\d+)$/.test(m[2]) && b > 0 ? b : null;
};

/**
 * Melody text → notes and rests, or the reason it can't be read. Notes go through chimera-kit's
 * own parser (and its messages); rests (r:1) are this lab's addition: chimera-kit's songs have
 * none, so the lab inserts the silences itself.
 */
export function parseMelody(text: string): Melody | { error: string } {
  const noteTokens: string[] = [];
  const rests: number[] = [];
  let lead = 0;
  for (const token of text.split(/\s+/)) {
    if (!token || token === "|") continue;
    const r = restBeats(token);
    if (r === null) return { error: `Melody: "${token}" needs a length above 0, in beats, like r:0.5` };
    if (r !== undefined) {
      if (noteTokens.length) rests[noteTokens.length - 1] += r;
      else lead += r;
      continue;
    }
    noteTokens.push(token);
    rests.push(0);
  }
  if (!noteTokens.length) return { error: "Melody: A melody needs at least one note" };
  let notes: Note[];
  try {
    notes = melody(noteTokens.join(" "));
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).replace(/^chimera-kit:\s*/, "");
    return { error: `Melody: ${message.charAt(0).toUpperCase()}${message.slice(1)}` };
  }
  const out = notes.find((n) => n.midi < MIN_MIDI || n.midi > MAX_MIDI);
  if (out) return { error: `Melody: ${noteName(out.midi)} is outside the range this lab sings, ${noteName(MIN_MIDI)} to ${noteName(MAX_MIDI)}.` };
  return { notes, rests, lead };
}

const fmtBeats = (b: number) => String(Math.round(b * 1000) / 1000);

/** The text tokens of a melody with, for each, the index of the note it is (-1: a rest or bar). */
function tokens(text: string): { parts: string[]; note: number[] } {
  const parts = text.split(/(\s+)/);
  const note: number[] = [];
  let k = -1;
  for (const p of parts) note.push(p.trim() && p !== "|" && restBeats(p) === undefined ? ++k : -1);
  return { parts, note };
}

/** Sets note k's length in melody text (the pitch and everything else stay as typed). */
export function setNoteBeats(text: string, k: number, beats: number): string {
  const { parts, note } = tokens(text);
  const i = note.indexOf(k);
  if (i < 0) return text;
  const pitch = parts[i].split(":")[0];
  parts[i] = Math.abs(beats - 1) < 1e-9 ? pitch : `${pitch}:${fmtBeats(beats)}`;
  return parts.join("");
}

/** Sets the rest after note k (k = -1: before the first note) to `beats` (0: no rest). */
export function setRestAfter(text: string, k: number, beats: number): string {
  const { parts, note } = tokens(text);
  const from = k < 0 ? 0 : note.indexOf(k) + 1;
  if (k >= 0 && from === 0) return text;
  let to = note.findIndex((n, i) => i >= from && n >= 0);
  if (to < 0) to = parts.length;
  // drop the rests already there with the space before them (after them at the very start);
  // bar lines and all other spacing stay as typed
  // the new rest takes the place (and the space before it, a line break say) of the first old one
  let gap = " ";
  for (let i = to - 1; i >= from; i--) {
    if (i >= parts.length || !parts[i].trim() || restBeats(parts[i]) === undefined) continue;
    if (i > 0) {
      gap = parts[i - 1] || " ";
      parts.splice(i - 1, 2);
    } else parts.splice(0, 2);
  }
  const rest = beats > 1e-9 ? (Math.abs(beats - 1) < 1e-9 ? "r" : `r:${fmtBeats(beats)}`) : "";
  if (rest) {
    if (k < 0) parts.unshift(rest, " ");
    else parts.splice(from, 0, gap, rest);
  }
  return parts.join("");
}

/** Notes → melody text ("C4 D4:0.5"); a length of one beat is left out. */
export function formatMelody(notes: readonly Note[]): string {
  return notes.map((n) => `${Number.isInteger(n.midi) ? noteName(n.midi) : String(n.midi)}${n.beats === 1 ? "" : `:${n.beats}`}`).join(" ");
}

/**
 * Moves notes in melody text by whole semitones (`deltas[k]` for the k-th note), rewriting only
 * the moved notes: bar lines, lengths and the other notes stay exactly as typed.
 */
export function transposeNotes(text: string, deltas: readonly number[]): string {
  let k = -1;
  return text.replace(/\S+/g, (token) => {
    if (token === "|" || restBeats(token) !== undefined) return token;
    k++;
    const d = Math.round(deltas[k] ?? 0);
    if (!d) return token;
    const [pitch, ...rest] = token.split(":");
    let midi: number;
    try {
      midi = melody(pitch)[0].midi;
    } catch {
      return token;
    }
    const next = Math.min(MAX_MIDI, Math.max(MIN_MIDI, midi + d));
    return [Number.isInteger(next) ? noteName(next) : String(next), ...rest].join(":");
  });
}

/** As many notes as syllables: extra notes are dropped, missing ones repeat the last note. */
export function fitMelody(notes: readonly Note[], count: number): Note[] {
  if (count <= 0) return [];
  const last = notes[notes.length - 1] ?? { midi: 60, beats: 1 };
  return Array.from({ length: count }, (_, i) => notes[i] ?? { ...last });
}

/** A hold: a lone ~ or - between spaces. */
const HOLD = /(?:^|\s)[~-](?=\s|$)/g;

/**
 * Korean or IPA lyrics → one sung unit per note. The lyrics are read by the same front end as
 * speech (rules, engine sounds, stand-ins), a piece at a time between holds.
 */
export function lyricUnits(lang: "ko" | "ipa", lyrics: string): { units: SungUnit[]; wordTexts: string[]; views: WordView[]; issues: Issue[] } {
  const units: SungUnit[] = [];
  const wordTexts: string[] = [];
  const views: WordView[] = [];
  const issues: Issue[] = [];
  const seen = new Set<string>();
  const addIssues = (list: Issue[]) => {
    for (const i of list) {
      if (/^Nothing to pronounce/.test(i.message) || seen.has(i.message)) continue;
      seen.add(i.message);
      issues.push(i);
    }
  };
  let rest = lyrics;
  const pieces: { text: string; holdAfter: number }[] = [];
  HOLD.lastIndex = 0;
  let m: RegExpExecArray | null;
  let from = 0;
  while ((m = HOLD.exec(lyrics))) {
    pieces.push({ text: lyrics.slice(from, m.index), holdAfter: 1 });
    from = m.index + m[0].length;
  }
  rest = lyrics.slice(from);
  pieces.push({ text: rest, holdAfter: 0 });
  for (const piece of pieces) {
    if (piece.text.trim()) {
      const read = lang === "ko" ? koreanSyllables(piece.text) : ipaSyllables(piece.text);
      addIssues(read.issues);
      const offset = wordTexts.length;
      wordTexts.push(...read.wordTexts);
      views.push(...read.views);
      units.push(...read.units.map((u) => ({ ...u, word: u.word + offset })));
    }
    for (let h = 0; h < piece.holdAfter; h++) {
      const prev = units[units.length - 1];
      if (!prev) {
        if (!seen.has("hold")) issues.push({ level: "error", message: "A hold (~) needs a syllable before it to hold." });
        seen.add("hold");
        continue;
      }
      units.push({ onset: [], vowel: { ...prev.vowel }, coda: [], word: prev.word, hold: true });
    }
  }
  if (units.length === 0 && !issues.some((i) => i.level === "error")) {
    issues.unshift({ level: "error", message: lang === "ko" ? "Nothing to sing: type Hangul lyrics, one syllable per note." : "Nothing to sing: type IPA lyrics, one vowel per note." });
  }
  return { units, wordTexts, views, issues };
}

/** Before the first note: a short silence, then its consonants. */
const LEAD = 0.12;
/** Consonants may take at most this share of a note; beyond it they are shortened. */
const CONSONANT_SHARE = 0.6;
/** A held vowel moves to its next note over this long (at most a third of the note). */
const HOLD_GLIDE = 0.07;
/** Vibrato grows in over the first quarter second of a vowel, as chimera-kit's songs do. */
const VIBRATO_BLOOM = 0.25;

/**
 * Sung units + notes → a score with the pitch in Hz (not a ratio: the melody sets it, as in
 * chimera-kit's songs). Each vowel starts on its beat and lasts until the next syllable's
 * consonants; those come before the beat, as a singer places them; the pitch slides through the
 * consonants from note to note.
 */
export function buildSongDraft(units: SungUnit[], tune: Melody, bpm: number, vibrato: number, wordTexts: string[]): { draft: ScoreDraft; notes: (SoundNote | null)[] } {
  const { notes } = tune;
  const spb = 60 / bpm;
  const restSec = (k: number) => (tune.rests[k] ?? 0) * spb;
  // a held vowel takes its syllable's closing consonants to the end of the hold
  const slots = units.map((u) => ({ onset: u.onset, vowel: u.vowel, coda: [...u.coda], word: u.word, hold: !!u.hold }));
  // forwards, so a run of holds carries the consonants to its last note ("난 ~ ~" → n a a a n)
  for (let i = 1; i < slots.length; i++) {
    if (slots[i].hold) {
      slots[i].coda = [...slots[i - 1].coda, ...slots[i].coda];
      slots[i - 1].coda = [];
    }
  }
  const sum = (list: SungSound[]) => list.reduce((a, s) => a + s.dur, 0);
  // beat k: when note k's vowel starts; a rest after a note pushes the next beat later
  const beats: number[] = [];
  const noteEnds: number[] = [];
  let beat = LEAD + tune.lead * spb + sum(slots[0]?.onset ?? []);
  notes.forEach((n, k) => {
    beats.push(beat);
    noteEnds.push(beat + n.beats * spb);
    beat += n.beats * spb + restSec(k);
  });
  const end = noteEnds[noteEnds.length - 1];

  const sounds: Sound[] = [];
  const soundNotes: (SoundNote | null)[] = [];
  const push = (sound: string, t0: number, t1: number, note: SoundNote | null) => {
    sounds.push({ sound, t0, t1 });
    soundNotes.push(note);
  };
  /** Consonants placed to end at `until`, shortened by `scale`; returns where they start. */
  const place = (list: SungSound[], until: number, scale: number) => {
    const start = until - sum(list) * scale;
    let t = start;
    for (const s of list) {
      push(s.sound, t, t + s.dur * scale, s.note);
      t += s.dur * scale;
    }
    return start;
  };
  const vowelSpans: [number, number][] = [];
  // where each syllable's sounds start and end, as placed (for the word spans)
  const slotStart: number[] = [];
  const slotEnd: number[] = [];
  push("_", 0, beats[0] - sum(slots[0].onset), null);
  slotStart[0] = place(slots[0].onset, beats[0], 1);
  slots.forEach((slot, i) => {
    const next = slots[i + 1];
    const rest = restSec(i);
    // without a rest the next syllable's consonants end the note; after a rest they start it
    const noteEnd = noteEnds[i];
    const tail = sum(slot.coda) + (next && !rest ? sum(next.onset) : 0);
    const room = (noteEnd - beats[i]) * CONSONANT_SHARE;
    const scale = tail > room ? room / tail : 1;
    const vowelEnd = noteEnd - tail * scale;
    push(slot.vowel.sound, beats[i], vowelEnd, slot.vowel.note);
    vowelSpans.push([beats[i], vowelEnd]);
    let t = vowelEnd;
    for (const s of slot.coda) {
      push(s.sound, t, t + s.dur * scale, s.note);
      t += s.dur * scale;
    }
    slotEnd[i] = t;
    if (!next) return;
    if (!rest) {
      slotStart[i + 1] = place(next.onset, noteEnd, scale);
      return;
    }
    const onset = sum(next.onset);
    const s2 = onset > rest * 0.8 ? (rest * 0.8) / onset : 1;
    const start = beats[i + 1] - onset * s2;
    push("_", t, start, null); // the rest
    slotStart[i + 1] = place(next.onset, beats[i + 1], s2);
  });
  const duration = end + restSec(notes.length - 1) + 0.3;
  push("_", sounds[sounds.length - 1].t1, duration, null);

  // pitch: each note flat over its vowel, sliding through the consonants between
  const pitch: Curve = [];
  const at = (t: number, hz: number) => {
    const last = pitch[pitch.length - 1];
    if (last && t <= last[0] + 1e-4) last[1] = hz;
    else pitch.push([t, hz]);
  };
  const hz = notes.map((n) => midiToHz(n.midi));
  at(0, hz[0]);
  slots.forEach((slot, i) => {
    const [v0, v1] = vowelSpans[i];
    if (slot.hold && i > 0) at(Math.min(v1, v0 + Math.min(HOLD_GLIDE, (v1 - v0) / 3)), hz[i]);
    else at(v0, hz[i]);
    at(v1, hz[i]);
  });
  at(duration, hz[hz.length - 1]);

  // vibrato on held vowels, growing in, none on the consonants; a hold (~) continues its vowel,
  // so the vibrato goes on through it (as in chimera-kit's songs)
  let vib: Curve | undefined;
  if (vibrato > 0) {
    vib = [[0, 0]];
    const sung: [number, number][] = [];
    vowelSpans.forEach(([v0, v1], i) => {
      if (slots[i].hold && sung.length) sung[sung.length - 1][1] = v1;
      else sung.push([v0, v1]);
    });
    for (const [v0, v1] of sung) {
      if (v1 - v0 < 0.3) continue;
      const add = (t: number, c: number) => (t > vib![vib!.length - 1][0] + 1e-4 ? vib!.push([t, c]) : (vib![vib!.length - 1][1] = c));
      add(v0, 0);
      add(Math.min(v1, v0 + VIBRATO_BLOOM), vibrato);
      add(v1, vibrato);
      add(Math.min(duration, v1 + 0.01), 0);
    }
    if (vib[vib.length - 1][0] < duration) vib.push([duration, 0]);
  }

  const words: WordSpan[] = wordTexts
    .map((text, w) => {
      const own = slots.map((s, i) => (s.word === w ? i : -1)).filter((i) => i >= 0);
      if (!own.length) return null;
      const first = own[0], last = own[own.length - 1];
      return { text, t0: slotStart[first], t1: Math.min(duration, slotEnd[last]) };
    })
    .filter((w): w is WordSpan => w !== null);

  return { draft: { duration, sounds, words, pitch, absolute: true, ...(vib ? { vibrato: vib } : {}) }, notes: soundNotes };
}

/** Korean / IPA lyrics on a melody → what the engine needs, or why it can't be sung yet. */
export function prepareSong(lang: "ko" | "ipa", lyrics: string, tune: Melody | null, song: SongSettings): { prepared: Prepared; syllables: number } {
  const notes = tune?.notes ?? null;
  const { units, wordTexts, views, issues } = lyricUnits(lang, lyrics);
  const empty: ScoreDraft = { duration: 0, sounds: [], words: [], pitch: [] };
  const fail = (extra?: Issue) => ({ prepared: { lang, draft: empty, notes: [], words: views, issues: extra ? [...issues, extra] : issues }, syllables: units.length });
  if (issues.some((i) => i.level === "error") || !notes) return fail();
  if (notes.length !== units.length) {
    return fail({
      level: "error",
      message: `The lyrics have ${units.length} syllable${units.length === 1 ? "" : "s"} (one note each; ~ holds the previous one), the melody ${notes.length} note${notes.length === 1 ? "" : "s"}.`,
    });
  }
  const { draft, notes: soundNotes } = buildSongDraft(units, tune!, song.bpm, song.vibrato, wordTexts);
  return { prepared: { lang, draft, notes: soundNotes, words: views, issues }, syllables: units.length };
}


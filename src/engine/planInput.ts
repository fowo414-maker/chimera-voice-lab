import { type Curve, deliver, type Score, type Voice } from "chimera-kit";
import type { SynthInput, SynthRequest } from "./chimera.worker";
import { scoreFromDraft } from "./draftScore";
import type { Melody } from "../lang/song";
import { applyOffsets, MAX_LENGTH, MAX_PAUSE, MIN_LENGTH, noteHandles, type PitchHandle, type SpeechEdits, vowelHandles, warpTime } from "./pitchEdit";
import { type Pause, retime, type Stretch } from "./retime";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^chimera-kit:\s*/, "");

/**
 * The syllable count of English lyrics as chimera-kit's song planner counts them (with its
 * dictionary): it reports the count when the notes don't match, so it is asked with one note.
 */
export function countSyllables(voice: Voice, lyrics: string): { count?: number; error?: string } {
  try {
    voice.plan({ lyrics, notes: [{ midi: 60, beats: 1 }], bpm: 120 });
    return { count: 1 };
  } catch (e) {
    const found = /syllable count \((\d+)\)/.exec(message(e));
    return found ? { count: Number(found[1]) } : { error: message(e) };
  }
}

/** The speech edits as retiming: syllable lengths and pauses after words, on `score`'s times. */
function speechTiming(score: Score, handles: PitchHandle[], edits: SpeechEdits | undefined): { stretches: Stretch[]; pauses: Pause[] } {
  const stretches: Stretch[] = [];
  (edits?.length ?? []).forEach((f, k) => {
    const h = handles[k];
    if (h && f && Math.abs(f - 1) > 1e-4) stretches.push({ t0: h.t0, t1: h.t1, f: Math.min(MAX_LENGTH, Math.max(MIN_LENGTH, f)) });
  });
  const words = score.words ?? [];
  const pauses: Pause[] = [];
  (edits?.pause ?? []).forEach((d, w) => {
    if (words[w] && d > 0) pauses.push({ at: words[w].t1, d: Math.min(MAX_PAUSE, d) });
  });
  return { stretches, pauses };
}

/**
 * English song rests: chimera-kit's songs have none, so the song is planned without them and a
 * silence of the rest's length is inserted after the note (at the end of its word when a word
 * ends there, else after its vowel). Every later beat moves by exactly the rest.
 */
function insertRests(plain: Score, tune: Melody, bpm: number): Score {
  const spb = 60 / bpm;
  const handles = noteHandles(plain, { notes: tune.notes, rests: [] }, bpm);
  const pauses: Pause[] = [];
  const first = plain.sounds.find((s) => s.sound !== "_");
  if (tune.lead > 0 && first) pauses.push({ at: first.t0, d: tune.lead * spb });
  tune.rests.forEach((r, k) => {
    if (!r || !handles[k]) return;
    const h = handles[k], next = handles[k + 1];
    const word = (plain.words ?? []).find((w) => w.t1 >= h.t1 - 1e-6 && (!next || w.t1 <= next.t0 + 1e-6));
    pauses.push({ at: next ? (word?.t1 ?? h.t1) : plain.sounds[plain.sounds.length - 1].t0, d: r * spb });
  });
  return retime(plain, [], pauses);
}

/** Input → the score to render, with the pitch before the graph's edits and the handles. */
export function planInput(v: Voice, input: SynthInput, request: SynthRequest): { score: Score; base: Curve; handles: PitchHandle[] } {
  const style = request.delivery ? deliver(request.delivery, request.intensity ?? 1) : undefined;
  switch (input.kind) {
    case "text":
    case "draft": {
      const planned = input.kind === "draft" ? scoreFromDraft(v, input.draft, request) : v.plan(input.text, { body: request.body, rate: request.rate, style });
      // the edits go on last, over the final timing: one per syllable (and word), kept through
      // speed and mood; first the timing (lengths, pauses), then the pitch on the new times
      const joinDiphthongs = input.kind === "text";
      const { stretches, pauses } = speechTiming(planned, vowelHandles(planned, joinDiphthongs), input.edits);
      const score = retime(planned, stretches, pauses);
      const handles = vowelHandles(score, joinDiphthongs);
      return { score: { ...score, pitch: applyOffsets(score.pitch, handles, input.edits?.pitch ?? []) }, base: score.pitch, handles };
    }
    case "song": {
      const kit = v.plan({ lyrics: input.lyrics, notes: input.tune.notes, bpm: input.bpm, vibrato: input.vibrato }, { body: request.body });
      const plain = insertRests(kit, input.tune, input.bpm);
      const score = style ? style(plain) : plain;
      return { score, base: score.pitch, handles: warpHandles(noteHandles(plain, input.tune, input.bpm), plain, score) };
    }
    case "sung": {
      const score = scoreFromDraft(v, input.draft, request);
      const plain = { ...input.draft } as Score;
      return { score, base: score.pitch, handles: warpHandles(noteHandles(plain, input.tune, input.bpm), plain, score) };
    }
  }
}

/** Note handles of the unstyled score → the styled one (a mood may change the timing). */
const warpHandles = (handles: PitchHandle[], plain: Score, score: Score): PitchHandle[] =>
  handles.map((h) => ({ ...h, t0: warpTime(plain, score, h.t0), t1: warpTime(plain, score, h.t1), ...(h.end !== undefined ? { end: warpTime(plain, score, h.end) } : {}) }));

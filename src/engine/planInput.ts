import { type Curve, deliver, type Score, type Voice } from "chimera-kit";
import type { SynthInput, SynthRequest } from "./chimera.worker";
import { scoreFromDraft } from "./draftScore";
import { applyOffsets, noteHandles, type PitchHandle, vowelHandles, warpTime } from "./pitchEdit";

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

/** Input → the score to render, with the pitch before the graph's edits and the handles. */
export function planInput(v: Voice, input: SynthInput, request: SynthRequest): { score: Score; base: Curve; handles: PitchHandle[] } {
  const style = request.delivery ? deliver(request.delivery, request.intensity ?? 1) : undefined;
  switch (input.kind) {
    case "text":
    case "draft": {
      const score = input.kind === "draft" ? scoreFromDraft(v, input.draft, request) : v.plan(input.text, { body: request.body, rate: request.rate, style });
      // the edits go on last, over the final timing: one per syllable, kept through speed and mood
      const handles = vowelHandles(score, input.kind === "text");
      return { score: { ...score, pitch: applyOffsets(score.pitch, handles, input.edits ?? []) }, base: score.pitch, handles };
    }
    case "song": {
      const plain = v.plan({ lyrics: input.lyrics, notes: input.notes, bpm: input.bpm, vibrato: input.vibrato }, { body: request.body });
      const score = style ? style(plain) : plain;
      const handles = noteHandles(plain, input.notes, input.bpm).map((h) => ({ ...h, t0: warpTime(plain, score, h.t0), t1: warpTime(plain, score, h.t1) }));
      return { score, base: score.pitch, handles };
    }
    case "sung": {
      const score = scoreFromDraft(v, input.draft, request);
      const plain = { ...input.draft, pitch: input.draft.pitch } as Score;
      const handles = noteHandles(plain, input.notes, input.bpm).map((h) => ({ ...h, t0: warpTime(plain, score, h.t0), t1: warpTime(plain, score, h.t1) }));
      return { score, base: score.pitch, handles };
    }
  }
}

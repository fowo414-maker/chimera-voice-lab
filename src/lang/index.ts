import type { Score } from "chimera-kit";
import { prepareIpa } from "./ipaFrontEnd";
import { prepareKorean } from "./korean/koreanFrontEnd";
import type { InputLanguage, Prepared, SoundNote } from "./types";

export type { InputLanguage, Prepared, SoundNote } from "./types";

/** Korean or IPA text → a draft score for the engine (English goes to chimera-kit's planner). */
export function prepare(lang: Exclude<InputLanguage, "en">, text: string): Prepared {
  return lang === "ko" ? prepareKorean(text) : prepareIpa(text);
}

/**
 * Lines the draft's notes up with the score the engine rendered. The speed and mood transforms
 * scale times and may lengthen or add silences, but keep every sound in order; so the sounds are
 * matched in order and a silence the transform added gets no note.
 */
export function alignNotes(rendered: Score, prepared: Prepared): (SoundNote | null)[] {
  const draft = prepared.draft.sounds;
  const out: (SoundNote | null)[] = [];
  let j = 0;
  for (const s of rendered.sounds) {
    while (j < draft.length && draft[j].sound === "_" && s.sound !== "_") j++;
    if (j < draft.length && draft[j].sound === s.sound) {
      out.push(prepared.notes[j] ?? null);
      j++;
    } else out.push(null);
  }
  return out;
}

import type { Note } from "chimera-kit";
import type { InputLanguage, Prepared } from "../lang";
import { MAX_BPM, MIN_BPM, parseMelody, prepareSong, type SongSettings } from "../lang/song";
import type { VoiceSettings } from "../types/voice";
import { checkText, MAX_TEXT_LENGTH } from "../utils/text";
import type { SynthInput } from "./chimera.worker";
import type { SpeechEdits } from "./pitchEdit";
import { renderKey, toBodySpec, toRenderOptions } from "./voiceOptions";

/** Speak the text, or sing it on a melody. */
export type Performance = "speak" | "sing";

/** Everything that decides what is rendered, besides the voice settings. */
export interface InputState {
  perf: Performance;
  lang: InputLanguage;
  text: string;
  song: SongSettings;
  /** Speech: the pitch graph's changes (pitch, lengths, pauses) to this text. */
  edits: SpeechEdits;
  /** English lyrics: chimera-kit's syllable count, once known (null: being counted, or unknown). */
  englishSyllables: number | null;
}

/** What one render would be: the input for the worker, or why there can't be one. */
export interface RenderRequest {
  /** Identity of the rendering: equal keys give identical audio. */
  key: string;
  /** Which text / lyrics the pitch graph's handles belong to: a change of it drops the edits. */
  basis: string;
  /** The text or lyrics, trimmed. */
  text: string;
  error: string | null;
  warning: string | null;
  input?: SynthInput;
  /** Korean / IPA: our front end's reading. */
  prepared?: Prepared;
  /** Singing: the parsed notes and the lyrics' syllable count (when known). */
  notes?: Note[];
  syllables?: number | null;
}

export const basisOf = (perf: Performance, lang: InputLanguage, text: string) => JSON.stringify([perf, lang, text.trim()]);

const round = (x: number) => Math.round(x * 100) / 100;

/** A list of changes, rounded, stopping at the last one that isn't `neutral`. */
function trimmed(list: readonly number[] | undefined, neutral: number): number[] {
  const out = (list ?? []).map((e) => (e === undefined || e === null || Number.isNaN(e) ? neutral : round(e)));
  while (out.length && out[out.length - 1] === neutral) out.pop();
  return out;
}

/** The edits that change anything; none at all → null, so a plain render keeps its key. */
export function activeEdits(edits: SpeechEdits): SpeechEdits | null {
  const pitch = trimmed(edits.pitch, 0), length = trimmed(edits.length, 1), pause = trimmed(edits.pause, 0);
  if (!pitch.length && !length.length && !pause.length) return null;
  return { ...(pitch.length ? { pitch } : {}), ...(length.length ? { length } : {}), ...(pause.length ? { pause } : {}) };
}

export function buildRequest(state: InputState, settings: VoiceSettings): RenderRequest {
  return { ...build(state, settings), text: state.text.trim() };
}

function build(state: InputState, settings: VoiceSettings): Omit<RenderRequest, "text"> {
  const { perf, lang, song } = state;
  const basis = basisOf(perf, lang, state.text);
  if (perf === "speak") {
    const check = checkText(state.text, lang);
    const edits = activeEdits(state.edits);
    const plain = renderKey(check.text, settings, lang);
    // a render without edits keeps the key it always had (English: the same as before the graph)
    const key = edits ? `${plain}|${JSON.stringify(edits)}` : plain;
    const base = { key, basis, error: check.error, warning: check.warning, prepared: check.prepared };
    if (check.error) return base;
    const input: SynthInput = lang === "en" ? { kind: "text", text: check.text, edits: edits ?? undefined } : { kind: "draft", draft: check.prepared!.draft, edits: edits ?? undefined };
    return { ...base, input };
  }

  // ---- singing
  const lyrics = state.text.trim();
  const bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(song.bpm) || 100));
  const vibrato = Math.min(100, Math.max(0, Math.round(song.vibrato) || 0));
  // a song sets its own pitch and tempo: the Pitch and Speed settings don't change it
  const { rate: _rate, body: _body, ...options } = toRenderOptions(settings);
  const { pitch: _pitch, ...bodyRest } = toBodySpec(settings);
  const parsed = parseMelody(song.melody);
  const tune = "notes" in parsed ? parsed : undefined;
  const notes = tune?.notes;
  const key = JSON.stringify(["sing", lang, lyrics, tune ?? song.melody, bpm, vibrato, { ...options, body: bodyRest }]);
  const fail = (error: string, extra: Partial<RenderRequest> = {}): Omit<RenderRequest, "text"> => ({ key, basis, error, warning: null, notes, ...extra });
  if (!lyrics) return fail("Type lyrics to sing.");
  if (lyrics.length > MAX_TEXT_LENGTH) return fail(`Lyrics are too long (max ${MAX_TEXT_LENGTH} characters).`);

  if (lang === "en") {
    const syllables = state.englishSyllables;
    if ("error" in parsed) return fail(parsed.error, { syllables });
    if (syllables !== null && syllables !== notes!.length) {
      return fail(`The lyrics have ${syllables} syllable${syllables === 1 ? "" : "s"} (chimera-kit's count; ~ holds the previous one), the melody ${notes!.length} note${notes!.length === 1 ? "" : "s"}.`, { syllables });
    }
    const warning = /[^\p{Script=Latin}\P{L}]/u.test(lyrics) ? "Non-English letters are skipped when singing in English." : null;
    return { key, basis, error: null, warning, notes, syllables, input: { kind: "song", lyrics, tune: tune!, bpm, vibrato } };
  }

  const { prepared, syllables } = prepareSong(lang, lyrics, tune ?? null, { ...song, bpm, vibrato });
  const errors = prepared.issues.filter((i) => i.level === "error").map((i) => i.message);
  const warnings = prepared.issues.filter((i) => i.level === "warning").map((i) => i.message);
  if ("error" in parsed) errors.unshift(parsed.error);
  const warning = warnings.length ? warnings.join(" ") : null;
  if (errors.length) return { key, basis, error: errors.join(" "), warning, prepared, notes, syllables };
  return { key, basis, error: null, warning, prepared, notes, syllables, input: { kind: "sung", draft: prepared.draft, tune: tune!, bpm } };
}

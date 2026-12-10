/**
 * Korean text → a timed score for the engine.
 *
 *   text ──► phrases & words ──► sound rules (hangul.ts) ──► engine sounds ──► timing ──► pitch
 *            (punctuation,        (CHIMERA's original        (this build's    (Korean      (Seoul
 *             numbers → Hangul)    Korean front end)          inventory)       durations)   intonation)
 *
 * Every Korean sound is one the engine plans itself, except two things this build of the engine
 * cannot be told directly; both are realised from sounds it has, and both are marked:
 * - Four sounds it lacks: ㅈ ㅊ ㅉ [tɕ] → [tʃ], ㅈ voiced [dʑ] → [dʒ], ㅅ ㅆ before i/j [ɕ] → [ʃ].
 * - Aspiration cannot be set per sound (the engine aspirates by English's rule), so the three
 *   stop series are built from sounds (measured voice onset times, scripts/verify-korean-engine.mjs):
 *     lax ㄱ ㄷ ㅂ ㅈ   the engine's own stop              ≈ 70 ms  (Seoul: about 50–90)
 *     aspirated ㅋ ㅌ ㅍ ㅊ   stop + 65 ms of [h]          ≈ 90–100 ms (about 90–120)
 *     tense ㄲ ㄸ ㅃ ㅉ   longer closure + 6 ms of [ʔ]      ≈ 20–37 ms (about 10–25: a little long)
 *
 * Intonation follows the Seoul Korean model of Jun (1993, 2000): each word (어절) is an accentual
 * phrase with the tones T H … L H, where the first tone T is High when the phrase starts with an
 * aspirated or tense consonant, ㅅ ㅆ or ㅎ, and Low otherwise; the sentence ends in a boundary
 * tone (falling L% for a statement, rising H% for a question). Peaks step down over a sentence.
 */
import type { Curve, Sound, WordSpan } from "chimera-kit";
import { baseDuration, isEnginePhone, MISSING } from "../inventory";
import type { Issue, Prepared, SoundNote, WordView } from "../types";
import { type AppliedRule, isHangul, isModernJamo, type KoSegment, type KoSyllable, type RuleId, startsKoreanWord, wordSyllables } from "./hangul";
import { readNumber } from "./numbers";

type Boundary = "none" | "comma" | "period" | "question" | "exclamation";

interface Word {
  text: string;
  syllables: KoSyllable[];
  rules: AppliedRule[];
  /** The boundary after this word. */
  end: Boundary;
}

const PUNCT: Record<string, Boundary> = {
  ",": "comma", "、": "comma", ";": "comma", ":": "comma", "，": "comma",
  ".": "period", "。": "period", "…": "period",
  "?": "question", "？": "question",
  "!": "exclamation", "！": "exclamation",
};

/** Text → words with the boundary after each; what isn't Korean is reported and skipped. */
function tokenize(text: string, issues: Issue[]): Word[] {
  const words: Word[] = [];
  const skipped = new Set<string>();
  const src = text.normalize("NFC");
  let i = 0;
  const chars = [...src];
  const push = (word: string, shown = word) => {
    const w = wordSyllables(word);
    if (w.syllables.length) words.push({ text: shown, syllables: w.syllables, rules: w.rules, end: "none" });
  };
  const hangulRun = () => {
    let w = "";
    while (i < chars.length && (isHangul(chars[i]) || isModernJamo(chars[i]))) w += chars[i++];
    return w;
  };
  while (i < chars.length) {
    const c = chars[i];
    if (startsKoreanWord(c)) {
      push(hangulRun());
      continue;
    }
    if (/\d/.test(c)) {
      let n = "";
      while (i < chars.length && /[\d.,]/.test(chars[i])) n += chars[i++];
      const trail = /[.,]+$/.exec(n)?.[0] ?? ""; // "3." ends a sentence
      if (trail) {
        n = n.slice(0, -trail.length);
        i -= trail.length;
      }
      const read = readNumber(n);
      if (!read) {
        skipped.add(n);
        continue;
      }
      // a number and the Hangul written onto it are one word: 2026년에 → 이천이십육년에
      const parts = read.split(" ");
      const tail = i < chars.length && startsKoreanWord(chars[i]) ? hangulRun() : "";
      parts.slice(0, -1).forEach((part) => push(part));
      push(parts[parts.length - 1] + tail, parts.length === 1 ? n + tail : parts[parts.length - 1] + tail);
      continue;
    }
    const b = PUNCT[c];
    if (b) {
      const last = words[words.length - 1];
      // the strongest of a run of marks wins ("?!" is a question, "..." a period)
      if (last && (last.end === "none" || last.end === "comma" || b === "question")) last.end = b;
      i++;
      continue;
    }
    if (/\p{L}/u.test(c)) {
      let w = "";
      while (i < chars.length && /\p{L}/u.test(chars[i]) && !startsKoreanWord(chars[i])) w += chars[i++];
      skipped.add(w);
      continue;
    }
    i++;
  }
  if (skipped.size) {
    issues.push({
      level: "warning",
      message: `Not read in Korean mode, skipped: ${[...skipped].slice(0, 12).join(" ")}${skipped.size > 12 ? " …" : ""} (Korean mode reads Hangul and numbers; use English mode for English).`,
    });
  }
  return words;
}

/** A planned engine sound with where it came from. */
interface Planned {
  sound: string;
  dur: number;
  note: SoundNote | null;
  /** Index into the syllable list of the whole text (-1 for silence). */
  syl: number;
  vowel?: boolean;
}

/** Korean sound (target IPA) → the engine's sound, and whether it is a stand-in. */
function engineSound(ipa: string): { sound: string; substitute: boolean } {
  if (isEnginePhone(ipa)) return { sound: ipa, substitute: false };
  const m = MISSING[ipa];
  if (m) return { sound: m.nearest, substitute: true };
  throw new Error(`no engine sound for [${ipa}]`);
}

const AFFRICATE_TARGETS = new Set(["tɕ", "dʑ"]);

/**
 * One Korean onset consonant → engine sounds. A tense or aspirated stop becomes two sounds: the
 * closure, then [ʔ] or [h] (see the header). `closureBonus` lengthens the closure (a coda stop of
 * the same place folded into it).
 */
function realiseOnset(seg: KoSegment, base: Omit<SoundNote, "grapheme" | "target" | "engine">, closureBonus: number): Planned[] {
  const { sound, substitute } = engineSound(seg.ipa);
  const note = (engine: string, extra: Partial<SoundNote> = {}): SoundNote => ({
    ...base,
    grapheme: seg.letter,
    target: seg.ipa,
    engine,
    ...(substitute && engine === sound ? { substitute: true } : {}),
    ...(seg.laryngeal ? { laryngeal: seg.laryngeal } : {}),
    ...extra,
  });
  const affricate = AFFRICATE_TARGETS.has(seg.ipa);
  const closure = (affricate ? 0.075 : seg.ipa === "g" || seg.ipa === "d" || seg.ipa === "b" ? 0.045 : 0.062) + closureBonus;
  switch (seg.laryngeal) {
    case "lax":
      return [{ sound, dur: closure, note: note(sound), syl: -1 }];
    case "aspirated":
      return [
        { sound, dur: closure, note: note(sound), syl: -1 },
        { sound: "h", dur: affricate ? 0.055 : 0.065, note: note("h", { role: "aspiration" }), syl: -1 },
      ];
    case "tense":
      return [
        { sound, dur: closure + 0.025, note: note(sound), syl: -1 },
        { sound: "ʔ", dur: 0.006, note: note("ʔ", { role: "tense-release" }), syl: -1 },
      ];
  }
  let dur = baseDuration(sound);
  if (seg.ipa === "s" || seg.ipa === "ɕ") dur = seg.tense ? 0.12 : 0.085; // ㅆ is held longer
  else if (seg.ipa === "ɾ") dur = 0.03;
  else if (seg.ipa === "ɦ") dur = 0.04;
  else if (seg.ipa === "j" || seg.ipa === "w" || seg.ipa === "ɰ") dur = 0.035;
  else if (seg.ipa === "n" || seg.ipa === "m") dur = 0.055;
  return [{ sound, dur: dur + closureBonus, note: note(sound), syl: -1 }];
}

const STOP_CODA = new Set(["k", "t", "p"]);
const PAUSE: Record<Boundary, number> = { none: 0, comma: 0.24, period: 0.42, question: 0.42, exclamation: 0.42 };
/** Vowel lengthening at the end of a word (accentual phrase) and of a phrase. */
const AP_FINAL = 1.2;
const PHRASE_FINAL = 1.75;

/** A laryngeal onset raises the first tone of its accentual phrase (Jun 1993). */
function highStart(word: Word): boolean {
  const first = word.syllables[0]?.onset[0];
  if (!first) return false;
  return first.laryngeal === "aspirated" || first.laryngeal === "tense" || first.letter === "ㅅ" || first.letter === "ㅆ" || first.letter === "ㅎ";
}

/** IPA of a syllable list, joined. */
const ipaOf = (syls: KoSyllable[], engine: boolean) =>
  syls
    .map((s) =>
      [...s.onset, s.nucleus, ...s.coda]
        .map((seg) => {
          const e = engine ? engineSound(seg.ipa).sound : seg.ipa;
          return e + (seg.laryngeal === "aspirated" ? "ʰ" : seg.laryngeal === "tense" ? "͈" : "");
        })
        .join(""),
    )
    .join(".");

export function prepareKorean(text: string): Prepared {
  const issues: Issue[] = [];
  const words = tokenize(text, issues);
  if (words.length === 0) {
    issues.unshift({ level: "error", message: "Nothing to pronounce: type Hangul (or numbers) in Korean mode." });
    return { lang: "ko", draft: { duration: 0, sounds: [], words: [], pitch: [] }, notes: [], words: [], issues };
  }

  // ---- sounds and their lengths
  const planned: Planned[] = [{ sound: "_", dur: 0.12, note: null, syl: -1 }];
  const sylWord: number[] = []; // syllable index → word index
  const sylVowel: number[] = []; // syllable index → planned index of its vowel
  let sylIndex = 0;
  words.forEach((word, w) => {
    const phraseEnd = word.end !== "none" || w === words.length - 1;
    word.syllables.forEach((syl, s) => {
      const rules = word.rules.filter((r) => r.block === s).map((r) => r.id);
      const base = { rules: rules as RuleId[], syllable: { written: syl.text, sounded: syl.sounded } };
      // a coda stop before a stop of the same place (학교 [hak.k͈jo]): one longer closure, as
      // Korean codas are unreleased; the engine would otherwise release the first one audibly
      const prev = planned[planned.length - 1];
      let bonus = 0;
      const first = syl.onset[0];
      if (s > 0 && first && prev.note && STOP_CODA.has(prev.sound) && prev.note.target === first.ipa.replace(/[ʰ]/, "")) {
        bonus = prev.dur;
        planned.pop();
      }
      for (const [k, seg] of syl.onset.entries()) for (const p of realiseOnset(seg, base, k === 0 ? bonus : 0)) planned.push({ ...p, syl: sylIndex });
      const lastInWord = s === word.syllables.length - 1;
      const v = engineSound(syl.nucleus.ipa);
      sylVowel[sylIndex] = planned.length;
      planned.push({
        sound: v.sound,
        dur: baseDuration(v.sound) * (lastInWord ? (phraseEnd ? PHRASE_FINAL : AP_FINAL) : 1),
        note: { ...base, grapheme: syl.nucleus.letter, target: syl.nucleus.ipa, engine: v.sound },
        syl: sylIndex,
        vowel: true,
      });
      for (const seg of syl.coda) {
        const c = engineSound(seg.ipa);
        const dur = STOP_CODA.has(c.sound) ? 0.05 : 0.065 * (lastInWord && phraseEnd ? 1.4 : 1);
        planned.push({ sound: c.sound, dur, note: { ...base, grapheme: seg.letter, target: seg.ipa, engine: c.sound }, syl: sylIndex });
      }
      sylWord[sylIndex] = w;
      sylIndex++;
    });
    if (PAUSE[word.end] && w < words.length - 1) planned.push({ sound: "_", dur: PAUSE[word.end], note: null, syl: -1 });
  });
  planned.push({ sound: "_", dur: 0.3, note: null, syl: -1 });

  // ---- times
  const sounds: Sound[] = [];
  let t = 0;
  for (const p of planned) {
    sounds.push(p.sound === "_" ? { sound: "_", t0: t, t1: t + p.dur } : { sound: p.sound, t0: t, t1: t + p.dur, ...(p.vowel ? { stress: 1 as const } : {}) });
    t += p.dur;
  }
  const duration = t;
  const spans: WordSpan[] = words.map((word, w) => {
    const idx = planned.map((p, i) => (p.syl >= 0 && sylWord[p.syl] === w ? i : -1)).filter((i) => i >= 0);
    return { text: word.text, t0: sounds[idx[0]].t0, t1: sounds[idx[idx.length - 1]].t1 };
  });

  // ---- pitch: Seoul accentual phrases (T H … L Ha), declination, boundary tones
  const pitch: Curve = [];
  const at = (time: number, ratio: number) => {
    const last = pitch[pitch.length - 1];
    if (last && time <= last[0] + 1e-4) last[1] = ratio; // same instant: the later target wins
    else pitch.push([time, ratio]);
  };
  // the engine's folds follow a pitch change 30–55 ms late and smoothed (measured): a boundary
  // tone's target is set this much before the vowel's end and held, so the voice reaches it
  const LEAD = 0.06;
  let apInSentence = 0;
  let firstSyl = 0;
  words.forEach((word, w) => {
    const n = word.syllables.length;
    const v = (k: number) => sounds[sylVowel[firstSyl + k]];
    const mid = (k: number) => (v(k).t0 + v(k).t1) / 2;
    const d = Math.max(0.8, 1 - 0.05 * apInSentence); // peaks step down along the sentence
    const T = highStart(word) ? 1.12 : 0.9;
    const H = 1.14 * d, L = 0.9 * d, Ha = 1.1 * d;
    const last = n - 1;
    const end = word.end === "none" && w < words.length - 1 ? "ap" : word.end === "comma" ? "comma" : word.end === "question" ? "question" : "statement";
    // the phrase's tones on its syllables' vowels
    at(v(0).t0, T * (T > 1 ? d : 1));
    if (n >= 3) at(mid(1), H);
    if (n >= 4) at(mid(n - 2), L);
    if (end === "ap" || end === "comma") {
      at(n === 1 ? v(0).t1 : mid(last), Ha);
      if (end === "comma") at(v(last).t1, Ha * 1.04); // continuation: a slight rise before the pause
    } else if (end === "question") {
      at(v(last).t0, L); // H%: a rise through the last syllable
      at(Math.max(v(last).t0 + 0.04, v(last).t1 - LEAD), 1.38);
      at(v(last).t1, 1.38);
    } else {
      if (n >= 2) at(v(last).t0, Math.min(Ha, n >= 4 ? L : Ha));
      at(Math.max(v(last).t0 + 0.04, v(last).t1 - LEAD), 0.74); // L%: a fall to the bottom of the range
      at(v(last).t1, 0.74);
    }
    firstSyl += n;
    apInSentence = end === "statement" || end === "question" ? 0 : apInSentence + 1;
  });
  if (pitch.length) {
    pitch.unshift([0, pitch[0][1]]);
    pitch.push([duration, pitch[pitch.length - 1][1]]);
  }

  // ---- what the pronunciation view shows
  const views: WordView[] = words.map((word) => {
    const subs = new Set<string>();
    for (const s of word.syllables) for (const seg of [...s.onset, s.nucleus, ...s.coda]) if (engineSound(seg.ipa).substitute) subs.add(`${seg.ipa}→${engineSound(seg.ipa).sound}`);
    return {
      written: word.text,
      sounded: word.syllables.map((s) => s.sounded).join(""),
      ipa: ipaOf(word.syllables, false),
      engineIpa: ipaOf(word.syllables, true),
      rules: word.rules.map((r) => ({ id: r.id, detail: r.detail })),
      substitutes: [...subs],
    };
  });
  const allSubs = new Set(views.flatMap((v) => v.substitutes));
  if (allSubs.size) {
    issues.push({
      level: "warning",
      message: `Not in this engine build, replaced by the nearest sound it has: ${[...allSubs].join(", ")} (marked ⚠).`,
    });
  }

  return {
    lang: "ko",
    draft: { duration, sounds, words: spans, pitch },
    notes: planned.map((p) => p.note),
    words: views,
    issues,
  };
}

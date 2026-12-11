/**
 * Typed IPA → a timed score for the engine.
 *
 * Every sound must be one this engine build has (`ENGINE_PHONES`). Nothing is replaced: a sound
 * it lacks is reported with the nearest one it has, and the text is not rendered until it is fixed.
 *
 * Accepted marks:
 *   ˈ ˌ   stress (primary, secondary): a pitch peak on the next vowel
 *   ː      long: the sound before is held 1.7×
 *   ʰ      aspirated: the stop before is followed by 55 ms of [h] (the engine sets aspiration itself)
 *   ˭ ʼ    unaspirated / ejective-like: a brief [ʔ] after the stop (as Korean's tense stops)
 *   . ‿    syllable boundary / linking: ignored
 *   space  word boundary;   , ; |  short pause;   . ? ! ‖ at a word's end: phrase end (fall, rise)
 * Brackets / [ ] are ignored. ɡ (script g) reads as g, ʧ ʤ ʦ ʣ as tʃ dʒ ts dz, tie bars are dropped.
 * The longest sound wins: ts dz tʃ dʒ pf are affricates and aɪ aʊ ɔɪ eɪ oʊ diphthongs (one sound
 * each); to say them as two sounds, put a syllable dot between (kæt.s, a.ɪ).
 */
import type { Curve, Sound, WordSpan } from "chimera-kit";
import { baseDuration, ENGINE_PHONES, isAffricate, isEnginePhone, isStop, isVowelPhone, MISSING } from "./inventory";
import type { SungSound, SungUnit } from "./song";
import type { Issue, Prepared, SoundNote, WordView } from "./types";

const KNOWN = [...ENGINE_PHONES, ...Object.keys(MISSING)].sort((a, b) => [...b].length - [...a].length);

function normalize(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[/[\]]/g, " ")
    .replace(/[͜͡]/g, "") // tie bars
    .replace(/ɡ/g, "g")
    .replace(/ʧ/g, "tʃ")
    .replace(/ʤ/g, "dʒ")
    .replace(/ʦ/g, "ts")
    .replace(/ʣ/g, "dz")
    .replace(/:/g, "ː")
    .replace(/'/g, "ˈ")
    .replace(/([,;|?!‖])(?=\S)/g, "$1 "); // "a,b" is two words with a pause, not an unknown ","
}

type End = "none" | "pause" | "statement" | "question";

interface Phone {
  ipa: string;
  typed: string;
  stress: 0 | 1 | 2;
  long: boolean;
  aspirated: boolean;
  unaspirated: boolean;
}

interface Word {
  text: string;
  phones: Phone[];
  end: End;
  /** Phone indices a syllable dot was typed before ("kæt.s"). */
  breakBefore: Set<number>;
}

function parse(text: string, issues: Issue[]): Word[] {
  const words: Word[] = [];
  const unknown = new Set<string>();
  const stray = new Set<string>();
  const missing = new Set<string>();
  for (const raw of normalize(text).split(/\s+/).filter(Boolean)) {
    // phrase marks at the end of a word
    let token = raw;
    let end: End = "none";
    const tail = /[.?!‖,;|]+$/.exec(token)?.[0] ?? "";
    if (tail) {
      token = token.slice(0, -tail.length);
      end = tail.includes("?") ? "question" : /[.!‖]/.test(tail) ? "statement" : "pause";
    }
    const chars = [...token];
    const phones: Phone[] = [];
    const breakBefore = new Set<number>();
    let stress: 0 | 1 | 2 = 0;
    let i = 0;
    while (i < chars.length) {
      const c = chars[i];
      // a stress mark starts a syllable (ɪnˈstɹʌkt → ɪn.stɹʌkt), as a dot does
      if (c === "ˈ") { stress = 1; if (phones.length) breakBefore.add(phones.length); i++; continue; }
      if (c === "ˌ") { stress = 2; if (phones.length) breakBefore.add(phones.length); i++; continue; }
      if (c === "." || c === "‿") { if (c === "." && phones.length) breakBefore.add(phones.length); i++; continue; }
      const last = phones[phones.length - 1];
      if (c === "ː" || c === "ʰ" || c === "˭" || c === "ʼ") {
        if (!last) stray.add(c); // a mark with no sound before it in the word
        else if (c === "ː") last.long = true;
        else if (c === "ʰ") last.aspirated = true;
        else last.unaspirated = true;
        i++;
        continue;
      }
      const rest = chars.slice(i).join("");
      const match = KNOWN.find((k) => rest.startsWith(k));
      if (!match) {
        unknown.add(c);
        i++;
        continue;
      }
      if (!isEnginePhone(match)) missing.add(match);
      phones.push({ ipa: match, typed: match, stress: isVowelPhone(match) ? stress : 0, long: false, aspirated: false, unaspirated: false });
      if (isVowelPhone(match)) stress = 0;
      i += [...match].length;
    }
    if (phones.length) words.push({ text: raw.replace(/[.?!‖,;|]+$/, ""), phones, end, breakBefore });
    else if (end !== "none" && words.length) words[words.length - 1].end = end;
  }
  for (const m of missing) {
    const s = MISSING[m];
    issues.push({ level: "error", message: `[${m}] is not in this engine build. Nearest it has: [${s.nearest}] (${s.why}). Type [${s.nearest}] to use it.` });
  }
  if (stray.size) issues.push({ level: "warning", message: `Ignored: ${[...stray].join(" ")} at the start of a word (it marks the sound before it).` });
  if (unknown.size) issues.push({ level: "error", message: `Not an IPA sound this engine knows: ${[...unknown].map((u) => `"${u}"`).join(" ")}` });
  for (const w of words) {
    for (const p of w.phones) {
      if (p.aspirated && !(isStop(p.ipa) || isAffricate(p.ipa))) issues.push({ level: "warning", message: `ʰ after [${p.ipa}] is ignored: only stops and affricates aspirate.` });
      if (p.unaspirated && !(isStop(p.ipa) || isAffricate(p.ipa))) issues.push({ level: "warning", message: `˭/ʼ after [${p.ipa}] is ignored: only stops and affricates take it.` });
    }
  }
  return words;
}

/** One typed sound → engine sounds: a marked stop gets its [h] or [ʔ] (as in Korean). */
function realise(p: Phone, phraseFinalVowel: boolean): { sound: string; dur: number; note: SoundNote }[] {
  const note: SoundNote = { grapheme: p.typed, target: p.ipa, engine: p.ipa };
  let dur = baseDuration(p.ipa) * (p.long ? 1.7 : 1);
  if (phraseFinalVowel) dur *= 1.6;
  if (p.unaspirated && (isStop(p.ipa) || isAffricate(p.ipa))) {
    return [
      { sound: p.ipa, dur: dur + 0.025, note },
      { sound: "ʔ", dur: 0.006, note: { ...note, engine: "ʔ", role: "tense-release" } },
    ];
  }
  if (p.aspirated && (isStop(p.ipa) || isAffricate(p.ipa))) {
    return [
      { sound: p.ipa, dur, note },
      { sound: "h", dur: 0.055, note: { ...note, engine: "h", role: "aspiration" } },
    ];
  }
  return [{ sound: p.ipa, dur, note }];
}

/**
 * IPA lyrics → one sung unit per vowel. Consonants between two vowels: the last goes with the
 * next vowel, the rest close the one before, unless a syllable dot says where to split
 * ("kæt.s", "ɑɹ.ju"). A word without a vowel joins the syllable before it (or the next one).
 */
export function ipaSyllables(text: string): { units: SungUnit[]; wordTexts: string[]; views: WordView[]; issues: Issue[] } {
  const issues: Issue[] = [];
  const words = parse(text, issues);
  if (issues.some((i) => i.level === "error")) return { units: [], wordTexts: [], views: [], issues };
  const units: SungUnit[] = [];
  let pending: SungSound[] = []; // consonants waiting for a vowel
  words.forEach((w, wi) => {
    const sounds = w.phones.map((p) => realise(p, false));
    const vowels = w.phones.map((p, k) => (isVowelPhone(p.ipa) ? k : -1)).filter((k) => k >= 0);
    if (!vowels.length) {
      const all = sounds.flat();
      if (units.length) units[units.length - 1].coda.push(...all);
      else pending.push(...all);
      return;
    }
    vowels.forEach((v, n) => {
      const prevV = n > 0 ? vowels[n - 1] : -1;
      // consonants between the previous vowel and this one: where does this syllable start?
      let start = prevV + 1;
      if (n > 0) {
        const dot = [...w.breakBefore].filter((b) => b > prevV && b <= v).sort((a, b) => a - b)[0];
        start = dot ?? Math.max(prevV + 1, v - 1);
        units[units.length - 1].coda.push(...sounds.slice(prevV + 1, start).flat());
      }
      const nextV = vowels[n + 1];
      units.push({
        onset: [...(n === 0 ? pending : []), ...sounds.slice(start, v).flat()],
        vowel: sounds[v][0],
        coda: nextV === undefined ? sounds.slice(v + 1).flat() : [],
        word: wi,
      });
      if (n === 0) pending = [];
    });
  });
  if (pending.length && units.length) units[units.length - 1].coda.push(...pending);
  const views: WordView[] = words.map((w) => {
    const ipa = w.phones.map((p) => p.ipa + (p.aspirated ? "ʰ" : "") + (p.unaspirated ? "˭" : "")).join("");
    return { written: w.text, ipa, engineIpa: ipa, rules: [], substitutes: [] };
  });
  return { units, wordTexts: words.map((w) => w.text), views, issues };
}

export function prepareIpa(text: string): Prepared {
  const issues: Issue[] = [];
  const words = parse(text, issues);
  if (words.length === 0 && !issues.some((i) => i.level === "error")) {
    issues.unshift({ level: "error", message: "Nothing to pronounce: type IPA, e.g. /həˈloʊ/ or an.njʌŋ.ha.se.jo" });
  }
  if (issues.some((i) => i.level === "error")) {
    return { lang: "ipa", draft: { duration: 0, sounds: [], words: [], pitch: [] }, notes: [], words: [], issues };
  }

  interface P { sound: string; dur: number; note: SoundNote | null; word: number; stress?: 0 | 1 | 2 }
  const planned: P[] = [{ sound: "_", dur: 0.12, note: null, word: -1 }];
  words.forEach((w, wi) => {
    const lastVowel = w.phones.map((p) => isVowelPhone(p.ipa)).lastIndexOf(true);
    const phraseEnd = w.end !== "none" || wi === words.length - 1;
    w.phones.forEach((p, k) => {
      const final = isVowelPhone(p.ipa) && k === lastVowel && phraseEnd;
      for (const r of realise(p, final)) planned.push({ ...r, word: wi, ...(r.sound === p.ipa ? { stress: p.stress } : {}) });
    });
    if ((w.end === "pause" || w.end === "statement" || w.end === "question") && wi < words.length - 1) {
      planned.push({ sound: "_", dur: w.end === "pause" ? 0.22 : 0.4, note: null, word: -1 });
    }
  });
  planned.push({ sound: "_", dur: 0.3, note: null, word: -1 });

  const sounds: Sound[] = [];
  let t = 0;
  for (const p of planned) {
    sounds.push(p.sound === "_" ? { sound: "_", t0: t, t1: t + p.dur } : { sound: p.sound, t0: t, t1: t + p.dur, ...(isVowelPhone(p.sound) ? { stress: p.stress ?? 0 } : {}) });
    t += p.dur;
  }
  const spans: WordSpan[] = words.map((w, wi) => {
    const idx = planned.map((p, i) => (p.word === wi ? i : -1)).filter((i) => i >= 0);
    return { text: w.text, t0: sounds[idx[0]].t0, t1: sounds[idx[idx.length - 1]].t1 };
  });

  // pitch: a gentle fall over each phrase, a peak on stressed vowels, and the phrase's end tone
  const pitch: Curve = [[0, 1.04]];
  let phraseStart = 0.12;
  words.forEach((w, wi) => {
    const idx = planned.map((p, i) => (p.word === wi ? i : -1)).filter((i) => i >= 0);
    const phraseEndTime = sounds[idx[idx.length - 1]].t1;
    const level = (time: number) => 1.04 - 0.12 * Math.min(1, (time - phraseStart) / Math.max(0.6, phraseEndTime - phraseStart + 0.6));
    for (const i of idx) {
      const s = sounds[i];
      if (!isVowelPhone(s.sound)) continue;
      const stress = planned[i].stress ?? 0;
      const mid = (s.t0 + s.t1) / 2;
      pitch.push([mid, level(mid) * (stress === 1 ? 1.18 : stress === 2 ? 1.08 : 1)]);
    }
    const lastV = [...idx].reverse().find((i) => isVowelPhone(sounds[i].sound));
    if (lastV !== undefined && (w.end === "statement" || w.end === "question" || wi === words.length - 1)) {
      const s = sounds[lastV];
      pitch.push([s.t1, w.end === "question" ? 1.35 : 0.76]);
      phraseStart = s.t1;
    }
  });
  pitch.sort((a, b) => a[0] - b[0]);
  pitch.push([t, pitch[pitch.length - 1][1]]);
  const curve: Curve = [];
  for (const p of pitch) if (!curve.length || p[0] > curve[curve.length - 1][0] + 1e-4) curve.push(p);

  const views: WordView[] = words.map((w) => {
    const ipa = w.phones.map((p) => (p.stress === 1 ? "ˈ" : p.stress === 2 ? "ˌ" : "") + p.ipa + (p.long ? "ː" : "") + (p.aspirated ? "ʰ" : "") + (p.unaspirated ? "˭" : "")).join("");
    return { written: w.text, ipa, engineIpa: ipa, rules: [], substitutes: [] };
  });
  return { lang: "ipa", draft: { duration: t, sounds, words: spans, pitch: curve }, notes: planned.map((p) => p.note), words: views, issues };
}

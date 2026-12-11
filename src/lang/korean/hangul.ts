/**
 * Hangul → Korean sounds, by standard Seoul pronunciation rules.
 *
 * A TypeScript port of CHIMERA's Korean front end, `crates/chimera/src/phonetics/korean.rs`
 * (jamesondh/chimera-vocal-synth @ f462be2, MIT License, Copyright (c) 2026 Jameson Hodge; see
 * THIRD_PARTY_NOTICES.md). The rules, their order and the letter→sound tables are the original's;
 * `scripts/verify-korean.mjs` checks this port against the original's own test cases.
 *
 * Changes from the original, none of which alter the result:
 * - each rule that fires is logged (`rules`), so the UI can show a student *why* 국물 is 궁물;
 * - an onset keeps its letter (ㅈ, ㅊ, ㅉ…) and its laryngeal class (lax / aspirated / tense)
 *   instead of the original's `aspirated` + `vot` fields: chimera-kit's engine has no such fields,
 *   so the class is realised later, from phones the engine has (`koreanFrontEnd.ts`).
 */

const BASE = 0xac00;
export const isHangul = (c: string) => c >= "가" && c <= "힣";

const inRange = (n: number, lo: number, hi: number) => n >= lo && n <= hi;
const isL = (n: number) => inRange(n, 0x1100, 0x1112);
const isV = (n: number) => inRange(n, 0x1161, 0x1175);
const isT = (n: number) => inRange(n, 0x11a8, 0x11c2);
export const isModernJamo = (c: string) => {
  const n = c.codePointAt(0)!;
  return isL(n) || isV(n) || isT(n);
};
export const startsKoreanWord = (c: string) => isHangul(c) || isL(c.codePointAt(0)!);

/** Modern conjoining jamo joined into blocks (Unicode's Hangul composition, as NFC does). */
export function compose(word: string): string {
  let out = "";
  let last: string | null = null;
  for (const c of word) {
    const n = c.codePointAt(0)!;
    const l = last?.codePointAt(0);
    let joined: number | null = null;
    if (l !== undefined && isL(l) && isV(n)) joined = BASE + ((l - 0x1100) * 21 + n - 0x1161) * 28;
    else if (l !== undefined && last && isHangul(last) && (l - BASE) % 28 === 0 && isT(n)) joined = l + n - 0x11a7;
    if (joined !== null) last = String.fromCodePoint(joined);
    else {
      if (last) out += last;
      last = c;
    }
  }
  if (last) out += last;
  return out;
}

const INITIALS = ["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];

/** Medial vowels in Unicode order as [glide, vowel]. */
const MEDIALS: [string, string][] = [
  ["", "a"], ["", "ɛ"], ["j", "a"], ["j", "ɛ"], ["", "ʌ"], ["", "e"], ["j", "ʌ"], ["j", "e"], // ㅏㅐㅑㅒㅓㅔㅕㅖ
  ["", "o"], ["w", "a"], ["w", "ɛ"], ["w", "e"], ["j", "o"], // ㅗㅘㅙㅚㅛ
  ["", "u"], ["w", "ʌ"], ["w", "e"], ["w", "i"], ["j", "u"], // ㅜㅝㅞㅟㅠ
  ["", "ɯ"], ["ɰ", "i"], ["", "i"], // ㅡㅢㅣ
];
const MEDIAL_LETTERS = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";

/** Final consonants in Unicode order, as one or two letters ("" is no coda). */
const FINALS = [
  "", "ㄱ", "ㄲ", "ㄱㅅ", "ㄴ", "ㄴㅈ", "ㄴㅎ", "ㄷ", "ㄹ", "ㄹㄱ", "ㄹㅁ", "ㄹㅂ", "ㄹㅅ", "ㄹㅌ", "ㄹㅍ", "ㄹㅎ",
  "ㅁ", "ㅂ", "ㅂㅅ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
];

/** The pronunciation rules, named as a Korean textbook names them (표준 발음법). */
export type RuleId =
  | "liaison" // 연음
  | "h-drop" // ㅎ 탈락
  | "palatalization" // 구개음화
  | "aspiration" // 거센소리되기 (ㅎ 축약)
  | "coda-neutralization" // 음절의 끝소리 규칙
  | "cluster" // 겹받침 단순화
  | "nasalization" // 비음화
  | "lateralization" // 유음화
  | "r-nasalization" // ㄹ의 비음화
  | "tensing" // 된소리되기
  | "lax-voicing"; // 유성음화 (평음, 유성음 사이)

export const RULE_NAMES: Record<RuleId, { ko: string; en: string }> = {
  liaison: { ko: "연음", en: "a coda moves onto a following silent ㅇ" },
  "h-drop": { ko: "ㅎ 탈락", en: "ㅎ drops before a vowel" },
  palatalization: { ko: "구개음화", en: "ㄷ ㅌ before 이 become ㅈ ㅊ" },
  aspiration: { ko: "거센소리되기", en: "ㅎ merges with a stop into an aspirated one" },
  "coda-neutralization": { ko: "음절의 끝소리 규칙", en: "a coda is one of 7 sounds: ㄱ ㄴ ㄷ ㄹ ㅁ ㅂ ㅇ" },
  cluster: { ko: "겹받침 단순화", en: "of a two-letter coda, one letter sounds" },
  nasalization: { ko: "비음화", en: "an obstruent coda becomes nasal before ㄴ ㅁ" },
  lateralization: { ko: "유음화", en: "ㄴ and ㄹ together are [ll]" },
  "r-nasalization": { ko: "ㄹ의 비음화", en: "ㄹ after a coda other than ㄴ ㄹ reads ㄴ" },
  tensing: { ko: "된소리되기", en: "after an obstruent coda, a lax consonant becomes tense" },
  "lax-voicing": { ko: "유성음화", en: "a lax stop between voiced sounds is voiced" },
};

export interface AppliedRule {
  id: RuleId;
  /** Index of the block the rule changed (in the word). */
  block: number;
  /** e.g. "ㄱ+ㅁ → ㅇ+ㅁ" */
  detail: string;
}

interface Block {
  text: string;
  /** null: silent ㅇ */
  onset: string | null;
  glide: string;
  vowel: string;
  vowelLetter: string;
  coda: string[];
}

function decompose(c: string): Block {
  const i = c.codePointAt(0)! - BASE;
  const cho = Math.floor(i / 588), jung = Math.floor((i % 588) / 28), jong = i % 28;
  const onset = INITIALS[cho] === "ㅇ" ? null : INITIALS[cho];
  const [glide, vowel] = MEDIALS[jung];
  return { text: c, onset, glide, vowel, vowelLetter: MEDIAL_LETTERS[jung], coda: [...FINALS[jong]] };
}

/** A coda's sound once it can't move on: one of ㄱ ㄴ ㄷ ㄹ ㅁ ㅂ ㅇ. */
function neutral(c: string): string {
  if ("ㄱㄲㅋ".includes(c)) return "ㄱ";
  if ("ㄷㅅㅆㅈㅊㅌㅎ".includes(c)) return "ㄷ";
  if ("ㅂㅍ".includes(c)) return "ㅂ";
  return c;
}

/** Which letter of a two-letter coda sounds when nothing follows to take the other. */
function simplify(coda: string[]): string | null {
  if (coda.length === 0) return null;
  if (coda.length === 1) return coda[0];
  if (coda[0] === "ㄹ" && "ㄱㅁㅍ".includes(coda[1])) return coda[1];
  return coda[0];
}

const ASPIRATED: Record<string, string> = { ㄱ: "ㅋ", ㄷ: "ㅌ", ㅂ: "ㅍ", ㅈ: "ㅊ" };
const TENSE: Record<string, string> = { ㄱ: "ㄲ", ㄷ: "ㄸ", ㅂ: "ㅃ", ㅅ: "ㅆ", ㅈ: "ㅉ" };

/** Apply the sound rules at the boundary between block `a` (index i) and the next block `b`. */
function join(a: Block, b: Block, i: number, log: AppliedRule[]): void {
  const note = (id: RuleId, block: number, detail: string) => log.push({ id, block, detail });
  // a coda before a silent ㅇ moves over (ㅎ drops, ㅇ stays); after a dropped ㅎ the consonant
  // before it moves (싫어 → 시러); ㄷ ㅌ moving onto 이 palatalise (굳이 → 구지, 같이 → 가치)
  if (b.onset === null) {
    if (a.coda[a.coda.length - 1] === "ㅎ") {
      a.coda.pop();
      note("h-drop", i, "ㅎ + ㅇ → ∅");
    }
    const last = a.coda[a.coda.length - 1];
    if (last !== undefined && last !== "ㅇ") {
      const c = a.coda.pop()!;
      const beforeI = b.vowel === "i" && b.glide === "";
      const moved = c === "ㄷ" && beforeI ? "ㅈ" : c === "ㅌ" && beforeI ? "ㅊ" : c;
      b.onset = moved;
      note("liaison", i + 1, `${c} → ${b.text}`);
      if (moved !== c) note("palatalization", i + 1, `${c} + 이 → ${moved}`);
    }
    return;
  }
  // ㅎ meets a stop or affricate: one aspirated consonant (좋다 → 조타, 축하 → 추카)
  if (a.coda[a.coda.length - 1] === "ㅎ") {
    a.coda.pop();
    const o = b.onset;
    if (o === "ㅅ") {
      b.onset = "ㅆ";
      note("tensing", i + 1, "ㅎ + ㅅ → ㅆ");
    } else if (o === "ㄴ" && a.coda.length === 1 && a.coda[0] === "ㄹ") {
      b.onset = "ㄹ"; // ㅀ reads [ll] before ㄴ (싫니 → 실리)
      note("lateralization", i + 1, "ㅀ + ㄴ → ㄹ + ㄹ");
    } else if (o === "ㄴ") {
      a.coda = ["ㄴ"]; // ㄶ and ㅎ read [nn] before ㄴ (않는 → 안는, 놓는 → 논는)
      note("nasalization", i, "ㅎ + ㄴ → ㄴ + ㄴ");
    } else if (ASPIRATED[o]) {
      b.onset = ASPIRATED[o];
      note("aspiration", i + 1, `ㅎ + ${o} → ${ASPIRATED[o]}`);
    }
    if (a.coda.length === 0) return;
  }
  // Standard Pronunciation 10: 밟- keeps ㅂ before consonants; before ㅎ, ㄹ stays and ㅂ aspirates
  if (a.text === "밟" && a.coda.join("") === "ㄹㅂ") {
    if (b.onset === "ㅎ") {
      a.coda = ["ㄹ"];
      b.onset = "ㅍ";
      note("aspiration", i + 1, "ㅂ + ㅎ → ㅍ");
      return;
    }
    a.coda = ["ㅂ"];
    note("cluster", i, "ㄼ → ㅂ (밟-)");
  }
  const s = simplify(a.coda);
  if (s === null) return;
  const c = neutral(s);
  if (a.coda.length === 2) note("cluster", i, `${a.coda.join("")} → ${s}`);
  if (c !== s) note("coda-neutralization", i, `${s} → ${c}`);
  a.coda = [c];
  let o = b.onset;
  if (o === "ㅎ" && "ㄱㄷㅂ".includes(c)) {
    a.coda = [];
    b.onset = ASPIRATED[c];
    note("aspiration", i + 1, `${c} + ㅎ → ${ASPIRATED[c]}`);
    return;
  }
  // ㄹ after any coda but ㄴ/ㄹ reads ㄴ (국립 → 궁닙); ㄴ and ㄹ together read [ll] (신라 → 실라)
  if ((c === "ㄹ" && o === "ㄴ") || (c === "ㄴ" && o === "ㄹ")) {
    a.coda = ["ㄹ"];
    o = "ㄹ";
    note("lateralization", i, `${c} + ${b.onset} → ㄹ + ㄹ`);
  } else if (o === "ㄹ" && c !== "ㄹ") {
    o = "ㄴ";
    note("r-nasalization", i + 1, `${c} + ㄹ → ${c} + ㄴ`);
  }
  b.onset = o;
  // obstruent codas nasalise before nasals, and tense the obstruent after them
  if ("ㄱㄷㅂ".includes(c)) {
    if (o === "ㄴ" || o === "ㅁ") {
      const nasal = c === "ㄱ" ? "ㅇ" : c === "ㄷ" ? "ㄴ" : "ㅁ";
      a.coda = [nasal];
      note("nasalization", i, `${c} + ${o} → ${nasal} + ${o}`);
    } else if (TENSE[o]) {
      b.onset = TENSE[o];
      note("tensing", i + 1, `${c} + ${o} → ${c} + ${TENSE[o]}`);
    }
  }
}

/** A consonant's laryngeal class: Korean's three-way contrast. */
export type Laryngeal = "lax" | "aspirated" | "tense";

export interface KoSegment {
  /** The sound the pronunciation calls for, in IPA (before mapping onto the engine's inventory). */
  ipa: string;
  /** The Hangul letter it comes from ("" for a glide). */
  letter: string;
  /** For stops and affricates: lax, aspirated or tense (decides how the engine realises it). */
  laryngeal?: Laryngeal;
  /** ㅆ: a tense fricative (held longer). */
  tense?: boolean;
}

export interface KoSyllable {
  /** The block as written. */
  text: string;
  /** The block as pronounced, e.g. 궁 for the 국 of 국물. */
  sounded: string;
  onset: KoSegment[];
  nucleus: KoSegment;
  coda: KoSegment[];
  wordEnd: boolean;
}

/**
 * An initial → its IPA and laryngeal class. Word-initially all three stops are voiceless, told
 * apart by aspiration; between voiced sounds a lax stop is voiced.
 */
function onsetSegment(o: string, voicedBefore: boolean, front: boolean, afterL: boolean): KoSegment {
  // voiced between voiced sounds, but still the lax series (the engine sounds it as g d b dʒ)
  const lax = (voiced: string, voiceless: string): KoSegment => ({ ipa: voicedBefore ? voiced : voiceless, letter: o, laryngeal: "lax" });
  const asp = (ipa: string): KoSegment => ({ ipa, letter: o, laryngeal: "aspirated" });
  const tense = (ipa: string): KoSegment => ({ ipa, letter: o, laryngeal: "tense" });
  switch (o) {
    case "ㄱ": return lax("g", "k");
    case "ㅋ": return asp("k");
    case "ㄲ": return tense("k");
    case "ㄷ": return lax("d", "t");
    case "ㅌ": return asp("t");
    case "ㄸ": return tense("t");
    case "ㅂ": return lax("b", "p");
    case "ㅍ": return asp("p");
    case "ㅃ": return tense("p");
    case "ㅈ": return lax("dʑ", "tɕ");
    case "ㅊ": return asp("tɕ");
    case "ㅉ": return tense("tɕ");
    case "ㅅ": return { ipa: front ? "ɕ" : "s", letter: o };
    case "ㅆ": return { ipa: front ? "ɕ" : "s", letter: o, tense: true };
    case "ㅎ": return { ipa: voicedBefore ? "ɦ" : "h", letter: o };
    case "ㄴ": return { ipa: "n", letter: o };
    case "ㅁ": return { ipa: "m", letter: o };
    case "ㄹ": return { ipa: afterL ? "l" : "ɾ", letter: o };
    default: throw new Error(`not an initial: ${o}`);
  }
}

const CODA_IPA: Record<string, string> = { ㄱ: "k", ㄴ: "n", ㄷ: "t", ㄹ: "l", ㅁ: "m", ㅂ: "p", ㅇ: "ŋ" };

/** Rebuilds a block from letters, to show the pronounced form (궁물). */
function block(onset: string | null, vowelLetter: string, coda: string[]): string {
  const cho = INITIALS.indexOf(onset ?? "ㅇ");
  const jung = MEDIAL_LETTERS.indexOf(vowelLetter);
  const jong = Math.max(0, FINALS.indexOf(coda.join("")));
  return String.fromCodePoint(BASE + (cho * 21 + jung) * 28 + jong);
}

export interface KoWord {
  text: string;
  syllables: KoSyllable[];
  rules: AppliedRule[];
  /** Letters that make no block (a stray jamo, or one modern Korean dropped): not read. */
  dropped: string[];
}

/** One word of Hangul (a run of blocks) → its syllables, with the rules that applied. */
export function wordSyllables(word: string): KoWord {
  const composed = [...compose(word)];
  const dropped = composed.filter((c) => !isHangul(c));
  const blocks = composed.filter(isHangul).map(decompose);
  const rules: AppliedRule[] = [];
  for (let i = 1; i < blocks.length; i++) join(blocks[i - 1], blocks[i], i - 1, rules);
  const last = blocks[blocks.length - 1];
  if (last) {
    const s = simplify(last.coda);
    if (last.coda.length === 2 && s) rules.push({ id: "cluster", block: blocks.length - 1, detail: `${last.coda.join("")} → ${s}` });
    if (s && neutral(s) !== s) rules.push({ id: "coda-neutralization", block: blocks.length - 1, detail: `${s} → ${neutral(s)}` });
    last.coda = s ? [neutral(s)] : [];
  }
  const syllables: KoSyllable[] = blocks.map((b, i) => {
    const prevCoda = i > 0 ? blocks[i - 1].coda[blocks[i - 1].coda.length - 1] : undefined;
    const voicedBefore = i > 0 && (prevCoda === undefined || "ㄴㄹㅁㅇ".includes(prevCoda));
    const front = (b.vowel === "i" && b.glide !== "w") || b.glide === "j";
    const onset: KoSegment[] = [];
    if (b.onset) {
      const seg = onsetSegment(b.onset, voicedBefore, front, prevCoda === "ㄹ");
      if (voicedBefore && "ㄱㄷㅂㅈ".includes(b.onset)) rules.push({ id: "lax-voicing", block: i, detail: `${b.onset} → [${seg.ipa}]` });
      onset.push(seg);
    }
    // ㅢ after a consonant is plain [i] (희 → 히)
    if (b.glide && !(b.glide === "ɰ" && b.onset)) onset.push({ ipa: b.glide, letter: "" });
    return {
      text: b.text,
      sounded: block(b.onset, b.vowelLetter, b.coda),
      onset,
      nucleus: { ipa: b.vowel, letter: b.vowelLetter },
      coda: b.coda.map((c) => ({ ipa: CODA_IPA[c], letter: c })),
      wordEnd: i === blocks.length - 1,
    };
  });
  return { text: word, syllables, rules, dropped };
}

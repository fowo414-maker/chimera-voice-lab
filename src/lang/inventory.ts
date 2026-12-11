/**
 * The sounds this build of the engine (chimera-kit 0.1.0's chimera.wasm) accepts in a score.
 *
 * Measured, not assumed: every candidate was put in a score and rendered; the engine rejects an
 * unknown one with "names a sound … unknown to this body" (scripts/verify-korean-engine.mjs
 * re-checks the list). Rejected: ɕ ʑ tɕ dʑ tʂ dʐ ɥ t̪ l̪ — the original CHIMERA engine has them,
 * this older build does not.
 */
export const ENGINE_PHONES: readonly string[] = [
  // consonants
  "p", "b", "t", "d", "ʈ", "ɖ", "c", "ɟ", "k", "g", "q", "ɢ", "ʔ",
  "m", "ɱ", "n", "ɳ", "ɲ", "ŋ", "ɴ",
  "ɸ", "β", "f", "v", "θ", "ð", "s", "z", "ʃ", "ʒ", "ʂ", "ʐ", "ç", "ʝ", "x", "ɣ", "χ", "ʁ", "ħ", "ʕ", "h", "ɦ", "ɬ", "ɮ",
  "ts", "dz", "tʃ", "dʒ", "pf",
  "w", "ʋ", "ɹ", "ɻ", "j", "ɰ", "l", "ɫ", "ɭ", "ʎ", "ɾ", "ɽ", "r", "ʀ", "ʙ",
  // vowels and the diphthongs the engine plans as one sound
  "i", "ɪ", "e", "ɛ", "æ", "a", "ɑ", "ɒ", "ɔ", "o", "ʊ", "u", "ʌ", "ə", "ɐ", "ɝ", "ɚ", "y", "ø", "œ", "ɨ", "ɯ", "ɤ",
  "aɪ", "aʊ", "ɔɪ", "eɪ", "oʊ",
];
const SET = new Set(ENGINE_PHONES);
export const isEnginePhone = (ipa: string) => SET.has(ipa);

/**
 * Sounds the original engine has and this build lacks, with the nearest sound this build has.
 * Korean needs three of them (ㅈ ㅊ ㅉ are [tɕ], voiced ㅈ [dʑ], ㅅ ㅆ before i/j are [ɕ]); the Korean front end
 * uses the stand-in and marks every place it does. IPA input never substitutes: it reports them.
 */
export const MISSING: Readonly<Record<string, { nearest: string; why: string }>> = {
  ɕ: { nearest: "ʃ", why: "alveolo-palatal → postalveolar (tongue blade a little further back)" },
  ʑ: { nearest: "ʒ", why: "alveolo-palatal → postalveolar" },
  tɕ: { nearest: "tʃ", why: "alveolo-palatal → postalveolar affricate" },
  dʑ: { nearest: "dʒ", why: "alveolo-palatal → postalveolar affricate" },
  tʂ: { nearest: "tʃ", why: "retroflex → postalveolar affricate" },
  dʐ: { nearest: "dʒ", why: "retroflex → postalveolar affricate" },
  ɥ: { nearest: "j", why: "rounded palatal glide → palatal glide (no lip rounding)" },
  "t̪": { nearest: "t", why: "dental → alveolar" },
  "l̪": { nearest: "l", why: "dental → alveolar" },
};

const VOWELS = new Set(["i", "ɪ", "e", "ɛ", "æ", "a", "ɑ", "ɒ", "ɔ", "o", "ʊ", "u", "ʌ", "ə", "ɐ", "ɝ", "ɚ", "y", "ø", "œ", "ɨ", "ɯ", "ɤ", "aɪ", "aʊ", "ɔɪ", "eɪ", "oʊ"]);
export const isVowelPhone = (ipa: string) => VOWELS.has(ipa);
const STOPS = new Set(["p", "b", "t", "d", "ʈ", "ɖ", "c", "ɟ", "k", "g", "q", "ɢ"]);
const AFFRICATES = new Set(["ts", "dz", "tʃ", "dʒ", "pf"]);
const NASALS = new Set(["m", "ɱ", "n", "ɳ", "ɲ", "ŋ", "ɴ"]);
const GLIDES = new Set(["w", "j", "ɰ", "ʋ"]);
const TAPS = new Set(["ɾ", "ɽ"]);
export const isStop = (ipa: string) => STOPS.has(ipa);
export const isAffricate = (ipa: string) => AFFRICATES.has(ipa);
export const isGlide = (ipa: string) => GLIDES.has(ipa);

/**
 * A sound's default length (s) at rate 1, for planners that time sounds themselves. Typical
 * values of read speech; a planner lengthens or shortens them by position.
 */
export function baseDuration(ipa: string): number {
  if (ipa === "aɪ" || ipa === "aʊ" || ipa === "ɔɪ" || ipa === "eɪ" || ipa === "oʊ") return 0.16;
  if (VOWELS.has(ipa)) return 0.085;
  if (STOPS.has(ipa)) return 0.06;
  if (AFFRICATES.has(ipa)) return 0.075;
  if (NASALS.has(ipa)) return 0.06;
  if (GLIDES.has(ipa)) return 0.04;
  if (TAPS.has(ipa)) return 0.03;
  if (ipa === "ʔ") return 0.04;
  if (ipa === "h" || ipa === "ɦ") return 0.05;
  if (ipa === "l" || ipa === "ɫ" || ipa === "ɭ" || ipa === "ʎ" || ipa === "ɹ" || ipa === "ɻ") return 0.06;
  if (ipa === "r" || ipa === "ʀ" || ipa === "ʙ") return 0.08;
  return 0.08; // fricatives
}

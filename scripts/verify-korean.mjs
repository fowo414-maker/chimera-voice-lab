// Run: node --import ./scripts/ts-resolve.mjs scripts/verify-korean.mjs
// Checks the TypeScript port of CHIMERA's Korean front end (src/lang/korean/hangul.ts) against the
// original's own test cases (crates/chimera/tests/syllables.rs @ f462be2), in the original's notation:
// ʰ45 lax (brief aspiration), ʰ90 aspirated, ˭ tense (unaspirated).
import { wordSyllables } from "../src/lang/korean/hangul.ts";
import { prepare } from "../src/lang/index.ts";

// (a lax stop voiced between voiced sounds keeps its series but, as in the original, no aspiration)
const VOICED = new Set(["g", "d", "b", "dʑ"]);
const mark = (segs) => segs.map((s) => s.ipa + (s.laryngeal === "lax" && !VOICED.has(s.ipa) ? "ʰ45" : s.laryngeal === "aspirated" ? "ʰ90" : s.laryngeal === "tense" ? "˭" : "")).join("");
const sung = (text) => text.split(/\s+/).filter(Boolean).flatMap((w) => wordSyllables(w).syllables).map((s) => mark(s.onset) + s.nucleus.ipa + mark(s.coda)).join(".");

const CASES = [
  // korean_step_stem_keeps_p_before_consonants_and_l_before_h
  ["밟다", "pʰ45ap.t˭a"], ["밟고", "pʰ45ap.k˭o"], ["밟는", "pʰ45am.nɯn"], ["밟히다", "pʰ45al.pʰ90i.da"],
  // korean_stem_exceptions_preserve_liaison_and_unrelated_clusters
  ["읽다", "ik.t˭a"], ["읽어", "il.gʌ"], ["닭고기", "tʰ45ak.k˭o.gi"], ["밟아", "pʰ45al.ba"], ["넓어", "nʌl.bʌ"], ["여덟", "jʌ.dʌl"],
  // hangul_sings_one_syllable_per_block_with_korean_sound_rules
  ["빵야", "p˭aŋ.ja"], ["먹어", "mʌ.gʌ"], ["좋아", "tɕʰ45o.a"], ["좋다", "tɕʰ45o.tʰ90a"], ["국물", "kʰ45uŋ.mul"],
  ["신라", "ɕil.la"], ["없는", "ʌm.nɯn"], ["학교", "hak.k˭jo"], ["사랑해", "sa.ɾaŋ.ɦɛ"], ["닭", "tʰ45ak"], ["의사", "ɰi.sa"],
  ["싫어", "ɕi.ɾʌ"], ["많아", "ma.na"], ["괜찮아", "kʰ45wɛn.tɕʰ90a.na"], ["싫니", "ɕil.li"], ["않는", "an.nɯn"],
  ["같이", "kʰ45a.tɕʰ90i"], ["굳이", "kʰ45u.dʑi"],
  // korean_stops_stay_three_ways_apart_word_initially
  ["불 풀 뿔", "pʰ45ul.pʰ90ul.p˭ul"], ["달 탈 딸", "tʰ45al.tʰ90al.t˭al"], ["가 카 까", "kʰ45a.kʰ90a.k˭a"],
  ["아기 아키 아끼", "a.gi.a.kʰ90i.a.k˭i"],
];
let failed = 0;
for (const [text, expected] of CASES) {
  const got = sung(text);
  if (got !== expected) { failed++; console.log(`FAIL  ${text}: ${got}  (original: ${expected})`); }
}
// decomposed (NFD) input sings like its blocks (hangul_typed_as_jamo_sings_like_its_blocks)
const nfd = "한국 노래";
if (sung(nfd) !== sung("한국 노래")) { failed++; console.log("FAIL  NFD input"); }
if (sung("먹어") !== sung("먹어")) { failed++; console.log("FAIL  block + final jamo"); }
// shown pronunciation and rule log
const g = wordSyllables("국물");
const shown = g.syllables.map((s) => s.sounded).join("");
if (shown !== "궁물" || !g.rules.some((r) => r.id === "nasalization")) { failed++; console.log(`FAIL  국물 shown as ${shown}`, g.rules); }
console.log(failed ? `${failed} FAILED` : `PASS: ${CASES.length + 3} cases of the original Korean front end's tests`);

// this lab's reader around the rules: numbers, signs, symbols, stray letters
const READ = [
  ["50% 할인", "50%[오십퍼센트] 할인[하린]"],
  ["-5도", "-5도[마이너스오도]"],
  ["₩1,000", "₩1,000[처눤]"],
  ["１２", "12[시비]"],
  [".5", ".5[영저모]"],
  ["6월 10월 11월", "6월[유월] 10월[시월] 11월[시비뤌]"],
  ["제2장", "제2장[제이장]"],
  ["1,2,3", "1[일] 2[이] 3[삼]"],
  ["2026년에.", "2026년에[이처니시븅녀네]"],
  ["$20", "$20[이십딸러]"],
  ["-$5", "-$5[마이너스오달러]"],
  ["06월", "06월[유월]"],
  ["1,2,6월", "1[일] 2[이] 6월[유월]"],
  ["1,123456789012345678901원", "1원[이뤈]"],
];
let readFailed = 0;
for (const [text, expected] of READ) {
  const got = prepare("ko", text).words.map((w) => `${w.written}[${w.sounded}]`).join(" ");
  if (got !== expected) { readFailed++; console.log(`FAIL  ${text}: ${got}  (expected ${expected})`); }
}
const warns = (t) => prepare("ko", t).issues.map((i) => i.message).join(" ");
if (!/skipped: #/.test(warns("#태그"))) { readFailed++; console.log("FAIL  # is reported as skipped"); }
if (!/skipped: ᅡ ᄀ/.test(warns("가\u1161 \u1100"))) { readFailed++; console.log("FAIL  stray jamo are reported"); }
if (!/Sino-Korean only: 3시/.test(warns("3시에 만나요"))) { readFailed++; console.log("FAIL  native counter warning"); }
if (/Sino-Korean/.test(warns("2026년"))) { readFailed++; console.log("FAIL  no counter warning for 년"); }
if (!/skipped: 123456789012345678901/.test(warns("가 123456789012345678901"))) { readFailed++; console.log("FAIL  an unreadable number is reported"); }
for (const t of ["3개월", "100명"]) if (/Sino-Korean/.test(warns(t))) { readFailed++; console.log(`FAIL  no counter warning for ${t}`); }
failed += readFailed;
console.log(readFailed ? `${readFailed} reader cases FAILED` : `PASS: ${READ.length + 7} reader cases (numbers, signs, symbols, stray jamo)`);
process.exit(failed ? 1 : 0);

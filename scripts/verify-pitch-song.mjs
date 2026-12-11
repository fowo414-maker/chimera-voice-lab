// The pitch graph and singing, checked in the engine's audio.
// Run: node --import ./scripts/ts-resolve.mjs scripts/verify-pitch-song.mjs
import { readFile } from "node:fs/promises";
import { createVoice } from "chimera-kit";
import { melody } from "chimera-kit/singing";
import { applyOffsets, hzToMidi, noteHandles, vowelHandles } from "../src/engine/pitchEdit.ts";
import { countSyllables, planInput } from "../src/engine/planInput.ts";
import { prepare } from "../src/lang/index.ts";
import { prepareSong, transposeNotes } from "../src/lang/song.ts";

const d = "node_modules/chimera-kit/dist/";
const voice = await createVoice({ wasm: await readFile(d + "chimera.wasm"), dictionary: await readFile(d + "cmudict.txt.gz") });
const sr = voice.sampleRate;
let failed = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) failed++; };
const BODY = { male: { female: 0, child: 0 }, female: { female: 1, child: 0 }, child: { female: 0, child: 1 } };
const request = (body = "male", extra = {}) => ({ body: BODY[body], rate: 1, ...extra });
const render = (input, req) => {
  const planned = planInput(voice, input, req);
  return { ...planned, audio: voice.render(planned.score, { body: req.body }).audio };
};

/** f0 by normalised autocorrelation over 40 ms at t: the first lag within 3% of the best (no octave slips). */
function f0At(a, t) {
  const n = Math.round(0.04 * sr), i0 = Math.round(t * sr - n / 2);
  const lo = Math.round(sr / 1100), hi = Math.round(sr / 60);
  const r = [];
  for (let L = lo; L <= hi; L++) {
    let c = 0, e1 = 0, e2 = 0;
    for (let k = 0; k < n; k++) { const x = a[i0 + k], y = a[i0 + k + L]; c += x * y; e1 += x * x; e2 += y * y; }
    r.push(c / Math.sqrt(e1 * e2 + 1e-20));
  }
  const best = Math.max(...r);
  for (let i = 1; i < r.length - 1; i++) if (r[i] >= best * 0.97 && r[i] >= r[i - 1] && r[i] >= r[i + 1]) return sr / (lo + i);
  return sr / (lo + r.indexOf(best));
}
const mid = (h) => (h.t0 + h.t1) / 2;
const semis = (a, b) => 12 * Math.log2(a / b);

// 1. the offset function
const curve = [[0, 100], [1, 100], [2, 100]];
const hs = [{ t0: 0.2, t1: 0.4 }, { t0: 0.8, t1: 1.0 }, { t0: 1.5, t1: 1.7 }];
ok(applyOffsets(curve, hs, []) === curve && applyOffsets(curve, hs, [0, 0]) === curve, "no edits: the curve is returned unchanged");
const moved = applyOffsets(curve, hs, [0, 12]);
const at = (c, t) => { for (let i = 1; i < c.length; i++) if (t <= c[i][0]) { const [t0, v0] = c[i - 1], [t1, v1] = c[i]; return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0); } return c[c.length - 1][1]; };
ok(Math.abs(at(moved, 0.9) - 200) < 1e-6 && Math.abs(at(moved, 0.3) - 100) < 1e-6 && Math.abs(at(moved, 1.6) - 100) < 1e-6,
  "an edit moves its own syllable only (+12 st → ×2), the ones after it stay (a shorter edit list means 0 for the rest)");
const half = at(moved, 0.58);
ok(half > 130 && half < 160 && at(moved, 0.45) < at(moved, 0.58) && at(moved, 0.58) < at(moved, 0.75), `between two syllables the pitch slides up (halfway ${half.toFixed(0)} Hz, between 100 and 200)`);

// two touching vowels each hold their own offset (the slide is at their boundary)
const touch = applyOffsets([[0, 100], [2, 100]], [{ t0: 0.2, t1: 0.4 }, { t0: 0.4, t1: 0.6 }], [0, 12]);
ok(Math.abs(at(touch, 0.3) - 100) < 1e-6 && Math.abs(at(touch, 0.45) - 200) < 1e-6 && Math.abs(at(touch, 0.55) - 200) < 1e-6,
  "touching vowels (오이): the moved one is flat at its new pitch, the other unmoved");

// melody text: only moved notes are rewritten
ok(transposeNotes("C4 | D4:0.5 60.5 E4:2", [0, 2, 1, 0]) === "C4 | E4:0.5 61.5 E4:2", "moving notes keeps bar lines, lengths, fractional and unmoved notes as typed");

// 2. speech edits reach the audio, in English and Korean, through speed and mood
for (const [label, input, k] of [
  ["English", { kind: "text", text: "Hello there, how are you today?" }, 3],
  ["Korean", { kind: "draft", draft: prepare("ko", "오늘 날씨가 정말 좋네요.").draft }, 4],
]) {
  for (const extra of [{}, { rate: 1.4, delivery: "happy", intensity: 1 }]) {
    const req = request("male", extra);
    const plain = render(input, req);
    const edits = Array(k + 1).fill(0);
    edits[k] = 4;
    const up = render({ ...input, edits }, req);
    const h = up.handles[k], far = up.handles[up.handles.length - 1];
    const shift = semis(f0At(up.audio, mid(h)), f0At(plain.audio, mid(h)));
    const still = semis(f0At(up.audio, mid(far)), f0At(plain.audio, mid(far)));
    // a short syllable (fast speech: ~70 ms) is only partly reached: the folds follow a pitch
    // change 30–55 ms late and smoothed (a limit of this engine, documented)
    const reached = extra.rate ? shift > 2 && shift < 4.6 : Math.abs(shift - 4) < 0.6;
    ok(up.handles.length === plain.handles.length && reached && Math.abs(still) < 0.35,
      `${label}${extra.rate ? " at speed 1.4, happy" : ""}: syllable ${k + 1} moved +4 st → heard ${shift >= 0 ? "+" : ""}${shift.toFixed(2)} st; last syllable ${still >= 0 ? "+" : ""}${still.toFixed(2)} st`);
  }
}
const eng = voice.plan("Go away now.", {});
ok(vowelHandles(eng, true).length === 4, `English diphthongs (planned as two vowel sounds) are one syllable: "Go away now." → ${vowelHandles(eng, true).length} handles`);

// 3. songs are sung on their notes, in every body and input language
const songs = [
  ["English", "twin-kle twin-kle lit-tle star", "C4 C4 G4 G4 A4 A4 G4:2", "en"],
  ["Korean", "도 레 미 파 솔 라 시 도", "C4 D4 E4 F4 G4 A4 B4 C5:2", "ko"],
  ["Korean (rules, hold)", "학교 종이 땡 ~ 땡", "G4 G4 A4 A4 G4 E4:2 G4", "ko"],
  ["IPA", "la la ˈlaɪ ~ lo", "C4 E4 G4 A4 G4:2", "ipa"],
];
const songInput = (lang, lyrics, mel, bpm = 100, vibrato = 0) => {
  const notes = melody(mel);
  if (lang === "en") return { kind: "song", lyrics, notes, bpm, vibrato };
  const { prepared } = prepareSong(lang, lyrics, notes, { melody: mel, bpm, vibrato });
  const errs = prepared.issues.filter((i) => i.level === "error");
  if (errs.length) throw new Error(errs.map((e) => e.message).join(" "));
  return { kind: "sung", draft: prepared.draft, notes, bpm };
};
for (const [label, lyrics, mel, lang] of songs) {
  for (const body of ["male", "female", "child"]) {
    const shift = body === "male" ? -12 : 0; // a man sings an octave lower
    const m2 = melody(mel).map((n) => `${n.midi + shift}:${n.beats}`).join(" ");
    const out = render(songInput(lang, lyrics, m2), request(body));
    const errs = out.handles.map((h) => semis(f0At(out.audio, h.t0 + Math.min(0.2, (h.t1 - h.t0) * 0.6)), 440) + 69 - h.midi);
    const worst = Math.max(...errs.map(Math.abs));
    const lengthOk = Math.abs(out.audio.length / sr - out.score.duration) < 0.012;
    ok(worst < 0.35 && out.handles.length === melody(mel).length && lengthOk, `${label}, ${body}: ${out.handles.length} notes, each heard within ${worst.toFixed(2)} st of its pitch`);
  }
}

// 4. a note's handle starts where its vowel does, also after a mood changes the timing
for (const [label, lyrics, mel, lang] of [songs[0], songs[2]]) {
  const out = render(songInput(lang, lyrics, mel), request("female", { delivery: "sad", intensity: 1 }));
  const starts = out.handles.every((h) => out.score.sounds.some((s) => Math.abs(s.t0 - h.t0) < 2e-3 && /[aeiouɪɛæʌʊɔəɝɑ]/.test(s.sound)));
  ok(starts, `${label}, sad: every note handle starts on a vowel of the final score (${out.handles.length} notes)`);
}

// holds carry the closing consonant to the last held note; words don't overlap
const held = prepareSong("ko", "난 ~ ~", melody("C4 D4 E4"), { melody: "", bpm: 100, vibrato: 30 }).prepared.draft;
ok(held.sounds.map((s) => s.sound).join(" ") === "_ n a a a n _", `"난 ~ ~": the ㄴ comes after the last hold (${held.sounds.map((s) => s.sound).join(" ")})`);
const vibHold = held.vibrato.filter(([t]) => t > held.sounds[2].t0 + 0.3 && t < held.sounds[4].t1 - 0.05);
ok(vibHold.every(([, c]) => c === 30), "vibrato goes on through a hold, as in chimera-kit's songs");
const fast = prepareSong("ko", "학교 종이 땡땡땡", melody("G4:0.25 G4:0.25 A4:0.25 A4:0.25 G4:0.25 G4:0.25 E4:0.25"), { melody: "", bpm: 200, vibrato: 0 }).prepared.draft;
ok(fast.words.every((w, i) => i === 0 || w.t0 >= fast.words[i - 1].t1 - 1e-9), "fast notes: word spans follow the shortened consonants and don't overlap");
const ipaSyl = prepareSong("ipa", "ɪnˈstɹʌkt", melody("C4 D4"), { melody: "", bpm: 100, vibrato: 0 }).prepared.draft.sounds.map((s) => s.sound).join(" ");
ok(ipaSyl === "_ ɪ n s t ɹ ʌ k t _" && prepareSong("ipa", "ɪnˈstɹʌkt", melody("C4 D4"), { melody: "", bpm: 100, vibrato: 0 }).prepared.draft.sounds[3].t0 >= prepareSong("ipa", "ɪnˈstɹʌkt", melody("C4 D4"), { melody: "", bpm: 100, vibrato: 0 }).prepared.draft.sounds[2].t1 - 1e-9, "IPA: a stress mark starts a syllable (ɪn|ˈstɹʌkt)");

// 5. vibrato is in the sound of a held note
const wobble = (vib) => {
  const out = render(songInput("ko", "라", "A4:4", 60, vib), request("female"));
  const h = out.handles[0], f = [];
  for (let t = h.t0 + 0.5; t < h.t1 - 0.2; t += 0.02) f.push(1200 * Math.log2(f0At(out.audio, t) / 440));
  const mean = f.reduce((a, b) => a + b, 0) / f.length;
  return Math.sqrt(f.reduce((a, b) => a + (b - mean) ** 2, 0) / f.length);
};
const none = wobble(0), some = wobble(60);
ok(some > 20 && none < 8, `vibrato 60 ¢ on a held Korean note: f0 swings ±${some.toFixed(0)} ¢ (rms) vs ${none.toFixed(1)} ¢ without`);

// 6. English syllable count from chimera-kit's planner; Korean/IPA mismatches are reported
ok(countSyllables(voice, "twin-kle twin-kle lit-tle star").count === 7 && countSyllables(voice, "hello ~ friend").count === 4, "English lyrics are counted by chimera-kit's song planner (7; hello ~ friend → 4)");
const mis = prepareSong("ko", "사랑해", melody("C4 D4"), { melody: "C4 D4", bpm: 100, vibrato: 0 });
ok(mis.syllables === 3 && mis.prepared.issues.some((i) => /3 syllables.*2 notes/.test(i.message)), "Korean lyrics with too few notes: reported (3 syllables, 2 notes), nothing rendered");

console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exitCode = failed ? 1 : 0;

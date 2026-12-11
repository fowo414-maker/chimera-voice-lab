// The pitch graph and singing, checked in the engine's audio.
// Run: node --import ./scripts/ts-resolve.mjs scripts/verify-pitch-song.mjs
import { readFile } from "node:fs/promises";
import { createVoice } from "chimera-kit";
import { melody } from "chimera-kit/singing";
import { applyOffsets, hzToMidi, noteHandles, vowelHandles } from "../src/engine/pitchEdit.ts";
import { countSyllables, planInput } from "../src/engine/planInput.ts";
import { prepare } from "../src/lang/index.ts";
import { parseMelody, prepareSong, setNoteBeats, setRestAfter, transposeNotes } from "../src/lang/song.ts";
import { retime } from "../src/engine/retime.ts";
const tuneOf = (m) => { const t = parseMelody(m); if ("error" in t) throw new Error(t.error); return t; };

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
    const up = render({ ...input, edits: { pitch: edits } }, req);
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
{ // a pause between two words must not change the syllables (English diphthong joining is per word)
  const input = { kind: "text", text: "I saw it there." };
  const plainHs = planInput(voice, input, request()).handles.length;
  const paused = planInput(voice, { ...input, edits: { pause: [0, 0.4] } }, request()).handles.length;
  ok(plainHs === 4 && paused === 4, `"I saw it there.": 4 syllables with and without a pause after "saw" (${plainHs}, ${paused})`);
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
  const tune = tuneOf(mel);
  if (lang === "en") return { kind: "song", lyrics, tune, bpm, vibrato };
  const { prepared } = prepareSong(lang, lyrics, tune, { melody: mel, bpm, vibrato });
  const errs = prepared.issues.filter((i) => i.level === "error");
  if (errs.length) throw new Error(errs.map((e) => e.message).join(" "));
  return { kind: "sung", draft: prepared.draft, tune, bpm };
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
const held = prepareSong("ko", "난 ~ ~", tuneOf("C4 D4 E4"), { melody: "", bpm: 100, vibrato: 30 }).prepared.draft;
ok(held.sounds.map((s) => s.sound).join(" ") === "_ n a a a n _", `"난 ~ ~": the ㄴ comes after the last hold (${held.sounds.map((s) => s.sound).join(" ")})`);
const vibHold = held.vibrato.filter(([t]) => t > held.sounds[2].t0 + 0.3 && t < held.sounds[4].t1 - 0.05);
ok(vibHold.every(([, c]) => c === 30), "vibrato goes on through a hold, as in chimera-kit's songs");
const fast = prepareSong("ko", "학교 종이 땡땡땡", tuneOf("G4:0.25 G4:0.25 A4:0.25 A4:0.25 G4:0.25 G4:0.25 E4:0.25"), { melody: "", bpm: 200, vibrato: 0 }).prepared.draft;
ok(fast.words.every((w, i) => i === 0 || w.t0 >= fast.words[i - 1].t1 - 1e-9), "fast notes: word spans follow the shortened consonants and don't overlap");
const ipaSyl = prepareSong("ipa", "ɪnˈstɹʌkt", tuneOf("C4 D4"), { melody: "", bpm: 100, vibrato: 0 }).prepared.draft.sounds.map((s) => s.sound).join(" ");
ok(ipaSyl === "_ ɪ n s t ɹ ʌ k t _" && prepareSong("ipa", "ɪnˈstɹʌkt", tuneOf("C4 D4"), { melody: "", bpm: 100, vibrato: 0 }).prepared.draft.sounds[3].t0 >= prepareSong("ipa", "ɪnˈstɹʌkt", tuneOf("C4 D4"), { melody: "", bpm: 100, vibrato: 0 }).prepared.draft.sounds[2].t1 - 1e-9, "IPA: a stress mark starts a syllable (ɪn|ˈstɹʌkt)");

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
const mis = prepareSong("ko", "사랑해", tuneOf("C4 D4"), { melody: "C4 D4", bpm: 100, vibrato: 0 });
ok(mis.syllables === 3 && mis.prepared.issues.some((i) => /3 syllables.*2 notes/.test(i.message)), "Korean lyrics with too few notes: reported (3 syllables, 2 notes), nothing rendered");


// 7. lengths and pauses (speech): exactly as set in the score, heard in the audio
const rms = (a, t0, t1) => { let q = 0, n = 0; for (let i = Math.max(0, Math.round(t0 * sr)); i < Math.min(a.length, Math.round(t1 * sr)); i++) { q += a[i] * a[i]; n++; } return Math.sqrt(q / Math.max(1, n)); };
for (const [label, input] of [
  ["English", { kind: "text", text: "Hello there, how are you today?" }],
  ["Korean", { kind: "draft", draft: prepare("ko", "오늘 날씨가 정말 좋네요.").draft }],
]) {
  for (const extra of [{}, { rate: 1.4, delivery: "sad", intensity: 1 }]) {
    const req = request("male", extra);
    const plain = render(input, req);
    const k = 2, w = 1;
    const out = render({ ...input, edits: { length: [1, 1, 2], pause: [0, 0.5], pitch: [0, 0, 3] } }, req);
    const h0 = plain.handles[k], h1 = out.handles[k];
    const ratio = (h1.t1 - h1.t0) / (h0.t1 - h0.t0);
    const added = out.score.duration - plain.score.duration;
    const expect = (h0.t1 - h0.t0) + 0.5;
    const gap = out.score.sounds.find((x) => x.sound === "_" && x.t0 >= out.score.words[w].t1 - 1e-6);
    // the silence is right at the end of word w, and 0.5 s longer than the one there before (if any)
    const was = plain.score.sounds.find((x) => x.sound === "_" && Math.abs(x.t0 - plain.score.words[w].t1) < 1e-6);
    const placed = gap && Math.abs(gap.t0 - out.score.words[w].t1) < 1e-6 && Math.abs(gap.t1 - out.score.words[w + 1].t0) < 1e-6 && Math.abs(gap.t1 - gap.t0 - 0.5 - (was ? was.t1 - was.t0 : 0)) < 1e-3;
    // the middle of the silence (the engine starts a following consonant like ㅈ ~0.1 s early)
    const quiet = gap ? rms(out.audio, gap.t0 + 0.08, gap.t1 - 0.12) : 1;
    const loud = rms(out.audio, out.score.words[w + 1].t0, out.score.words[w + 1].t1);
    const order = out.score.sounds.filter((x) => x.sound !== "_").map((x) => x.sound).join() === plain.score.sounds.filter((x) => x.sound !== "_").map((x) => x.sound).join();
    const shift = semis(f0At(out.audio, mid(h1)), f0At(plain.audio, mid(h0)));
    ok(placed && Math.abs(ratio - 2) < 1e-3 && Math.abs(added - expect) < 2e-3 && quiet < loud * 0.02 && order && out.handles.length === plain.handles.length && Math.abs(out.audio.length / sr - out.score.duration) < 0.012 && Math.abs(shift - 3) < 0.6,
      `${label}${extra.rate ? " at speed 1.4, sad" : ""}: syllable ${k + 1} ×${ratio.toFixed(3)}, +0.5 s pause right after word ${w + 1}, in the score (+${added.toFixed(3)} s in all, rms ${quiet.toFixed(5)} vs ${loud.toFixed(3)}), its pitch still +${shift.toFixed(2)} st`);
  }
}
{ // shortening, and a pause landing on a comma's silence joins it
  const s = voice.plan("Hello there, how are you?", {});
  const h = vowelHandles(s, true);
  const r = retime(s, [{ t0: h[1].t0, t1: h[1].t1, f: 0.5 }], [{ at: s.words[1].t1, d: 0.3 }]);
  const silences = (x) => x.sounds.filter((q) => q.sound === "_").length;
  const sorted = r.sounds.every((q, i) => q.t1 > q.t0 && (i === 0 || Math.abs(q.t0 - r.sounds[i - 1].t1) < 1e-6));
  const curvesOk = ["pitch", "breath", "tension"].every((c) => !r[c] || r[c].every((p, i) => i === 0 || p[0] > r[c][i - 1][0]));
  const comma = s.sounds.find((q) => q.sound === "_" && Math.abs(q.t0 - s.words[1].t1) < 1e-6);
  const comma2 = r.sounds.find((q) => q.sound === "_" && Math.abs(q.t0 - r.words[1].t1) < 1e-6);
  const twice = retime(s, [], [{ at: s.words[0].t1, d: 0.3 }, { at: s.words[0].t1 - 0.001, d: 0.2 }]);
  const one = twice.sounds.filter((q) => q.sound === "_" && Math.abs(q.t0 - twice.words[0].t1) < 1e-6);
  ok(one.length === 1 && Math.abs(one[0].t1 - one[0].t0 - 0.5) < 1e-6 && twice.sounds.every((q, i) => i === 0 || Math.abs(q.t0 - twice.sounds[i - 1].t1) < 1e-6), "retime: two pauses at one boundary are one 0.5 s silence");
  ok(comma && comma2 && Math.abs(comma2.t1 - comma2.t0 - (comma.t1 - comma.t0) - 0.3) < 1e-6 && silences(r) === silences(s) && sorted && curvesOk && Math.abs(vowelHandles(r, true)[1].t1 - vowelHandles(r, true)[1].t0 - (h[1].t1 - h[1].t0) / 2) < 1e-6,
    "retime: a vowel halved, a pause at the comma lengthens its silence by 0.3 s (no new one), sounds stay back to back, curves in time order");
}

// 8. rests (song): melody text, then where the beats fall and that it is quiet there
ok(setNoteBeats("C4 D4 | E4:2", 1, 1.5) === "C4 D4:1.5 | E4:2" && setNoteBeats("C4 D4:2", 1, 1) === "C4 D4" && setRestAfter("C4 D4 | E4", 1, 1) === "C4 D4 r | E4" && setRestAfter("C4 r:2 D4", 0, 0.5) === "C4 r:0.5 D4" && setRestAfter("C4 r D4", 0, 0) === "C4 D4" && transposeNotes("C4 r:2 D4", [0, 2]) === "C4 r:2 E4" && setRestAfter("C4  D4  |  E4", 1, 1) === "C4  D4 r  |  E4" && setRestAfter("C4 D4 r", 1, 0) === "C4 D4", setRestAfter("C4 D4\nr E4", 1, 2) === "C4 D4\nr:2 E4",
  "melody text: a note's beats and the rest after it are rewritten in place (bars and other notes kept)");
const pr = parseMelody("r:0.5 C4 r D4:2 _:1.5 E4");
ok(!("error" in pr) && pr.lead === 0.5 && pr.rests.join() === "1,1.5,0" && pr.notes.length === 3 && "error" in parseMelody("C4 r:0") && "error" in parseMelody("r r") && tuneOf("C4 - D4 ~:2 E4").rests.join() === "1,2,0", "melody rests: r, _, -, ~ and r:beats read; a 0-beat rest and a melody of only rests are refused");
for (const [label, lyrics, mel, lang] of [
  ["English", "hel-lo my friend", "C4 D4 r:2 E4 G4", "en"],
  ["Korean", "안녕 친구야", "C4 D4 r:2 E4 G4 A4", "ko"],
  ["IPA", "la la lo", "C4 D4 r:2 E4", "ipa"],
]) {
  const bpm = 100, spb = 0.6;
  const plainMel = mel.replace(" r:2", "");
  const a = render(songInput(lang, lyrics, plainMel, bpm), request("female"));
  const b = render(songInput(lang, lyrics, mel, bpm), request("female"));
  // where each note's vowel starts in the rendered sounds (not just the handles' arithmetic)
  const vowelAt = (out, h) => out.score.sounds.find((x) => Math.abs(x.t0 - h.t0) < 2e-3 && /[aeiouɪɛæʌʊɔəɝɑɯ]/.test(x.sound));
  const onsets = (out) => out.handles.map((h) => vowelAt(out, h)?.t0 ?? NaN);
  const oa = onsets(a), ob = onsets(b);
  const moved = ob.map((t, i) => t - oa[i]);
  const beatsOk = moved.every((m, i) => Math.abs(m - (i >= 2 ? 2 * spb : 0)) < 2e-3);
  // the rest follows note 2: the silence right after the end of note 2's word
  const word = b.score.words.find((x) => x.t0 <= b.handles[1].t0 + 1e-6 && b.handles[1].t0 < x.t1);
  const gap = b.score.sounds.find((x) => x.sound === "_" && Math.abs(x.t0 - word.t1) < 1e-6 && x.t1 <= b.handles[2].t0 + 1e-6);
  const quiet = gap ? rms(b.audio, gap.t0 + 0.08, gap.t1 - 0.04) : 1;
  const loud = rms(b.audio, b.handles[2].t0, b.handles[2].t1);
  const errs = b.handles.map((h) => Math.abs(semis(f0At(b.audio, h.t0 + Math.min(0.2, (h.t1 - h.t0) * 0.6)), 440) + 69 - h.midi));
  ok(beatsOk && gap && gap.t1 - gap.t0 > 2 * spb * 0.7 && quiet < loud * 0.02 && Math.max(...errs) < 0.35,
    `${label}: a 2-beat rest moves later notes by ${moved[2].toFixed(3)} s (1.2 s), silent ${gap ? (gap.t1 - gap.t0).toFixed(2) : "?"} s (rms ${quiet.toFixed(5)}), notes within ${Math.max(...errs).toFixed(2)} st`);
}
{ // a longer note pushes what follows by its extra beats
  for (const [lang, lyrics] of [["ko", "도 레 미"], ["en", "do re mi"]]) {
    const a = render(songInput(lang, lyrics, "C4 D4 E4"), request("female"));
    const b = render(songInput(lang, lyrics, "C4 D4:2.5 E4"), request("female"));
    const vs = (out) => out.score.sounds.filter((x) => /^[aeiouɪɛæʌʊɔəɝɑ]$/.test(x.sound) && out.handles.some((h) => Math.abs(h.t0 - x.t0) < 2e-3)).map((x) => x.t0);
    const [va, vb] = [vs(a), vs(b)];
    const f = semis(f0At(b.audio, (b.handles[1].t0 + vb[2]) / 2 + 0.3), 440) + 69 - 62;
    ok(va.length === 3 && vb.length === 3 && Math.abs(vb[2] - va[2] - 0.9) < 2e-3 && Math.abs(vb[1] - va[1]) < 2e-3 && Math.abs(f) < 0.35,
      `${lang}: a note made 2.5 beats long — the next vowel starts 0.9 s later in the score (${(vb[2] - va[2]).toFixed(3)} s) and D4 is still heard at 1.3 s into it (${f.toFixed(2)} st off)`);
  }
}

console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exitCode = failed ? 1 : 0;

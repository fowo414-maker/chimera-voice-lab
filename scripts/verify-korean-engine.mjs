// Korean / IPA input against the real engine (chimera-kit 0.1.0's chimera.wasm), through the same
// modules the app uses: src/lang (front ends) → src/engine/draftScore.ts (worker's draft → score).
// Run: node --import ./scripts/ts-resolve.mjs scripts/verify-korean-engine.mjs
import { readFile } from "node:fs/promises";
import { createVoice, MOODS, valueAt } from "chimera-kit";
import { prepare } from "../src/lang/index.ts";
import { ENGINE_PHONES, MISSING } from "../src/lang/inventory.ts";
import { scoreFromDraft, speakingPitch } from "../src/engine/draftScore.ts";

const d = "node_modules/chimera-kit/dist/";
const voice = await createVoice({ wasm: await readFile(d + "chimera.wasm"), dictionary: await readFile(d + "cmudict.txt.gz") });
const sr = voice.sampleRate;
let failed = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) failed++; };
const render = (score, body = "male") => voice.render(score, { body }).audio;
const korean = (text, opts = {}) => {
  const p = prepare("ko", text);
  return { p, score: scoreFromDraft(voice, p.draft, { body: "male", rate: 1, ...opts }) };
};

// 1. the inventory the front ends rely on is the engine's
const probe = (s) => { try { render({ duration: 0.4, sounds: [{ sound: "a", t0: 0, t1: 0.1 }, { sound: s, t0: 0.1, t1: 0.2 }, { sound: "a", t0: 0.2, t1: 0.3 }], pitch: [[0, 120]] }); return true; } catch { return false; } };
ok(ENGINE_PHONES.every(probe), `all ${ENGINE_PHONES.length} sounds in ENGINE_PHONES are accepted by the engine`);
ok(Object.keys(MISSING).every((s) => !probe(s)), `the ${Object.keys(MISSING).length} sounds marked missing (${Object.keys(MISSING).join(" ")}) are rejected by it`);

// 2. sentences render, in every body, to the planned length
const sentences = ["안녕하세요. 만나서 반갑습니다!", "국물이 정말 좋아요?", "학교에 갔어요, 2026년에.", "닭고기와 깍두기를 샀습니다.", "읽고 밟히다"];
for (const body of ["male", "female", "child"]) {
  let worst = 0;
  for (const t of sentences) {
    const { score } = korean(t, { body });
    const a = render(score, body);
    worst = Math.max(worst, Math.abs(a.length / sr - score.duration));
  }
  ok(worst < 0.012, `${body}: ${sentences.length} Korean sentences render, audio length = score length (worst ${(worst * 1000).toFixed(1)} ms)`);
}

// 3. three-way stop contrast: voice onset time measured in the audio
function frames(a) {
  const win = Math.round(0.01 * sr), hop = Math.round(0.0025 * sr), lo = Math.round(sr / 250), hi = Math.round(sr / 80), out = [];
  for (let i = 0; i + win + hi < a.length; i += hop) {
    let e = 0, z = 0;
    for (let k = 0; k < win; k++) { e += a[i + k] ** 2; if (k && (a[i + k] > 0) !== (a[i + k - 1] > 0)) z++; }
    let best = 0;
    for (let L = lo; L <= hi; L += 2) { let c = 0, e2 = 0; for (let k = 0; k < win; k++) { c += a[i + k] * a[i + k + L]; e2 += a[i + k + L] ** 2; } best = Math.max(best, c / Math.sqrt(e * e2 + 1e-20)); }
    out.push({ t: (i + win / 2) / sr, db: 10 * Math.log10(e / win + 1e-20), per: best, zcr: (z / win) * sr });
  }
  return out;
}
/**
 * Voice onset time from the planned release (the closure's end in the score: a weak release, as a
 * child's affricate, is 30+ dB under the vowel and can't be found reliably in the audio) to the
 * first periodic, loud frame with a low zero-crossing rate (not aspiration noise).
 */
function vot(a, closureEnd) {
  const f = frames(a), peak = Math.max(...f.map((x) => x.db));
  const voiced = (x) => x && x.per > 0.85 && x.zcr < 5000 && x.db > peak - 20;
  // sustained for 4 frames (10 ms): a release transient can look periodic for one frame
  const k = f.findIndex((x, i) => x.t > closureEnd + 0.005 && [0, 1, 2, 3].every((j) => voiced(f[i + j])));
  return k >= 0 ? Math.round((f[k].t - closureEnd) * 1000) : NaN;
}
const rows = [];
for (const [lax, asp, tense] of [["불", "풀", "뿔"], ["달", "탈", "딸"], ["가", "카", "까"], ["자", "차", "짜"]]) {
  for (const body of ["male", "female", "child"]) {
    const v = [lax, asp, tense].map((w) => { const { score } = korean(w, { body }); return vot(render(score, body), score.sounds[1].t1); });
    rows.push({ words: `${lax}/${asp}/${tense}`, body, v });
  }
}
console.log("      VOT ms (lax / aspirated / tense):");
for (const r of rows) console.log(`        ${r.words} ${r.body.padEnd(6)} ${r.v.join(" / ")}`);
ok(rows.every(({ v: [l, a, t] }) => t < l && l < a), "every word, every body: tense < lax < aspirated");
ok(rows.every(({ words, v: [l, a, t] }) => (words.startsWith("자") ? l >= 50 && a >= 90 && t <= 60 : l >= 50 && l <= 90 && a >= 85 && t <= 45)), "stops: lax 50–90, aspirated ≥ 85, tense ≤ 45 ms (affricates: lax ≥ 50, aspirated ≥ 90, tense ≤ 60)");

// 4. intonation reaches the audio: f0 at the end of the last vowel, statement vs question
function f0At(a, t) {
  const i0 = Math.round((t - 0.045) * sr), n = Math.round(0.035 * sr);
  let best = 0, lag = 0;
  for (let L = Math.round(sr / 500); L <= Math.round(sr / 60); L++) {
    let c = 0, e1 = 0, e2 = 0;
    for (let k = 0; k < n; k++) { c += a[i0 + k] * a[i0 + k + L]; e1 += a[i0 + k] ** 2; e2 += a[i0 + k + L] ** 2; }
    const r = c / Math.sqrt(e1 * e2 + 1e-20);
    if (r > best) { best = r; lag = L; }
  }
  return sr / lag;
}
const lastVowelEnd = (score) => [...score.sounds].reverse().find((s) => s.sound !== "_").t1;
const st = korean("밥 먹었어요."), q = korean("밥 먹었어요?");
const fs = f0At(render(st.score), lastVowelEnd(st.score)), fq = f0At(render(q.score), lastVowelEnd(q.score));
const semis = 12 * Math.log2(fq / fs);
ok(semis > 6, `question ends ${semis.toFixed(1)} semitones above the statement (measured f0 ${fs.toFixed(0)} → ${fq.toFixed(0)} Hz)`);
const base = speakingPitch(voice, "male");
// the boundary tone's planned height is reached in the audio (the folds lag the plan by 30–55 ms,
// which the front end leads by setting the target 60 ms before the vowel's end)
const tq = valueAt(q.score.pitch, lastVowelEnd(q.score));
ok(Math.abs(fq / tq - 1) < 0.08, `the rise reaches its planned height (planned ${tq.toFixed(0)} Hz, heard ${fq.toFixed(0)} Hz; speaking pitch ${base.toFixed(0)} Hz)`);

// 5. the voice settings apply to Korean as to English
const up = korean("가요.", { body: { female: 0, child: 0, pitch: 5 } }), flat = korean("가요.");
const ratio = f0At(render(up.score, { female: 0, child: 0, pitch: 5 }), up.score.sounds[2].t1) / f0At(render(flat.score), flat.score.sounds[2].t1);
ok(Math.abs(ratio / 2 ** (5 / 12) - 1) < 0.05, `pitch +5 semitones → f0 ×${ratio.toFixed(3)} (expected ×${(2 ** (5 / 12)).toFixed(3)})`);
const fast = korean("안녕하세요.", { rate: 2 }), slow = korean("안녕하세요.");
ok(Math.abs(fast.score.duration / slow.score.duration - 0.5) < 0.03, `rate 2 → ${(fast.score.duration / slow.score.duration).toFixed(2)}× the length`);
const mood = Object.keys(MOODS).find((m) => m !== "neutral");
const moody = korean("안녕하세요.", { delivery: mood, intensity: 1 });
ok(JSON.stringify(moody.score.pitch) !== JSON.stringify(slow.score.pitch) || moody.score.duration !== slow.score.duration, `mood "${mood}" changes the Korean score`);

// 5b. with a mood the body's tension and breathiness settings still apply (the draft gets the
// curves the English planner writes); without a mood nothing is added
const diff = (a, b) => { let m = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
const lax = { female: 0, child: 0, tension: 0.2, breathiness: 0.05 }, pressed = { female: 0, child: 0, tension: 0.9, breathiness: 0.6 };
const moodRender = (body, delivery) => render(korean("안녕하세요.", { body, delivery, intensity: 1 }).score, body);
const plainApart = diff(moodRender(lax), moodRender(pressed));
const sadApart = diff(moodRender(lax, "sad"), moodRender(pressed, "sad"));
ok(sadApart > 0.1 && sadApart > plainApart * 0.2, `mood "sad": tension/breathiness sliders still change the audio (max sample difference ${sadApart.toFixed(3)}; without a mood ${plainApart.toFixed(3)})`);
const sadEn = voice.plan("Hello.", { body: pressed, style: (await import("chimera-kit")).deliver("sad", 1) }).tension;
const sadKo = korean("안녕하세요.", { body: pressed, delivery: "sad", intensity: 1 }).score.tension;
ok(JSON.stringify(sadKo?.[0]?.[1]) === JSON.stringify(sadEn?.[0]?.[1]), `mood tension starts from the body's, as in English (Korean ${sadKo?.[0]?.[1]}, English ${sadEn?.[0]?.[1]})`);
const draftOnly = korean("안녕하세요.").score;
ok(draftOnly.tension === undefined && draftOnly.breath === undefined, "without a mood the Korean score carries no tension/breath curves (renders as verified above)");

// 6. the tract visualization gets airway states for Korean, as for English
const frameCount = { n: 0, chunks: 0 };
for (const _ of voice.stream(korean("국물이 정말 좋아요?").score, { body: "male", chunkSize: 512, airway: () => frameCount.n++ })) frameCount.chunks++;
ok(frameCount.n === frameCount.chunks && frameCount.n > 50, `airway state per chunk for Korean (${frameCount.n} states)`);

// 7. IPA input: unsupported sounds are refused, not replaced
const bad = prepare("ipa", "tɕa ɕi");
ok(bad.issues.some((i) => i.level === "error" && i.message.includes("[tɕ]")) && bad.draft.sounds.length === 0, "IPA [tɕ] [ɕ] are reported as errors with the nearest sound; nothing is rendered");
const good = prepare("ipa", "/həˈloʊ/ pʰul p˭ul");
const ga = render(scoreFromDraft(voice, good.draft, { body: "female", rate: 1 }), "female");
ok(good.issues.length === 0 && ga.length > 0, `IPA renders: ${good.draft.sounds.map((s) => s.sound).join(" ")}`);

console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);

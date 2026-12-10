// Verifies the Speech Mode data path against the real wasm engine, the way chimera.worker.ts uses it:
//   plan → stream(score, {airway}) → per-chunk states → decodeAirway / interpolateInto → estimateFlow
import { readFile } from "node:fs/promises";
import { createVoice } from "chimera-kit";
import { decodeAirway, interpolateInto, sameLayout } from "../src/engine/telemetry/telemetryDecoder.ts";
import { estimateFlow, GLOTTAL_AREA, DEFAULT_LUNG_PRESSURE } from "../src/engine/anatomy/airflowModel.ts";

const d = "node_modules/chimera-kit/dist/";
const voice = await createVoice({ wasm: await readFile(d + "chimera.wasm"), dictionary: await readFile(d + "cmudict.txt.gz") });
let failed = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) failed++; };

const CHUNK = 512;
const score = voice.plan("A papa sat, mama sees.", { body: "male" });
const frames = [], ends = [];
let n = 0;
for (const c of voice.stream(score, { body: "male", chunkSize: CHUNK, airway: (s) => frames.push(s) })) { n += c.length; ends.push(n); }
const sr = voice.sampleRate;
ok(Math.abs(n / sr - score.duration) < 1 / sr * CHUNK, `audio length ${(n / sr).toFixed(4)} s = score duration ${score.duration.toFixed(4)} s`);
ok(frames.length === ends.length, `one airway state per ${CHUNK}-sample chunk (${frames.length} states, ${(sr / CHUNK).toFixed(1)}/s)`);
ok(frames.every((f) => decodeAirway(f) !== null), "every state decodes (prefix + geometry suffix)");

// interpolation: same layout → exact midpoint of continuous values; different layout → nearer frame
let same = 0, checked = 0, worst = 0;
let out = null;
for (let i = 0; i + 1 < frames.length; i++) {
  const a = frames[i], b = frames[i + 1];
  if (!sameLayout(a, b)) {
    out = interpolateInto(out, a, b, 0.3);
    if (out.length !== a.length || out.some((v, k) => v !== a[k])) worst = Infinity;
    continue;
  }
  same++;
  out = interpolateInto(out, a, b, 0.5);
  const e = decodeAirway(out), ea = decodeAirway(a), eb = decodeAirway(b);
  if (!e) { worst = Infinity; continue; }
  checked++;
  worst = Math.max(worst, Math.abs(e.artic.jaw - (ea.artic.jaw + eb.artic.jaw) / 2), Math.abs(e.frame.tip.x - (ea.frame.tip.x + eb.frame.tip.x) / 2));
}
ok(worst < 1e-5, `interpolation: ${same}/${frames.length - 1} neighbour pairs share a layout and blend exactly (worst ${worst.toExponential(1)}); others take the nearer frame`);

// flow estimate: closures → 0, fricative ≈ 300–500, vowels ≈ 150–350 cm³/s (speech-aerodynamics ranges)
const at = (t) => frames[Math.min(frames.length - 1, ends.findIndex((e) => e / sr >= t))];
const rows = [];
for (const s of score.sounds) {
  if (s.sound === "_") continue;
  const e = decodeAirway(at((s.t0 + s.t1) / 2));
  const t = e.tube;
  const voiced = !["p", "t", "k", "s", "f", "θ", "ʃ", "tʃ", "h"].includes(s.sound);
  const U = estimateFlow(t.areas, t.nPh, t.nOr, t.velumPort, voiced ? GLOTTAL_AREA.voiced : GLOTTAL_AREA.voiceless, DEFAULT_LUNG_PRESSURE);
  rows.push([s.sound, U]);
}
console.log("      " + rows.map(([s, U]) => `${s}:${U.total.toFixed(0)}${U.nasal > 1 ? `(nose ${U.nasal.toFixed(0)})` : ""}`).join("  "));
const of = (ph) => rows.filter(([s]) => s === ph).map(([, U]) => U);
ok(of("p").every((U) => U.total < 5), "/p/ closure → no flow");
ok(of("s").every((U) => U.total > 250 && U.total < 600), "/s/ → fricative-range flow");
ok(of("m").every((U) => U.oral < 5 && U.nasal > 100), "/m/ → all flow through the nose");
ok(rows.filter(([s]) => ["ɑ", "ə", "æ", "i"].includes(s)).every(([, U]) => U.total > 150 && U.total < 350), "vowels → 150–350 cm³/s");
voice.free();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);

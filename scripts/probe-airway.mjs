// Step 2: extract the engine's real airway data and check its properties before building on them.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createVoice, deliver } from "chimera-kit";

const dist = dirname(createRequire(import.meta.url).resolve("chimera-kit/chimera.wasm"));
const voice = await createVoice({ wasm: await readFile(join(dist, "chimera.wasm")), dictionary: await readFile(join(dist, "cmudict.txt.gz")) });
const TEXT = "Many mice sing, then hush.";
const body = { female: 1, child: 0 };

const score = voice.plan(TEXT, { body, rate: 1 });
console.log("plan(): duration", score.duration.toFixed(3), "s, sounds:", score.sounds.map((s) => `${s.sound}[${s.t0.toFixed(2)}-${s.t1.toFixed(2)}]`).join(" "));
console.log("words:", JSON.stringify(score.words), "\npitch pts:", score.pitch.length, "breath:", score.breath?.length, "tension:", score.tension?.length);

for (const chunkSize of [128, 512]) {
  const frames = []; let samples = 0; const times = [];
  for (const chunk of voice.stream(score, { body, chunkSize, airway: (s) => { frames.push(s); } })) { samples += chunk.length; times.push(samples); }
  const lens = new Set(frames.map((f) => f.length));
  const pre = (f) => 6 + 2 * (f[3] + f[4] + f[5]);
  const hasFrame = frames.filter((f) => f[pre(f) + 1] === 1).length;
  const counts = new Set(frames.map((f) => Array.from(f.subarray(pre(f) + 23, pre(f) + 35)).join(",")));
  console.log(`chunk ${chunkSize}: ${frames.length} frames for ${(samples / voice.sampleRate).toFixed(3)} s (score ${score.duration.toFixed(3)}), frame floats: ${[...lens].join("/")}, hasFrame ${hasFrame}/${frames.length}, distinct outline counts: ${counts.size}`);
  if (chunkSize === 512) {
    const f = frames[Math.floor(frames.length / 3)];
    console.log("sections ph/or/nose:", f[3], f[4], f[5], "velum port:", f[0].toFixed(3), "phLen/orLen:", f[1].toFixed(2), f[2].toFixed(2));
    console.log("outline counts + grid:", [...counts][0]);
    const p = pre(f); console.log("artic:", Array.from(f.subarray(p + 2, p + 19)).map((x) => x.toFixed(2)).join(" "), "body:", Array.from(f.subarray(p + 19, p + 23)).join(" "));
    console.log("first 5 pressures:", Array.from(f.subarray(6 + f[3] + f[4] + f[5], 6 + f[3] + f[4] + f[5] + 5)).map((x) => x.toFixed(0)).join(" "));
    // sample-level sync: does each frame belong to the end of its chunk? (frames.length === chunks)
    console.log("frames === chunks:", frames.length === times.length);
  }
}
// With a mood: the planned score includes the style, and rendering that score keeps its timing
const styled = voice.plan(TEXT, { body, rate: 1.2, style: deliver("sad") });
let n = 0; for (const c of voice.stream(styled, { body })) n += c.length;
console.log(`styled score ${styled.duration.toFixed(3)} s → audio ${(n / voice.sampleRate).toFixed(3)} s`);
// physical BodySpec passes through plan + stream(score)
const a = voice.render(voice.plan(TEXT, { body: { female: 1, tension: 0.9 } }), { body: { female: 1, tension: 0.9 } }).audio;
const b = voice.render(voice.plan(TEXT, { body: { female: 1 } }), { body: { female: 1 } }).audio;
let d = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) d = Math.max(d, Math.abs(a[i] - b[i]));
console.log("score path honours BodySpec tension: max diff", d.toFixed(3));
voice.free();

// Engine verification: loads the real CHIMERA WASM engine in Node (no browser)
// and checks that every setting the UI exposes actually changes the rendered audio.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createVoice } from "chimera-kit";

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve("chimera-kit/chimera.wasm"));
const wasm = await readFile(join(dist, "chimera.wasm"));
const dictionary = await readFile(join(dist, "cmudict.txt.gz"));

const t0 = performance.now();
const voice = await createVoice({ wasm, dictionary });
console.log(`engine loaded in ${(performance.now() - t0).toFixed(0)} ms, sampleRate=${voice.sampleRate}`);

const TEXT = "The birch canoe slid on the smooth planks.";
const stats = (audio) => {
  let peak = 0, sum = 0;
  for (const s of audio) { peak = Math.max(peak, Math.abs(s)); sum += s * s; }
  return { seconds: +(audio.length / voice.sampleRate).toFixed(3), peak: +peak.toFixed(3), rms: +Math.sqrt(sum / audio.length).toFixed(4) };
};
const diff = (a, b) => {
  if (a.length !== b.length) return `length ${a.length} vs ${b.length}`;
  let d = 0; for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i] - b[i]));
  return d === 0 ? "IDENTICAL" : `max sample diff ${d.toFixed(4)}`;
};

const base = voice.render(TEXT, { body: { female: 0, child: 0 } }).audio;
console.log("base", stats(base));
const cases = {
  "preset male == {}": [{ body: "male" }],
  "female": [{ body: { female: 1 } }],
  "preset female vs {female:1}": [{ body: "female" }, { body: { female: 1 } }],
  "child": [{ body: { child: 1 } }],
  "preset child vs {child:1}": [{ body: "child" }, { body: { child: 1 } }],
  "pitch +5st": [{ body: { pitch: 5 } }],
  "rate 1.5": [{ body: {}, rate: 1.5 }],
  "breathiness 0.8": [{ body: { breathiness: 0.8 } }],
  "tension 0.9": [{ body: { tension: 0.9 } }],
  "brightness 0.9": [{ body: { brightness: 0.9 } }],
  "fry 0.8": [{ body: { fry: 0.8 } }],
  "roughness 0.8": [{ body: { roughness: 0.8 } }],
  "size 1.2": [{ body: { size: 1.2 } }],
  "accent 0.6": [{ body: {}, accent: 0.6 }],
};
for (const [name, [opts, other]] of Object.entries(cases)) {
  const a = voice.render(TEXT, opts).audio;
  const b = other ? voice.render(TEXT, other).audio : base;
  console.log(name.padEnd(30), stats(a), diff(a, b));
}

// Emotion (style) + does body tension still apply when a style is used?
const { deliver } = await import("chimera-kit");
const happy = voice.render(TEXT, { body: {}, style: deliver("happy") }).audio;
console.log("happy".padEnd(30), stats(happy), diff(happy, base));
const happyTense = voice.render(TEXT, { body: { tension: 0.95 }, style: deliver("happy") }).audio;
console.log("happy + tension .95".padEnd(30), diff(happyTense, happy));
const happyBreath = voice.render(TEXT, { body: { breathiness: 0.9 }, style: deliver("happy") }).audio;
console.log("happy + breathiness .9".padEnd(30), diff(happyBreath, happy));
const happyRate = voice.render(TEXT, { body: {}, rate: 1.4, style: deliver("happy") }).audio;
console.log("happy + rate 1.4".padEnd(30), diff(happyRate, happy));

// Edge cases the UI must handle
for (const t of ["", "   ", "안녕하세요", "Hello 안녕 world", "1234 & %", "a".repeat(500)]) {
  try { const r = voice.render(t, {}); console.log(JSON.stringify(t.slice(0, 20)), "->", stats(r.audio)); }
  catch (e) { console.log(JSON.stringify(t.slice(0, 20)), "-> THROWS:", e.message); }
}

// The app's own pure utilities (Node 24 runs .ts files with type stripping)
const { encodeWav } = await import("../src/utils/wav.ts");
const { checkText } = await import("../src/utils/text.ts");
const wav = new DataView(encodeWav(base, voice.sampleRate));
const tag = (o) => String.fromCharCode(...[0, 1, 2, 3].map((i) => wav.getUint8(o + i)));
const wavOk = tag(0) === "RIFF" && tag(8) === "WAVE" && tag(36) === "data" && wav.getUint32(24, true) === 48000
  && wav.byteLength === 44 + base.length * 2 && wav.getInt16(44 + 2000 * 2, true) === Math.trunc(base[2000] < 0 ? base[2000] * 0x8000 : base[2000] * 0x7fff);
console.log("encodeWav".padEnd(30), wavOk ? "OK" : "FAIL", `${wav.byteLength} bytes`);
for (const t of ["", "안녕하세요", "Hello 안녕 world", "Hello world"]) {
  const r = checkText(t);
  console.log(`checkText ${JSON.stringify(t)}`.padEnd(30), r.error ? `error: ${r.error}` : r.warning ? `warning: ${r.warning}` : "ok");
}
voice.free();

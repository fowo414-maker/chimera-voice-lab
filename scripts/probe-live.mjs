// Probe the live instrument (chimera-kit/live) in Node by running its real AudioWorkletProcessor
// with stubbed worklet globals. Only for inspecting telemetry; the app uses createInstrument().
import { readFile } from "node:fs/promises";
let Processor;
const sent = [];
globalThis.sampleRate = 48000;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { onmessage: null, postMessage: (m) => sent.push(m) }; } };
globalThis.registerProcessor = (_n, C) => { Processor = C; };
await import("../node_modules/chimera-kit/dist/worklet-live.js");
const bytes = await readFile("node_modules/chimera-kit/dist/chimera.wasm");
const p = new Processor({ processorOptions: { bytes } });
while (!sent.some((m) => m.type === "ready")) await new Promise((r) => setTimeout(r, 10));
const send = (m) => p.port.onmessage({ data: m });
const out = new Float32Array(128);
let last = null;
const run = (blocks) => { let peak = 0; for (let i = 0; i < blocks; i++) { p.process([], [[out]]); for (const s of out) peak = Math.max(peak, Math.abs(s)); } last = [...sent].reverse().find((m) => m.type === "telemetry")?.data; return peak; };
const fmt = (a) => Array.from(a).map((x) => x.toFixed(2)).join(" ");
send({ type: "setBody", body: { female: 1, child: 0 } });
send({ type: "vowel", ipa: "a" }); send({ type: "noteOn", midi: 57 });
console.log("peak /a/:", run(400).toFixed(3));
const t = last;
for (const [k, v] of Object.entries(t)) console.log(" ", k.padEnd(14), v instanceof Float32Array ? `F32[${v.length}] ${fmt(v.slice(0, 6))}` : v.toFixed?.(3));
console.log("telemetry msgs per 400 blocks:", sent.filter((m) => m.type === "telemetry").length);
send({ type: "vowel", ipa: "i" }); run(200); console.log("artic /i/:", fmt(last.artic));
for (const v of ["e", "o", "u"]) { send({ type: "vowel", ipa: v }); run(200); console.log(`artic /${v}/:`, fmt(last.artic)); }
send({ type: "shape", values: { jaw: 2.0 } }); run(200); console.log("after shape jaw 2.0:", fmt(last.artic));
send({ type: "shape", values: { ttX: 7.0, ttY: 10.0 }, options: { tipFree: true } }); run(200); console.log("tip free:", fmt(last.artic));
send({ type: "source", values: { tension: 0.95, f0: 150 } }); run(200);
console.log("glottalArea min/max", Math.min(...last.glottalArea).toFixed(4), Math.max(...last.glottalArea).toFixed(4), "f0", last.f0.toFixed(1), "voicing", last.voicing.toFixed(2), "lung", last.lungPressure.toFixed(0));
send({ type: "vowel", ipa: "xx" }); run(2); console.log("bad vowel →", sent.filter((m) => m.type === "error").map((m) => m.message).join(" | "));
send({ type: "noteOff" }); console.log("after noteOff peak:", run(600).toFixed(4), "gate", last.gate.toFixed(2));
send({ type: "free" });

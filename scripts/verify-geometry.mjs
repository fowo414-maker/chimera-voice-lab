// Verifies the TypeScript port of CHIMERA's vocal-tract geometry (src/engine/anatomy/humanTract.ts)
// against frames computed by the real wasm engine: every `airway` frame carries the articulators
// the engine held AND the outlines it computed from them, so the port must reproduce the outlines.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createVoice } from "chimera-kit";
import { HumanVocalTract } from "../src/engine/anatomy/humanTract.ts";
import { decodeAirway } from "../src/engine/telemetry/telemetryDecoder.ts";

const dist = dirname(createRequire(import.meta.url).resolve("chimera-kit/chimera.wasm"));
const voice = await createVoice({ wasm: await readFile(join(dist, "chimera.wasm")), dictionary: await readFile(join(dist, "cmudict.txt.gz")) });
const TEXT = "Five fresh thieves curled around the old wagon, singing loudly. Bob knows?";
const OUT = ["outer", "inner", "tongue", "velum", "upperLip", "lowerLip", "upperTeeth", "lowerTeeth", "jawBone", "epiglottis", "nasalCavity"];
let worstAll = 0, frames = 0, layoutMismatch = 0;
for (const body of ["male", "female", "child"]) {
  const states = [];
  for (const _ of voice.stream(TEXT, { body, chunkSize: 1024, airway: (s) => states.push(s) }));
  let worst = 0, worstKey = "";
  for (const s of states) {
    const e = decodeAirway(s);
    if (!e) throw new Error("undecodable frame");
    const f = new HumanVocalTract(e.body).compute(e.artic);
    const cmp = (key, x, y) => { const d = Math.abs(x - y); if (d > worst) { worst = d; worstKey = key; } };
    for (const key of OUT) {
      if (f[key].length !== e.frame[key].length) { layoutMismatch++; worstKey = `${key} length ${f[key].length} vs ${e.frame[key].length}`; worst = Infinity; continue; }
      f[key].forEach((p, i) => { cmp(key, p.x, e.frame[key][i].x); cmp(key, p.y, e.frame[key][i].y); });
    }
    if (f.grid.length !== e.frame.grid.length) { layoutMismatch++; worst = Infinity; worstKey = "grid length"; continue; }
    f.grid.forEach((g, i) => { const h = e.frame.grid[i]; for (const k of ["d", "area", "s"]) cmp(`grid.${k}`, g[k], h[k]); cmp("grid.region", g.region, h.region); });
    for (const k of ["length", "pharynxLength", "teethS", "lipS", "velumPort", "lipArea", "tongueRadius", "splitIndex"]) cmp(k, f[k], e.frame[k]);
    frames++;
  }
  console.log(`${body.padEnd(7)} ${states.length} frames  max |port − engine| = ${worst.toExponential(2)} (at ${worstKey})`);
  worstAll = Math.max(worstAll, worst);
}
voice.free();
const ok = worstAll < 2e-3 && layoutMismatch === 0;
console.log(`${ok ? "PASS" : "FAIL"}: ${frames} frames, worst difference ${worstAll.toExponential(2)} (engine stores float32, so ~1e-5 is rounding)`);
process.exit(ok ? 0 : 1);

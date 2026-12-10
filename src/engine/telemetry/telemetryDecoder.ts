/**
 * TelemetryDecoder: reads the raw `airway(state)` Float32Array chimera-kit hands out after every
 * rendered chunk (layout: chimera-kit README "Watching the throat", Rust `Utterance::airway` +
 * `trace::append_geometry`; decoding follows chimera-kit's site/lib/chimera-visual/trace.ts, MIT).
 *
 *   [0] velum port area (cm²)  [1] pharynx length (cm)  [2] mouth length (cm)
 *   [3] nPh  [4] nOr  [5] nNose                       (section counts)
 *   areas[nPh+nOr+nNose] (cm²), then pressures[same] (dyn/cm², instantaneous)
 *   suffix d: [0] geometry version (1)  [1] hasFrame  [2..18] 17 articulators
 *             [19..22] body (scale, pharynx, tongueRadius, lipWidth)
 *             [23..33] 11 outline point counts  [34] grid sample count
 *             [35..48] 14 frame scalars, then outline x/y pairs, then 11 floats per grid sample
 *
 * Only `import type`: this module has no runtime dependencies (Node can run it for verification).
 */
import type { GridSample, HumanArtic, HumanFrame, Vec } from "../../vendor/chimera-visual/types";

export const ARTIC_KEYS = [
  "jaw", "tbX", "tbY", "ttX", "ttY", "ttCurl", "root", "lipAp", "lipProt", "lipWidth",
  "labiodental", "velum", "larynx", "epilarynx", "ventricular", "lateral", "dorsum",
] as const satisfies readonly (keyof HumanArtic)[];

const OUTLINES = [
  "outer", "inner", "tongue", "velum", "upperLip", "lowerLip", "upperTeeth", "lowerTeeth",
  "jawBone", "epiglottis", "nasalCavity",
] as const;

const SUFFIX_HEADER = 49; // floats before the outline points
const GRID_FLOATS = 11;

/** The acoustic tube at one instant: what the FDTD simulation actually computed. */
export interface TubeState {
  velumPort: number;
  pharynxLength: number;
  mouthLength: number;
  nPh: number;
  nOr: number;
  nNose: number;
  /** cm², glottis → lips, then the nose. A view into the frame (not a copy). */
  areas: Float32Array;
  /** Instantaneous pressure, dyn/cm², same order. A view into the frame. */
  pressures: Float32Array;
}

export interface AirwayBody {
  scale: number;
  pharynx: number;
  tongueRadius: number;
  lipWidth: number;
}

export interface DecodedAirway {
  tube: TubeState;
  artic: HumanArtic;
  body: AirwayBody;
  frame: HumanFrame;
}

/** Where the geometry suffix starts, or -1 when the prefix is malformed. */
export function suffixOffset(state: Float32Array): number {
  if (state.length < 6) return -1;
  const n = state[3] + state[4] + state[5];
  if (![state[3], state[4], state[5]].every((x) => Number.isInteger(x) && x >= 1 && x <= 4096)) return -1;
  return 6 + 2 * n;
}

export function decodeTube(state: Float32Array): TubeState | null {
  const base = suffixOffset(state);
  if (base < 0) return null;
  const n = state[3] + state[4] + state[5];
  return {
    velumPort: state[0],
    pharynxLength: state[1],
    mouthLength: state[2],
    nPh: state[3],
    nOr: state[4],
    nNose: state[5],
    areas: state.subarray(6, 6 + n),
    pressures: state.subarray(6 + n, 6 + 2 * n),
  };
}

export function decodeArtic(state: Float32Array): HumanArtic | null {
  const base = suffixOffset(state);
  if (base < 0 || state.length < base + 19 || state[base] !== 1) return null;
  const artic = {} as HumanArtic;
  ARTIC_KEYS.forEach((key, i) => {
    artic[key] = state[base + 2 + i];
  });
  return artic;
}

/** Full decode; null if the frame is malformed or carries no geometry. */
export function decodeAirway(state: Float32Array): DecodedAirway | null {
  const tube = decodeTube(state);
  const base = suffixOffset(state);
  if (!tube || base < 0) return null;
  const d = state.subarray(base);
  if (d.length < SUFFIX_HEADER || d[0] !== 1 || d[1] !== 1) return null;
  const counts = d.subarray(23, 35);
  for (const c of counts) if (!Number.isInteger(c) || c < 1 || c > 4096) return null;
  let points = 0;
  for (let i = 0; i < 11; i++) points += counts[i];
  const gridCount = counts[11];
  if (d.length !== SUFFIX_HEADER + 2 * points + GRID_FLOATS * gridCount) return null;

  const artic = decodeArtic(state)!;
  const body: AirwayBody = { scale: d[19], pharynx: d[20], tongueRadius: d[21], lipWidth: d[22] };
  let at = SUFFIX_HEADER;
  const point = (): Vec => {
    const p = { x: d[at], y: d[at + 1] };
    at += 2;
    return p;
  };
  const outlines = {} as Record<(typeof OUTLINES)[number], Vec[]>;
  OUTLINES.forEach((key, i) => {
    const pts: Vec[] = new Array(counts[i]);
    for (let p = 0; p < counts[i]; p++) pts[p] = point();
    outlines[key] = pts;
  });
  const grid: GridSample[] = new Array(gridCount);
  for (let g = 0; g < gridCount; g++) {
    const inner = point();
    const outer = point();
    const mid = point();
    grid[g] = { inner, outer, mid, d: d[at], area: d[at + 1], s: d[at + 2], region: d[at + 3] as GridSample["region"], ray: d[at + 4] };
    at += 5;
  }
  const frame: HumanFrame = {
    ...outlines,
    grid,
    glottis: { x: d[35], y: d[36] },
    length: d[37],
    pharynxLength: d[38],
    teethS: d[39],
    lipS: d[40],
    velumPort: d[41],
    lipArea: d[42],
    tongueCenter: { x: d[43], y: d[44] },
    tongueRadius: d[45],
    tip: { x: d[46], y: d[47] },
    splitIndex: d[48],
  };
  return { tube, artic, body, frame };
}

/**
 * Two frames can be blended value by value only if every array in them has the same length
 * (outline point counts vary with posture: measured 18 distinct layouts in one sentence).
 */
export function sameLayout(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  const base = suffixOffset(a);
  if (base < 0 || base !== suffixOffset(b)) return false;
  for (let i = base + 23; i < base + 35; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Indices that hold counts/labels, not continuous values: copied from the nearer frame. */
function discreteIndices(state: Float32Array): number[] {
  const base = suffixOffset(state);
  const idx = [3, 4, 5, base, base + 1, base + 48];
  for (let i = base + 23; i < base + 35; i++) idx.push(i);
  let points = 0;
  for (let i = 0; i < 11; i++) points += state[base + 23 + i];
  const gridStart = base + SUFFIX_HEADER + 2 * points;
  const gridCount = state[base + 34];
  for (let g = 0; g < gridCount; g++) idx.push(gridStart + g * GRID_FLOATS + 9); // region
  return idx;
}

/**
 * Writes the blend of frames `a` and `b` at `t` (0 = a, 1 = b) into `out` and returns it.
 * Frames with different layouts are not blended: the nearer one is copied. `out` is reused across
 * calls (re-allocated only when the frame size changes), so the 60 fps loop allocates no buffers.
 */
export function interpolateInto(out: Float32Array | null, a: Float32Array, b: Float32Array, t: number): Float32Array {
  const nearer = t < 0.5 ? a : b;
  const target = out && out.length === nearer.length ? out : new Float32Array(nearer.length);
  if (t <= 0 || t >= 1 || !sameLayout(a, b)) {
    target.set(nearer);
    return target;
  }
  for (let i = 0; i < a.length; i++) target[i] = a[i] + (b[i] - a[i]) * t;
  for (const i of discreteIndices(nearer)) target[i] = nearer[i];
  return target;
}

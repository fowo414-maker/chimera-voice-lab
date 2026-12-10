import type { HumanArtic, HumanFrame } from "../../vendor/chimera-visual/types";
import type { TractBody } from "./humanTract";

/**
 * Everything the tract view draws for one instant, in one shape for both modes.
 * Each field says where its numbers come from, so the UI can label estimates as estimates.
 */
export interface TractSnapshot {
  mode: "speech" | "manual";
  /** Midsagittal geometry. Speech: decoded from the engine's airway state. Manual: the verified
   *  TS port of the engine's geometry, fed the articulators the live engine reports. */
  frame: HumanFrame;
  artic: HumanArtic;
  body: TractBody;
  nPh: number;
  nOr: number;
  /** Acoustic lengths of the pharynx and mouth tubes (cm): maps sections onto the centreline. */
  phLen: number;
  orLen: number;
  /** Cross-section areas (cm²) of the pharynx + mouth sections, glottis → lips. Engine data. */
  areas: Float32Array;
  /** Nose sections (cm²), velum → nostrils; empty when the engine does not report them. */
  noseAreas: Float32Array;
  /** Velopharyngeal port (cm²). Engine data. */
  velumPort: number;
  /** Per pharynx + mouth section (dyn/cm²). */
  pressure: Float32Array;
  /** "mean": windowed mean of the engine's instantaneous pressures (the aerodynamic pressure that
   *  builds behind a closure). "acoustic": the engine's own RMS sound pressure. */
  pressureKind: "mean" | "acoustic";
  /** Volume flow per pharynx + mouth section (cm³/s), and through the nose. */
  flow: Float32Array;
  nasalFlow: number;
  /** false: the engine's flow telemetry (Manual). true: estimated (Speech; see airflowModel.ts). */
  flowEstimated: boolean;
  glottis: GlottisState;
  /** Turbulence source (Manual: from the engine); null when not reported. */
  noise: { level: number; node: number } | null;
}

export interface GlottisState {
  /** 0..1: how strongly the folds vibrate. */
  vibration: number;
  /** 0..1: resting separation of the folds (0 adducted for voicing, 1 wide open for breathing). */
  abduction: number;
  /** Fundamental frequency in Hz (0 when unvoiced/unknown). */
  f0: number;
  /** Real glottal area over the last ~5 ms (cm², Manual only). */
  waveform: Float32Array | null;
  /** true when the fold motion is drawn from a schematic model rather than measured. */
  schematic: boolean;
}

/** s-position (cm from the glottis) of each pharynx + mouth section's centre (as Chimera's analysis.ts). */
export function sectionS(nPh: number, nOr: number, phLen: number, orLen: number, out?: Float64Array): Float64Array {
  const s = out && out.length === nPh + nOr ? out : new Float64Array(nPh + nOr);
  for (let i = 0; i < nPh; i++) s[i] = ((i + 0.5) / nPh) * phLen;
  for (let i = 0; i < nOr; i++) s[nPh + i] = phLen + ((i + 0.5) / nOr) * orLen;
  return s;
}

/** Value of the section nearest to s. */
export function valueAtS(values: ArrayLike<number>, nodeS: Float64Array, s: number): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < nodeS.length; i++) {
    const d = Math.abs(nodeS[i] - s);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return values[best] ?? 0;
}

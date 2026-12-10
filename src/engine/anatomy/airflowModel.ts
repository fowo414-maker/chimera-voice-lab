/**
 * Speech-mode airflow ESTIMATE.
 *
 * chimera-kit's `airway` state (the only per-instant data an utterance exposes) carries areas and
 * pressures but no flow, glottal area or lung pressure. Flow is therefore estimated with the
 * standard steady-flow model of speech aerodynamics: orifices in series, each obeying Bernoulli,
 *
 *     P_lung = ½ρU² · Σ 1/Aᵢ²     →     U = √(2·P_lung/ρ) / √(Σ 1/Aᵢ²)
 *
 * with Aᵢ = glottis, narrowest pharynx section, and (narrowest mouth section ∥ velum port),
 * the last two in parallel because the nose branches off at the velum.
 *
 *   engine data:  every tract area, the velum port area, the pressure behind closures
 *   estimated:    P_lung (the highest pressure the engine built behind a closure in this utterance,
 *                 since a sealed tract equalizes with the lungs; else 8 cmH₂O, the live engine's
 *                 value), glottal area (by phonation type, from the live engine's measured
 *                 values), ρ = 1.14·10⁻³ g/cm³.
 *
 * Checked against real engine states by scripts/verify-telemetry.mjs: closures → U = 0 (the
 * engine's own pressure rises to 6–9·10³ dyn/cm² there); /s/ → ≈ 450 cm³/s; vowels ≈ 250 cm³/s;
 * /m/ → all of it through the nose: the usual ranges of speech aerodynamics.
 */
export const RHO_AIR = 0.00114;
/** 8 cmH₂O: what chimera-kit's live engine reports as `lungPressure` while a note sounds. */
export const DEFAULT_LUNG_PRESSURE = 8 * 980.665;

/**
 * Glottal areas (cm²) by phonation: an ESTIMATE for Speech Mode, where the utterance API does not
 * report the glottis. Taken from the live engine's own glottalArea telemetry (scripts/probe-live):
 * voiced it swings 0.015–0.158 cm² (mean ≈ 0.07); unvoiced it holds 0.23 cm².
 */
export const GLOTTAL_AREA = { voiced: 0.07, voiceless: 0.23, aspirate: 0.3 } as const;

export interface FlowEstimate {
  /** Through the glottis and pharynx (cm³/s). */
  total: number;
  /** Through the mouth. */
  oral: number;
  /** Through the velum port and nose. */
  nasal: number;
}

export function estimateFlow(
  areas: ArrayLike<number>,
  nPh: number,
  nOr: number,
  velumPort: number,
  glottalArea: number,
  lungPressure: number,
  out: FlowEstimate = { total: 0, oral: 0, nasal: 0 },
): FlowEstimate {
  let ph = Infinity;
  for (let i = 0; i < nPh; i++) ph = Math.min(ph, areas[i]);
  let or = Infinity;
  for (let i = nPh; i < nPh + nOr; i++) or = Math.min(or, areas[i]);
  const port = Math.max(0, velumPort);
  const downstream = Math.max(0, or) + port;
  if (!(glottalArea > 0) || !(ph > 1e-4) || !(downstream > 1e-4) || !(lungPressure > 0)) {
    out.total = out.oral = out.nasal = 0;
    return out;
  }
  const resistance = 1 / glottalArea ** 2 + 1 / ph ** 2 + 1 / downstream ** 2;
  const total = Math.sqrt((2 * lungPressure) / RHO_AIR) / Math.sqrt(resistance);
  out.total = total;
  out.nasal = (total * port) / downstream; // parallel orifices share flow by area
  out.oral = total - out.nasal;
  return out;
}

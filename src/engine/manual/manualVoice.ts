import { type ArticValues, createInstrument, type Instrument, type LiveTelemetry, type SourceValues } from "chimera-kit/live";
import wasmUrl from "chimera-kit/chimera.wasm?url";
import workletUrl from "chimera-kit/worklet-live.js?url";
import type { HumanArtic } from "../../vendor/chimera-visual/types";
import { BODIES, HumanVocalTract } from "../anatomy/humanTract";
import type { TractSnapshot } from "../anatomy/tractSnapshot";
import { ARTIC_KEYS } from "../telemetry/telemetryDecoder";

export type ManualBody = "male" | "female" | "child";

/** The vowels the live engine accepts by IPA (verified: a i e o u). */
export const MANUAL_VOWELS = ["a", "i", "u", "e", "o"] as const;
export type ManualVowel = (typeof MANUAL_VOWELS)[number];

/**
 * Manual Mode's engine: chimera-kit's live instrument (`chimera-kit/live`), an AudioWorklet that
 * runs the same CHIMERA physical model continuously and takes mouth shapes as they change.
 *
 * Separate from Speech Mode on purpose: different engine instance (a worklet, not the utterance
 * worker), different control (articulator targets + a held note instead of text), different
 * state (live telemetry instead of a recorded timeline). It shares only the AudioContext and the
 * analyser, so the existing oscilloscope/spectrum show its sound too.
 *
 * What the engine reports (~47 times a second) and how it is used:
 *   artic (17)          → the TS port of the engine's geometry → outlines and grid   (real input)
 *   pharynx/mouthAreas  → airway areas                                                (real)
 *   pressureRms         → acoustic pressure per section                               (real)
 *   flow                → volume flow per section                                     (real)
 *   glottalArea (256)   → the vocal folds' opening over the last ~5 ms                 (real)
 *   f0, voicing, velumPortArea, noiseLevel/noiseNode                                   (real)
 */
export class ManualVoice {
  #instrument: Instrument | null = null;
  #tract: HumanVocalTract;
  #bodyName: ManualBody;
  #disposed = false;
  #sounding = false;
  #artic = {} as HumanArtic;
  #lastTelemetry: LiveTelemetry | null = null;
  #lastSnapshot: TractSnapshot | null = null;
  #glottis = new Float32Array(256);

  constructor(body: ManualBody) {
    this.#bodyName = body;
    this.#tract = new HumanVocalTract(BODIES[body]);
  }

  get ready(): boolean {
    return this.#instrument !== null;
  }

  get sounding(): boolean {
    return this.#sounding;
  }

  get tract(): HumanVocalTract {
    return this.#tract;
  }

  async init(context: AudioContext, destination: AudioNode, onError: (message: string) => void): Promise<void> {
    const startBody = this.#bodyName;
    const instrument = await createInstrument({
      context,
      destination,
      body: startBody,
      wasm: new URL(wasmUrl, window.location.href).href,
      worklet: new URL(workletUrl, window.location.href).href,
      onError: (message) => onError(message.replace(/^chimera-kit:\s*/, "")),
    });
    if (this.#disposed) {
      instrument.free();
      return;
    }
    this.#instrument = instrument;
    // the body may have been changed while the worklet loaded (setBody had no instrument then)
    if (this.#bodyName !== startBody) instrument.setBody(this.#bodyName);
    instrument.vowel("a");
  }

  setBody(body: ManualBody): void {
    if (body === this.#bodyName) return;
    this.#bodyName = body;
    this.#tract = new HumanVocalTract(BODIES[body]);
    this.#lastSnapshot = null;
    this.#instrument?.setBody(body);
  }

  vowel(ipa: ManualVowel): void {
    this.#instrument?.vowel(ipa);
  }

  shape(values: ArticValues): void {
    this.#instrument?.shape(values);
  }

  source(values: SourceValues): void {
    this.#instrument?.source(values);
  }

  /** Starts (or re-pitches) a held note; MIDI may be fractional. */
  phonate(midi: number): void {
    const instrument = this.#instrument;
    if (!instrument) return;
    if (this.#sounding) instrument.bend(midi);
    else instrument.noteOn(midi);
    this.#sounding = true;
  }

  silence(): void {
    this.#instrument?.noteOff();
    this.#sounding = false;
  }

  dispose(): void {
    this.#disposed = true;
    this.#instrument?.free(); // disconnects the node and frees the engine (the shared context stays)
    this.#instrument = null;
    this.#sounding = false;
  }

  /** The newest telemetry as a TractSnapshot (geometry recomputed only when telemetry changes). */
  snapshot(): TractSnapshot | null {
    const t = this.#instrument?.telemetry() ?? null;
    if (!t || t.artic.length < ARTIC_KEYS.length) return this.#lastSnapshot;
    if (t === this.#lastTelemetry && this.#lastSnapshot) return this.#lastSnapshot;
    this.#lastTelemetry = t;
    ARTIC_KEYS.forEach((key, i) => (this.#artic[key] = t.artic[i]));
    const artic = { ...this.#artic };
    const frame = this.#tract.compute(artic);
    const nPh = t.pharynxAreas.length;
    const nOr = t.mouthAreas.length;
    const areas = new Float32Array(nPh + nOr);
    areas.set(t.pharynxAreas, 0);
    areas.set(t.mouthAreas, nPh);
    // flow arrives per pharynx + mouth section; what enters the velum junction and does not
    // continue into the mouth leaves through the nose (conservation at the junction).
    const flow = t.flow.length === nPh + nOr ? t.flow : new Float32Array(nPh + nOr);
    const nasalFlow = t.velumPortArea > 0.005 && nPh > 0 ? Math.max(0, flow[nPh - 1] - flow[nPh]) : 0;
    if (t.glottalArea.length === this.#glottis.length) this.#glottis.set(t.glottalArea);
    else this.#glottis = t.glottalArea.slice();
    let maxArea = 0;
    let meanArea = 0;
    for (const a of this.#glottis) {
      maxArea = Math.max(maxArea, a);
      meanArea += a;
    }
    meanArea /= Math.max(1, this.#glottis.length);
    const voiced = t.voicing > 0.3 && t.gate > 0.05;
    this.#lastSnapshot = {
      mode: "manual",
      frame,
      artic,
      body: this.#tract.body,
      nPh,
      nOr,
      phLen: t.pharynxLength,
      orLen: t.mouthLength,
      areas,
      noseAreas: new Float32Array(0),
      velumPort: t.velumPortArea,
      pressure: t.pressureRms.length === nPh + nOr ? t.pressureRms : new Float32Array(nPh + nOr),
      pressureKind: "acoustic",
      flow,
      nasalFlow,
      flowEstimated: false,
      glottis: {
        vibration: voiced ? Math.min(1, maxArea / 0.16) : 0,
        abduction: voiced ? 0 : Math.min(1, meanArea / 0.3),
        f0: voiced ? t.f0 : 0,
        waveform: this.#glottis,
        schematic: false,
      },
      noise: t.noiseLevel > 1 && t.noiseNode >= 0 ? { level: t.noiseLevel, node: t.noiseNode } : null,
    };
    return this.#lastSnapshot;
  }
}

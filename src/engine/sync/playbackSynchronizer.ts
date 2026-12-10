import type { Score } from "chimera-kit";
import { DEFAULT_LUNG_PRESSURE, estimateFlow, type FlowEstimate, GLOTTAL_AREA } from "../anatomy/airflowModel";
import { phoneInfo } from "../anatomy/phonetics";
import type { TractSnapshot } from "../anatomy/tractSnapshot";
import { decodeAirway, interpolateInto } from "../telemetry/telemetryDecoder";
import type { TelemetryTrack } from "../telemetry/telemetryTrack";

/** Where playback is in the score: what the inspector and the timeline show. */
export interface SpeechPosition {
  time: number;
  /** Index into score.sounds, or -1 before/after them. */
  sound: number;
  /** Index into score.words, or -1 between words. */
  word: number;
  /** 0..1 through the current sound. */
  progress: number;
  /** Planned fundamental frequency at this time (Hz), from the score's pitch curve. */
  f0: number;
}

/** Index of the span containing t (spans sorted, non-overlapping), or -1. */
export function spanAt(spans: readonly { t0: number; t1: number }[], t: number): number {
  let lo = 0;
  let hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (t < spans[mid].t0) hi = mid - 1;
    else if (t >= spans[mid].t1) lo = mid + 1;
    else return mid;
  }
  return -1;
}

/** A score curve: [seconds, value] points, linear between them, held past the ends. */
export function curveAt(curve: readonly [number, number][], t: number): number {
  if (curve.length === 0) return 0;
  if (t <= curve[0][0]) return curve[0][1];
  const last = curve[curve.length - 1];
  if (t >= last[0]) return last[1];
  let lo = 0;
  let hi = curve.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (curve[mid][0] <= t) lo = mid;
    else hi = mid;
  }
  const [t0, v0] = curve[lo];
  const [t1, v1] = curve[hi];
  return t1 > t0 ? v0 + ((v1 - v0) * (t - t0)) / (t1 - t0) : v0;
}

/**
 * Speech Mode's link between the audio and the picture.
 *
 *   audio clock (player.heardPosition, latency-compensated, any speed/loop)
 *     → the two airway states around that time (TelemetryTrack.locate)
 *     → blended value by value into one reused buffer (when their layouts match)
 *     → decoded into geometry + tube areas + pressures   (TelemetryDecoder)
 *     → TractSnapshot for the renderer, SpeechPosition for the inspector/timeline
 *
 * Nothing here keeps its own clock: pause, stop, replay, seek, speed and looping all act on the
 * player, and the picture follows from whatever time the player reports.
 */
export class PlaybackSynchronizer {
  readonly score: Score;
  readonly track: TelemetryTrack;
  /** Estimated lung pressure (dyn/cm²): see airflowModel.ts. */
  readonly lungPressure: number;
  readonly lungPressureMeasured: boolean;

  #blend: Float32Array | null = null;
  #pressure: Float32Array;
  #flow: Float32Array;
  #flowEstimate: FlowEstimate = { total: 0, oral: 0, nasal: 0 };
  #lastSnapshot: TractSnapshot | null = null;
  #lastKey = "";

  constructor(score: Score, track: TelemetryTrack) {
    this.score = score;
    this.track = track;
    const sections = this.#tractSections();
    this.#pressure = new Float32Array(sections);
    this.#flow = new Float32Array(sections);
    // A sealed tract (a stop closure) equalizes with the lungs: the highest pressure the engine
    // built behind a closure is the best available measure of the lung pressure it used.
    let peak = 0;
    for (let k = 0; k < track.length; k++) for (let s = 0; s < sections; s++) peak = Math.max(peak, track.pressure(k, s).mean);
    this.lungPressureMeasured = peak > 3000;
    this.lungPressure = this.lungPressureMeasured ? Math.min(peak, 20000) : DEFAULT_LUNG_PRESSURE;
  }

  get duration(): number {
    return this.score.duration;
  }

  #tractSections(): number {
    const f = this.track.frames[0];
    return f ? f[3] + f[4] : 0;
  }

  position(time: number): SpeechPosition {
    const { sounds, words = [] } = this.score;
    const sound = spanAt(sounds, time);
    const word = spanAt(words, time);
    const s = sound >= 0 ? sounds[sound] : null;
    return {
      time,
      sound,
      word,
      progress: s ? Math.min(1, (time - s.t0) / Math.max(1e-6, s.t1 - s.t0)) : 0,
      f0: curveAt(this.score.pitch, time),
    };
  }

  /** The tract at `time` (seconds of the audio). Reuses buffers; null before any state exists. */
  snapshot(time: number): TractSnapshot | null {
    const track = this.track;
    if (track.length === 0) return null;
    const { i, j, alpha } = track.locate(time);
    const key = `${i}:${j}:${alpha.toFixed(4)}`;
    if (key === this.#lastKey && this.#lastSnapshot) return this.#lastSnapshot;
    this.#blend = interpolateInto(this.#blend, track.frames[i], track.frames[j], alpha);
    const decoded = decodeAirway(this.#blend);
    if (!decoded) return this.#lastSnapshot;
    const { tube, frame, artic, body } = decoded;
    const n = tube.nPh + tube.nOr;

    // pressures: the windowed mean (aerodynamic) pressure, blended like the frame
    if (this.#pressure.length !== n) this.#pressure = new Float32Array(n);
    if (this.#flow.length !== n) this.#flow = new Float32Array(n);
    if (track.sections === tube.nPh + tube.nOr + tube.nNose) {
      for (let s = 0; s < n; s++) this.#pressure[s] = track.pressure(i, s).mean * (1 - alpha) + track.pressure(j, s).mean * alpha;
    }

    // phonation from the score's sound at this time (the airway state does not include the glottis)
    const pos = this.position(time);
    const ipa = pos.sound >= 0 ? this.score.sounds[pos.sound].sound : "_";
    const info = phoneInfo(ipa);
    const silent = info.manner === "silence";
    const glottalArea = silent ? 0 : ipa === "h" ? GLOTTAL_AREA.aspirate : info.voiced ? GLOTTAL_AREA.voiced : GLOTTAL_AREA.voiceless;
    // How strongly the folds vibrate: the engine's acoustic pressure just above the glottis
    // (real data) for a phone that is voiced.
    const acoustic = track.sections ? track.pressure(i, 0).acoustic * (1 - alpha) + track.pressure(j, 0).acoustic * alpha : 0;
    const vibration = info.voiced && !silent ? Math.min(1, acoustic / 1200) : 0;

    const flow = estimateFlow(tube.areas, tube.nPh, tube.nOr, tube.velumPort, glottalArea, this.lungPressure, this.#flowEstimate);
    this.#flow.fill(flow.total, 0, tube.nPh);
    this.#flow.fill(flow.oral, tube.nPh, n);

    const snapshot: TractSnapshot = {
      mode: "speech",
      frame,
      artic,
      body,
      nPh: tube.nPh,
      nOr: tube.nOr,
      phLen: tube.pharynxLength,
      orLen: tube.mouthLength,
      areas: tube.areas.subarray(0, n),
      noseAreas: tube.areas.subarray(n),
      velumPort: tube.velumPort,
      pressure: this.#pressure,
      pressureKind: "mean",
      flow: this.#flow,
      nasalFlow: flow.nasal,
      flowEstimated: true,
      glottis: {
        vibration,
        abduction: silent ? 0.85 : ipa === "h" ? 0.7 : info.voiced ? 0 : 0.5,
        f0: info.voiced && !silent ? pos.f0 : 0,
        waveform: null,
        schematic: true,
      },
      noise: null,
    };
    this.#lastKey = key;
    this.#lastSnapshot = snapshot;
    return snapshot;
  }
}

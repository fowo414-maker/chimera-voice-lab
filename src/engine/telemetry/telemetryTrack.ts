import { suffixOffset } from "./telemetryDecoder";

/**
 * Every airway state of one rendering, on the audio's own timeline.
 *
 * State k was read right after the chunk that ended at sample `ends[k]`, so it describes the
 * tract at time ends[k] / sampleRate. Frames are kept as views into the batch buffers the worker
 * transferred (no copies).
 *
 * Pressure: the engine reports each section's *instantaneous* pressure at that moment. One snapshot
 * mixes the slow (aerodynamic) pressure with the audio-rate acoustic wave, so after the rendering
 * finishes, each frame also gets, per section, over a ±WINDOW_S window of snapshots:
 *   - mean pressure  → the quasi-static pressure that drives airflow (builds up behind a closure)
 *   - RMS around it  → the acoustic (sound) pressure level
 * Snapshots are ~10.7 ms apart, far slower than the wave, so they sample it at effectively
 * random phases: their mean and spread estimate the two components statistically.
 */
export class TelemetryTrack {
  readonly sampleRate: number;
  readonly frames: Float32Array[] = [];
  /** Time (s) of each frame. */
  times: Float64Array = new Float64Array(0);
  private endsList: number[] = [];
  /** frames × sections, filled by `finish()`. */
  meanPressure: Float32Array = new Float32Array(0);
  acousticPressure: Float32Array = new Float32Array(0);
  /** Section count (constant within a rendering: one body). */
  sections = 0;

  static readonly WINDOW_S = 0.02;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
  }

  get length(): number {
    return this.frames.length;
  }

  get duration(): number {
    return this.times.length ? this.times[this.times.length - 1] : 0;
  }

  addBatch(buffer: Float32Array, lengths: Uint32Array, ends: Float64Array): void {
    let offset = 0;
    for (let i = 0; i < lengths.length; i++) {
      this.frames.push(buffer.subarray(offset, offset + lengths[i]));
      this.endsList.push(ends[i]);
      offset += lengths[i];
    }
  }

  /** Builds the time index and the pressure statistics. Call once, after the last batch. */
  finish(): void {
    this.times = Float64Array.from(this.endsList, (e) => e / this.sampleRate);
    this.endsList = [];
    const n = this.frames.length;
    if (n === 0) return;
    const first = this.frames[0];
    const sections = first[3] + first[4] + first[5];
    if (!this.frames.every((f) => suffixOffset(f) >= 0 && f[3] + f[4] + f[5] === sections)) return;
    this.sections = sections;
    const mean = new Float32Array(n * sections);
    const rms = new Float32Array(n * sections);
    const half = Math.max(1, Math.round(TelemetryTrack.WINDOW_S / (this.duration / n)));
    const p0 = 6 + sections; // pressures start after the areas
    for (let k = 0; k < n; k++) {
      const lo = Math.max(0, k - half);
      const hi = Math.min(n - 1, k + half);
      const count = hi - lo + 1;
      for (let s = 0; s < sections; s++) {
        let sum = 0;
        for (let q = lo; q <= hi; q++) sum += this.frames[q][p0 + s];
        const m = sum / count;
        let sq = 0;
        for (let q = lo; q <= hi; q++) {
          const d = this.frames[q][p0 + s] - m;
          sq += d * d;
        }
        mean[k * sections + s] = m;
        rms[k * sections + s] = Math.sqrt(sq / count);
      }
    }
    this.meanPressure = mean;
    this.acousticPressure = rms;
  }

  /**
   * The two frames around time t and the blend between them: frames[i] at times[i] ≤ t <
   * times[i+1], alpha ∈ [0, 1). Before the first frame: (0, 0, 0).
   */
  locate(t: number): { i: number; j: number; alpha: number } {
    const times = this.times;
    const n = times.length;
    if (n === 0 || t <= times[0]) return { i: 0, j: 0, alpha: 0 };
    if (t >= times[n - 1]) return { i: n - 1, j: n - 1, alpha: 0 };
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid;
      else hi = mid;
    }
    return { i: lo, j: hi, alpha: (t - times[lo]) / (times[hi] - times[lo]) };
  }

  /** Mean / acoustic pressure of section `s` at frame `i`. */
  pressure(i: number, s: number): { mean: number; acoustic: number } {
    const at = i * this.sections + s;
    return { mean: this.meanPressure[at] ?? 0, acoustic: this.acousticPressure[at] ?? 0 };
  }
}

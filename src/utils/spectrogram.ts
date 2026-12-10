/**
 * Short-time Fourier transform of a whole utterance, for the spectrogram view.
 * (The live spectrum uses the browser's AnalyserNode instead; this runs once per rendering.)
 */

/** In-place iterative radix-2 FFT. `re` and `im` have the same power-of-two length. */
export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  // Butterflies
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const cos = Math.cos(step * k);
        const sin = Math.sin(step * k);
        const a = start + k;
        const b = a + half;
        const tr = re[b] * cos - im[b] * sin;
        const ti = re[b] * sin + im[b] * cos;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

export interface Spectrogram {
  /** frames × bins magnitudes in dB, row-major by frame. */
  db: Float32Array;
  frames: number;
  bins: number;
  /** Hz covered by the bins (0 .. maxHz). */
  maxHz: number;
}

/**
 * @param frames number of time columns to compute
 * @param maxHz  highest frequency kept (speech formants live below ~8 kHz)
 */
export function computeSpectrogram(
  samples: Float32Array,
  sampleRate: number,
  frames: number,
  size = 1024,
  maxHz = 8000,
): Spectrogram {
  const bins = Math.min(size / 2, Math.ceil((maxHz / sampleRate) * size));
  const db = new Float32Array(frames * bins);
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  // Hann window: tapers each frame's edges to reduce spectral leakage.
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));

  const hop = Math.max(1, (samples.length - size) / Math.max(1, frames - 1));
  for (let f = 0; f < frames; f++) {
    const start = Math.round(f * hop);
    for (let i = 0; i < size; i++) {
      const s = samples[start + i] ?? 0;
      re[i] = s * window[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let b = 0; b < bins; b++) {
      const magnitude = Math.hypot(re[b], im[b]) / (size / 4);
      db[f * bins + b] = 20 * Math.log10(magnitude + 1e-9);
    }
  }
  return { db, frames, bins, maxHz: (bins * sampleRate) / size };
}

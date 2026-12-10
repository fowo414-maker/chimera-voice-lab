/**
 * Encodes mono float samples as a 16-bit PCM WAV file.
 *
 * Layout (44-byte header, little-endian):
 *   "RIFF" <file size - 8> "WAVE"
 *   "fmt " 16 <format=1 PCM> <channels> <sampleRate> <byteRate> <blockAlign> <bitsPerSample>
 *   "data" <data size> <samples...>
 */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const channels = 1;
  const bytesPerSample = 2;
  const blockAlign = channels * bytesPerSample;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true);
  ascii(36, "data");
  view.setUint32(40, dataSize, true);

  // Float [-1, 1] → signed 16-bit. Samples are "nominally" within ±1, so clamp.
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

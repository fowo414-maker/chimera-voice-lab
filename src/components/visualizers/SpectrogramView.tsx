import { useCallback, useEffect, useMemo, useRef } from "react";
import type { AudioPlayer } from "../../engine/audioPlayer";
import { useAnimationFrame } from "../../hooks/useAnimationFrame";
import { useResizeRedraw } from "../../hooks/useResizeRedraw";
import type { PlaybackState } from "../../types/voice";
import { CANVAS_THEME as T, prepareCanvas } from "../../utils/canvas";
import { computeSpectrogram } from "../../utils/spectrogram";

const FRAMES = 480;
const FLOOR_DB = -90;
const CEIL_DB = -15;

/** Black → teal → white: one hue, so the single accent color is respected. */
function color(t: number): [number, number, number] {
  if (t < 0.6) {
    const k = t / 0.6;
    return [14 + (46 - 14) * k, 15 + (196 - 15) * k, 16 + (182 - 16) * k];
  }
  const k = (t - 0.6) / 0.4;
  return [46 + (240 - 46) * k, 196 + (255 - 196) * k, 182 + (250 - 182) * k];
}

/**
 * Spectrogram of the whole utterance (time → x, frequency → y, energy → brightness).
 * The bright bands that bend between vowels are formants: resonances of the simulated vocal
 * tract moving as the tongue, jaw and lips move.
 */
export function SpectrogramView({
  audio,
  sampleRate,
  player,
  playback,
}: {
  audio: Float32Array | null;
  sampleRate: number;
  player: AudioPlayer;
  playback: PlaybackState;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Computed once per rendering into an offscreen image; drawing then only scales it.
  const image = useMemo(() => {
    if (!audio || audio.length === 0) return null;
    const spec = computeSpectrogram(audio, sampleRate, FRAMES);
    const offscreen = document.createElement("canvas");
    offscreen.width = spec.frames;
    offscreen.height = spec.bins;
    const ctx = offscreen.getContext("2d");
    if (!ctx) return null;
    const pixels = ctx.createImageData(spec.frames, spec.bins);
    for (let f = 0; f < spec.frames; f++) {
      for (let b = 0; b < spec.bins; b++) {
        const t = Math.min(1, Math.max(0, (spec.db[f * spec.bins + b] - FLOOR_DB) / (CEIL_DB - FLOOR_DB)));
        const [r, g, bl] = color(t);
        const i = ((spec.bins - 1 - b) * spec.frames + f) * 4; // low frequencies at the bottom
        pixels.data[i] = r;
        pixels.data[i + 1] = g;
        pixels.data[i + 2] = bl;
        pixels.data[i + 3] = 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return { canvas: offscreen, maxHz: spec.maxHz, duration: audio.length / sampleRate };
  }, [audio, sampleRate]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prepared = prepareCanvas(canvas);
    if (!prepared) return;
    const { ctx, width, height } = prepared;
    ctx.fillStyle = T.background;
    ctx.fillRect(0, 0, width, height);
    if (!image) return;

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(image.canvas, 0, 0, width, height);

    ctx.font = T.font;
    ctx.textAlign = "left";
    for (const hz of [1000, 2000, 4000, 6000]) {
      if (hz > image.maxHz) continue;
      const y = Math.round(height - (hz / image.maxHz) * height) + 0.5;
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(0, y, width, 1);
      ctx.fillStyle = T.label;
      ctx.fillText(`${hz / 1000}k`, 4, y - 3);
    }

    const position = player.position;
    if (position > 0 || playback === "playing") {
      ctx.fillStyle = T.playhead;
      ctx.fillRect(Math.round((position / image.duration) * width), 0, 1, height);
    }
  }, [image, player, playback]);

  useEffect(draw, [draw]);
  useResizeRedraw(canvasRef, draw);
  useAnimationFrame(draw, playback === "playing");

  return <canvas ref={canvasRef} className="viz" role="img" aria-label="Spectrogram of the synthesized speech" />;
}

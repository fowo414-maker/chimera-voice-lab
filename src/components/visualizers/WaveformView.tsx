import { useCallback, useEffect, useRef } from "react";
import type { AudioPlayer } from "../../engine/audioPlayer";
import { useAnimationFrame } from "../../hooks/useAnimationFrame";
import { useResizeRedraw } from "../../hooks/useResizeRedraw";
import type { PlaybackState } from "../../types/voice";
import { CANVAS_THEME as T, prepareCanvas } from "../../utils/canvas";
import { formatTime } from "../../utils/format";

interface WaveformViewProps {
  audio: Float32Array | null;
  sampleRate: number;
  player: AudioPlayer;
  playback: PlaybackState;
}

const TICK_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60];

/** Min/max of the samples under each pixel column: the classic DAW waveform. */
function computePeaks(audio: Float32Array, columns: number) {
  const min = new Float32Array(columns);
  const max = new Float32Array(columns);
  const per = audio.length / columns;
  for (let x = 0; x < columns; x++) {
    let lo = 0;
    let hi = 0;
    const end = Math.min(audio.length, Math.floor((x + 1) * per));
    for (let i = Math.floor(x * per); i < end; i++) {
      const s = audio[i];
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
    min[x] = lo;
    max[x] = hi;
  }
  return { min, max };
}

/** The whole rendered utterance, with a playhead that follows the real playback position. */
export function WaveformView({ audio, sampleRate, player, playback }: WaveformViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const peaksRef = useRef<{ audio: Float32Array; width: number; min: Float32Array; max: Float32Array } | null>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prepared = prepareCanvas(canvas);
    if (!prepared) return;
    const { ctx, width, height } = prepared;
    const mid = height / 2;

    ctx.fillStyle = T.background;
    ctx.fillRect(0, 0, width, height);

    if (!audio || audio.length === 0) {
      ctx.strokeStyle = T.axis;
      ctx.beginPath();
      ctx.moveTo(0, mid + 0.5);
      ctx.lineTo(width, mid + 0.5);
      ctx.stroke();
      ctx.fillStyle = T.label;
      ctx.font = T.font;
      ctx.textAlign = "center";
      ctx.fillText("No audio yet — press Speak", width / 2, mid - 8);
      return;
    }

    const duration = audio.length / sampleRate;
    const columns = Math.max(1, Math.floor(width));
    if (peaksRef.current?.audio !== audio || peaksRef.current.width !== columns) {
      peaksRef.current = { audio, width: columns, ...computePeaks(audio, columns) };
    }
    const { min, max } = peaksRef.current;

    // Time grid
    const step = TICK_STEPS.find((s) => (s / duration) * width >= 70) ?? 60;
    ctx.font = T.font;
    ctx.textAlign = "left";
    for (let t = 0; t <= duration; t += step) {
      const x = Math.round((t / duration) * width) + 0.5;
      ctx.fillStyle = T.grid;
      ctx.fillRect(x, 0, 1, height);
      ctx.fillStyle = T.label;
      ctx.fillText(`${+t.toFixed(2)}s`, x + 4, height - 6);
    }
    ctx.fillStyle = T.axis;
    ctx.fillRect(0, Math.round(mid), width, 1);

    // Waveform: played part in the accent color
    const position = player.position;
    const playX = (position / duration) * width;
    const scale = mid * 0.92;
    for (let x = 0; x < columns; x++) {
      const top = mid - max[x] * scale;
      const bottom = mid - min[x] * scale;
      ctx.fillStyle = x <= playX && position > 0 ? T.accent : T.muted;
      ctx.fillRect(x, top, 1, Math.max(1, bottom - top));
    }

    if (position > 0 || playback === "playing") {
      ctx.fillStyle = T.playhead;
      ctx.fillRect(Math.round(playX), 0, 1, height);
    }

    ctx.fillStyle = T.label;
    ctx.textAlign = "right";
    ctx.fillText(`${formatTime(position)} / ${formatTime(duration)}`, width - 6, 14);
  }, [audio, sampleRate, player, playback]);

  useEffect(draw, [draw]);
  useResizeRedraw(canvasRef, draw);
  useAnimationFrame(draw, playback === "playing");

  return (
    <canvas
      ref={canvasRef}
      className="viz viz--waveform"
      role="img"
      aria-label="Waveform of the synthesized speech. Click to seek."
      onClick={(e) => {
        if (!audio) return;
        const rect = e.currentTarget.getBoundingClientRect();
        player.seek(((e.clientX - rect.left) / rect.width) * (audio.length / sampleRate));
        draw();
      }}
    />
  );
}

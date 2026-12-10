import { useCallback, useEffect, useRef } from "react";
import type { AudioPlayer } from "../../engine/audioPlayer";
import { useAnimationFrame } from "../../hooks/useAnimationFrame";
import { useResizeRedraw } from "../../hooks/useResizeRedraw";
import { CANVAS_THEME as T, prepareCanvas } from "../../utils/canvas";
import { formatHz } from "../../utils/format";

const MIN_HZ = 60;
const MAX_HZ = 12000;
const MIN_DB = -110;
const MAX_DB = -20;
const LABEL_HZ = [100, 200, 500, 1000, 2000, 5000, 10000];

/**
 * Live frequency spectrum from the AnalyserNode's FFT, on a log frequency axis.
 * Harmonics of the voice pitch appear as evenly spaced peaks; the vocal tract's
 * resonances (formants) shape their envelope.
 */
export function SpectrumView({ player, active }: { player: AudioPlayer; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dataRef = useRef<Float32Array<ArrayBuffer> | null>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prepared = prepareCanvas(canvas);
    if (!prepared) return;
    const { ctx, width, height } = prepared;
    const plotHeight = height - 16; // room for labels

    const xOf = (hz: number) => (Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ)) * width;
    const yOf = (db: number) => ((MAX_DB - db) / (MAX_DB - MIN_DB)) * plotHeight;

    ctx.fillStyle = T.background;
    ctx.fillRect(0, 0, width, height);
    ctx.font = T.font;
    ctx.textAlign = "center";
    for (const hz of LABEL_HZ) {
      const x = Math.round(xOf(hz)) + 0.5;
      ctx.fillStyle = T.grid;
      ctx.fillRect(x, 0, 1, plotHeight);
      ctx.fillStyle = T.label;
      ctx.fillText(formatHz(hz), x, height - 4);
    }
    ctx.textAlign = "left";
    for (const db of [-100, -80, -60, -40]) {
      const y = Math.round(yOf(db)) + 0.5;
      ctx.fillStyle = T.grid;
      ctx.fillRect(0, y, width, 1);
      ctx.fillStyle = T.label;
      ctx.fillText(`${db}`, 4, y - 3);
    }

    const analyser = player.analyser;
    if (!active || !analyser) return;

    if (dataRef.current?.length !== analyser.frequencyBinCount) {
      dataRef.current = new Float32Array(analyser.frequencyBinCount);
    }
    const data = dataRef.current;
    analyser.getFloatFrequencyData(data); // dB per bin
    const binHz = analyser.context.sampleRate / analyser.fftSize;

    ctx.beginPath();
    ctx.moveTo(0, plotHeight);
    for (let x = 0; x <= width; x++) {
      // The bin under this pixel (log axis → each pixel covers a range of bins at high Hz).
      const hz = MIN_HZ * (MAX_HZ / MIN_HZ) ** (x / width);
      const db = data[Math.min(data.length - 1, Math.round(hz / binHz))];
      ctx.lineTo(x, Math.min(plotHeight, Math.max(0, yOf(Number.isFinite(db) ? db : MIN_DB))));
    }
    ctx.lineTo(width, plotHeight);
    ctx.closePath();
    ctx.fillStyle = T.accentDim;
    ctx.fill();
    ctx.strokeStyle = T.accent;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }, [player, active]);

  useEffect(draw, [draw]);
  useResizeRedraw(canvasRef, draw);
  useAnimationFrame(draw, active);

  return <canvas ref={canvasRef} className="viz" role="img" aria-label="Live frequency spectrum of the playing audio" />;
}

import { useCallback, useEffect, useRef } from "react";
import type { AudioPlayer } from "../../engine/audioPlayer";
import { useAnimationFrame } from "../../hooks/useAnimationFrame";
import { useResizeRedraw } from "../../hooks/useResizeRedraw";
import { CANVAS_THEME as T, prepareCanvas } from "../../utils/canvas";

/**
 * Oscilloscope: the samples passing through the AnalyserNode right now.
 * Each glottal pulse of the simulated vocal folds shows up as one repeating cycle.
 */
export function LiveScope({ player, active }: { player: AudioPlayer; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dataRef = useRef<Float32Array<ArrayBuffer> | null>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prepared = prepareCanvas(canvas);
    if (!prepared) return;
    const { ctx, width, height } = prepared;
    const mid = height / 2;

    ctx.fillStyle = T.background;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = T.grid;
    for (const y of [height * 0.25, height * 0.75]) ctx.fillRect(0, Math.round(y), width, 1);
    ctx.fillStyle = T.axis;
    ctx.fillRect(0, Math.round(mid), width, 1);

    const analyser = player.analyser;
    if (!active || !analyser) return;

    if (dataRef.current?.length !== analyser.fftSize) dataRef.current = new Float32Array(analyser.fftSize);
    const data = dataRef.current;
    analyser.getFloatTimeDomainData(data);

    // Start at a rising zero crossing so periodic (voiced) sounds stand still on screen.
    const span = Math.min(1024, data.length / 2); // ~21 ms at 48 kHz
    let start = 0;
    for (let i = 1; i < data.length - span; i++) {
      if (data[i - 1] < 0 && data[i] >= 0) {
        start = i;
        break;
      }
    }

    ctx.strokeStyle = T.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < span; i++) {
      const x = (i / (span - 1)) * width;
      const y = mid - data[start + i] * mid * 0.9;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }, [player, active]);

  useEffect(draw, [draw]);
  useResizeRedraw(canvasRef, draw);
  useAnimationFrame(draw, active);

  return <canvas ref={canvasRef} className="viz" role="img" aria-label="Live oscilloscope of the playing audio" />;
}

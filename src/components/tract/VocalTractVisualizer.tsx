import type { ArticValues } from "chimera-kit/live";
import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import type { LabFrame, LabMode, ManualStatus } from "../../hooks/useChimera";
import { useAnimationFrame } from "../../hooks/useAnimationFrame";
import { prepareCanvas } from "../../utils/canvas";
import type { HumanArtic, Vec } from "../../vendor/chimera-visual/types";
import { ORGANS, type OrganId } from "../../visual/organs";
import { type HandleId, type ViewFlags, VocalTractRenderer } from "../../visual/vocalTractRenderer";

interface VocalTractVisualizerProps {
  mode: LabMode;
  frame: (now: number) => LabFrame;
  /** Speech: is there a rendered utterance to show? */
  hasSpeech: boolean;
  manualStatus: ManualStatus;
  /** Manual Mode: send articulator targets to the live engine. */
  onShape: (values: ArticValues) => void;
}

interface Drag {
  id: HandleId;
  pointer: number;
  a0: HumanArtic;
  start: Vec;
  scale: number;
  unP: (x: number, y: number) => Vec;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/**
 * Chimera's handle mapping (upstream `src/ui/view.ts` drag handling): pointer movement in body cm
 * → articulator values, clamped to the engine's own ranges (ARTIC_SPECS).
 */
function dragValues(d: Drag, now: Vec): ArticValues {
  const dx = (now.x - d.start.x) / d.scale;
  const dy = (now.y - d.start.y) / d.scale;
  const a = d.a0;
  switch (d.id) {
    case "tongue": {
      const p0 = d.unP(d.start.x, d.start.y);
      const p1 = d.unP(now.x, now.y);
      return { tbX: clamp(a.tbX + p1.x - p0.x, 1.0, 4.8), tbY: clamp(a.tbY + p1.y - p0.y, 4.8, 9.2) };
    }
    case "jaw":
      return { jaw: clamp(a.jaw - dy, -0.1, 2.6) };
    case "lips":
      return { lipAp: clamp(a.lipAp - dy * 1.2, -0.4, 2.4), lipProt: clamp(a.lipProt + dx, -0.2, 1.5) };
    case "velum":
      return { velum: clamp(a.velum - dy * 0.9, 0, 1.4) };
    case "larynx":
      return { larynx: clamp(a.larynx + dy, -1.6, 1.6) };
    default:
      return {};
  }
}

const TOGGLES: { key: keyof Omit<ViewFlags, "handles">; label: string; hint: string }[] = [
  { key: "labels", label: "Labels", hint: "Name each structure" },
  { key: "airflow", label: "Airflow", hint: "Air particles moving at the flow velocity U/A" },
  { key: "pressure", label: "Pressure", hint: "Colour the airway by air pressure" },
];

export function VocalTractVisualizer({ mode, frame, hasSpeech, manualStatus, onShape }: VocalTractVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const renderer = useRef<VocalTractRenderer | null>(null);
  renderer.current ??= new VocalTractRenderer();
  const size = useRef({ w: 0, h: 0 });
  const [flags, setFlags] = useState({ labels: true, airflow: true, pressure: false });
  const [hover, setHover] = useState<OrganId | null>(null);
  const [hoverHandle, setHoverHandle] = useState<HandleId | null>(null);
  const [hasFrame, setHasFrame] = useState(false);
  const hasFrameRef = useRef(false);
  const drag = useRef<Drag | null>(null);
  const pending = useRef<ArticValues | null>(null);
  const last = useRef<{ artic: HumanArtic; scale: number } | null>(null);
  const view = useRef({ ...flags, handles: false, hover, hoverHandle });
  view.current = { ...flags, handles: mode === "manual", hover, hoverHandle };

  const draw = useCallback(
    (now: number) => {
      const canvas = canvasRef.current;
      const r = renderer.current!;
      if (!canvas) return;
      const f = frame(now);
      // a drag sends at most one shape per display frame
      if (pending.current) {
        onShape(pending.current);
        pending.current = null;
      }
      const prepared = prepareCanvas(canvas);
      if (!prepared) return;
      const { ctx, width, height } = prepared;
      if (width !== size.current.w || height !== size.current.h) {
        size.current = { w: width, h: height };
        r.resize(width, height);
      }
      if (f.jumped) r.airflow.reset();
      if (hasFrameRef.current !== (f.snapshot !== null)) {
        hasFrameRef.current = f.snapshot !== null;
        setHasFrame(hasFrameRef.current); // only on change, not every frame
      }
      if (!f.snapshot) {
        ctx.fillStyle = "#0e0f10";
        ctx.fillRect(0, 0, width, height);
        return;
      }
      last.current = { artic: f.snapshot.artic, scale: f.snapshot.body.scale };
      const v = view.current;
      r.draw(ctx, f.snapshot, v, {
        dt: f.dt,
        wallDt: f.wallDt,
        hover: v.hover,
        hoverHandle: v.hoverHandle,
        dragHandle: drag.current?.id ?? null,
      });
    },
    [frame, onShape],
  );
  useAnimationFrame(() => draw(performance.now()), true);

  useEffect(() => {
    if (mode !== "manual") {
      drag.current = null;
      setHoverHandle(null);
    }
  }, [mode]);

  const local = (e: PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (mode !== "manual" || manualStatus !== "ready" || !last.current) return;
    const r = renderer.current!;
    const { x, y } = local(e);
    const id = r.handleAt(x, y);
    if (!id) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id,
      pointer: e.pointerId,
      a0: { ...last.current.artic },
      start: r.toBody(x, y),
      scale: last.current.scale,
      unP: (bx, by) => r.unP(bx, by),
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = renderer.current!;
    const { x, y } = local(e);
    const d = drag.current;
    if (d && d.pointer === e.pointerId) {
      pending.current = dragValues(d, r.toBody(x, y));
      return;
    }
    const handle = mode === "manual" ? r.handleAt(x, y) : null;
    const organ = handle ? null : r.hitTest(x, y);
    if (handle !== hoverHandle) setHoverHandle(handle);
    if (organ !== hover) setHover(organ);
    const tip = tipRef.current;
    if (tip) {
      const flip = x > (size.current.w * 2) / 3;
      tip.style.transform = `translate(${flip ? x - 14 : x + 14}px, ${y + 14}px) translateX(${flip ? "-100%" : "0"})`;
    }
  };

  const endDrag = (e: PointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.pointer === e.pointerId) drag.current = null;
  };

  const empty =
    mode === "speech"
      ? hasSpeech
        ? null
        : "Speak a sentence to see the vocal tract move with the audio."
      : manualStatus === "loading"
        ? "Starting the live engine…"
        : manualStatus === "error"
          ? "The live engine could not start."
          : null;
  const organ = hover ? ORGANS[hover] : null;

  return (
    <div className="tract">
      <div className="tract__toolbar" role="toolbar" aria-label="Overlays">
        {TOGGLES.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`chip${flags[t.key] ? " is-on" : ""}`}
            aria-pressed={flags[t.key]}
            title={t.hint}
            onClick={() => setFlags((f) => ({ ...f, [t.key]: !f[t.key] }))}
          >
            {t.label}
          </button>
        ))}
        <span className="tract__note">
          {mode === "speech" ? "Airflow: estimate (engine areas; assumed glottis & lung pressure)" : "Airflow: engine flow telemetry"}
        </span>
      </div>
      <div className="tract__stage">
        <canvas
          ref={canvasRef}
          className={`tract__canvas${hoverHandle || drag.current ? " is-grab" : ""}`}
          role="img"
          aria-label="Midsagittal section of the head and neck, animated from the CHIMERA engine's vocal tract state"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={() => {
            setHover(null);
            setHoverHandle(null);
          }}
        />
        <div ref={tipRef} className={`tract__tooltip${organ && !drag.current ? " is-on" : ""}`} role="tooltip">
          {organ && (
            <>
              <strong style={{ color: organ.color }}>{organ.name}</strong>
              <span>{organ.role}</span>
              <em>{organ.source}</em>
            </>
          )}
        </div>
        {(empty || !hasFrame) && <p className="tract__empty">{empty ?? "Waiting for the engine…"}</p>}
      </div>
    </div>
  );
}

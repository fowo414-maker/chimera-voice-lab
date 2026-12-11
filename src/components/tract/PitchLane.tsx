import { type Curve, valueAt } from "chimera-kit";
import { useEffect, useMemo, useRef, useState } from "react";
import { applyOffsets, hzToMidi, MAX_MIDI, MAX_OFFSET, MIN_MIDI, noteName, type PitchHandle } from "../../engine/pitchEdit";
import type { Performance } from "../../engine/renderInput";

/** What the pitch graph shows and edits: one rendering's pitch and its handles. */
export interface PitchLaneData {
  perf: Performance;
  /** The pitch before the graph's edits (speech) — the planned intonation. */
  base: Curve;
  /** The pitch the audio was rendered with. */
  actual: Curve;
  /** One per syllable (speech) or note (song). */
  handles: PitchHandle[];
  /** Speech: the edits the audio was rendered with, semitones per handle. */
  edits: number[];
  /** False while the text no longer matches the audio, or while rendering. */
  editable: boolean;
  /** Let go of a handle: speech → the edits; song → semitone moves per note. */
  onCommit: (values: number[], index: number) => void;
  onReset: () => void;
}

export const PITCH_LANE_HEIGHT = 150;
const H = PITCH_LANE_HEIGHT;
const PAD = 8;

/** Curve → SVG path (x by `pxPerS`, y by `y`). */
function pathOf(curve: Curve, pxPerS: number, y: (midi: number) => number): string {
  return curve.map(([t, hz], i) => `${i ? "L" : "M"}${(t * pxPerS).toFixed(1)} ${y(hzToMidi(hz)).toFixed(1)}`).join("");
}

const fmtOffset = (o: number) => `${o > 0 ? "+" : o < 0 ? "−" : "±"}${Math.abs(o).toFixed(1)} st`;

/**
 * The pitch graph: the pitch the voice was given, on a semitone scale, with one handle per
 * syllable (speech) or per note (song). Dragging a handle reshapes the curve at once; letting go
 * renders the new version and plays it from that word.
 *
 * Speech: a handle moves its syllable up or down (in 0.1 semitone steps, up to an octave), and
 * the pitch slides between neighbouring syllables; double-click puts it back. Song: a handle
 * moves its note by semitones, and the melody text follows.
 * Keyboard: a handle is a slider; ↑/↓ move it (Shift: finer for speech, an octave for a song).
 */
export function PitchLane({ data, pxPerS, width }: { data: PitchLaneData; pxPerS: number; width: number }) {
  const { perf, base, actual, handles, edits, editable } = data;
  const singing = perf === "sing";
  // committed values: speech → its edits, song → no move yet
  const committed = useMemo(() => handles.map((_, i) => (singing ? 0 : (edits[i] ?? 0))), [handles, edits, singing]);
  const [draft, setDraft] = useState<number[] | null>(null);
  const drag = useRef<{ index: number; y: number; start: number; pointer: number; moved: boolean } | null>(null);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopKeyTimer = () => {
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = null;
  };
  // a key-press commit waits 500 ms: it must reach the App's handler of that moment, not this render's
  const onCommitRef = useRef(data.onCommit);
  const editableRef = useRef(editable);
  useEffect(() => {
    onCommitRef.current = data.onCommit;
    editableRef.current = editable;
  });
  /** A committed move is rendering: keep showing it until the new audio arrives. */
  const committing = useRef(false);
  // new audio: what was being moved has been rendered (or replaced)
  useEffect(() => {
    setDraft(null);
    drag.current = null;
    committing.current = false;
    stopKeyTimer();
  }, [actual, handles]);
  // locked: while a committed move renders keep it on screen; otherwise (the text, lyrics or
  // melody changed) drop what was being moved
  useEffect(() => {
    if (editable) return;
    stopKeyTimer();
    drag.current = null;
    if (!committing.current) setDraft(null);
  }, [editable]);
  useEffect(() => stopKeyTimer, []);

  const values = draft ?? committed;
  // speech: the planned pitch moved by the edits; song: the sung pitch moved by the note moves
  const shown = useMemo(() => (draft ? applyOffsets(singing ? actual : base, handles, draft) : actual), [draft, singing, actual, base, handles]);

  // the scale: a semitone grid around the pitch, fixed while editing so nothing jumps
  const [lo, hi] = useMemo(() => {
    const m = [...base, ...actual].map(([, hz]) => hzToMidi(hz));
    for (const h of handles) if (h.midi !== undefined) m.push(h.midi);
    const min = Math.min(...m), max = Math.max(...m);
    const margin = singing ? 4 : 6;
    let a = Math.floor(min - margin), b = Math.ceil(max + margin);
    if (b - a < 14) {
      const extra = Math.ceil((14 - (b - a)) / 2);
      a -= extra;
      b += extra;
    }
    return [a, b];
  }, [base, actual, handles, singing]);
  const pxPerSemi = (H - 2 * PAD) / (hi - lo);
  const y = (midi: number) => PAD + (hi - midi) * pxPerSemi;

  /** Where handle i sits: speech → the shown pitch at its middle; song → its note. */
  const handleMidi = (i: number) => {
    const h = handles[i];
    if (singing && h.midi !== undefined) return h.midi + values[i];
    return hzToMidi(valueAt(shown, (h.t0 + h.t1) / 2) ?? 100);
  };
  /** The range a handle may move in, as a value (offset / note move). */
  const limits = (i: number): [number, number] => {
    if (singing) {
      const m = handles[i].midi ?? 60;
      return [Math.max(MIN_MIDI, lo) - m, Math.min(MAX_MIDI, hi) - m];
    }
    const planned = hzToMidi(valueAt(base, (handles[i].t0 + handles[i].t1) / 2) ?? 100);
    return [Math.max(-MAX_OFFSET, lo - planned), Math.min(MAX_OFFSET, hi - planned)];
  };
  const snap = (v: number, i: number) => {
    const [a, b] = limits(i);
    const r = singing ? Math.round(v) : Math.round(v * 10) / 10;
    return Math.min(b, Math.max(a, r));
  };
  const set = (i: number, v: number) => {
    const next = [...values];
    next[i] = snap(v, i);
    setDraft(next);
    return next;
  };
  const commit = (next: number[], i: number) => {
    if (!editableRef.current || next.every((v, k) => Math.abs(v - (committed[k] ?? 0)) < 1e-6)) {
      setDraft(null);
      return;
    }
    committing.current = true;
    onCommitRef.current(next, i);
  };

  const onPointerDown = (e: React.PointerEvent, i: number) => {
    if (!editable || e.button !== 0) return;
    e.preventDefault();
    stopKeyTimer();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { index: i, y: e.clientY, start: values[i], pointer: e.pointerId, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    // a click (or the first click of a double-click) that wobbles a pixel is not a drag
    if (!d.moved && Math.abs(d.y - e.clientY) < 3) return;
    d.moved = true;
    set(d.index, d.start + (d.y - e.clientY) / pxPerSemi);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    if (d.moved) commit(draft ?? values, d.index);
  };
  /** The system took the pointer (a gesture, lost capture): put the handle back. */
  const onPointerCancel = (e: React.PointerEvent) => {
    if (drag.current?.pointer !== e.pointerId) return;
    drag.current = null;
    setDraft(null);
  };
  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    if (!editable) return;
    const step = singing ? (e.shiftKey ? 12 : 1) : e.shiftKey ? 0.1 : 0.5;
    let next: number[] | null = null;
    if (e.key === "ArrowUp") next = set(i, values[i] + step);
    else if (e.key === "ArrowDown") next = set(i, values[i] - step);
    else if (!singing && (e.key === "Delete" || e.key === "Backspace" || e.key === "0")) next = set(i, 0);
    if (!next) return;
    e.preventDefault();
    stopKeyTimer();
    const settled = next;
    keyTimer.current = setTimeout(() => commit(settled, i), 500); // render once the keys settle
  };

  const grid: number[] = [];
  for (let m = lo; m <= hi; m++) grid.push(m);
  const edited = !singing && (values.some((v) => v !== 0) || edits.some((v) => v !== 0));

  return (
    <svg
      className={`pitch${editable ? "" : " is-locked"}`}
      width={width}
      height={H}
      viewBox={`0 0 ${width} ${H}`}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      role="group"
      aria-label={singing ? "Pitch graph: one handle per note" : "Pitch graph: one handle per syllable"}
    >
      {grid.map((m) => (
        <line key={m} className={`pitch__grid${m % 12 === 0 ? " is-c" : ""}`} x1={0} x2={width} y1={y(m)} y2={y(m)} />
      ))}
      {grid
        .filter((m) => m % 12 === 0)
        .map((m) =>
          Array.from({ length: Math.max(1, Math.ceil(width / 600)) }, (_, k) => (
            <text key={`${m}-${k}`} className="pitch__label" x={4 + k * 600} y={y(m) - 3}>
              {noteName(m)}
            </text>
          )),
        )}
      {edited && <path className="pitch__base" d={pathOf(base, pxPerS, y)} />}
      <path className="pitch__curve" d={pathOf(shown, pxPerS, y)} />
      {handles.map((h, i) => {
        const m = handleMidi(i);
        const x0 = h.t0 * pxPerS, x1 = Math.max(x0 + 4, h.t1 * pxPerS);
        const moved = Math.abs(values[i] - (committed[i] ?? 0)) > 1e-6 || (!singing && values[i] !== 0);
        const label = singing ? noteName(m) : values[i] !== 0 ? fmtOffset(values[i]) : "";
        const [minV, maxV] = limits(i);
        return (
          <g
            key={i}
            className={`pitch__handle${moved ? " is-moved" : ""}`}
            tabIndex={editable ? 0 : -1}
            role="slider"
            aria-label={singing ? `Note ${i + 1}` : `Syllable ${i + 1}`}
            aria-valuemin={Math.round(minV * 10) / 10}
            aria-valuemax={Math.round(maxV * 10) / 10}
            aria-valuenow={values[i]}
            aria-valuetext={singing ? noteName(m) : fmtOffset(values[i])}
            aria-disabled={!editable}
            onPointerDown={(e) => onPointerDown(e, i)}
            onDoubleClick={() => {
              if (!editable || singing || values[i] === 0) return;
              commit(set(i, 0), i);
            }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            <title>
              {singing ? `${noteName(m)} — drag to change the note` : `${values[i] ? fmtOffset(values[i]) : "as planned"} · ${noteName(m)} — drag to move this syllable, double-click to undo`}
            </title>
            <rect className="pitch__hit" x={x0 - 4} y={y(m) - 12} width={x1 - x0 + 8} height={24} />
            <line className="pitch__bar" x1={x0} x2={x1} y1={y(m)} y2={y(m)} />
            <circle className="pitch__dot" cx={(x0 + x1) / 2} cy={y(m)} r={5} />
            {label && (
              <text className="pitch__value" x={(x0 + x1) / 2} y={y(m) - 9} textAnchor="middle">
                {label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

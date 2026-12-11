import { type Curve, type Sound, valueAt, type WordSpan } from "chimera-kit";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  applyOffsets,
  hzToMidi,
  MAX_LENGTH,
  MAX_MIDI,
  MAX_OFFSET,
  MAX_PAUSE,
  MIN_LENGTH,
  MIN_MIDI,
  noteName,
  type PitchHandle,
  type SpeechEdits,
} from "../../engine/pitchEdit";
import type { Performance } from "../../engine/renderInput";

/** One change made on the graph. */
export type LaneChange =
  /** Speech: semitones per syllable; song: semitone moves per note. */
  | { kind: "pitch"; values: number[]; index: number }
  /** Speech: the syllable's length factor; song: the note's beats. */
  | { kind: "length"; index: number; value: number }
  /** Speech: seconds of silence after word `word`; song: beats of rest after note `note`. */
  | { kind: "pause"; word: number; note: number; value: number };

/** What the pitch graph shows and edits: one rendering's pitch, its handles and words. */
export interface PitchLaneData {
  perf: Performance;
  /** The pitch before the graph's pitch edits (speech) — the planned intonation, on the final timing. */
  base: Curve;
  /** The pitch the audio was rendered with. */
  actual: Curve;
  /** One per syllable (speech) or note (song). */
  handles: PitchHandle[];
  /** The rendered score's words (pause handles go at their ends) and sounds (where the silences are). */
  words: WordSpan[];
  sounds: Sound[];
  /** Speech: the changes the audio was rendered with. */
  edits: SpeechEdits;
  /** False while the text no longer matches the audio, or while rendering. */
  editable: boolean;
  onCommit: (change: LaneChange) => void;
  onReset: () => void;
}

export const PITCH_LANE_HEIGHT = 150;
const H = PITCH_LANE_HEIGHT;
const PAD = 8;
/** The strip at the bottom with the pause handles. */
const STRIP = 16;

/** Curve → SVG path (x by `pxPerS`, y by `y`). */
function pathOf(curve: Curve, pxPerS: number, y: (midi: number) => number): string {
  return curve.map(([t, hz], i) => `${i ? "L" : "M"}${(t * pxPerS).toFixed(1)} ${y(hzToMidi(hz)).toFixed(1)}`).join("");
}

const fmtOffset = (o: number) => `${o > 0 ? "+" : o < 0 ? "−" : "±"}${Math.abs(o).toFixed(1)} st`;
const fmtBeats = (b: number) => `${Math.round(b * 100) / 100} beat${Math.abs(b - 1) < 1e-9 ? "" : "s"}`;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

interface Drag {
  kind: "pitch" | "length" | "pause";
  index: number;
  x: number;
  y: number;
  start: number;
  pointer: number;
  moved: boolean;
  /** What letting go sends: the last value shown. */
  change: LaneChange | null;
}

/**
 * The pitch graph: the pitch the voice was given, on a semitone scale, over the same time axis as
 * the sounds below. Three kinds of handle:
 *
 * - a dot per syllable (speech) or note (song): drag up/down to move its pitch (speech: 0.1
 *   semitone steps, up to an octave; song: semitones). Double-click puts a syllable back.
 * - a grip at the end of each syllable / note: drag left/right to make it shorter or longer
 *   (speech: its vowel, 0.4× to 4×; song: the note's beats, in quarter beats).
 * - a pause grip at the end of each word, in the strip at the bottom: drag right to add a
 *   silence after the word (speech: seconds; song: a rest after the word's last note, in half beats).
 *
 * Letting go renders the new version and plays it from that word. Every handle is also a slider
 * for the keyboard (↑/↓ for pitch, ←/→ for lengths and pauses; render 0.5 s after the last key).
 */
export function PitchLane({ data, pxPerS, width }: { data: PitchLaneData; pxPerS: number; width: number }) {
  const { perf, base, actual, handles, words, sounds, edits, editable } = data;
  const singing = perf === "sing";
  // committed values: speech → its edits; song → no move yet (the notes are in the handles)
  const committedPitch = useMemo(() => handles.map((_, i) => (singing ? 0 : (edits.pitch?.[i] ?? 0))), [handles, edits, singing]);
  const committedLength = (i: number) => (singing ? (handles[i]?.beats ?? 1) : (edits.length?.[i] ?? 1));

  /** The word's last note (song), or -1 when the word is the last. */
  const lastNoteOf = (w: number) => {
    let k = -1;
    handles.forEach((h, i) => {
      if (h.t0 < words[w].t1 - 1e-6) k = i;
    });
    return k;
  };
  const pauseWords = words.map((_, w) => w).filter((w) => w < words.length - 1 && (!singing || (lastNoteOf(w) >= 0 && lastNoteOf(w) < handles.length - 1)));
  const committedPause = (w: number) => (singing ? (handles[lastNoteOf(w)]?.rest ?? 0) : (edits.pause?.[w] ?? 0));
  /** The silence the score has after word w (before the next word), if any. */
  const silenceAfter = (w: number) => {
    const next = words[w + 1]?.t0 ?? Infinity;
    return sounds.find((x) => x.sound === "_" && x.t0 >= words[w].t1 - 1e-6 && x.t0 < next - 1e-6 && x.t1 - x.t0 > 1e-3) ?? null;
  };
  /** Where the pause after word w is drawn: [start, end] in seconds. */
  const pauseSpan = (w: number, value: number, drafting: boolean): [number, number] => {
    const sil = silenceAfter(w);
    // the silence there without this pause (a comma's): the pause starts where it ends
    const own = singing ? committedPause(w) * beatSec(lastNoteOf(w)) : committedPause(w);
    const at = sil ? Math.max(sil.t0, sil.t1 - own) : words[w].t1;
    // as rendered: the score's silence; while setting it: its length from where it starts
    if (!drafting && value > 0 && sil) return [sil.t0, sil.t1];
    return [at, at + (singing ? value * beatSec(lastNoteOf(w)) : value)];
  };

  const [pitchDraft, setPitchDraft] = useState<number[] | null>(null);
  const [lengthDraft, setLengthDraft] = useState<{ index: number; value: number } | null>(null);
  const [pauseDraft, setPauseDraft] = useState<{ word: number; value: number } | null>(null);
  const clearDrafts = () => {
    setPitchDraft(null);
    setLengthDraft(null);
    setPauseDraft(null);
  };
  const drag = useRef<Drag | null>(null);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Which handle a keyboard change is waiting (500 ms) to render for. */
  const pendingKey = useRef<string | null>(null);
  const stopKeyTimer = () => {
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = null;
    pendingKey.current = null;
  };
  /**
   * Another handle is taken while a keyboard change waits: the waiting change is dropped (it can't
   * render while this one does) and its draft with it, so the graph never shows what isn't heard.
   * Returns whether drafts were dropped (then build on the rendered values).
   */
  const takeOver = (id: string) => {
    if (!pendingKey.current || pendingKey.current === id) return false;
    stopKeyTimer();
    clearDrafts();
    return true;
  };
  // a key-press commit waits 500 ms: it must reach the App's handler of that moment, not this render's
  const onCommitRef = useRef(data.onCommit);
  const editableRef = useRef(editable);
  useEffect(() => {
    onCommitRef.current = data.onCommit;
    editableRef.current = editable;
  });
  /** A committed change is rendering: keep showing it until the new audio arrives. */
  const committing = useRef(false);
  // new audio: what was being moved has been rendered (or replaced)
  useEffect(() => {
    clearDrafts();
    drag.current = null;
    committing.current = false;
    stopKeyTimer();
  }, [actual, handles]);
  // locked: while a committed change renders keep it on screen; otherwise (the text, lyrics or
  // melody changed) drop what was being moved. Unlocked again with no new audio (the render
  // failed or was replaced): drop the committed change's drafts too.
  const wasLocked = useRef(false);
  useEffect(() => {
    if (editable) {
      if (wasLocked.current && committing.current) {
        committing.current = false;
        clearDrafts();
      }
      wasLocked.current = false;
      return;
    }
    wasLocked.current = true;
    stopKeyTimer();
    drag.current = null;
    if (!committing.current) clearDrafts();
  }, [editable]);
  useEffect(() => stopKeyTimer, []);

  const values = pitchDraft ?? committedPitch;
  // speech: the planned pitch moved by the edits; song: the sung pitch moved by the note moves
  const shown = useMemo(() => (pitchDraft ? applyOffsets(singing ? actual : base, handles, pitchDraft) : actual), [pitchDraft, singing, actual, base, handles]);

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
  const pxPerSemi = (H - STRIP - 2 * PAD) / (hi - lo);
  const y = (midi: number) => PAD + (hi - midi) * pxPerSemi;

  /** Where handle i sits: speech → the shown pitch at its middle; song → its note. */
  const handleMidi = (i: number) => {
    const h = handles[i];
    if (singing && h.midi !== undefined) return h.midi + values[i];
    return hzToMidi(valueAt(shown, (h.t0 + h.t1) / 2) ?? 100);
  };
  const pitchLimits = (i: number): [number, number] => {
    if (singing) {
      const m = handles[i].midi ?? 60;
      return [Math.max(MIN_MIDI, lo) - m, Math.min(MAX_MIDI, hi) - m];
    }
    const planned = hzToMidi(valueAt(base, (handles[i].t0 + handles[i].t1) / 2) ?? 100);
    return [Math.max(-MAX_OFFSET, lo - planned), Math.min(MAX_OFFSET, hi - planned)];
  };
  const snapPitch = (v: number, i: number) => {
    const [a, b] = pitchLimits(i);
    return clamp(singing ? Math.round(v) : Math.round(v * 10) / 10, a, b);
  };
  /** Seconds per beat as rendered (a mood may have changed the tempo). */
  const beatSec = (i: number) => {
    const h = handles[i];
    return h.end !== undefined && h.beats ? (h.end - h.t0) / h.beats : 0.6;
  };
  const snapLength = (v: number) => (singing ? clamp(Math.round(v * 4) / 4, 0.25, 16) : clamp(Math.round(v * 20) / 20, MIN_LENGTH, MAX_LENGTH));
  const snapPause = (v: number) => (singing ? clamp(Math.round(v * 2) / 2, 0, 8) : clamp(Math.round(v * 20) / 20, 0, MAX_PAUSE));

  const setPitch = (i: number, v: number, from: number[] = values) => {
    const next = [...from];
    next[i] = snapPitch(v, i);
    setPitchDraft(next);
    return next;
  };

  /** Sends a change (if it changes anything) and keeps it on screen while it renders. */
  const send = (change: LaneChange) => {
    const same =
      change.kind === "pitch"
        ? change.values.every((v, k) => Math.abs(v - (committedPitch[k] ?? 0)) < 1e-6)
        : change.kind === "length"
          ? Math.abs(change.value - committedLength(change.index)) < 1e-6
          : Math.abs(change.value - committedPause(change.word)) < 1e-6;
    if (!editableRef.current || same) {
      clearDrafts();
      return;
    }
    committing.current = true;
    onCommitRef.current(change);
  };

  // ---- pointer
  const begin = (e: React.PointerEvent, kind: Drag["kind"], index: number) => {
    if (!editable || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // a keyboard change still waiting is dropped: the drag starts from what is heard
    const dropped = pendingKey.current !== null;
    stopKeyTimer();
    if (dropped) clearDrafts();
    const start = kind === "pitch" ? committedPitch[index] : kind === "length" ? committedLength(index) : committedPause(index);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { kind, index, start, x: e.clientX, y: e.clientY, pointer: e.pointerId, moved: false, change: null };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = d.y - e.clientY;
    // a click (or the first click of a double-click) that wobbles a pixel is not a drag
    if (!d.moved && Math.abs(d.kind === "pitch" ? dy : dx) < 3) return;
    d.moved = true;
    if (d.kind === "pitch") {
      // the drag starts from the rendered values (any keyboard draft was dropped in begin)
      d.change = { kind: "pitch", values: setPitch(d.index, d.start + dy / pxPerSemi, committedPitch), index: d.index };
    } else if (d.kind === "length") {
      const h = handles[d.index];
      // speech: the rendered vowel is h at its committed factor d.start; the new factor scales it
      const value = singing ? snapLength(d.start + dx / pxPerS / beatSec(d.index)) : snapLength((d.start * (h.t1 - h.t0 + dx / pxPerS)) / (h.t1 - h.t0));
      setLengthDraft({ index: d.index, value });
      d.change = { kind: "length", index: d.index, value };
    } else {
      const sec = singing ? beatSec(lastNoteOf(d.index)) : 1;
      const value = snapPause(d.start + dx / pxPerS / sec);
      setPauseDraft({ word: d.index, value });
      d.change = { kind: "pause", word: d.index, note: lastNoteOf(d.index), value };
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    if (d.moved && d.change) send(d.change);
  };
  /** The system took the pointer (a gesture, lost capture): put the handle back. */
  const onPointerCancel = (e: React.PointerEvent) => {
    if (drag.current?.pointer !== e.pointerId) return;
    drag.current = null;
    clearDrafts();
  };

  // ---- keyboard: change now, render once the keys settle
  const later = (id: string, change: LaneChange) => {
    stopKeyTimer();
    pendingKey.current = id;
    keyTimer.current = setTimeout(() => {
      keyTimer.current = null;
      pendingKey.current = null;
      send(change);
    }, 500);
  };
  const onPitchKey = (e: React.KeyboardEvent, i: number) => {
    if (!editable) return;
    const step = singing ? (e.shiftKey ? 12 : 1) : e.shiftKey ? 0.1 : 0.5;
    const isKey = e.key === "ArrowUp" || e.key === "ArrowDown" || (!singing && (e.key === "Delete" || e.key === "Backspace" || e.key === "0"));
    if (!isKey) return;
    e.preventDefault();
    const from = takeOver("pitch") ? committedPitch : values;
    const v = e.key === "ArrowUp" ? from[i] + step : e.key === "ArrowDown" ? from[i] - step : 0;
    const next = setPitch(i, v, from);
    later("pitch", { kind: "pitch", values: next, index: i });
  };
  const onLengthKey = (e: React.KeyboardEvent, i: number) => {
    if (!editable) return;
    const isKey = e.key === "ArrowRight" || e.key === "ArrowLeft" || (!singing && (e.key === "Delete" || e.key === "Backspace" || e.key === "0"));
    if (!isKey) return;
    const dropped = takeOver(`len${i}`);
    const now = !dropped && lengthDraft?.index === i ? lengthDraft.value : committedLength(i);
    const step = singing ? 0.25 : 0.1;
    let value: number | null = null;
    if (e.key === "ArrowRight") value = snapLength(now + step);
    else if (e.key === "ArrowLeft") value = snapLength(now - step);
    else if (!singing && (e.key === "Delete" || e.key === "Backspace" || e.key === "0")) value = 1;
    if (value === null) return;
    e.preventDefault();
    setLengthDraft({ index: i, value });
    later(`len${i}`, { kind: "length", index: i, value });
  };
  const onPauseKey = (e: React.KeyboardEvent, w: number) => {
    if (!editable) return;
    const isKey = e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Delete" || e.key === "Backspace" || e.key === "0";
    if (!isKey) return;
    const dropped = takeOver(`pause${w}`);
    const now = !dropped && pauseDraft?.word === w ? pauseDraft.value : committedPause(w);
    const step = singing ? 0.5 : 0.05;
    let value: number | null = null;
    if (e.key === "ArrowRight") value = snapPause(now + step);
    else if (e.key === "ArrowLeft") value = snapPause(now - step);
    else if (e.key === "Delete" || e.key === "Backspace" || e.key === "0") value = 0;
    if (value === null) return;
    e.preventDefault();
    setPauseDraft({ word: w, value });
    later(`pause${w}`, { kind: "pause", word: w, note: lastNoteOf(w), value });
  };

  const grid: number[] = [];
  for (let m = lo; m <= hi; m++) grid.push(m);
  const pitched = !singing && (values.some((v) => v !== 0) || (edits.pitch ?? []).some((v) => v !== 0));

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
      aria-label={singing ? "Pitch graph: notes, their lengths and rests" : "Pitch graph: syllables, their lengths and pauses"}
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
      <line className="pitch__strip" x1={0} x2={width} y1={H - STRIP} y2={H - STRIP} />

      {/* silences after words: what is rendered, or being dragged */}
      {pauseWords.map((w) => {
        const drafting = pauseDraft?.word === w;
        const value = drafting ? pauseDraft.value : committedPause(w);
        if (value <= 0) return null;
        const [a, b] = pauseSpan(w, value, drafting);
        return <rect key={`r${w}`} className="pitch__rest" x={a * pxPerS} y={PAD} width={(b - a) * pxPerS} height={H - STRIP - PAD} />;
      })}

      {pitched && <path className="pitch__base" d={pathOf(base, pxPerS, y)} />}
      <path className="pitch__curve" d={pathOf(shown, pxPerS, y)} />

      {/* song: each note's whole length, faint */}
      {singing &&
        handles.map((h, i) =>
          h.end !== undefined ? <rect key={`n${i}`} className="pitch__note" x={h.t0 * pxPerS} y={y(handleMidi(i)) - 3} width={Math.max(2, (h.end - h.t0) * pxPerS)} height={6} /> : null,
        )}

      {handles.map((h, i) => {
        const m = handleMidi(i);
        const len = lengthDraft?.index === i ? lengthDraft.value : committedLength(i);
        // the bar shows the vowel (speech) or note (song) at the length being set
        const x0 = h.t0 * pxPerS;
        const span = singing ? ((h.end ?? h.t1) - h.t0) * (len / (h.beats ?? 1)) : (h.t1 - h.t0) * (len / committedLength(i));
        const x1 = Math.max(x0 + 4, x0 + span * pxPerS);
        const moved = Math.abs(values[i] - (committedPitch[i] ?? 0)) > 1e-6 || (!singing && values[i] !== 0);
        const lengthened = Math.abs(len - (singing ? (h.beats ?? 1) : 1)) > 1e-6 && (!singing || lengthDraft?.index === i);
        const label = singing ? noteName(m) : values[i] !== 0 ? fmtOffset(values[i]) : "";
        const [minV, maxV] = pitchLimits(i);
        const cy = y(m);
        return (
          <g key={i}>
            <g
              className={`pitch__handle${moved ? " is-moved" : ""}`}
              tabIndex={editable ? 0 : -1}
              role="slider"
              aria-label={singing ? `Note ${i + 1} pitch` : `Syllable ${i + 1} pitch`}
              aria-valuemin={Math.round(minV * 10) / 10}
              aria-valuemax={Math.round(maxV * 10) / 10}
              aria-valuenow={values[i]}
              aria-valuetext={singing ? noteName(m) : fmtOffset(values[i])}
              aria-disabled={!editable}
              onPointerDown={(e) => begin(e, "pitch", i)}
              onDoubleClick={() => {
                if (!editable || singing || values[i] === 0) return;
                send({ kind: "pitch", values: setPitch(i, 0), index: i });
              }}
              onKeyDown={(e) => onPitchKey(e, i)}
            >
              <title>
                {singing ? `${noteName(m)} — drag up or down to change the note` : `${values[i] ? fmtOffset(values[i]) : "as planned"} · ${noteName(m)} — drag up or down, double-click to undo`}
              </title>
              <rect className="pitch__hit" x={x0 - 4} y={cy - 12} width={Math.max(8, x1 - x0 - 4)} height={24} />
              <line className={`pitch__bar${lengthened ? " is-stretched" : ""}`} x1={x0} x2={x1} y1={cy} y2={cy} />
              <circle className="pitch__dot" cx={x0 + Math.min(10, (x1 - x0) / 2)} cy={cy} r={5} />
              {label && (
                <text className="pitch__value" x={x0 + Math.min(10, (x1 - x0) / 2)} y={cy - 9} textAnchor="middle">
                  {label}
                </text>
              )}
            </g>
            <g
              className={`pitch__len${lengthened || (!singing && len !== 1) ? " is-moved" : ""}`}
              tabIndex={editable ? 0 : -1}
              role="slider"
              aria-label={singing ? `Note ${i + 1} length` : `Syllable ${i + 1} length`}
              aria-valuemin={singing ? 0.25 : MIN_LENGTH}
              aria-valuemax={singing ? 16 : MAX_LENGTH}
              aria-valuenow={len}
              aria-valuetext={singing ? fmtBeats(len) : `×${len.toFixed(2)}`}
              aria-disabled={!editable}
              onPointerDown={(e) => begin(e, "length", i)}
              onDoubleClick={() => {
                if (!editable || singing || len === 1) return;
                send({ kind: "length", index: i, value: 1 });
              }}
              onKeyDown={(e) => onLengthKey(e, i)}
            >
              <title>{singing ? `${fmtBeats(len)} — drag left or right to change the length` : `vowel ×${len.toFixed(2)} — drag left or right to make it shorter or longer, double-click to undo`}</title>
              <rect className="pitch__hit" x={x1 - 5} y={cy - 9} width={10} height={18} />
              <rect className="pitch__grip" x={x1 - 1.5} y={cy - 7} width={3} height={14} />
              {(lengthDraft?.index === i || (!singing && len !== 1)) && (
                <text className="pitch__value" x={x1 + 4} y={cy + 4}>
                  {singing ? fmtBeats(len) : `×${len.toFixed(2)}`}
                </text>
              )}
            </g>
          </g>
        );
      })}

      {/* pause grips at word ends */}
      {pauseWords.map((w) => {
        const drafting = pauseDraft?.word === w;
        const value = drafting ? pauseDraft.value : committedPause(w);
        const x = (value > 0 ? pauseSpan(w, value, drafting)[1] : (silenceAfter(w)?.t0 ?? words[w].t1)) * pxPerS;
        const text = value > 0 ? (singing ? `rest ${Math.round(value * 100) / 100}` : `${value.toFixed(2)} s`) : "";
        return (
          <g
            key={`p${w}`}
            className={`pitch__pause${value > 0 ? " is-moved" : ""}`}
            tabIndex={editable ? 0 : -1}
            role="slider"
            aria-label={`Pause after “${words[w].text}”`}
            aria-valuemin={0}
            aria-valuemax={singing ? 8 : MAX_PAUSE}
            aria-valuenow={value}
            aria-valuetext={singing ? `${value} beat rest` : `${value.toFixed(2)} s`}
            aria-disabled={!editable}
            onPointerDown={(e) => begin(e, "pause", w)}
            onDoubleClick={() => {
              if (!editable || value === 0) return;
              send({ kind: "pause", word: w, note: lastNoteOf(w), value: 0 });
            }}
            onKeyDown={(e) => onPauseKey(e, w)}
          >
            <title>{`${value > 0 ? (singing ? `${value}-beat rest` : `${value.toFixed(2)} s pause`) : "No pause"} after “${words[w].text}” — drag right to add a ${singing ? "rest" : "pause"}, double-click to remove`}</title>
            <rect className="pitch__hit" x={x - 7} y={H - STRIP} width={14} height={STRIP} />
            <path className="pitch__pause-mark" d={`M${x - 4} ${H - STRIP + 3}h3v10h-3zM${x + 1} ${H - STRIP + 3}h3v10h-3z`} />
            {text && (
              <text className="pitch__value" x={x + 7} y={H - 4}>
                {text}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

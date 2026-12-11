import type { SoundNote } from "../../lang";
import type { Score } from "chimera-kit";
import { useEffect, useRef, useState } from "react";
import { phoneInfo } from "../../engine/anatomy/phonetics";
import type { AudioPlayer } from "../../engine/audioPlayer";
import { spanAt } from "../../engine/sync/playbackSynchronizer";
import { useAnimationFrame } from "../../hooks/useAnimationFrame";
import type { PlaybackState } from "../../types/voice";
import { formatTime } from "../../utils/format";
import { Segmented } from "../controls/Segmented";
import { PitchLane, type PitchLaneData } from "./PitchLane";

interface PhonemeTimelineProps {
  score: Score | null;
  /** Korean / IPA: where each sound came from (a ⚠ marks a stand-in for a sound the engine lacks). */
  notes?: (SoundNote | null)[];
  player: AudioPlayer;
  playback: PlaybackState;
  onError: (message: string) => void;
  /** The pitch graph over the sounds (absent: no audio yet). */
  pitch?: PitchLaneData;
}

type Speed = "0.25" | "0.5" | "0.75" | "1";
const SPEEDS: { value: Speed; label: string; hint: string }[] = [
  { value: "0.25", label: "¼×", hint: "Quarter speed (tape-style: pitch drops too)" },
  { value: "0.5", label: "½×", hint: "Half speed" },
  { value: "0.75", label: "¾×", hint: "Three-quarter speed" },
  { value: "1", label: "1×", hint: "Normal speed" },
];
/** Pixels per second of speech: short sounds (≈ 30 ms) stay wide enough to click. */
const PX_PER_S = 260;

/**
 * The score's sounds (IPA, exact t0/t1 from the engine's plan) and words on a time axis.
 * Clicking a sound or word plays audio and animation from its start; shift-click extends the
 * selection; Loop repeats the selection (the player's native loop, sample-accurate).
 * The playhead and the current-sound highlight are updated directly in the DOM each frame.
 */
export function PhonemeTimeline({ score, notes, player, playback, onError, pitch }: PhonemeTimelineProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const soundRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = useRef(-1);
  // A selection belongs to the score it was made on: with any other score it is ignored, so a
  // render never indexes the new score with old positions (even before effects run).
  const [picked, setSelection] = useState<{ a: number; b: number; score: Score } | null>(null);
  const selection = picked && picked.score === score && score && Math.max(picked.a, picked.b) < score.sounds.length ? picked : null;
  const [loopWanted, setLoop] = useState(false);
  const loop = loopWanted && selection !== null;
  const [speed, setSpeed] = useState<Speed>(() => String(player.rate) as Speed);

  // new audio: the old selection means nothing
  useEffect(() => {
    setSelection(null);
    setLoop(false);
    current.current = -1;
  }, [score]);

  // the player can end the repeat on its own (new audio loaded, a seek outside the region):
  // keep the button truthful
  useEffect(() => player.subscribeLoop((region) => region === null && setLoop(false)), [player]);

  const duration = score?.duration ?? 0;
  const width = Math.max(1, duration * PX_PER_S);
  const range = selection && score ? { t0: score.sounds[Math.min(selection.a, selection.b)].t0, t1: score.sounds[Math.max(selection.a, selection.b)].t1 } : null;

  useEffect(() => {
    player.setLoop(loop && range ? { start: range.t0, end: range.t1 } : null);
  }, [player, loop, range?.t0, range?.t1]); // range is recomputed each render: depend on its values

  useAnimationFrame(() => {
    if (!score) return;
    const t = player.heardPosition;
    const head = headRef.current;
    if (head) head.style.transform = `translateX(${t * PX_PER_S}px)`;
    const i = spanAt(score.sounds, t);
    if (i !== current.current) {
      soundRefs.current[current.current]?.classList.remove("is-current");
      soundRefs.current[i]?.classList.add("is-current");
      current.current = i;
    }
    // keep the playhead in view while playing
    const box = scrollRef.current;
    if (box && playback === "playing") {
      const x = t * PX_PER_S;
      if (x < box.scrollLeft + 40 || x > box.scrollLeft + box.clientWidth - 60) box.scrollLeft = Math.max(0, x - box.clientWidth / 3);
    }
  }, score !== null);

  const playFrom = (t: number) => {
    player.unlock();
    player.play(t).catch((err: unknown) => onError(err instanceof Error ? err.message : String(err)));
  };

  const selectSound = (i: number, extend: boolean) => {
    if (!score) return;
    const next = extend && selection ? { a: selection.a, b: i, score } : { a: i, b: i, score };
    setSelection(next);
    playFrom(score.sounds[Math.min(next.a, next.b)].t0);
  };

  const selectWord = (t0: number, t1: number) => {
    if (!score) return;
    const a = score.sounds.findIndex((s) => s.t0 >= t0 - 1e-6);
    let b = a;
    while (b + 1 < score.sounds.length && score.sounds[b + 1].t1 <= t1 + 1e-6) b++;
    if (a < 0) return;
    setSelection({ a, b, score });
    playFrom(t0);
  };

  return (
    <section className="panel panel--timeline" aria-labelledby="timeline-title">
      <div className="panel__head">
        <h2 id="timeline-title" className="panel__title">
          Pitch &amp; phoneme timeline
        </h2>
        <div className="timeline__controls">
          {pitch && (
            <span className="timeline__label timeline__hint">
              {!pitch.editable
                ? pitch.perf === "sing"
                  ? "Sing the current lyrics to edit their notes"
                  : "Speak the current text to edit its pitch, lengths and pauses"
                : pitch.perf === "sing"
                  ? "Note: drag up/down for pitch · end grip for length · ⏸ under a word for a rest"
                  : "Syllable: drag up/down for pitch · end grip for length · ⏸ under a word for a pause · double-click undoes"}
            </span>
          )}
          {pitch && pitch.perf === "speak" && (pitch.edits.pitch?.length || pitch.edits.length?.length || pitch.edits.pause?.length) ? (
            <button type="button" className="chip" disabled={!pitch.editable} title="Back to the planned pitch, lengths and pauses" onClick={pitch.onReset}>
              Reset edits
            </button>
          ) : null}
          <span className="timeline__label">Speed</span>
          <Segmented
            label="Playback speed"
            value={speed}
            options={SPEEDS}
            onChange={(v) => {
              setSpeed(v);
              player.setRate(Number(v));
            }}
          />
          <button
            type="button"
            className={`chip${loop ? " is-on" : ""}`}
            aria-pressed={loop}
            disabled={!range}
            title={range ? "Repeat the selected sounds" : "Select sounds first (click, shift-click to extend)"}
            onClick={() => setLoop((l) => !l)}
          >
            Loop {range ? `${formatTime(range.t0)}–${formatTime(range.t1)}` : "selection"}
          </button>
        </div>
      </div>
      {!score ? (
        <p className="timeline__empty">The sounds of the spoken sentence appear here, with their exact timing from the engine's plan.</p>
      ) : (
        <div className="timeline__scroll" ref={scrollRef}>
          <div className={`timeline__track${pitch ? " has-pitch" : ""}`} style={{ width }}>
            {pitch && (
              <div className="timeline__pitch">
                <PitchLane data={pitch} pxPerS={PX_PER_S} width={width} />
              </div>
            )}
            <div className="timeline__words">
              {(score.words ?? []).map((w, i) => (
                <button
                  key={i}
                  type="button"
                  className="timeline__word"
                  style={{ left: w.t0 * PX_PER_S, width: (w.t1 - w.t0) * PX_PER_S }}
                  onClick={() => selectWord(w.t0, w.t1)}
                  title={`“${w.text}” ${formatTime(w.t0)}–${formatTime(w.t1)}`}
                >
                  {w.text}
                </button>
              ))}
            </div>
            <div className="timeline__sounds">
              {score.sounds.map((s, i) => {
                const info = phoneInfo(s.sound);
                const note = notes?.[i] ?? null;
                const origin = note ? ` · ${note.grapheme ? `${note.grapheme} ` : ""}${note.role === "aspiration" ? "(aspiration)" : note.role === "tense-release" ? "(tense release)" : ""}${note.substitute ? ` ⚠ stands in for /${note.target}/` : ""}` : "";
                const selected = selection && i >= Math.min(selection.a, selection.b) && i <= Math.max(selection.a, selection.b);
                return (
                  <button
                    key={i}
                    ref={(el) => {
                      soundRefs.current[i] = el;
                    }}
                    type="button"
                    className={`timeline__sound timeline__sound--${info.manner.replace(/\s/g, "-")}${note?.substitute ? " is-substitute" : ""}${selected ? " is-selected" : ""}${i === current.current ? " is-current" : ""}`}
                    style={{ left: s.t0 * PX_PER_S, width: Math.max(2, (s.t1 - s.t0) * PX_PER_S - 1) }}
                    onClick={(e) => selectSound(i, e.shiftKey)}
                    title={`/${s.sound}/ ${info.name}${origin} · ${formatTime(s.t0)}–${formatTime(s.t1)} (${Math.round((s.t1 - s.t0) * 1000)} ms)`}
                    aria-label={`${s.sound === "_" ? "silence" : `sound ${s.sound}`}, ${info.name}, at ${formatTime(s.t0)}`}
                  >
                    {s.sound === "_" ? "·" : s.sound}
                  </button>
                );
              })}
            </div>
            <div className="timeline__head" ref={headRef} aria-hidden="true" />
          </div>
        </div>
      )}
    </section>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArticValues } from "chimera-kit/live";
import type { PhoneInfo } from "../engine/anatomy/phonetics";
import { phoneInfo } from "../engine/anatomy/phonetics";
import type { TractSnapshot } from "../engine/anatomy/tractSnapshot";
import type { AudioPlayer } from "../engine/audioPlayer";
import { type ManualBody, ManualVoice, type ManualVowel } from "../engine/manual/manualVoice";
import { PlaybackSynchronizer } from "../engine/sync/playbackSynchronizer";
import type { HumanArtic } from "../vendor/chimera-visual/types";
import type { SynthesisResult } from "../types/voice";
import { createStore } from "../utils/store";

export type LabMode = "speech" | "manual";
export type ManualStatus = "off" | "loading" | "ready" | "error";

/** What the inspector shows; published ~10×/s (and at every new sound) by the drawing loop. */
export interface Readout {
  mode: LabMode;
  time: number;
  duration: number;
  sound: { index: number; ipa: string; info: PhoneInfo; progress: number; t0: number; t1: number; stress?: number } | null;
  word: string | null;
  f0: number;
  voiced: boolean;
  artic: HumanArtic;
  velumPort: number;
  constriction: { area: number; where: string };
  maxPressure: number;
  pressureKind: "mean" | "acoustic";
  flow: number;
  nasalFlow: number;
  flowEstimated: boolean;
  lungPressure: number | null;
  lungMeasured: boolean;
}

/** One drawing step: the tract now and how much tract time passed since the previous step. */
export interface LabFrame {
  snapshot: TractSnapshot | null;
  /** Seconds of tract time since the last frame (0 while paused, scaled by playback speed). */
  dt: number;
  /** Wall-clock seconds since the last frame. */
  wallDt: number;
  /** The tract jumped (seek, loop wrap, new audio): trails should restart. */
  jumped: boolean;
}

export interface ManualState {
  status: ManualStatus;
  error: string | null;
  body: ManualBody;
  phonating: boolean;
  /** MIDI note (fractional) and source tension. */
  midi: number;
  tension: number;
}

const REGION_NAME = ["", "pharynx", "mouth", "teeth / lips"];

/**
 * The visualization's controller. Keeps the two modes apart:
 *
 *   Speech Mode  engine: the utterance worker (text → score → audio + airway states)
 *                state:  the rendered result; time comes from the audio player
 *   Manual Mode  engine: chimera-kit/live instrument (AudioWorklet), created on entry, freed on exit
 *                state:  articulator targets + held note; time is wall-clock
 *
 * `frame()` is called by the canvas's animation loop; nothing here re-renders React per frame.
 */
export function useChimera(player: AudioPlayer, result: SynthesisResult | null) {
  const [mode, setModeState] = useState<LabMode>("speech");
  const [manual, setManual] = useState<ManualState>({ status: "off", error: null, body: "female", phonating: false, midi: 57, tension: 0.5 });
  const manualRef = useRef<ManualVoice | null>(null);
  // the latest manual state for event handlers (engine calls never run inside state updaters,
  // which React may call twice)
  const manualState = useRef(manual);
  useEffect(() => {
    manualState.current = manual;
  });
  const readout = useMemo(() => createStore<Readout | null>(null), []);

  const sync = useMemo(() => (result ? new PlaybackSynchronizer(result.score, result.telemetry) : null), [result]);

  // ---- manual engine lifecycle
  const stopManual = useCallback(() => {
    manualRef.current?.dispose();
    manualRef.current = null;
  }, []);
  useEffect(() => stopManual, [stopManual]);

  const startManual = useCallback(
    (body: ManualBody) => {
      stopManual();
      const voice = new ManualVoice(body);
      manualRef.current = voice;
      setManual((m) => ({ ...m, status: "loading", error: null, body, phonating: false }));
      const { context, input } = player.output();
      voice
        .init(context, input, (message) => {
          if (manualRef.current === voice) setManual((m) => ({ ...m, error: message })); // not a replaced instrument's
        })
        .then(() => {
          if (manualRef.current !== voice) return;
          voice.source({ tension: manualState.current.tension });
          setManual((m) => ({ ...m, status: "ready" }));
        })
        .catch((err: unknown) => {
          if (manualRef.current !== voice) return;
          manualRef.current = null;
          const message = err instanceof Error ? err.message.replace(/^chimera-kit:\s*/, "") : String(err);
          setManual((m) => ({ ...m, status: "error", error: `Could not start the live engine (${message}).` }));
        });
    },
    [player, stopManual],
  );

  /** Call from a click handler: entering Manual Mode needs the user gesture to start audio. */
  const setMode = useCallback(
    (next: LabMode) => {
      if (next === mode) return;
      if (next === "manual") {
        player.stop(); // Speech playback and the instrument never sound together
        player.unlock();
        startManual(manual.body);
      } else {
        stopManual();
        setManual((m) => ({ ...m, status: "off", phonating: false }));
      }
      readout.set(null);
      setModeState(next);
    },
    [mode, player, startManual, stopManual, manual.body, readout],
  );

  // ---- manual controls (each one acts on the live engine)
  const manualControls = useMemo(
    () => ({
      setBody(body: ManualBody) {
        manualRef.current?.setBody(body);
        setManual((m) => ({ ...m, body }));
      },
      vowel(ipa: ManualVowel) {
        manualRef.current?.vowel(ipa);
      },
      shape(values: ArticValues) {
        manualRef.current?.shape(values);
      },
      setTension(tension: number) {
        manualRef.current?.source({ tension });
        setManual((m) => ({ ...m, tension }));
      },
      setMidi(midi: number) {
        const voice = manualRef.current;
        if (voice?.sounding) voice.phonate(midi);
        setManual((m) => ({ ...m, midi }));
      },
      togglePhonation() {
        const voice = manualRef.current;
        if (!voice?.ready) return;
        player.unlock();
        const { phonating, midi } = manualState.current;
        if (phonating) voice.silence();
        else voice.phonate(midi);
        setManual((m) => ({ ...m, phonating: !phonating }));
      },
      retry() {
        player.unlock();
        startManual(manual.body);
      },
    }),
    [player, startManual, manual.body],
  );

  // ---- per-frame sampling
  const clock = useRef({ wall: 0, t: -1, lastPublish: 0, lastSound: -2, sync: null as PlaybackSynchronizer | null });

  const frame = useCallback(
    (now: number): LabFrame => {
      const c = clock.current;
      const wallDt = c.wall ? Math.min(0.1, (now - c.wall) / 1000) : 0;
      c.wall = now;
      let snapshot: TractSnapshot | null = null;
      let dt = 0;
      let jumped = false;
      let r: Readout | null = null;

      if (mode === "speech" && sync) {
        const t = player.heardPosition;
        const step = t - c.t;
        jumped = c.sync !== sync || c.t < 0 || step < -1e-6 || step > 0.25;
        dt = player.state === "playing" && !jumped ? step : 0;
        c.t = t;
        c.sync = sync;
        snapshot = sync.snapshot(t);
        const pos = sync.position(t);
        const due = now - c.lastPublish > 100 || pos.sound !== c.lastSound;
        if (snapshot && due) {
          c.lastPublish = now;
          c.lastSound = pos.sound;
          const s = pos.sound >= 0 ? sync.score.sounds[pos.sound] : null;
          const w = pos.word >= 0 ? sync.score.words?.[pos.word] : undefined;
          r = describe(snapshot, "speech", {
            time: t,
            duration: sync.duration,
            sound: s ? { index: pos.sound, ipa: s.sound, info: phoneInfo(s.sound), progress: pos.progress, t0: s.t0, t1: s.t1, stress: s.stress } : null,
            word: w?.text ?? null,
            lungPressure: sync.lungPressure,
            lungMeasured: sync.lungPressureMeasured,
          });
        }
      } else if (mode === "manual") {
        snapshot = manualRef.current?.snapshot() ?? null;
        dt = wallDt;
        c.t = -1;
        if (snapshot && now - c.lastPublish > 100) {
          c.lastPublish = now;
          r = describe(snapshot, "manual", { time: 0, duration: 0, sound: null, word: null, lungPressure: null, lungMeasured: false });
        }
      }
      if (r) readout.set(r);
      // Speech Mode holds still while paused/stopped (the folds' slowed cycle included)
      const foldDt = mode === "speech" && player.state !== "playing" ? 0 : wallDt;
      return { snapshot, dt, wallDt: foldDt, jumped };
    },
    [mode, sync, player, readout],
  );

  return { mode, setMode, sync, manual, manualControls, readout, frame };
}

function describe(
  snap: TractSnapshot,
  mode: LabMode,
  extra: Pick<Readout, "time" | "duration" | "sound" | "word" | "lungPressure" | "lungMeasured">,
): Readout {
  const grid = snap.frame.grid;
  let mi = -1;
  let area = Infinity;
  for (let i = 2; i < grid.length - 1; i++) {
    if (grid[i].area < area) {
      area = grid[i].area;
      mi = i;
    }
  }
  let maxPressure = 0;
  for (const p of snap.pressure) maxPressure = Math.max(maxPressure, p);
  return {
    mode,
    ...extra,
    f0: snap.glottis.f0,
    voiced: snap.glottis.vibration > 0.01,
    artic: snap.artic,
    velumPort: snap.velumPort,
    constriction: { area: Number.isFinite(area) ? area : 0, where: mi >= 0 ? REGION_NAME[grid[mi].region] ?? "" : "" },
    maxPressure,
    pressureKind: snap.pressureKind,
    flow: snap.flow.length ? snap.flow[0] : 0,
    nasalFlow: snap.nasalFlow,
    flowEstimated: snap.flowEstimated,
  };
}

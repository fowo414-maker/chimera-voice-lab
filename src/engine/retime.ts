import { type Curve, type Score, type Sound, valueAt } from "chimera-kit";

/** Lengthen (f > 1) or shorten (f < 1) the stretch of time from t0 to t1. */
export interface Stretch {
  t0: number;
  t1: number;
  f: number;
}

/** Insert `d` seconds of silence at time `at` (moved to the nearest sound boundary). */
export interface Pause {
  at: number;
  d: number;
}

const EPS = 1e-6;

/**
 * Changes a score's timing: some spans longer or shorter, silences inserted. Every sound, curve
 * point and word moves with it, so what follows a change keeps its own timing and the pitch,
 * breath and the rest stay on their sounds. The engine renders a score's times exactly, so this
 * is exactly what is heard.
 *
 * Spans must not overlap. A pause holds every curve at its value there; it becomes a silence
 * sound ("_"), joined with one already there (a comma's pause just gets longer).
 */
export function retime(score: Score, stretches: Stretch[], pauses: Pause[]): Score {
  const spans = stretches.filter((s) => s.t1 > s.t0 + EPS && Math.abs(s.f - 1) > 1e-4).sort((a, b) => a.t0 - b.t0);
  // a pause goes between two sounds: at the first boundary at or after its time
  const bounds = score.sounds.map((s) => s.t0).concat(score.duration);
  const cuts: Pause[] = [];
  for (const p of pauses
    .filter((p) => p.d > EPS)
    .map((p) => ({ at: bounds.find((b) => b >= p.at - EPS) ?? score.duration, d: p.d }))
    .sort((a, b) => a.at - b.at)) {
    // two pauses at one boundary are one longer silence
    const last = cuts[cuts.length - 1];
    if (last && Math.abs(last.at - p.at) < EPS) last.d += p.d;
    else cuts.push(p);
  }
  if (!spans.length && !cuts.length) return score;

  /** Where time t goes; at a pause, `after` picks the far side of the inserted silence. */
  const map = (t: number, after: boolean) => {
    let shift = 0;
    for (const s of spans) {
      if (t >= s.t1) shift += (s.f - 1) * (s.t1 - s.t0);
      else if (t > s.t0) shift += (s.f - 1) * (t - s.t0);
    }
    for (const c of cuts) if (t > c.at + EPS || (after && t > c.at - EPS)) shift += c.d;
    return t + shift;
  };

  // sounds, with a silence at each pause
  const sounds: Sound[] = [];
  const pending = [...cuts];
  const addSilence = (t0: number, t1: number) => {
    const last = sounds[sounds.length - 1];
    if (last && last.sound === "_" && Math.abs(last.t1 - t0) < EPS) last.t1 = t1;
    else sounds.push({ sound: "_", t0, t1 });
  };
  for (const s of score.sounds) {
    while (pending.length && pending[0].at <= s.t0 + EPS) {
      const c = pending.shift()!;
      addSilence(map(c.at, false), map(c.at, true));
    }
    const t0 = map(s.t0, true), t1 = map(s.t1, false);
    if (s.sound === "_") addSilence(t0, t1);
    else sounds.push({ ...s, t0, t1 });
  }
  for (const c of pending) addSilence(map(c.at, false), map(c.at, true));

  const curve = (c: Curve): Curve => {
    const pts: [number, number][] = [];
    const times = [...new Set([...c.map((p) => p[0]), ...cuts.map((x) => x.at).filter((t) => t <= (c[c.length - 1]?.[0] ?? 0))])].sort((a, b) => a - b);
    for (const t of times) {
      const v = valueAt(c, t) ?? 0;
      const cut = cuts.find((x) => Math.abs(x.at - t) < EPS);
      if (cut) pts.push([map(t, false), v], [map(t, true), v]); // held through the silence
      else pts.push([map(t, true), v]);
    }
    const out: Curve = [];
    for (const p of pts) if (!out.length || p[0] > out[out.length - 1][0] + 1e-5) out.push(p);
    return out;
  };

  const out: Score = { ...score, duration: map(score.duration, true), sounds };
  for (const key of ["pitch", "breath", "tension", "vibrato", "loudness"] as const) {
    const c = score[key];
    if (c) out[key] = curve(c);
  }
  if (score.words) out.words = score.words.map((w) => ({ ...w, t0: map(w.t0, true), t1: map(w.t1, false) }));
  return out;
}

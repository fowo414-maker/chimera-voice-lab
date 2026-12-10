import type { Vec } from "../vendor/chimera-visual/types";
import { sectionS, type TractSnapshot, valueAtS } from "../engine/anatomy/tractSnapshot";

/**
 * Air particles carried along the tract: trachea → glottis → pharynx → mouth, and through the
 * velum port into the nose.
 *
 * Particle speed at centreline position s is the flow velocity v = U(s) / A(s):
 *   U  volume flow (cm³/s): the engine's flow telemetry (Manual) or the estimate (Speech)
 *   A  cross-section area (cm²): the engine's areas, so air visibly speeds up in a constriction
 *      and stalls behind a closure.
 * Real velocities run 1–40 m/s, far too fast to follow, so on screen they are compressed with
 * Chimera's perceptual mapping (2.2·ln(1 + |v|/30) cm/s); direction and relative speed are kept.
 *
 * Particles are a fixed pool of plain numbers (no allocation per frame).
 */
const TRACT = 170;
const NOSE = 46;
const TRACHEA_CM = 3.2;
const TRACHEA_AREA = 2.5; // cm², adult trachea (it is not part of the acoustic model)

const visual = (v: number) => Math.sign(v) * 2.2 * Math.log1p(Math.abs(v) / 30);

export interface ScreenMap {
  X(p: Vec): number;
  Y(p: Vec): number;
}

export class AirflowVisualizer {
  // tract pool
  #s = new Float32Array(TRACT);
  #u = new Float32Array(TRACT);
  #life = new Float32Array(TRACT);
  #px = new Float32Array(TRACT).fill(NaN);
  #py = new Float32Array(TRACT).fill(NaN);
  // nose pool: fraction along the nasal airway
  #ns = new Float32Array(NOSE);
  #nu = new Float32Array(NOSE);
  #npx = new Float32Array(NOSE).fill(NaN);
  #npy = new Float32Array(NOSE).fill(NaN);
  #nodeS = new Float64Array(0);
  #seed = 12345;
  #point: Vec = { x: 0, y: 0 };

  constructor() {
    for (let i = 0; i < TRACT; i++) this.#spawn(i, true);
    for (let i = 0; i < NOSE; i++) {
      this.#ns[i] = this.#rnd();
      this.#nu[i] = this.#rnd() * 2 - 1;
    }
  }

  /** Forget screen positions (after a resize or a jump in time). */
  reset(): void {
    this.#px.fill(NaN);
    this.#py.fill(NaN);
    this.#npx.fill(NaN);
    this.#npy.fill(NaN);
  }

  #rnd(): number {
    this.#seed = (this.#seed * 16807) % 2147483647;
    return this.#seed / 2147483647;
  }

  #spawn(i: number, anywhere: boolean): void {
    this.#s[i] = anywhere ? -TRACHEA_CM + this.#rnd() * 18 : -TRACHEA_CM + this.#rnd() * 0.6;
    this.#u[i] = this.#rnd() * 2 - 1;
    this.#life[i] = 0.6 + this.#rnd() * 0.9;
    this.#px[i] = NaN;
  }

  /** Advances by `dt` seconds of tract time (0 when paused) and draws. */
  draw(ctx: CanvasRenderingContext2D, snap: TractSnapshot, map: ScreenMap, dt: number): void {
    const f = snap.frame;
    const k = snap.body.scale;
    this.#nodeS = sectionS(snap.nPh, snap.nOr, snap.phLen, snap.orLen, this.#nodeS);
    const nodeS = this.#nodeS;
    const lipS = f.lipS;
    const total = snap.flow.length ? snap.flow[0] : 0;
    const paths = [new Path2D(), new Path2D(), new Path2D()];

    for (let i = 0; i < TRACT; i++) {
      const s = this.#s[i];
      let v: number;
      if (s < 0) v = total / (TRACHEA_AREA * k * k);
      else {
        const U = valueAtS(snap.flow, nodeS, s);
        const A = Math.max(0.05, valueAtS(snap.areas, nodeS, s));
        v = U / A;
      }
      const vis = visual(v);
      this.#s[i] += vis * dt;
      this.#life[i] -= dt * 0.22;
      if (this.#s[i] > lipS || this.#s[i] < -TRACHEA_CM || this.#life[i] <= 0) {
        this.#spawn(i, false);
        continue;
      }
      const pos = this.#position(snap, this.#s[i], this.#u[i]);
      if (!pos) {
        this.#px[i] = NaN;
        continue;
      }
      const x = map.X(pos);
      const y = map.Y(pos);
      if (Number.isFinite(this.#px[i]) && (x !== this.#px[i] || y !== this.#py[i])) {
        const band = Math.min(2, Math.floor(Math.min(1, Math.abs(vis) / 5) * 3));
        paths[band].moveTo(this.#px[i], this.#py[i]);
        paths[band].lineTo(x, y);
      } else if (Math.abs(vis) < 0.05) {
        // stalled (closure / no airflow): a faint dot so the trapped air stays visible
        paths[0].moveTo(x, y);
        paths[0].lineTo(x + 0.5, y);
      }
      this.#px[i] = x;
      this.#py[i] = y;
    }

    // nose branch
    const nose = f.nasalCavity;
    if (snap.nasalFlow > 3 && nose.length > 1) {
      let noseArea = 0;
      for (const a of snap.noseAreas) noseArea += a;
      noseArea = snap.noseAreas.length ? Math.max(0.2, noseArea / snap.noseAreas.length) : 1.0 * k * k;
      let length = 0;
      for (let i = 1; i < nose.length; i++) length += Math.hypot(nose[i].x - nose[i - 1].x, nose[i].y - nose[i - 1].y);
      const step = (visual(snap.nasalFlow / noseArea) * dt) / Math.max(0.1, length);
      for (let i = 0; i < NOSE; i++) {
        this.#ns[i] += step;
        if (this.#ns[i] > 1) {
          this.#ns[i] -= 1;
          this.#npx[i] = NaN;
        }
        const p = this.#along(nose, this.#ns[i], length);
        const x = map.X(p);
        const y = map.Y({ x: p.x, y: p.y + this.#nu[i] * 0.3 * k }); // spread across the airway
        if (Number.isFinite(this.#npx[i])) {
          paths[1].moveTo(this.#npx[i], this.#npy[i]);
          paths[1].lineTo(x, y);
        }
        this.#npx[i] = x;
        this.#npy[i] = y;
      }
    } else {
      this.#npx.fill(NaN);
    }

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    ctx.strokeStyle = "#dff6ff";
    ctx.lineWidth = 1.6;
    paths.forEach((p, i) => {
      ctx.globalAlpha = 0.25 + 0.25 * i;
      ctx.stroke(p);
    });
    ctx.restore();
  }

  /** A point at fraction t of a polyline of the given length. */
  #along(pts: Vec[], t: number, length: number): Vec {
    let target = t * length;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (target <= d) {
        const u = d > 0 ? target / d : 0;
        this.#point.x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * u;
        this.#point.y = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * u;
        return this.#point;
      }
      target -= d;
    }
    return pts[pts.length - 1];
  }

  /** Centreline position s (cm from the glottis), lateral offset u (−1..1) → body point. */
  #position(snap: TractSnapshot, s: number, u: number): Vec | null {
    const f = snap.frame;
    const g = f.grid;
    const k = snap.body.scale;
    const out = this.#point;
    if (s < 0) {
      // trachea, straight below the glottis
      out.x = f.glottis.x + u * 0.5 * k;
      out.y = f.glottis.y + s * k;
      return out;
    }
    if (g.length < 2) return null;
    if (s <= g[0].s) {
      const t = s / Math.max(0.01, g[0].s);
      const mx = (g[0].inner.x + g[0].outer.x) / 2;
      const my = (g[0].inner.y + g[0].outer.y) / 2;
      out.x = f.glottis.x + (mx - f.glottis.x) * t + u * 0.18 * k;
      out.y = f.glottis.y + (my - f.glottis.y) * t;
      return out;
    }
    let lo = 0;
    let hi = g.length - 1;
    if (s >= g[hi].s) return null;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (g[m].s <= s) lo = m;
      else hi = m;
    }
    const t = (s - g[lo].s) / Math.max(1e-6, g[hi].s - g[lo].s);
    const ix = g[lo].inner.x + (g[hi].inner.x - g[lo].inner.x) * t;
    const iy = g[lo].inner.y + (g[hi].inner.y - g[lo].inner.y) * t;
    const ox = g[lo].outer.x + (g[hi].outer.x - g[lo].outer.x) * t;
    const oy = g[lo].outer.y + (g[hi].outer.y - g[lo].outer.y) * t;
    const w = 0.5 + 0.41 * u;
    out.x = ix + (ox - ix) * w;
    out.y = iy + (oy - iy) * w;
    return out;
  }
}

/**
 * CHIMERA's midsagittal vocal-tract geometry, ported line for line from Rust to TypeScript.
 *
 * Source: crates/chimera/src/anatomy/human.rs (HumanVocalTract::compute) and anatomy/geom.rs of
 * CHIMERA (https://github.com/jamesondh/chimera-vocal-synth), as carried in chimera-kit's
 * crates/chimera subtree at the v0.1.0 tag (identical to v0.2.0 for these files).
 * Copyright (c) 2026 Jameson Hodge, MIT License (see src/vendor/chimera-visual/vendor/LICENSE).
 *
 * Why a port: chimera-kit 0.1.0's wasm exposes the geometry only inside an utterance's `airway`
 * state (speech). The live instrument used by Manual Mode reports the articulators it actually
 * holds (`telemetry().artic`) but no outlines, so this function turns those real articulator
 * values into the same outlines the engine computes. `scripts/verify-geometry.mjs` checks the
 * port against frames produced by the wasm engine itself.
 *
 * No imports with runtime effect (only `import type`), so Node can run this file directly.
 */
import type { GridSample, HumanArtic, HumanBody, HumanFrame, Vec } from "../../vendor/chimera-visual/types";

export type TractBody = Pick<HumanBody, "scale" | "pharynx" | "tongueRadius" | "lipWidth">;

// ---------------------------------------------------------------------------- geom.rs
const v = (x: number, y: number): Vec => ({ x, y });
const add = (a: Vec, b: Vec): Vec => v(a.x + b.x, a.y + b.y);
const sub = (a: Vec, b: Vec): Vec => v(a.x - b.x, a.y - b.y);
const scale = (a: Vec, s: number): Vec => v(a.x * s, a.y * s);
const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const norm = (a: Vec): Vec => {
  let l = Math.hypot(a.x, a.y);
  if (l === 0 || Number.isNaN(l)) l = 1;
  return v(a.x / l, a.y / l);
};
const lerpV = (a: Vec, b: Vec, t: number): Vec => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
const polar = (c: Vec, r: number, ang: number): Vec => v(c.x + r * Math.cos(ang), c.y + r * Math.sin(ang));
const rotateAbout = (p: Vec, c: Vec, ang: number): Vec => {
  const s = Math.sin(ang);
  const co = Math.cos(ang);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return v(c.x + dx * co - dy * s, c.y + dx * s + dy * co);
};
const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const DEG = Math.PI / 180;

/** Polyline stored as flat arrays for fast intersection. */
class Polyline {
  xs: number[] = [];
  ys: number[] = [];
  push(p: Vec): this {
    this.xs.push(p.x);
    this.ys.push(p.y);
    return this;
  }
  append(pts: readonly Vec[], skipFirst: boolean): this {
    for (let i = Math.min(skipFirst ? 1 : 0, pts.length); i < pts.length; i++) this.push(pts[i]);
    return this;
  }
  get length(): number {
    return this.xs.length;
  }
  clear(): void {
    this.xs.length = 0;
    this.ys.length = 0;
  }
  toPoints(): Vec[] {
    return this.xs.map((x, i) => v(x, this.ys[i]));
  }
}

function crossingT(ox: number, oy: number, dx: number, dy: number, ax: number, ay: number, bx: number, by: number): number {
  const sa = dx * (ay - oy) - dy * (ax - ox) >= 0;
  const sb = dx * (by - oy) - dy * (bx - ox) >= 0;
  if (sa === sb) return NaN;
  const ex = bx - ax;
  const ey = by - ay;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-15) return NaN;
  return ((ax - ox) * ey - (ay - oy) * ex) / den;
}

function rayPolyline(ox: number, oy: number, dx: number, dy: number, pl: Polyline, tMin: number, tMax: number, out: number[]): number {
  let n = 0;
  const { xs, ys } = pl;
  for (let i = 0; i < xs.length - 1; i++) {
    const t = crossingT(ox, oy, dx, dy, xs[i], ys[i], xs[i + 1], ys[i + 1]);
    if (t >= tMin && t <= tMax && n < out.length) out[n++] = t;
  }
  return n;
}

function rayCrossings(ox: number, oy: number, dx: number, dy: number, pl: Polyline, tMin: number, tMax: number, outT: number[], exit: boolean[]): number {
  let n = 0;
  const { xs, ys } = pl;
  for (let i = 0; i < xs.length - 1; i++) {
    const t = crossingT(ox, oy, dx, dy, xs[i], ys[i], xs[i + 1], ys[i + 1]);
    if (t >= tMin && t <= tMax && n < outT.length) {
      outT[n] = t;
      exit[n] = dx * (ys[i + 1] - ys[i]) - dy * (xs[i + 1] - xs[i]) < 0;
      n++;
    }
  }
  return n;
}

function bezier3(p0: Vec, p1: Vec, p2: Vec, p3: Vec, count: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    out.push(v(a * p0.x + b * p1.x + c * p2.x + d * p3.x, a * p0.y + b * p1.y + c * p2.y + d * p3.y));
  }
  return out;
}

function bezier2(p0: Vec, p1: Vec, p2: Vec, count: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const u = 1 - t;
    out.push(v(u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y));
  }
  return out;
}

function arc(c: Vec, r: number, a0: number, a1: number, count: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < count; i++) out.push(polar(c, r, a0 + ((a1 - a0) * i) / (count - 1)));
  return out;
}

function catmullRom(pts: Vec[], per: number): Vec[] {
  if (pts.length < 3) return pts.slice();
  const out: Vec[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(i + 2, pts.length - 1)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push(
        v(
          0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
        ),
      );
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function tangentAngle(c: Vec, r: number, p: Vec, upper: boolean): number | null {
  const d = dist(c, p);
  if (d <= r * 1.0001) return null;
  const base = Math.atan2(p.y - c.y, p.x - c.x);
  const off = Math.acos(r / d);
  return upper ? base + off : base - off;
}

// ---------------------------------------------------------------------------- human.rs helpers
interface Projection {
  s: number;
  dist: number;
  signed: number;
  seg: number;
}

function projectOn(pl: Polyline, cum: number[], px: number, py: number): Projection {
  let best = Infinity;
  let bs = 0;
  let sign = 1;
  let bseg = 0;
  for (let i = 0; i < pl.xs.length - 1; i++) {
    const ax = pl.xs[i];
    const ay = pl.ys[i];
    const ex = pl.xs[i + 1] - ax;
    const ey = pl.ys[i + 1] - ay;
    const l2 = ex * ex + ey * ey;
    if (l2 < 1e-12) continue;
    let t = ((px - ax) * ex + (py - ay) * ey) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + ex * t;
    const qy = ay + ey * t;
    const d = Math.hypot(px - qx, py - qy);
    if (d < best) {
      best = d;
      bs = cum[i] + t * Math.sqrt(l2);
      const cross = ex * (py - ay) - ey * (px - ax);
      sign = cross < 0 ? 1 : -1;
      bseg = i;
    }
  }
  return { s: bs, dist: best, signed: sign * best, seg: bseg };
}

function pointAlong(pl: Polyline, cum: number[], s: number): Vec {
  let i = 0;
  while (i + 2 < cum.length && cum[i + 1] < s) i++;
  const l = cum[i + 1] - cum[i];
  const u = l > 1e-9 ? clamp((s - cum[i]) / l, 0, 1) : 0;
  return v(pl.xs[i] + (pl.xs[i + 1] - pl.xs[i]) * u, pl.ys[i] + (pl.ys[i + 1] - pl.ys[i]) * u);
}

function signedGap(pl: Polyline, px: number, py: number): number {
  let best = Infinity;
  let inside = false;
  const { xs, ys } = pl;
  for (let i = 0; i < xs.length - 1; i++) {
    const ax = xs[i];
    const ay = ys[i];
    const bx = xs[i + 1];
    const by = ys[i + 1];
    const ex = bx - ax;
    const ey = by - ay;
    const l2 = ex * ex + ey * ey;
    let t = l2 > 1e-12 ? ((px - ax) * ex + (py - ay) * ey) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = px - ax - ex * t;
    const dy = py - ay - ey * t;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) best = d2;
    if (ay > py !== by > py && px < ax + ((py - ay) * ex) / ey) inside = !inside;
  }
  const d = Math.sqrt(best);
  return inside ? -d : d;
}

function closestApproach(pl: Polyline, cum: number[], pts: readonly Vec[]): number {
  let d = Infinity;
  for (const p of pts) {
    const pr = projectOn(pl, cum, p.x, p.y);
    if (pr.signed < d) d = pr.signed;
  }
  return d;
}

// ---------------------------------------------------------------------------- the tract
/** Neutral (schwa-like) articulation for the male template, unscaled coordinates. */
export const NEUTRAL: HumanArtic = {
  jaw: 0.6, tbX: 2.9, tbY: 6.85, ttX: 6.45, ttY: 7.3, ttCurl: 0, root: 0, lipAp: 0.7, lipProt: 0.2,
  lipWidth: 0.5, labiodental: 0, velum: -0.15, larynx: 0, epilarynx: 0, ventricular: 0, lateral: 0, dorsum: 0,
};

/** The calibrated bodies (human.rs BODY_MALE / BODY_FEMALE / BODY_CHILD). */
export const BODIES: Record<"male" | "female" | "child", TractBody> = {
  male: { scale: 1.0, pharynx: 1.0, tongueRadius: 2.25, lipWidth: 4.6 },
  female: { scale: 0.9, pharynx: 0.88, tongueRadius: 2.2, lipWidth: 4.4 },
  child: { scale: 0.74, pharynx: 0.8, tongueRadius: 2.15, lipWidth: 4.0 },
};

const LAB_HANDOVER = 0.5;
const LAB_GAP = 0.3;
const LAB_FRONT_OPENS = 0.7;
const LAB_FRONT_RAMP = 0.1;
const ARC_POINTS = 32;
const MAX_CROSS = 64;
const AREA_LAW = { pharynx: [2.0, 1.4], oral: [2.6, 1.4], front: [2.0, 1.4], ahead: [1.6, 1.4] } as const;

interface Measured {
  inner: Vec;
  outer: Vec;
  d: number;
}

export class HumanVocalTract {
  readonly body: TractBody;
  private readonly k: number;
  private readonly pharWall: Vec[];
  private readonly palate: Vec[];
  private readonly pns: Vec;
  private readonly condyle: Vec;
  private readonly polarC: Vec;
  private readonly polarC2: Vec;
  private readonly nasalCavity: Vec[];
  private readonly tmp: number[] = new Array(MAX_CROSS).fill(0);
  private readonly crossT: number[] = new Array(MAX_CROSS).fill(0);
  private readonly crossExit: boolean[] = new Array(MAX_CROSS).fill(false);

  constructor(body: TractBody) {
    this.body = body;
    this.k = body.scale;
    const p = (x: number, y: number) => this.p(x, y);
    this.pharWall = catmullRom([p(-1.0, -1.5), p(-1.1, 1.5), p(-1.2, 3.6), p(-1.3, 5.6), p(-1.38, 7.5), p(-1.33, 8.9), p(-1.05, 10.1), p(-0.45, 10.9), p(0.4, 11.3)], 4);
    this.pns = p(1.0, 9.75);
    this.palate = catmullRom([p(1.0, 9.6), p(1.8, 9.92), p(2.7, 10.18), p(3.6, 10.3), p(4.4, 10.25), p(5.1, 10.05), p(5.7, 9.72), p(6.15, 9.36), p(6.5, 9.05), p(6.78, 8.7), p(6.98, 8.3), p(7.12, 7.95)], 3);
    this.condyle = p(-2.5, 10.5);
    this.polarC = p(2.6, 6.95);
    this.polarC2 = p(5.0, 6.85);
    this.nasalCavity = catmullRom([this.pns, p(2.5, 10.8), p(5.0, 11.2), p(7.3, 10.6), p(8.0, 10.1)], 4);
  }

  /** Template point → body coordinates. */
  p(x: number, y: number): Vec {
    const k = this.k;
    const ph = this.body.pharynx;
    const xx = x > 0.5 ? 0.5 + (x - 0.5) * 0.86 : x;
    const yy = y < 7 ? 7 - (7 - y) * ph : y;
    return v(xx * k, yy * k);
  }

  /** Inverse of `p()`: body coordinates → template coordinates (for direct manipulation). */
  unP(x: number, y: number): Vec {
    const k = this.k;
    const ph = this.body.pharynx;
    let xx = x / k;
    let yy = y / k;
    if (xx > 0.5) xx = 0.5 + (xx - 0.5) / 0.86;
    if (yy < 7) yy = 7 - (7 - yy) / ph;
    return v(xx, yy);
  }

  /** Geometry for an articulation (HumanVocalTract::compute). */
  compute(a: HumanArtic): HumanFrame {
    const k = this.k;
    const lar = a.larynx * k;
    const glottis = add(this.p(0, 0), v(0, lar));

    // ---- jaw (rotation about the condyle)
    const jawRef = this.p(6.95, 7.75);
    const jawR = dist(this.condyle, jawRef);
    const phi = (-clamp(a.jaw, -0.2, 3.0) * k) / jawR;
    const j = (x: number, y: number) => rotateAbout(this.p(x, y), this.condyle, phi);

    // ---- velum flap from PNS; angle from port area
    const vOpen = clamp(a.velum / 1.2, 0, 1);
    const vAng = (194 + 46 * vOpen) * DEG;
    const vLen = 2.8 * k;
    const vel: Vec[] = [];
    const velOral: Vec[] = [];
    const velNasal: Vec[] = [];
    for (let i = 0; i <= 10; i++) {
      const s = i / 10;
      const sag = Math.sin(s * Math.PI) * k * (0.3 * vOpen - 0.12);
      const c = add(polar(this.pns, vLen * s, vAng), v(0, -sag));
      const nrm = v(-Math.sin(vAng), Math.cos(vAng));
      const th = (0.48 - 0.2 * s) * k;
      velOral.push(add(c, scale(nrm, th)));
      velNasal.push(sub(c, scale(nrm, th)));
      vel.push(c);
    }
    const pal0 = this.palate[0];
    for (let i = 0; i < velOral.length; i++) {
      const u = i / 10 / 0.35;
      if (u < 1) velOral[i] = lerpV(velOral[i], pal0, (1 - u) * (1 - u));
    }

    // ---- outer contour
    const outer = new Polyline();
    const uvY = velOral[velOral.length - 1].y - 0.3 * k;
    for (let i = 0; i < this.pharWall.length; i++) {
      const p = this.pharWall[i];
      if (p.y < uvY) {
        outer.push(p);
        continue;
      }
      if (i > 0) {
        const aa = this.pharWall[i - 1];
        outer.push(lerpV(aa, p, clamp((uvY - aa.y) / Math.max(1e-9, p.y - aa.y), 0, 1)));
      }
      break;
    }
    const roofStart = outer.length;
    for (let i = velOral.length - 1; i >= 0; i--) outer.push(velOral[i]);
    outer.append(this.palate, true);
    const roofEnd = outer.length - 1;
    // upper lip
    const prot = clamp(a.lipProt, -0.2, 1.6) * k;
    const spreadW = clamp(a.lipWidth, 0, 1);
    const yMid = (7.85 - 0.3 * a.jaw) * k;
    const lab = clamp(a.labiodental, 0, 1);
    const ap = a.lipAp * k;
    const lipFrontX = this.p(8.15 + 0.12 * (1 - spreadW), 0).x + prot * 0.95;
    let ulEdge = v(lipFrontX - 0.15 * k, yMid + ap * 0.35 + lab * 0.35 * k);
    let llEdge = v(lipFrontX - 0.25 * k, yMid - ap * 0.65);
    if (lab > 0) {
      const incisor = this.palate[this.palate.length - 1];
      const target = v(incisor.x + 0.05 * k, incisor.y - Math.max(a.lipAp * k, -0.1));
      llEdge = lerpV(llEdge, target, lab);
      ulEdge = lerpV(ulEdge, v(incisor.x + 0.55 * k, incisor.y + 0.45 * k), lab * 0.7);
    }
    const ulBase = this.p(7.32, 8.35);
    const upperLipIn = bezier3(ulBase, add(ulBase, v(0.3 * k + prot * 0.4, 0.05 * k)), add(ulEdge, v(-0.35 * k, 0.12 * k)), ulEdge, 7);
    outer.append(upperLipIn, false);

    // ---- tongue
    const r = this.body.tongueRadius * k;
    const b = this.p(a.tbX, a.tbY);
    const b0 = this.p(NEUTRAL.tbX, NEUTRAL.tbY);
    const vallecula = add(this.p(0.75, 3.3), v(0.45 * (b.x - b0.x) + a.root * k, 0.3 * (b.y - b0.y) + 0.55 * lar));
    const epiBase = add(this.p(0.3, 2.4), v(0, lar));
    const epiTip = add(this.p(0, 4.5), v(0.35 * (vallecula.x - 0.75 * k), lar * 0.8 + 0.15 * (b.y - b0.y)));
    const thB = 200 * DEG;
    const pB = polar(b, r, thB);
    const tanB = v(Math.sin(thB), -Math.cos(thB));
    const hR = dist(vallecula, pB) / 3;
    const root = bezier3(vallecula, add(vallecula, v(0.08 * k, hR)), sub(pB, scale(tanB, hR)), pB, 9);
    let tip = this.p(a.ttX, a.ttY);
    const dT = dist(tip, b);
    if (dT < r * 1.05) tip = add(b, scale(norm(sub(tip, b)), r * 1.05));
    let thF = tangentAngle(b, r, tip, true) ?? Math.atan2(tip.y - b.y, tip.x - b.x);
    while (thF > thB) thF -= 2 * Math.PI;
    while (thF < thB - 2 * Math.PI) thF += 2 * Math.PI;
    const arcPts = arc(b, r, thB, thF, ARC_POINTS);
    const pF = arcPts[arcPts.length - 1];
    const tanF = v(Math.sin(thF), -Math.cos(thF));
    const bl = dist(pF, tip);
    const curl = clamp(a.ttCurl, 0, 1);
    const ctrl = add(add(pF, scale(tanF, bl * 0.5)), v(0, (0.18 + 0.5 * curl) * k));
    const blade = bezier2(pF, ctrl, tip, 7);
    if (a.dorsum > 0) {
      const x0 = b.x;
      const x1 = tip.x;
      const dip = (p: Vec): Vec => {
        const u = (p.x - x0) / Math.max(1e-6, x1 - x0);
        if (u <= 0 || u >= 1) return p;
        const w = Math.sin(Math.PI * u ** 0.8);
        return add(p, v(0, -a.dorsum * 0.9 * k * w * w));
      };
      for (let i = 0; i < arcPts.length; i++) arcPts[i] = dip(arcPts[i]);
      for (let i = 1; i < blade.length - 1; i++) blade[i] = dip(blade[i]);
    }
    const fren = j(5.7, 6.15);
    const under = bezier2(tip, add(tip, v(-0.3 * k - curl * 0.4 * k, -0.6 * k)), fren, 6);
    const floor = [fren, j(6.2, 6.25), j(6.45, 6.55)];
    const liTip = j(6.95, 7.75);
    const lowerTeethPts = [j(6.45, 6.55), j(6.72, 7.15), liTip, j(7.12, 7.45)];
    const llBase = j(7.12, 7.45);
    const lowerLipIn = bezier3(llBase, add(llBase, v(0.25 * k + prot * 0.3, -0.05 * k)), add(llEdge, v(-0.3 * k, -0.12 * k)), llEdge, 7);

    // acoustic inner wall
    const inner = new Polyline();
    inner.push(epiBase).push(epiTip);
    const yRoot = epiTip.y + 0.05 * k;
    const back = [...root, ...arcPts.slice(1)];
    const rootLen = root.length;
    const found = back.findIndex((q) => q.y > yRoot);
    let start: number;
    if (found < 0) {
      start = back.length - 1;
    } else {
      if (found > 0) {
        const aa = back[found - 1];
        const bb = back[found];
        inner.push(lerpV(aa, bb, clamp((yRoot - aa.y) / Math.max(1e-9, bb.y - aa.y), 0, 1)));
      }
      start = found;
    }
    if (start < rootLen) {
      for (let i = start; i < rootLen; i++) inner.push(root[i]);
      inner.append(arcPts, true);
    } else {
      inner.append(arcPts.slice(start - rootLen + 1), true);
    }
    inner.append(blade, true);
    inner.append(under, true);
    inner.append(floor, true);
    inner.append(lowerTeethPts, true);
    inner.append(lowerLipIn, false);

    // ---- grid
    const grid: GridSample[] = [];
    const yEpiTop = glottis.y + 2.4 * k * this.body.pharynx;
    const yPharTop = this.polarC.y;
    const nPh = 12;
    let splitIndex = -1;
    const { tmp, crossT, crossExit } = this;

    const fanInner = (o: Vec, dir: Vec, tOut: number): number => {
      const n = rayCrossings(o.x, o.y, dir.x, dir.y, inner, 0, tOut + 1.5 * k, crossT, crossExit);
      for (let i = 1; i < n; i++) {
        const t = crossT[i];
        const e = crossExit[i];
        let jj = i - 1;
        while (jj >= 0 && crossT[jj] > t) {
          crossT[jj + 1] = crossT[jj];
          crossExit[jj + 1] = crossExit[jj];
          jj--;
        }
        crossT[jj + 1] = t;
        crossExit[jj + 1] = e;
      }
      let tIn: number;
      let i = 0;
      if (n > 0 && crossExit[0]) {
        tIn = crossT[0];
        i = 1;
      } else {
        const backLen = 2.5 * k;
        const nBack = rayPolyline(o.x, o.y, -dir.x, -dir.y, inner, 0, backLen, tmp);
        let tb = backLen;
        for (let q = 0; q < nBack; q++) tb = Math.min(tb, tmp[q]);
        tIn = -tb;
      }
      let tissue = 0;
      while (i < n && crossT[i] < tOut) {
        if (crossExit[i]) {
          i++;
          continue;
        }
        const bb = i + 1 < n ? crossT[i + 1] : tOut + 1.5 * k;
        tissue += Math.min(bb, tOut) - crossT[i];
        i += 2;
      }
      return tIn + tissue;
    };

    const measure = (o: Vec, dir: Vec, maxLen: number, fan: boolean): Measured | null => {
      const nOut = rayPolyline(o.x, o.y, dir.x, dir.y, outer, 0, maxLen, tmp);
      if (nOut === 0) return null;
      let tOut = Infinity;
      for (let i = 0; i < nOut; i++) tOut = Math.min(tOut, tmp[i]);
      let tIn: number;
      if (fan) {
        tIn = fanInner(o, dir, tOut);
      } else {
        const nIn = rayPolyline(o.x, o.y, dir.x, dir.y, inner, 0, tOut + 1.5 * k, tmp);
        tIn = -Infinity;
        for (let i = 0; i < nIn; i++) if (tmp[i] > tIn && tmp[i] < tOut + 1.5 * k) tIn = tmp[i];
        if (tIn === -Infinity) tIn = Math.max(0, tOut - 3.5 * k);
      }
      const d = Math.max(0, tOut - tIn);
      return { inner: add(o, scale(dir, Math.min(tIn, tOut))), outer: add(o, scale(dir, tOut)), d };
    };
    const sample = (m: Measured, region: 0 | 1 | 2 | 3): GridSample => ({
      inner: m.inner, outer: m.outer, mid: lerpV(m.inner, m.outer, 0.5), d: m.d, area: 0, s: 0, region, ray: m.d,
    });

    for (let i = 0; i < nPh; i++) {
      const y = lerp(yEpiTop + 0.12 * k, yPharTop, i / nPh);
      const m = measure(v(4.6 * k, y), v(-1, 0), 9 * k, false);
      if (m) grid.push(sample(m, 1));
    }
    const nRad = 30;
    for (let i = 0; i <= nRad; i++) {
      const t = i / nRad;
      const ang = lerp(180, 36, t) * DEG;
      const w = t < 0.45 ? 0 : (t - 0.45) / 0.55;
      const c = lerpV(this.polarC, this.polarC2, w * w * (3 - 2 * w));
      const dir = v(Math.cos(ang), Math.sin(ang));
      const m = measure(c, dir, 8 * k, true);
      if (!m) continue;
      if (splitIndex < 0 && ang <= 150 * DEG) splitIndex = grid.length;
      grid.push(sample(m, splitIndex < 0 ? 1 : 2));
    }
    const incisorTip = this.palate[this.palate.length - 1];
    const xStart = incisorTip.x + 0.03 * k;
    const xEnd = Math.max(xStart + 0.3 * k, Math.min(ulEdge.x, llEdge.x) - 0.04 * k);
    const nFr = 6;
    const teethIdx = grid.length;
    for (let i = 0; i < nFr; i++) {
      const x = lerp(xStart, xEnd, i / (nFr - 1));
      const m = measure(v(x, 4 * k), v(0, 1), 8 * k, false);
      if (!m) continue;
      if (x > llEdge.x) {
        const face = Math.min(llEdge.y - ((x - llEdge.x) * 4) / 3, m.outer.y);
        const open = smoothstep(LAB_FRONT_OPENS, 1, lab) * smoothstep(0, LAB_FRONT_RAMP * k, x - llEdge.x);
        const yIn = lerp(face, m.outer.y - 3.5 * k, open);
        m.inner = v(x, yIn);
        m.d = m.outer.y - yIn;
      }
      grid.push(sample(m, 3));
    }
    const lipW = (1.1 + (this.body.lipWidth - 1.1) * spreadW) * k;

    // ---- soft-tissue contact model
    const roof = new Polyline();
    roof.xs.push(...outer.xs.slice(roofStart, roofEnd + 1));
    roof.ys.push(...outer.ys.slice(roofStart, roofEnd + 1));
    const cum: number[] = new Array(roof.xs.length).fill(0);
    for (let i = 1; i < roof.xs.length; i++) cum[i] = cum[i - 1] + Math.hypot(roof.xs[i] - roof.xs[i - 1], roof.ys[i] - roof.ys[i - 1]);
    const tipPts = [...blade.slice(2), ...under.slice(1, 3)];
    const tipC = closestApproach(roof, cum, tipPts);
    const bodyC = closestApproach(roof, cum, arcPts);
    {
      const outl = new Polyline();
      outl.append(root, false);
      outl.append(arcPts, true);
      outl.append(blade, true);
      outl.append(under, true);
      outl.append(floor, true);
      outl.push(root[0]);
      const press = 1 - smoothstep(-0.06 * k, 0, Math.min(tipC, bodyC));
      const half = 0.1 * k * (1 + press);
      const roofLen = cum[cum.length - 1];
      for (const g of grid) {
        if (g.region === 0) continue;
        const pr = projectOn(roof, cum, g.outer.x, g.outer.y);
        const onRoof = 1 - smoothstep(0.15 * k, 0.25 * k, pr.dist);
        if (onRoof <= 0) continue;
        let dc = signedGap(outl, g.outer.x, g.outer.y);
        if (dc - half - pr.dist <= 0.6 * k) {
          for (const fr of [-1, -0.5, 0.5, 1]) {
            const q = pointAlong(roof, cum, clamp(pr.s + fr * half, 0, roofLen));
            dc = Math.min(dc, signedGap(outl, q.x, q.y));
          }
        }
        const w = (1 - smoothstep(0.15 * k, 0.6 * k, dc)) * onRoof;
        const cap = (1 - smoothstep(0.45 * k, 0.6 * k, dc)) * onRoof;
        if (w <= 0 && cap <= 0) continue;
        const dp = Math.max(0, dc);
        const dm = g.d + (Math.min(g.d, dp) - g.d) * cap;
        g.d = dm + (dp - dm) * w;
      }
    }

    // lip contact
    {
      const edgeX = Math.min(ulEdge.x, llEdge.x);
      const rl = 0.6 * k;
      const labOpen = smoothstep(0, LAB_HANDOVER, lab);
      const apEff = labOpen >= 1 ? Infinity : ap + (LAB_GAP * k * labOpen) / (1 - labOpen);
      const px = this.palate[this.palate.length - 1].x;
      for (const g of grid) {
        if (g.region !== 3 || g.mid.x < px) continue;
        const dxl = Math.max(0, edgeX - g.mid.x);
        g.d = Math.min(g.d, Math.max(0, apEff + (dxl * dxl) / (2 * rl)));
      }
    }

    // ---- areas
    const teethX = this.palate[this.palate.length - 1].x;
    for (const g of grid) {
      if (g.region === 1) {
        g.area = AREA_LAW.pharynx[0] * g.d ** AREA_LAW.pharynx[1];
      } else if (g.region === 2) {
        const ahead = smoothstep(0, 0.4 * k, g.mid.x - tip.x);
        g.area = lerp(AREA_LAW.oral[0] * g.d ** AREA_LAW.oral[1], AREA_LAW.ahead[0] * g.d ** AREA_LAW.ahead[1], ahead);
      } else {
        const u = clamp((g.mid.x - teethX) / (0.45 * k), 0, 1);
        const dental = AREA_LAW.front[0] * g.d ** AREA_LAW.front[1];
        const lip = (Math.PI / 4) * g.d * lipW;
        g.area = lerp(dental, lip, u);
      }
    }
    for (let i = 1; i < grid.length - 1; i++) {
      const lim = 1.35 * Math.max(grid[i - 1].area, grid[i + 1].area);
      if (grid[i].area > lim) grid[i].area = lim;
    }
    if (a.lateral > 0) {
      for (const g of grid) {
        if (g.region >= 2 && dist(g.mid, tip) < 1.4 * k) g.area = Math.max(g.area, a.lateral * 0.35 * k * k);
      }
    }

    // ---- centreline s
    let s = 2.4 * k * this.body.pharynx;
    for (let i = 0; i < grid.length; i++) {
      if (i > 0) s += dist(grid[i].mid, grid[i - 1].mid);
      grid[i].s = s;
    }
    const last = grid.length - 1;

    // ---- drawing parts
    const upperLip = [...upperLipIn, ...bezier3(ulEdge, add(ulEdge, v(0.25 * k, 0.35 * k)), this.p(8.3, 9.6), this.p(7.9, 10.4), 6).slice(1)];
    const lowerLip = [...lowerLipIn, ...bezier3(llEdge, add(llEdge, v(0.3 * k, -0.4 * k)), j(8.1, 6.3), j(7.6, 5.6), 6).slice(1)];
    return {
      outer: outer.toPoints(),
      inner: inner.toPoints(),
      tongue: [...root, ...arcPts.slice(1), ...blade.slice(1), ...under.slice(1), ...floor.slice(1)],
      velum: [...velNasal, ...velOral.slice().reverse()],
      upperLip,
      lowerLip,
      upperTeeth: [this.p(6.15, 9.36), this.p(6.78, 8.7), this.p(7.12, 7.95), this.p(7.38, 8.7), this.p(7.4, 9.3)],
      lowerTeeth: lowerTeethPts,
      jawBone: [j(7.25, 6.75), j(7.4, 5.4), j(6.4, 4.6), j(3.5, 4.4), j(1.2, 5.2), j(-0.6, 7.4), j(-1.9, 9.6)],
      epiglottis: [epiBase, epiTip, vallecula],
      nasalCavity: this.nasalCavity.slice(),
      glottis,
      grid,
      length: grid[last].s,
      pharynxLength: splitIndex > 0 ? grid[splitIndex].s : grid[nPh].s,
      teethS: teethIdx < grid.length ? grid[teethIdx].s : grid[last].s,
      lipS: grid[last].s,
      velumPort: Math.max(0, a.velum) * k * k,
      lipArea: grid[last].area,
      tongueCenter: b,
      tongueRadius: r,
      tip,
      splitIndex,
    };
  }
}

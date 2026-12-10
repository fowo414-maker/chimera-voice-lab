import type { TractSnapshot } from "../engine/anatomy/tractSnapshot";
import { sectionS, valueAtS } from "../engine/anatomy/tractSnapshot";
import { VoiceModel } from "../vendor/chimera-visual/model";
import type { HumanFrame, Vec } from "../vendor/chimera-visual/types";
import { faceHandles, type HandleId } from "../vendor/chimera-visual/vendor/anatomy";
import { heat, pressureLevel } from "../vendor/chimera-visual/vendor/colors";
import { buildProfile, type Profile } from "../vendor/chimera-visual/vendor/profile";
import { chaikin, type Pt } from "../vendor/chimera-visual/vendor/vector";
import { AirflowVisualizer } from "./airflowVisualizer";
import { ORGANS, type OrganId } from "./organs";

export type { HandleId };

export interface ViewFlags {
  labels: boolean;
  airflow: boolean;
  pressure: boolean;
  /** Manual Mode: draggable articulator handles. */
  handles: boolean;
}

export interface DrawOptions {
  /** Seconds of *tract* time since the last draw: 0 while paused, × playback speed. */
  dt: number;
  /** Seconds of wall time since the last draw (the slowed fold animation runs on it). */
  wallDt: number;
  hover: OrganId | null;
  hoverHandle: HandleId | null;
  dragHandle: HandleId | null;
}

export interface ScreenHandle {
  id: HandleId;
  x: number;
  y: number;
  label: string;
}

const BG = "#0e0f10";
const CONTEXT_LINE = "#3b4148";
const CONTEXT_DIM = "#262b31";
/** The folds' drawn vibration rate (Hz): real f0 (80–400 Hz) is far beyond a 60 fps display. */
export const FOLD_DISPLAY_HZ = 2.5;

/** Handles Manual Mode offers. The tongue tip is omitted: the live engine (chimera-kit 0.1.0)
 *  ignores ttX/ttY shape values (measured), so dragging it would change nothing audible. */
const MANUAL_HANDLES: HandleId[] = ["tongue", "jaw", "lips", "velum", "larynx"];

const HANDLE_COLOR: Record<HandleId, string> = {
  tongue: ORGANS.tongue.color,
  tip: ORGANS.tongue.color,
  jaw: ORGANS.jaw.color,
  lips: ORGANS.lips.color,
  velum: ORGANS.velum.color,
  larynx: ORGANS.larynx.color,
};

/**
 * Draws the midsagittal head-and-neck section on a 2D canvas.
 *
 * Geometry: the tract outlines (tongue, lips, jaw, teeth, velum, epiglottis, airway grid) are the
 * engine's own HumanFrame; the surrounding head, palate, cartilages, trachea and nasal cavity come
 * from Chimera's own profile drawing (vendored `buildProfile`, MIT), which derives them from that
 * frame. This renderer adds per-structure colours, cavity fills, pressure/airflow overlays,
 * labels, hit-testing for tooltips, and the glottis inset.
 */
export class VocalTractRenderer {
  readonly airflow = new AirflowVisualizer();
  #scale = 20;
  #ox = 0;
  #oy = 0;
  #w = 0;
  #h = 0;
  #model: VoiceModel | null = null;
  #modelKey = "";
  #profile: Profile | null = null;
  #profileFrame: HumanFrame | null = null;
  #hits: { id: OrganId; path: Path2D; stroke?: number }[] = [];
  #ctx: CanvasRenderingContext2D | null = null;
  #foldPhase = 0;
  #nodeS = new Float64Array(0);
  #bodyKey = "";
  #handles: ScreenHandle[] = [];

  /** Canvas size in CSS px; the camera fits the head and neck for this body. */
  resize(w: number, h: number): void {
    this.#w = w;
    this.#h = h;
    this.#bodyKey = "";
    this.airflow.reset();
  }

  #fit(snap: TractSnapshot): void {
    const { scale: k, pharynx } = snap.body;
    const key = `${this.#w}x${this.#h}:${k}:${pharynx}`;
    if (key === this.#bodyKey) return;
    this.#bodyKey = key;
    // the region that matters: lips to the back of the neck, trachea to above the nose
    const x0 = -6.2 * k;
    const x1 = 10.6 * k;
    const y0 = (7 - (7 + 5.2) * pharynx) * k;
    const y1 = 15.2 * k;
    const pad = 14;
    this.#scale = Math.max(1, Math.min((this.#w - 2 * pad) / (x1 - x0), (this.#h - 2 * pad) / (y1 - y0)));
    this.#ox = pad + (this.#w - 2 * pad - (x1 - x0) * this.#scale) / 2 - x0 * this.#scale;
    this.#oy = pad + (this.#h - 2 * pad - (y1 - y0) * this.#scale) / 2 + y1 * this.#scale;
    this.airflow.reset();
  }

  X = (p: Vec): number => this.#ox + p.x * this.#scale;
  Y = (p: Vec): number => this.#oy - p.y * this.#scale;

  /** CSS px → body cm. */
  toBody(x: number, y: number): Vec {
    return { x: (x - this.#ox) / this.#scale, y: (this.#oy - y) / this.#scale };
  }

  /** Body cm → the engine's template coordinates (inverse of its P()), for the last drawn body. */
  unP(x: number, y: number): Vec {
    return this.#model ? this.#model.tract.unP(x, y) : { x, y };
  }

  get pxPerCm(): number {
    return this.#scale;
  }

  model(snap: TractSnapshot): VoiceModel {
    const b = snap.body;
    const key = `${b.scale}:${b.pharynx}:${b.tongueRadius}:${b.lipWidth}:${snap.nPh}:${snap.nOr}`;
    if (!this.#model || key !== this.#modelKey) {
      this.#model = new VoiceModel({ name: "body", ...b }, snap.nPh, snap.nOr);
      this.#modelKey = key;
    }
    return this.#model;
  }

  /** The structure under a CSS-px point (topmost first), from the last draw. */
  hitTest(x: number, y: number): OrganId | null {
    const ctx = this.#ctx;
    if (!ctx) return null;
    // Paths are built in CSS px. With an identity transform they are tested as-is, so the
    // point is given in CSS px too (independent of the device pixel ratio).
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    let found: OrganId | null = null;
    for (let i = this.#hits.length - 1; i >= 0 && !found; i--) {
      const h = this.#hits[i];
      if (h.stroke) {
        ctx.lineWidth = h.stroke;
        if (ctx.isPointInStroke(h.path, x, y) || ctx.isPointInPath(h.path, x, y)) found = h.id;
      } else if (ctx.isPointInPath(h.path, x, y)) {
        found = h.id;
      }
    }
    ctx.restore();
    return found;
  }

  /** Manual Mode handles, in CSS px, from the last draw. */
  get handles(): readonly ScreenHandle[] {
    return this.#handles;
  }

  handleAt(x: number, y: number): HandleId | null {
    let best: HandleId | null = null;
    let bd = 16;
    for (const h of this.#handles) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < bd) {
        bd = d;
        best = h.id;
      }
    }
    return best;
  }

  draw(ctx: CanvasRenderingContext2D, snap: TractSnapshot, view: ViewFlags, o: DrawOptions): void {
    this.#ctx = ctx;
    this.#fit(snap);
    const f = snap.frame;
    const model = this.model(snap);
    if (this.#profileFrame !== f || !this.#profile) {
      this.#profile = buildProfile(model, f, snap.artic);
      this.#profileFrame = f;
    }
    const G = this.#profile;
    const k = snap.body.scale;
    this.#hits = [];

    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.#w, this.#h);

    // ---- context: head outline, skull, spine (dim, not interactive)
    this.#stroke(ctx, this.#path([...G.skinLower]), CONTEXT_LINE, 1.4);
    this.#stroke(ctx, this.#path([...G.skinUpper]), CONTEXT_LINE, 1.4);
    this.#stroke(ctx, this.#path(G.skull, true), CONTEXT_DIM, 1);
    this.#stroke(ctx, this.#path(G.eye), CONTEXT_DIM, 1);
    for (const v of G.vertebrae) this.#stroke(ctx, this.#path(v), CONTEXT_DIM, 1);
    this.#stroke(ctx, this.#path(G.outerWall), "#4a525b", 1.3);

    // ---- nasal cavity
    const nasal = this.#path(G.nasal, true);
    this.#fill(ctx, nasal, ORGANS.nasalCavity.color, 0.16);
    this.#stroke(ctx, nasal, ORGANS.nasalCavity.color, 1.2, 0.8);
    for (const t of G.turbinates) this.#stroke(ctx, this.#path(t), ORGANS.nasalCavity.color, 1, 0.45);
    this.#hits.push({ id: "nasalCavity", path: nasal });

    // ---- airway (pharynx + oral cavity), filled section by section from the engine's grid
    this.#nodeS = sectionS(snap.nPh, snap.nOr, snap.phLen, snap.orLen, this.#nodeS);
    this.#drawAirway(ctx, snap, view.pressure);

    // ---- trachea
    const tr = G.trachea;
    const trachea = this.#path([tr[0][0], tr[0][1], tr[1][1], tr[1][0]], true);
    this.#fill(ctx, trachea, ORGANS.trachea.color, 0.12);
    for (const l of tr) this.#stroke(ctx, this.#path(l), ORGANS.trachea.color, 1.3);
    for (const r of G.rings) this.#stroke(ctx, this.#path(r), ORGANS.trachea.color, 1, 0.6);
    this.#hits.push({ id: "trachea", path: trachea });

    // ---- hard palate (bone band between its oral and nasal surfaces)
    const palate = this.#path([...G.palOral, ...G.palNasal.slice().reverse()], true);
    this.#fill(ctx, palate, ORGANS.hardPalate.color, 0.55);
    this.#stroke(ctx, palate, ORGANS.hardPalate.color, 1.2);
    this.#hits.push({ id: "hardPalate", path: palate });

    // ---- soft palate
    const velum = this.#smooth(f.velum, 2, true);
    this.#fill(ctx, velum, ORGANS.velum.color, 0.6);
    this.#stroke(ctx, velum, ORGANS.velum.color, 1.4);
    this.#hits.push({ id: "velum", path: velum });

    // ---- jaw
    const jaw = this.#path([...G.jawLower, ...G.jawUpper.slice().reverse()], true);
    this.#fill(ctx, jaw, ORGANS.jaw.color, 0.35);
    this.#stroke(ctx, this.#path(G.jawLower), ORGANS.jaw.color, 1.6);
    this.#hits.push({ id: "jaw", path: jaw });

    // ---- larynx: thyroid cartilage, hyoid, epiglottis
    const thyroid = this.#path(G.thyroid, true);
    this.#fill(ctx, thyroid, ORGANS.larynx.color, 0.22);
    this.#stroke(ctx, thyroid, ORGANS.larynx.color, 1.2);
    this.#stroke(ctx, this.#path(G.hyoid, true), ORGANS.larynx.color, 1, 0.6);
    const epiglottis = this.#path(f.epiglottis.slice(0, 3));
    this.#stroke(ctx, epiglottis, ORGANS.larynx.color, 2.6 * Math.min(1.2, this.#scale / 22));
    this.#hits.push({ id: "larynx", path: thyroid });
    this.#hits.push({ id: "larynx", path: epiglottis, stroke: 10 });

    // ---- tongue
    const tongue = this.#path(f.tongue, true);
    this.#fill(ctx, tongue, ORGANS.tongue.color, 0.55);
    ctx.save();
    ctx.clip(tongue);
    for (const fb of G.fibres) this.#stroke(ctx, this.#path(fb), "#ffd0d8", 0.7, 0.18);
    ctx.restore();
    this.#stroke(ctx, this.#path(f.tongue), ORGANS.tongue.color, 1.8);
    this.#hits.push({ id: "tongue", path: tongue });

    // ---- teeth
    const upperTeeth = this.#path(f.upperTeeth, true);
    const lowerTeeth = this.#path(G.lowerTeeth, true);
    for (const t of [upperTeeth, lowerTeeth]) {
      this.#fill(ctx, t, ORGANS.teeth.color, 0.85);
      this.#stroke(ctx, t, "#bdb6a4", 1);
      this.#hits.push({ id: "teeth", path: t });
    }

    // ---- lips
    for (const lip of [f.upperLip, f.lowerLip]) {
      const p = this.#smooth(lip, 2, true);
      this.#fill(ctx, p, ORGANS.lips.color, 0.62);
      this.#stroke(ctx, p, ORGANS.lips.color, 1.6);
      this.#hits.push({ id: "lips", path: p });
    }

    // ---- vocal folds (side view: the fold edges at the glottis; opening is animated)
    const opening = this.#foldOpening(snap, o.wallDt);
    const g = f.glottis;
    const gap = (0.04 + 0.32 * opening) * k;
    const folds = new Path2D();
    for (const [side, dir] of [[G.folds[0], -1], [G.folds[1], 1]] as const) {
      side.forEach((p, i) => {
        const tip = i === 1;
        const q = { x: tip ? g.x + dir * gap : p.x, y: p.y };
        if (i === 0) folds.moveTo(this.X(q), this.Y(q));
        else folds.lineTo(this.X(q), this.Y(q));
      });
      folds.closePath();
    }
    this.#fill(ctx, folds, ORGANS.vocalFolds.color, 0.9);
    this.#hits.push({ id: "vocalFolds", path: folds, stroke: 12 });

    // ---- overlays
    if (view.airflow) this.airflow.draw(ctx, snap, this, o.dt);
    this.#drawConstriction(ctx, snap);
    if (o.hover) this.#highlight(ctx, o.hover);
    if (view.labels) this.#drawLabels(ctx, snap, G);
    this.#handles = view.handles ? this.#drawHandles(ctx, snap, model, o) : [];
    this.#drawGlottisInset(ctx, snap, opening);
    if (view.pressure) this.#drawPressureLegend(ctx, snap);
  }

  // ------------------------------------------------------------------ airway
  #drawAirway(ctx: CanvasRenderingContext2D, snap: TractSnapshot, pressure: boolean): void {
    const f = snap.frame;
    const grid = f.grid;
    if (grid.length < 2) return;
    const pharynx = new Path2D();
    const oral = new Path2D();
    const quad = (p: Path2D, a: Vec, b: Vec, c: Vec, d: Vec) => {
      p.moveTo(this.X(a), this.Y(a));
      p.lineTo(this.X(b), this.Y(b));
      p.lineTo(this.X(c), this.Y(c));
      p.lineTo(this.X(d), this.Y(d));
      p.closePath();
    };
    // the short laryngeal tube between the glottis and the first grid line
    const k = snap.body.scale;
    const g0 = grid[0];
    const gl = f.glottis;
    quad(pharynx, { x: gl.x - 0.35 * k, y: gl.y }, { x: gl.x + 0.35 * k, y: gl.y }, g0.inner, g0.outer);
    for (let i = 0; i < grid.length - 1; i++) {
      const a = grid[i];
      const b = grid[i + 1];
      const target = b.region === 1 ? pharynx : oral;
      quad(target, a.inner, a.outer, b.outer, b.inner);
      if (pressure) {
        const p = new Path2D();
        quad(p, a.inner, a.outer, b.outer, b.inner);
        const level = this.#pressureLevel(snap, (a.s + b.s) / 2);
        ctx.globalAlpha = 0.25 + 0.65 * level;
        ctx.fillStyle = heat(level);
        ctx.fill(p);
        ctx.globalAlpha = 1;
      }
    }
    if (pressure) {
      const p = new Path2D();
      quad(p, { x: gl.x - 0.35 * k, y: gl.y }, { x: gl.x + 0.35 * k, y: gl.y }, g0.inner, g0.outer);
      const level = this.#pressureLevel(snap, 0);
      ctx.globalAlpha = 0.25 + 0.65 * level;
      ctx.fillStyle = heat(level);
      ctx.fill(p);
      ctx.globalAlpha = 1;
    } else {
      this.#fill(ctx, pharynx, ORGANS.pharynx.color, 0.3);
      this.#fill(ctx, oral, ORGANS.oralCavity.color, 0.26);
    }
    this.#hits.push({ id: "pharynx", path: pharynx }, { id: "oralCavity", path: oral });
    // the airway walls from the engine's measurement (outer: roof and back wall; inner: tongue side)
    this.#stroke(ctx, this.#path(f.inner), "#5d6670", 1, 0.8);
  }

  /** 0..1 colour level of the pressure at centreline position s. */
  #pressureLevel(snap: TractSnapshot, s: number): number {
    const p = valueAtS(snap.pressure, this.#nodeS, s);
    if (snap.pressureKind === "acoustic") return pressureLevel(p) ** 0.85;
    // aerodynamic gauge pressure: 0 (atmospheric) … ~10⁴ dyn/cm² (≈ 10 cmH₂O, lung pressure)
    return Math.max(0, Math.min(1, p / 9000)) ** 0.6;
  }

  #drawPressureLegend(ctx: CanvasRenderingContext2D, snap: TractSnapshot): void {
    const x = 14;
    const y = 14;
    const w = 120;
    for (let i = 0; i < w; i++) {
      ctx.fillStyle = heat(i / (w - 1));
      ctx.fillRect(x + i, y + 16, 1, 6);
    }
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillStyle = "#c9d1d9";
    ctx.textBaseline = "alphabetic";
    if (snap.pressureKind === "mean") {
      ctx.fillText("Air pressure (engine, ±20 ms mean)", x, y + 10);
      ctx.fillStyle = "#8b949e";
      ctx.fillText("0", x, y + 34);
      ctx.fillText("9 cmH₂O", x + w - 46, y + 34);
    } else {
      ctx.fillText("Sound pressure RMS (engine)", x, y + 10);
      ctx.fillStyle = "#8b949e";
      ctx.fillText("40", x, y + 34);
      ctx.fillText("4000 dyn/cm²", x + w - 70, y + 34);
    }
  }

  /** Marks the narrowest point of the tract with its area: the place of articulation, measured. */
  #drawConstriction(ctx: CanvasRenderingContext2D, snap: TractSnapshot): void {
    const grid = snap.frame.grid;
    let mi = -1;
    let ma = Infinity;
    for (let i = 2; i < grid.length - 1; i++) {
      if (grid[i].area < ma) {
        ma = grid[i].area;
        mi = i;
      }
    }
    if (mi < 0 || ma >= 0.8) return;
    const g = grid[mi];
    const x0 = this.X(g.inner);
    const y0 = this.Y(g.inner);
    const x1 = this.X(g.outer);
    const y1 = this.Y(g.outer);
    ctx.save();
    ctx.strokeStyle = "#ffffff";
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.fillStyle = "#ffffff";
    const text = ma <= 0.0005 ? "closed" : `${ma.toFixed(2)} cm²`;
    ctx.fillText(text, Math.max(x0, x1) + 6, Math.min(y0, y1) - 4);
    ctx.restore();
  }

  #highlight(ctx: CanvasRenderingContext2D, id: OrganId): void {
    ctx.save();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.9;
    ctx.setLineDash([4, 3]);
    for (const h of this.#hits) if (h.id === id) ctx.stroke(h.path);
    ctx.restore();
  }

  // ------------------------------------------------------------------ vocal folds
  /**
   * The folds' displayed opening (0 closed … 1 wide). The real folds vibrate at f0 (≈ 85–400 Hz),
   * which no display can show, so the vibration is drawn slowed to FOLD_DISPLAY_HZ:
   *   Manual: the engine's real glottal-area waveform, replayed slowly.
   *   Speech: a schematic open/close cycle, its strength from the engine's acoustic pressure.
   */
  #foldOpening(snap: TractSnapshot, wallDt: number): number {
    const gs = snap.glottis;
    this.#foldPhase = (this.#foldPhase + wallDt * FOLD_DISPLAY_HZ) % 1;
    const rest = gs.abduction;
    if (gs.vibration <= 0.01) return rest;
    const w = gs.waveform;
    if (w && w.length > 8) {
      let max = 0;
      for (const a of w) max = Math.max(max, a);
      // one displayed cycle scans the cycles inside the 256-sample window
      const idx = Math.min(w.length - 1, Math.floor(this.#foldPhase * w.length));
      return Math.min(1, rest + (max > 0 ? w[idx] / 0.3 : 0));
    }
    const cycle = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.#foldPhase);
    return Math.min(1, rest + 0.55 * gs.vibration * cycle);
  }

  /** A top-down view of the glottis (anterior at the top), where fold motion is visible. */
  #drawGlottisInset(ctx: CanvasRenderingContext2D, snap: TractSnapshot, opening: number): void {
    const gs = snap.glottis;
    const w = 150;
    const h = gs.waveform ? 122 : 98;
    const x = this.#w - w - 12;
    const y = this.#h - h - 12;
    ctx.save();
    ctx.fillStyle = "rgba(14,15,16,0.88)";
    ctx.strokeStyle = "#2a2f35";
    ctx.lineWidth = 1;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.font = "600 10px system-ui, sans-serif";
    ctx.fillStyle = ORGANS.vocalFolds.color;
    ctx.fillText("GLOTTIS · TOP VIEW", x + 8, y + 14);

    // folds: two wedges from the front commissure (top) to the arytenoids (bottom)
    const cx = x + w / 2;
    const top = y + 24;
    const bottom = y + 70;
    const spread = 3 + 20 * opening;
    ctx.fillStyle = ORGANS.vocalFolds.color;
    ctx.globalAlpha = 0.9;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, top);
      ctx.lineTo(cx + dir * spread, bottom);
      ctx.lineTo(cx + dir * (spread + 9), bottom);
      ctx.lineTo(cx + dir * 22, top + 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#0b0c0d";
    ctx.beginPath();
    ctx.moveTo(cx, top + 1);
    ctx.lineTo(cx - spread + 0.5, bottom);
    ctx.lineTo(cx + spread - 0.5, bottom);
    ctx.closePath();
    ctx.fill();

    ctx.font = "10px system-ui, sans-serif";
    ctx.fillStyle = "#c9d1d9";
    const state = gs.vibration > 0.01 ? (gs.f0 > 0 ? `vibrating · ${gs.f0.toFixed(0)} Hz` : "vibrating") : gs.abduction > 0.4 ? "open (no voice)" : "closed";
    ctx.fillText(state, x + 8, y + 84);
    ctx.fillStyle = "#8b949e";
    ctx.fillText(
      gs.vibration > 0.01 && gs.f0 > 0
        ? `drawn ${Math.round(gs.f0 / FOLD_DISPLAY_HZ)}× slower${gs.schematic ? " · schematic" : ""}`
        : gs.schematic
          ? "schematic (no glottis data)"
          : "engine glottal area",
      x + 8,
      y + 95,
    );
    if (gs.waveform) this.#drawWaveform(ctx, gs.waveform, x + 8, y + 100, w - 16, 16);
    ctx.restore();
  }

  #drawWaveform(ctx: CanvasRenderingContext2D, wave: Float32Array, x: number, y: number, w: number, h: number): void {
    ctx.strokeStyle = ORGANS.vocalFolds.color;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < wave.length; i++) {
      const px = x + (i / (wave.length - 1)) * w;
      const py = y + h - Math.min(1, wave[i] / 0.3) * h;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ labels & handles
  #drawLabels(ctx: CanvasRenderingContext2D, snap: TractSnapshot, G: Profile): void {
    const f = snap.frame;
    const grid = f.grid;
    const mid = (pts: Vec[]) => pts[Math.floor(pts.length / 2)];
    const centroid = (pts: Vec[]) => {
      let x = 0;
      let y = 0;
      for (const p of pts) {
        x += p.x;
        y += p.y;
      }
      return { x: x / pts.length, y: y / pts.length };
    };
    const phar = grid.filter((g) => g.region === 1);
    const oral = grid.filter((g) => g.region === 2);
    const anchors: [OrganId, Vec | undefined, number, number][] = [
      ["nasalCavity", centroid(G.nasal), 0, -70],
      ["hardPalate", mid(G.palOral), 10, -38],
      ["velum", mid(f.velum), -40, -34],
      ["oralCavity", oral.length ? oral[Math.floor(oral.length * 0.55)].mid : undefined, 30, -54],
      ["tongue", f.tongueCenter, 4, 6],
      ["teeth", f.upperTeeth[2], 46, -10],
      ["lips", f.upperLip[6], 40, 20],
      ["jaw", mid(G.jawLower), 34, 36],
      ["pharynx", phar.length ? phar[Math.floor(phar.length / 2)].mid : undefined, -80, 0],
      ["larynx", centroid(G.thyroid), 50, 6],
      ["vocalFolds", f.glottis, -86, 14],
      ["trachea", { x: f.glottis.x, y: f.glottis.y - 2.4 * snap.body.scale }, -70, 10],
    ];
    ctx.save();
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    for (const [id, p, dx, dy] of anchors) {
      if (!p) continue;
      const ax = this.X(p);
      const ay = this.Y(p);
      const lx = ax + dx;
      const ly = ay + dy;
      const organ = ORGANS[id];
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = organ.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(lx, ly);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = organ.color;
      ctx.beginPath();
      ctx.arc(ax, ay, 2, 0, Math.PI * 2);
      ctx.fill();
      const text = organ.name;
      const tw = ctx.measureText(text).width;
      const tx = dx < 0 ? lx - tw - 4 : lx + 4;
      ctx.fillStyle = "rgba(14,15,16,0.8)";
      ctx.fillRect(tx - 3, ly - 8, tw + 6, 16);
      ctx.fillStyle = organ.color;
      ctx.fillText(text, tx, ly);
    }
    ctx.restore();
  }

  #drawHandles(ctx: CanvasRenderingContext2D, snap: TractSnapshot, model: VoiceModel, o: DrawOptions): ScreenHandle[] {
    const out: ScreenHandle[] = [];
    for (const h of faceHandles(model, snap.frame, snap.artic)) {
      if (!MANUAL_HANDLES.includes(h.id)) continue;
      const x = this.X(h.pos);
      const y = this.Y(h.pos);
      const active = h.id === o.dragHandle || h.id === o.hoverHandle;
      ctx.save();
      ctx.fillStyle = "#0e0f10";
      ctx.strokeStyle = HANDLE_COLOR[h.id];
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, active ? 9 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = HANDLE_COLOR[h.id];
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      if (active) {
        ctx.font = "600 11px system-ui, sans-serif";
        ctx.fillText(`${h.label} — drag`, x + 14, y - 12);
      }
      ctx.restore();
      out.push({ id: h.id, x, y, label: h.label });
    }
    return out;
  }

  // ------------------------------------------------------------------ helpers
  #path(pts: readonly Vec[], close = false): Path2D {
    const p = new Path2D();
    pts.forEach((q, i) => (i ? p.lineTo(this.X(q), this.Y(q)) : p.moveTo(this.X(q), this.Y(q))));
    if (close) p.closePath();
    return p;
  }

  #smooth(pts: readonly Vec[], iterations: number, close: boolean): Path2D {
    const screen: Pt[] = pts.map((q) => [this.X(q), this.Y(q)]);
    const smooth = chaikin(screen, iterations);
    const p = new Path2D();
    smooth.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    if (close) p.closePath();
    return p;
  }

  #fill(ctx: CanvasRenderingContext2D, path: Path2D, color: string, alpha: number): void {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fill(path);
    ctx.globalAlpha = 1;
  }

  #stroke(ctx: CanvasRenderingContext2D, path: Path2D, color: string, width: number, alpha = 1): void {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke(path);
    ctx.globalAlpha = 1;
  }
}

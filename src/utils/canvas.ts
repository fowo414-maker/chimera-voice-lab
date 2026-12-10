/** Canvas colors, kept in step with the CSS variables in index.css. */
export const CANVAS_THEME = {
  background: "#0e0f10",
  grid: "#1f2224",
  axis: "#2c3033",
  label: "#6b7378",
  muted: "#3a4044",
  accent: "#2ec4b6",
  accentDim: "rgba(46, 196, 182, 0.18)",
  playhead: "#e8eaeb",
  font: '10px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
} as const;

/**
 * Sizes the canvas backing store to its CSS size × devicePixelRatio, so lines stay sharp on
 * high-DPI screens. Returns the drawing context scaled to CSS pixels and the CSS size.
 */
export function prepareCanvas(canvas: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width, height };
}

// Lets the verify scripts import the app's TypeScript modules (src/**/*.ts) with Node's built-in
// type stripping: the app imports siblings without an extension (Vite's style), so a relative
// import that has none is tried with ".ts", then as a folder's "index.ts". Usage: node --import ./scripts/ts-resolve.mjs <script>
import { register } from "node:module";

const hook = `
export async function resolve(specifier, context, next) {
  const relative = specifier.startsWith("./") || specifier.startsWith("../");
  if (relative && !/[.](ts|tsx|js|mjs|json)$/.test(specifier)) {
    try { return await next(specifier + ".ts", context); } catch {}
    try { return await next(specifier + "/index.ts", context); } catch {}
  }
  return next(specifier, context);
}`;
register("data:text/javascript," + encodeURIComponent(hook));

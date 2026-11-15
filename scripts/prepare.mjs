// npm `prepare`: runs after a local install and when npm prepares this
// repository as a git dependency. It builds only the root package surface, and
// only when that surface is absent, so repeated local installs stay cheap.
import { existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const built = [
  "core.js",
  "core.d.ts",
  "language-service.js",
  "cli.js",
  "monaco.js",
  "monaco.d.ts",
  "browser-parser.js",
  "wasm_exec.js",
  "parser.wasm.gz",
].every((file) => existsSync(path.join(root, "dist", file)));
if (!built) {
  let tools = true;
  try {
    await import("esbuild");
    await import("typescript");
  } catch {
    tools = false;
  }
  if (tools) await (await import("./build-package.mjs")).buildPackage();
  else
    console.warn(
      "@questra-ai/osl: build tools are not installed; skipped the package build. Run `npm run build:package` after installing devDependencies.",
    );
}

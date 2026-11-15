// Lean build of the root package surface consumed as a pinned git dependency:
// self-contained Node ESM bundles, the browser editor entries (Monaco adapter,
// browser parser and its WebAssembly) and declaration files. No demo, VS Code
// or Playwright work happens here; see scripts/build.mjs for those.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "dist");
const source = (file) => path.join(root, "packages", file);

// Workspace aliases resolve to sources, so no workspace dist is required.
const alias = {
  "@questra-ai/osl-core": source("osl-core/src/index.ts"),
  "@questra-ai/osl-core/portable": source("osl-core/src/portable.ts"),
  "@questra-ai/osl-core/source": source("osl-core/src/source.ts"),
  "@questra-ai/osl-core/expressions": source("osl-core/src/expressions.ts"),
  "@questra-ai/osl-core/contracts": source("osl-core/src/contracts.ts"),
  "@questra-ai/osl-language-service": source(
    "osl-language-service/src/index.ts",
  ),
};
// Runtime dependencies declared by the root manifest stay external.
const external = ["@cdktf/hcl2json", "acorn", "zod"];

export async function buildPackage() {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  for (const [entry, outfile] of [
    ["osl-core/src/index.ts", "core.js"],
    ["osl-language-service/src/index.ts", "language-service.js"],
    ["osl-cli/src/cli.ts", "cli.js"],
  ])
    await build({
      entryPoints: [source(entry)],
      outfile: path.join(out, outfile),
      bundle: true,
      platform: "node",
      target: "node22",
      format: "esm",
      sourcemap: false,
      logLevel: "warning",
      alias,
      external,
    });

  // Browser editor entries. The Monaco adapter shares the language service
  // bundle instead of carrying a second copy; `monaco-editor` is a type-only
  // import, so the host application supplies Monaco itself.
  await build({
    entryPoints: [source("osl-monaco/src/index.ts")],
    outfile: path.join(out, "monaco.js"),
    bundle: true,
    platform: "browser",
    target: "es2022",
    format: "esm",
    sourcemap: false,
    logLevel: "warning",
    plugins: [
      {
        name: "shared-language-service",
        setup(pending) {
          pending.onResolve(
            { filter: /^@questra-ai\/osl-language-service$/ },
            () => ({ path: "./language-service.js", external: true }),
          );
        },
      },
    ],
  });
  // The browser parser entry loads the Go runtime shim itself; the shim and
  // the parser WebAssembly are the parser package's own files, unmodified.
  await build({
    entryPoints: [source("osl-browser-parser/src/index.ts")],
    outfile: path.join(out, "browser-parser.js"),
    bundle: true,
    platform: "browser",
    target: "es2022",
    format: "esm",
    sourcemap: false,
    logLevel: "warning",
    banner: { js: 'import "./wasm_exec.js";' },
  });
  const parserPackage = path.dirname(
    createRequire(import.meta.url).resolve("@cdktf/hcl2json/package.json"),
  );
  await copyFile(
    path.join(parserPackage, "wasm/wasm_exec.js"),
    path.join(out, "wasm_exec.js"),
  );
  await copyFile(
    path.join(parserPackage, "main.wasm.gz"),
    path.join(out, "parser.wasm.gz"),
  );

  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
  const emitted = spawnSync(
    process.execPath,
    [tsc, "-p", path.join(root, "tsconfig.package.json")],
    { cwd: root, stdio: "inherit" },
  );
  if (emitted.status !== 0) throw new Error("Declaration emit failed");

  // Declarations keep authored specifiers. Published declarations need
  // relative `.js` specifiers that resolve without this repository's paths.
  const types = path.join(out, "types");
  const targets = Object.fromEntries(
    Object.entries(alias).map(([name, file]) => [
      name,
      path.join(types, path.relative(path.join(root, "packages"), file)),
    ]),
  );
  for (const file of await declarationFiles(types)) {
    const text = await readFile(file, "utf8");
    const rewritten = text.replace(
      /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"']+)\2/g,
      (match, lead, quote, specifier) => {
        let next = specifier;
        if (targets[specifier]) {
          next = path
            .relative(path.dirname(file), targets[specifier])
            .split(path.sep)
            .join("/");
          if (!next.startsWith(".")) next = `./${next}`;
        } else if (!specifier.startsWith(".")) return match;
        return `${lead}${quote}${next.replace(/\.ts$/, ".js")}${quote}`;
      },
    );
    if (rewritten !== text) await writeFile(file, rewritten);
  }
  await writeFile(
    path.join(out, "core.d.ts"),
    'export * from "./types/osl-core/src/index.js";\n',
  );
  await writeFile(
    path.join(out, "language-service.d.ts"),
    'export * from "./types/osl-language-service/src/index.js";\n',
  );
  await writeFile(
    path.join(out, "monaco.d.ts"),
    'export * from "./types/osl-monaco/src/index.js";\n',
  );
  await writeFile(
    path.join(out, "browser-parser.d.ts"),
    'export * from "./types/osl-browser-parser/src/index.js";\n',
  );
}

async function declarationFiles(folder) {
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) files.push(...(await declarationFiles(file)));
    else if (entry.name.endsWith(".d.ts")) files.push(file);
  }
  return files;
}

if (import.meta.url === new URL(`file://${process.argv[1]}`).href)
  await buildPackage();

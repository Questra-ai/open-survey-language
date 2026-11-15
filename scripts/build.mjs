import { build } from "esbuild";
import { cp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { buildPackage } from "./build-package.mjs";
const root = path.resolve(import.meta.dirname, "..");
process.chdir(root);
// Root package surface (git-dependency bundles and declarations).
await buildPackage();
const base = {
  bundle: true,
  platform: "node",
  target: "node22",
  sourcemap: false,
  logLevel: "info",
};
for (const name of [
  "osl-core",
  "osl-language-service",
  "osl-monaco",
  "osl-browser-parser",
]) {
  await build({
    ...base,
    entryPoints: [`packages/${name}/src/index.ts`],
    outfile: `packages/${name}/dist/index.js`,
    format: "esm",
    external: ["@cdktf/hcl2json", "@questra-ai/osl-core"],
  });
}
await build({
  ...base,
  entryPoints: ["packages/osl-cli/src/cli.ts"],
  outfile: "packages/osl-cli/dist/cli.js",
  format: "esm",
  external: ["@cdktf/hcl2json", "@questra-ai/osl-core"],
});
await build({
  ...base,
  entryPoints: ["packages/osl-core/src/portable.ts"],
  outfile: "packages/osl-core/dist/portable.js",
  platform: "browser",
  format: "esm",
});
for (const name of ["source", "expressions", "contracts"])
  await build({
    ...base,
    entryPoints: [`packages/osl-core/src/${name}.ts`],
    outfile: `packages/osl-core/dist/${name}.js`,
    platform: "browser",
    format: "esm",
  });
await build({
  ...base,
  entryPoints: ["packages/osl-language-service/src/index.ts"],
  outfile: "packages/osl-language-service/dist/browser.js",
  platform: "browser",
  format: "esm",
});
await build({
  ...base,
  entryPoints: ["packages/osl-vscode/src/extension.ts"],
  outfile: "packages/osl-vscode/dist/extension.cjs",
  format: "cjs",
  external: ["vscode", "@cdktf/hcl2json"],
});
// Preserve the parser's own directory structure: its WASM loader uses __dirname.
// Only registry dependency trees are copied; workspace packages are bundled.
const destination = path.join(root, "packages/osl-vscode/dist/node_modules");
await rm(destination, { recursive: true, force: true });
async function copyDependency(name, from, into) {
  const require = createRequire(path.join(from, "package.json"));
  let folder = path.dirname(require.resolve(name));
  while (true) {
    try {
      if (
        JSON.parse(await readFile(path.join(folder, "package.json"), "utf8"))
          .name === name
      )
        break;
    } catch {}
    const parent = path.dirname(folder);
    if (parent === folder)
      throw new Error(`Cannot locate manifest for ${name}`);
    folder = parent;
  }
  const manifestPath = path.join(folder, "package.json");
  const target = path.join(into, name);
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(folder)) {
    if (entry === "node_modules") continue;
    await cp(path.join(folder, entry), path.join(target, entry), {
      recursive: true,
    });
  }
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  for (const dependency of Object.keys(manifest.dependencies ?? {}))
    await copyDependency(dependency, folder, path.join(target, "node_modules"));
}
await copyDependency("@cdktf/hcl2json", root, destination);

const { writeFile } = await import("node:fs/promises");
const { gunzipSync } = await import("node:zlib");
await mkdir("examples/monaco/dist", { recursive: true });
await cp(
  "node_modules/@cdktf/hcl2json/wasm/wasm_exec.js",
  "examples/monaco/dist/wasm_exec.js",
);
await writeFile(
  "examples/monaco/dist/parser.wasm",
  gunzipSync(await readFile("node_modules/@cdktf/hcl2json/main.wasm.gz")),
);
const web = await build({
  entryPoints: ["examples/monaco/main.ts"],
  outfile: "examples/monaco/dist/app.js",
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  metafile: true,
  loader: { ".ttf": "file" },
  logLevel: "info",
});
await build({
  entryPoints: ["node_modules/monaco-editor/esm/vs/editor/editor.worker.js"],
  outfile: "examples/monaco/dist/editor.worker.js",
  bundle: true,
  platform: "browser",
  format: "iife",
});
const forbidden = Object.keys(web.metafile.inputs).filter((f) =>
  /osl-vscode|osl-core\/src\/index|hcl2json\/lib|node:/.test(f),
);
if (forbidden.length)
  throw new Error(`Browser boundary violation: ${forbidden}`);
await mkdir("artifacts", { recursive: true });
await writeFile(
  "artifacts/browser-boundary.json",
  JSON.stringify(
    { forbidden, inputs: Object.keys(web.metafile.inputs) },
    null,
    2,
  ),
);

await mkdir("examples/monaco/dist/notices", { recursive: true });
await cp("third-party", "examples/monaco/dist/notices", { recursive: true });
await cp("third-party", "packages/osl-vscode/dist/notices", {
  recursive: true,
});
await cp(
  "node_modules/monaco-editor/LICENSE",
  "examples/monaco/dist/notices/Monaco-MIT.txt",
);
await cp(
  "node_modules/monaco-editor/ThirdPartyNotices.txt",
  "examples/monaco/dist/notices/Monaco-ThirdPartyNotices.txt",
);

for (const [source, name] of [
  ["LICENSE", "OSL-Apache-2.0.txt"],
  ["NOTICE", "OSL-NOTICE.txt"],
  ["node_modules/acorn/LICENSE", "Acorn-MIT.txt"],
  ["node_modules/zod/LICENSE", "Zod-MIT.txt"],
])
  for (const target of [
    "examples/monaco/dist/notices",
    "packages/osl-vscode/dist/notices",
  ])
    await cp(source, `${target}/${name}`);

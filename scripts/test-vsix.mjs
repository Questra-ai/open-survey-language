import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
const { version } = JSON.parse(
  await readFile(path.join(root, "packages/osl-vscode/package.json"), "utf8"),
);
const unpacked = await mkdtemp(path.join(os.tmpdir(), "osl-vsix-"));
// Repeated package runs must not relabel the last VSIX result as a source run.
try {
  const source = JSON.parse(
    await readFile(
      path.join(root, "artifacts/vscode-verification.json"),
      "utf8",
    ),
  );
  if (
    source.passed &&
    source.extensionPath === path.join(root, "packages/osl-vscode")
  ) {
    await writeFile(
      path.join(root, "artifacts/vscode-source-verification.json"),
      JSON.stringify(source, null, 2),
    );
  }
} catch {}
execFileSync("unzip", [
  "-q",
  path.join(root, `artifacts/osl-${version}.vsix`),
  "-d",
  unpacked,
]);
const run = spawnSync(
  process.execPath,
  [path.join(root, "scripts/vscode.mjs"), "test"],
  {
    env: {
      ...process.env,
      OSL_EXTENSION_PATH: path.join(unpacked, "extension"),
    },
    stdio: "inherit",
  },
);
if (run.status !== 0) process.exit(run.status ?? 1);
const result = JSON.parse(
  await readFile(path.join(root, "artifacts/vscode-verification.json"), "utf8"),
);
if (!result.passed || result.extensionPath !== path.join(unpacked, "extension"))
  throw new Error("Packaged extension path was not verified");
await writeFile(
  path.join(root, "artifacts/vsix-verification.json"),
  JSON.stringify(result, null, 2),
);
console.log(
  "Packaged VSIX passed from a temporary directory outside the repository.",
);

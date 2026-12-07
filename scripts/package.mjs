import { createVSIX } from "@vscode/vsce";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
const extension = path.join(root, "packages/osl-vscode");
const { version } = JSON.parse(
  await readFile(path.join(extension, "package.json"), "utf8"),
);
await mkdir(path.join(root, "artifacts"), { recursive: true });
await createVSIX({
  cwd: extension,
  packagePath: path.join(root, `artifacts/osl-${version}.vsix`),
  dependencies: false,
});

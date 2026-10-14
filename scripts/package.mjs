import { createVSIX } from "@vscode/vsce";
import { mkdir } from "node:fs/promises";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
await mkdir(path.join(root, "artifacts"), { recursive: true });
await createVSIX({
  cwd: path.join(root, "packages/osl-vscode"),
  packagePath: path.join(root, "artifacts/osl-0.2.0.vsix"),
  dependencies: false,
  allowMissingRepository: true,
  skipLicense: true,
});

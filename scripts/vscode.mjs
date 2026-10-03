import { spawn, execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile, cp, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
const root = path.resolve(import.meta.dirname, "..");
await rm(path.join(root, "fixtures/vscode"), { recursive: true, force: true });
await mkdir(path.join(root, "fixtures/vscode"), { recursive: true });
await cp(path.join(root, "examples"), path.join(root, "fixtures/vscode"), {
  recursive: true,
  filter: (p) => !p.includes("monaco"),
});
await cp(
  path.join(root, "fixtures/legacy/fixtures"),
  path.join(root, "fixtures/vscode"),
  { recursive: true },
);
const test = process.argv[2] === "test";
// macOS IPC sockets have a 103-character path limit; keep the profile path short.
const profileBase = path.join(
  os.tmpdir() === "/tmp" || process.platform === "darwin"
    ? "/tmp"
    : os.tmpdir(),
  `qsl-${createHash("sha256").update(root).digest("hex").slice(0, 8)}-${test ? "test" : "demo"}`,
);
const profile = test ? await mkdtemp(profileBase + "-") : profileBase;
await mkdir(path.join(profile, "User"), { recursive: true });
await mkdir(path.join(root, "artifacts"), { recursive: true });
await writeFile(
  path.join(profile, "User/settings.json"),
  JSON.stringify({
    "telemetry.telemetryLevel": "off",
    "update.mode": "none",
    "extensions.autoUpdate": false,
    "workbench.startupEditor": "none",
    "workbench.enableExperiments": false,
    "window.title": `QSL — \${activeEditorShort}`,
    "editor.fontSize": 18,
  }),
);
const binary =
  process.env.QSL_VSCODE_BINARY ??
  (process.platform === "darwin"
    ? "/Applications/Visual Studio Code.app/Contents/MacOS/Code"
    : "code");
const args = [
  `--user-data-dir=${profile}`,
  `--extensions-dir=${path.join(profile, "extensions")}`,
  `--extensionDevelopmentPath=${process.env.QSL_EXTENSION_PATH ?? path.join(root, "packages/qsl-vscode")}`,
  "--disable-extensions",
  "--disable-updates",
  "--skip-welcome",
  "--skip-release-notes",
  "--disable-workspace-trust",
  "--new-window",
  ...(test
    ? [`--extensionTestsPath=${path.join(root, "tests/vscode.cjs")}`]
    : []),
  path.join(root, "fixtures/vscode"),
];
const env = { ...process.env, QSL_REPO: root };
env.VSCODE_CLI = "1"; // Use this process environment; do not resolve a user's login shell.
delete env.ELECTRON_RUN_AS_NODE;
delete env.VSCODE_IPC_HOOK_CLI;
// An x64 Node installation can otherwise launch universal VS Code under Rosetta.
let appleSilicon = false;
if (process.platform === "darwin") {
  try {
    appleSilicon =
      execFileSync("/usr/sbin/sysctl", ["-n", "hw.optional.arm64"], {
        encoding: "utf8",
      }).trim() === "1";
  } catch {}
}
const child = spawn(
  appleSilicon ? "/usr/bin/arch" : binary,
  appleSilicon ? ["-arm64", binary, ...args] : args,
  { env, stdio: "inherit" },
);
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
const timeout = test
  ? setTimeout(() => {
      console.error("VS Code test host timed out after 180 seconds.");
      child.kill("SIGTERM");
      process.exitCode = 1;
      setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGKILL");
      }, 5000).unref();
    }, 180000)
  : undefined;
child.on("exit", (code, signal) => {
  clearTimeout(timeout);
  process.exitCode = code ?? (signal ? 1 : 0);
});

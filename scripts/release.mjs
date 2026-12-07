// Release helpers for the CI workflows (.github/workflows/release.yml and
// nightly.yml). Each command prints one result to stdout, or fails with a
// message saying what to fix. See docs/releasing.md.
//
//   node scripts/release.mjs check <tag>         a release tag agrees with the repository
//   node scripts/release.mjs notes <version> [<base-url>]
//                                                the CHANGELOG section of a version; relative
//                                                links made absolute against <base-url>
//   node scripts/release.mjs nightly-version     the version of tonight's build
//   node scripts/release.mjs set-version <ver>   writes a version into both manifests (CI only)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const manifests = ["package.json", "packages/osl-vscode/package.json"];
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const readJson = (file) =>
  JSON.parse(readFileSync(path.join(root, file), "utf8"));
const version = () => readJson("package.json").version;
const fail = (message) => {
  console.error(`release: ${message}`);
  process.exit(1);
};

/** The section of CHANGELOG.md headed `## <version>`, without its heading. */
function notes(wanted) {
  const lines = readFileSync(path.join(root, "CHANGELOG.md"), "utf8").split(
    "\n",
  );
  const heading = new RegExp(`^## ${wanted.replace(/\./g, "\\.")}(\\s|$)`);
  const start = lines.findIndex((line) => heading.test(line));
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}

function check(tag) {
  if (!tag?.startsWith("v")) fail(`"${tag}" is not a release tag (vX.Y.Z).`);
  const wanted = tag.slice(1);
  if (!SEMVER.test(wanted))
    fail(
      `"${tag}" is not vMAJOR.MINOR.PATCH. Pre-releases are the nightly build's, not a tag's.`,
    );
  for (const file of manifests) {
    const found = readJson(file).version;
    if (found !== wanted)
      fail(
        `${file} says version ${found}, the tag says ${wanted}. Set the version in a pull request before tagging.`,
      );
  }
  const section = notes(wanted);
  if (!section)
    fail(
      `CHANGELOG.md has no "## ${wanted}" section with release notes. Add one in a pull request before tagging.`,
    );
  console.log(wanted);
}

/**
 * `<next>-nightly.<yyyymmdd>.<run>`. `<next>` is the manifest's version while
 * that version is unreleased, and the next patch once it has been tagged, so
 * a nightly always sorts after the last release and before the next one.
 */
function nightlyVersion() {
  const current = version();
  const parts = SEMVER.exec(current);
  if (!parts) fail(`package.json version ${current} is not MAJOR.MINOR.PATCH.`);
  const tags = execFileSync("git", ["tag", "--list", `v${current}`], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const next = tags
    ? `${parts[1]}.${parts[2]}.${Number(parts[3]) + 1}`
    : current;
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const run = Number(process.env.GITHUB_RUN_NUMBER ?? 0);
  console.log(`${next}-nightly.${day}.${run}`);
}

function setVersion(wanted) {
  if (!wanted) fail("set-version needs a version.");
  for (const file of manifests) {
    const json = readJson(file);
    json.version = wanted;
    writeFileSync(path.join(root, file), `${JSON.stringify(json, null, 2)}\n`);
  }
  console.log(wanted);
}

const [command, argument] = process.argv.slice(2);
switch (command) {
  case "check":
    check(argument);
    break;
  case "notes": {
    const section = notes(argument ?? version());
    if (!section) fail(`CHANGELOG.md has no "## ${argument}" section.`);
    const base = process.argv[4];
    // A release page is not in the repository, so a link relative to it breaks.
    console.log(
      base
        ? section.replace(
            /\]\((?!https?:|#|\/|mailto:)([^)\s]+)\)/g,
            (_, target) => `](${base.replace(/\/?$/, "/")}${target})`,
          )
        : section,
    );
    break;
  }
  case "nightly-version":
    nightlyVersion();
    break;
  case "set-version":
    setVersion(argument);
    break;
  default:
    fail(
      "usage: release.mjs check <tag> | notes <version> | nightly-version | set-version <version>",
    );
}

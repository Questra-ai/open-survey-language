// Writing OSL (spec/authoring.md) is the guide a person or a tool reads
// before writing a survey, and hosts read it from the installed package. A
// reader copies its examples, so each is a complete survey that verifies with
// no finding at all: no error and no warning. (markdown-snippets.test.mjs
// checks every other snippet for errors only.) The guide is linked from the
// specification overview and ships in the package.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@questra-ai/osl-language-service";

const GUIDE = "spec/authoring.md";
const service = createLanguageService(parse);
const FENCE = /^(`{3,})(.*)$/;

/** Each fenced block of the guide, with its info string and first line. */
function blocks(text) {
  const out = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE.exec(lines[i]);
    if (!open) continue;
    const body = [];
    let j = i + 1;
    while (j < lines.length && !lines[j].startsWith(open[1]))
      body.push(lines[j++]);
    out.push({
      where: `${GUIDE}:${i + 1}`,
      info: open[2].trim(),
      source: body.join("\n") + "\n",
    });
    i = j;
  }
  return out;
}

const examples = blocks(await readFile(GUIDE, "utf8")).filter(
  (block) => /^(hcl|osl)\b/.test(block.info) || block.info === "",
);

test("the guide has OSL examples", () => {
  assert(examples.length > 0);
});

for (const example of examples)
  test(`${example.where} verifies with no finding`, async () => {
    assert.equal(
      example.info,
      "hcl",
      `${example.where}: an example in the guide is a complete survey, fenced as hcl`,
    );
    const { diagnostics } = await service.diagnostics(example.source);
    assert.deepEqual(
      diagnostics.map((d) => `${d.severity} ${d.code}: ${d.message}`),
      [],
      example.where,
    );
  });

test("the specification overview links the guide", async () => {
  assert.match(await readFile("spec/README.md", "utf8"), /\]\(authoring\.md\)/);
});

test("the package ships the guide", () => {
  const packed = spawnSync(
    "npm",
    ["pack", "--dry-run", "--json", "--ignore-scripts"],
    { encoding: "utf8", shell: process.platform === "win32" },
  );
  assert.equal(packed.status, 0, packed.stderr);
  const [{ files }] = JSON.parse(packed.stdout);
  assert(
    files.some((file) => file.path === GUIDE),
    `${GUIDE} is not in the package`,
  );
});

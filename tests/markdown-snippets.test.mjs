// Every OSL snippet in the specification, the README and the contributor
// documentation is checked. A fenced block whose info string starts with
// `hcl` or `osl` is:
//
//   - a complete survey (`hcl`): it verifies with no error;
//   - a fragment (`hcl fragment`): an excerpt that refers to elements it does
//     not declare, or is only attributes; it must be valid HCL syntax;
//   - deliberately invalid (`hcl invalid <code>`): it verifies with at least
//     one error, one of them with that diagnostic code.
//
// See CONTRIBUTING.md.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@questra-ai/osl-language-service";
import { RESOURCE_KINDS } from "@questra-ai/osl-core";

const service = createLanguageService(parse);
const kinds = new Set(RESOURCE_KINDS.map((kind) => kind.kind));

async function markdownFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return markdownFiles(full);
      return entry.name.endsWith(".md") ? [full] : [];
    }),
  );
  return files.flat();
}

const FENCE = /^(`{3,})(.*)$/;

function snippets(file, text) {
  const out = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE.exec(lines[i]);
    if (!open) continue;
    const info = open[2].trim().split(/\s+/);
    const body = [];
    let j = i + 1;
    while (j < lines.length && !lines[j].startsWith(open[1]))
      body.push(lines[j++]);
    if (info[0] === "hcl" || info[0] === "osl")
      out.push({
        where: `${file}:${i + 1}`,
        mode: info[1] ?? "survey",
        code: info[2],
        source: body.join("\n") + "\n",
      });
    i = j;
  }
  return out;
}

const files = [
  "README.md",
  "CONTRIBUTING.md",
  ...(await markdownFiles("spec")),
  ...(await markdownFiles("docs")),
];
const all = [];
for (const file of files)
  all.push(...snippets(file, await readFile(file, "utf8")));

test("the documentation has OSL snippets to check", () => {
  assert(all.length > 0);
  for (const snippet of all)
    assert(
      ["survey", "fragment", "invalid"].includes(snippet.mode),
      `${snippet.where}: unknown snippet kind "${snippet.mode}"`,
    );
});

for (const snippet of all)
  test(`${snippet.where} (${snippet.mode})`, async () => {
    if (snippet.mode === "fragment") {
      await assert.doesNotReject(
        parse("snippet.osl", snippet.source),
        snippet.where,
      );
      return;
    }
    const { diagnostics } = await service.diagnostics(snippet.source);
    const errors = diagnostics.filter((d) => d.severity === "error");
    if (snippet.mode === "survey") {
      // A survey is made of elements: a bare attribute is a fragment.
      const tree = await parse("snippet.osl", snippet.source);
      for (const key of Object.keys(tree))
        assert(kinds.has(key), `${snippet.where}: "${key}" is not an element`);
      assert.deepEqual(
        errors.map((d) => `${d.code}: ${d.message}`),
        [],
        snippet.where,
      );
    } else {
      assert(snippet.code, `${snippet.where}: name the expected code`);
      assert(
        errors.some((d) => d.code === snippet.code),
        `${snippet.where}: expected a "${snippet.code}" error, got ${JSON.stringify(errors.map((d) => `${d.code}: ${d.message}`))}`,
      );
    }
  });

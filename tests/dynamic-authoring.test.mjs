import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@questra-ai/osl-language-service";

test("the documented oneOf definition excerpts remain exact registered code", async () => {
  const source = await readFile(
    "packages/osl-core/src/resources/one-of.ts",
    "utf8",
  );
  const doc = await readFile("docs/oneof-contribution.md", "utf8");
  const compact = (text) => text.replace(/\s+/g, "");
  for (const match of doc.matchAll(/```ts\n([\s\S]*?)```/g))
    assert(compact(source).includes(compact(match[1])));
});
test("the runnable oneOf recipe and both editors share one typed golden", async () => {
  const golden = JSON.parse(
    await readFile("fixtures/dynamic-golden.json", "utf8"),
  );
  assert.equal(
    await readFile("examples/oneof-contract.osl", "utf8"),
    golden.source,
  );
  const service = createLanguageService(parse);
  assert.deepEqual((await service.diagnostics(golden.source)).diagnostics, []);
  assert(
    service
      .completions(golden.source, golden.memberOffset)
      .some(
        (item) =>
          item.label === "value" && item.detail.includes(golden.expectedType),
      ),
  );
  assert(
    service
      .hover(golden.source, golden.hoverOffset)
      .markdown.includes(golden.expectedType),
  );
  const bad = await service.diagnostics(golden.invalid);
  assert(
    bad.diagnostics.some(
      (d) =>
        d.message.includes("expression produces") &&
        golden.invalid.slice(d.start, d.end).trim() === golden.invalidSpan,
    ),
  );
});

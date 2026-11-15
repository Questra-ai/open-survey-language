import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@questra-ai/osl-language-service";
const service = createLanguageService(parse);
for (const file of (await readdir("fixtures/resource-output-goldens")).filter(
  (file) => file.endsWith(".json"),
)) {
  const g = JSON.parse(
    await readFile(`fixtures/resource-output-goldens/${file}`, "utf8"),
  );
  test(`${file}: exact output diagnostics and typed authoring contract`, async () => {
    assert.deepEqual((await service.diagnostics(g.source)).diagnostics, []);
    const diagnostics = (await service.diagnostics(g.invalid)).diagnostics;
    assert.deepEqual(diagnostics, g.expectedDiagnostics);
    assert(
      service
        .completions(g.source, g.memberOffset)
        .some((c) => c.label === g.member && c.detail.includes(g.expectedType)),
    );
    for (const forbidden of g.forbidden ?? [])
      assert(
        !service
          .completions(g.source, g.memberOffset)
          .some((c) => c.label === forbidden),
      );
    assert(
      service.hover(g.source, g.hoverOffset).markdown.includes(g.expectedType),
    );
    assert(service.definition(g.source, g.referenceOffset));
  });
}

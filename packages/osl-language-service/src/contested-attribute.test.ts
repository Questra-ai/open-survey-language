import { it, expect } from "vitest";
import { parse } from "@cdktf/hcl2json";
import * as core from "@questra-ai/osl-core/portable";
import { createLanguageService, hclAttributesForKind } from "./index.ts";
it("has no reviewer annotation schemas or editor fields and rejects `contested`", async () => {
  expect(core).not.toHaveProperty("ContestedAnnotationSchema");
  expect(core).not.toHaveProperty("ContestedAnnotationsSchema");
  for (const spec of core.RESOURCE_KINDS)
    expect(hclAttributesForKind(spec.kind).has("contested")).toBe(false);
  const service = createLanguageService(parse);
  const text =
    'scalar "Q" {\n scalar = "text"\n prompt = "Question"\n when = Missing.value\n}';
  expect(
    (await service.diagnostics(text)).diagnostics.some((d) =>
      d.message.includes("Missing"),
    ),
  ).toBe(true);
  const invalid = text.replace(
    "when = Missing.value",
    'contested = {prompt = {alternates = ["Other"], reason = "Review"}}',
  );
  expect(
    (await service.diagnostics(invalid)).diagnostics.some((d) =>
      d.message.includes("`contested` is not an OSL attribute"),
    ),
  ).toBe(true);
});

import { it, expect } from "vitest";
import { parse } from "@cdktf/hcl2json";
import * as core from "@osl/core/portable";
import { createLanguageService, hclAttributesForKind } from "./index.ts";
it("removes reviewer annotation schemas and editor fields while retaining normal logic diagnostics", async () => {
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
      d.message.includes("contested was removed"),
    ),
  ).toBe(true);
});

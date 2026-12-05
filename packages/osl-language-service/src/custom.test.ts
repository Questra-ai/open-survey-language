import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);

const source = `custom "Q5" {
  component = "acme/heatmap-click"
  props     = { maxClicks = 3 }
  outputs = {
    count = {
      type    = "integer"
      minimum = 0
    }
    first = {
      type       = "object"
      properties = { x = { type = "number" } }
    }
  }
}
display "Q6" {
  content = "You clicked \${Q5.count} times."
  when    = Q5.answered
}
`;

describe("custom authoring", () => {
  it("offers exactly the declared outputs, typed, beside answered and presented", async () => {
    expect((await service.diagnostics(source)).diagnostics).toEqual([]);
    const offset = source.indexOf("Q5.answered") + 3;
    expect(
      service
        .completions(source, offset)
        .map((c) => [c.label, c.detail.split(" — ")[0]]),
    ).toEqual([
      ["count", "integer | null"],
      ["first", "{ x?: number, … } | null"],
      ["presented", "boolean"],
      ["answered", "boolean"],
      ["elapsedSeconds", "number | null"],
    ]);
    expect(
      service.hover(source, source.indexOf("Q5.count") + 4)?.markdown,
    ).toBe(
      "**Q5.count** → integer | null\n\nOutput declared by custom `Q5`; null until it is answered.",
    );
  });

  it("reports an output schema problem at its keyword or output", async () => {
    const invalid = source
      .replace(
        "      minimum = 0\n",
        '      minimum = 0\n      pattern = "[0-9]"\n',
      )
      .replace('      type       = "object"\n', "");
    const diagnostics = (await service.diagnostics(invalid)).diagnostics;
    expect(
      diagnostics.map((d) => [invalid.slice(d.start, d.end), d.message]),
    ).toEqual([
      [
        "pattern",
        '"pattern" is not a keyword an output schema may use; use type, properties, required, items, enum, minimum, maximum, minItems, maxItems, minLength or maxLength',
      ],
      [
        "first",
        "an output schema needs a type: string, integer, number, boolean, array or object",
      ],
    ]);
  });
});

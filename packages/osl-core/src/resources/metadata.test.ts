import { describe, expect, it } from "vitest";
import { compileHcl, ProgramSchema, serializeProgramToHcl } from "../index.ts";

describe("metadata progressBar and allowBack", () => {
  it("compiles, validates, and round-trips boolean and object progressBar and boolean allowBack", async () => {
    const cases: Array<{
      osl: string;
      expected: Record<string, unknown>;
      omitted?: string[];
    }> = [
      {
        osl: 'metadata {\n  name = "Study"\n  locale = "en-US"\n  progressBar = true\n  allowBack = false\n}\n',
        expected: { progressBar: true, allowBack: false },
      },
      {
        osl: 'metadata {\n  name = "Study"\n  locale = "en-US"\n  progressBar = false\n  allowBack = true\n}\n',
        expected: { progressBar: false, allowBack: true },
      },
      {
        osl: 'metadata {\n  name = "Study"\n  locale = "en-US"\n  progressBar = {\n    position = "bottom"\n    showPercentage = false\n  }\n}\n',
        expected: {
          progressBar: { position: "bottom", showPercentage: false },
        },
        omitted: ["allowBack"],
      },
      {
        osl: 'metadata {\n  name = "Study"\n  locale = "en-US"\n  progressBar = { position = "top" }\n}\n',
        expected: { progressBar: { position: "top" } },
        omitted: ["allowBack"],
      },
    ];

    for (const { osl, expected, omitted = [] } of cases) {
      const compiled = await compileHcl(osl);
      expect(compiled.error, osl).toBeUndefined();
      const parsed = ProgramSchema.safeParse(compiled.program);
      expect(parsed.success, osl).toBe(true);
      const meta = parsed.data![0]!;
      expect(meta).toMatchObject({ kind: "metadata", ...expected });
      for (const field of omitted) expect(field in meta).toBe(false);

      const reparsed = await compileHcl(serializeProgramToHcl(parsed.data!));
      expect(reparsed.error, osl).toBeUndefined();
      expect(ProgramSchema.parse(reparsed.program)).toEqual(parsed.data);
    }
  });

  it("leaves progressBar and allowBack undefined when omitted", async () => {
    const compiled = await compileHcl(
      'metadata {\n  name = "Study"\n  locale = "en-US"\n}\n',
    );
    expect(compiled.error).toBeUndefined();
    const meta = ProgramSchema.parse(compiled.program)[0]!;
    expect("progressBar" in meta).toBe(false);
    expect("allowBack" in meta).toBe(false);
  });

  it("rejects invalid progressBar options, unknown keys, bare expressions, and non-boolean allowBack", async () => {
    const invalid = [
      'metadata {\n  name = "Study"\n  progressBar = { position = "left" }\n}\n',
      'metadata {\n  name = "Study"\n  progressBar = { position = top }\n}\n',
      'metadata {\n  name = "Study"\n  progressBar = { showPercentage = "yes" }\n}\n',
      'metadata {\n  name = "Study"\n  progressBar = { color = "blue" }\n}\n',
      'metadata {\n  name = "Study"\n  progressBar = "top"\n}\n',
      'metadata {\n  name = "Study"\n  allowBack = "yes"\n}\n',
      'metadata {\n  name = "Study"\n  allowBack = 1\n}\n',
    ];
    for (const osl of invalid) {
      const compiled = await compileHcl(osl);
      const failed =
        compiled.error !== undefined ||
        !ProgramSchema.safeParse(compiled.program).success;
      expect(failed, osl).toBe(true);
    }
  });
});

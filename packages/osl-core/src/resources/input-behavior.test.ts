import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  verifyProgram,
  initializeInputDefault,
} from "../index.ts";
const scalar = (fields: string) =>
  `scalar "Q" {\n scalar = "integer"\n prompt = "Amount"\n ${fields}\n}`;
const single = (fields: string) =>
  `oneOf "Q" {\n prompt = "Choose"\n choices = [{value = 0, label = "Zero"}, {value = 1, label = "One"}]\n ${fields}\n}`;
async function program(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}
function reasons(p: Parameters<typeof verifyProgram>[0]) {
  return verifyProgram(p)
    .triage.flatMap((f) => f.reasons)
    .join("\n");
}
describe("input defaults, disabled and annotations", () => {
  it("retains literal/expression defaults, false and zero, tags and mask through roundtrip", async () => {
    const p = await program(
      scalar(
        'default = 0\n disabled = Q.value == 0\n tags = ["numeric", "vendor:unknown", "numeric"]\n input = {mask = {kind = "currency"}}',
      ),
    );
    expect(p[0]).toMatchObject({
      default: "0",
      disabled: "Q.value == 0",
      tags: ["numeric", "vendor:unknown", "numeric"],
      input: { mask: { kind: "currency" } },
    });
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
    expect(verifyProgram(p).lowCount).toBe(0);
    const bool = await program(
      scalar("default = false\n disabled = true").replace(
        'scalar = "integer"',
        'scalar = "boolean"',
      ),
    );
    expect(verifyProgram(bool).lowCount).toBe(0);
  });
  it.each([
    [scalar('default = "wrong"'), "expects integer | null"],
    [scalar("disabled = 1"), "expects boolean"],
    [scalar("default = Missing.value"), "undeclared"],
    [scalar("disabled = Missing.value"), "undeclared"],
    [scalar("disabled = true"), "required disabled input"],
    [single("default = null\n disabled = true"), "required disabled input"],
    [single("default = 7\n disabled = true"), "not a declared choice"],
    [
      scalar(
        'default = 1\n disabled = true\n validation = [{kind = "min", value = 2}]',
      ),
      "violates min",
    ],
    [
      single("default = 1\n validation = [{expression = false}]"),
      "constant-false",
    ],
    [scalar("default = [1]\n repeat = {min = 2, max = 3}"), "repeat bounds"],
  ])("checks statically invalid inputs %#", async (text, message) => {
    expect(reasons(await program(text))).toContain(message);
  });
  it("permits optional empty disabled inputs and keeps autoSet separate", async () => {
    for (const fields of [
      "disabled = true\n optional = true",
      "disabled = true\n autoSet = {when = true, value = 1}",
      "default = 1\n disabled = true",
      "disabled = Q.answered",
    ]) {
      expect(verifyProgram(await program(scalar(fields))).lowCount).toBe(0);
    }
    const p = await program(
      scalar("default = 1\n autoSet = {when = false, value = 2}"),
    );
    expect(p[0]).toMatchObject({
      default: "1",
      autoSet: { when: "false", value: "2" },
    });
  });
  it("checks selection bounds, membership, visibility and exclusivity", async () => {
    for (const fields of [
      "default = [1, 1]",
      "default = [7]",
      "default = []\n min = 1",
      "default = [0, 1]\n max = 1",
    ]) {
      expect(
        verifyProgram(
          await program(single(fields).replace('oneOf "Q"', 'manyOf "Q"')),
        ).lowCount,
      ).toBeGreaterThan(0);
    }
    expect(
      reasons(
        await program(
          single("default = 1").replace(
            'label = "One"',
            'label = "One", showIf = false',
          ),
        ),
      ),
    ).toContain("statically hidden");
    expect(
      reasons(
        await program(
          single("default = [0, 1]")
            .replace('oneOf "Q"', 'manyOf "Q"')
            .replace('label = "One"', 'label = "One", exclusive = true'),
        ),
      ),
    ).toContain("exclusive");
  });
  it("rejects removed widgets and malformed tags without adding a tag registry", async () => {
    expect(
      (await compileHcl(single('input = {widget = "radio"}'))).error,
    ).toContain("tags");
    for (const tags of ['"radio"', "[1]", "[true]"])
      expect((await compileHcl(single(`tags = ${tags}`))).error).toBeDefined();
    const p = await program(single('tags = ["future:custom"]'));
    expect(verifyProgram(p).lowCount).toBe(0);
    expect(
      ProgramSchema.safeParse([{ ...p[0], input: { widget: "radio" } }])
        .success,
    ).toBe(false);
  });
  it("preserves tags on pages, presentation, groups, loops and compute without altering meaning", async () => {
    const p = await program(
      'page "P" {tags = ["wide"]}\npresent "Text" {\n content = "Read"\n tags = ["custom"]\n}\ngroup "G" {\n tags = ["compact"]\n scalar "Q" {\n scalar = "text"\n prompt = "Text"\n}\n}\nforEach "Loop" {\n tags = ["cards"]\n over = [1]\n as = "item"\n}\ncompute "C" {\n tags = ["ignored"]\n type = "integer"\n expression = 1\n}',
    );
    expect(p.map((r) => ("tags" in r ? r.tags : undefined))).toEqual([
      ["wide"],
      ["custom"],
      ["compact"],
      ["cards"],
      ["ignored"],
    ]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
    const untagged = p.map(({ ...r }) => {
      if ("tags" in r) delete r.tags;
      return r;
    });
    expect(verifyProgram(p).triage).toEqual(verifyProgram(untagged).triage);
  });
  it("initializes once and preserves edited, cleared, resumed, zero and false answers", () => {
    const first = initializeInputDefault<number>(
      { initialized: false, value: null },
      0,
    );
    expect(first).toEqual({ initialized: true, value: 0 });
    expect(initializeInputDefault(first, 3)).toBe(first);
    const edited = { initialized: true, value: 8 };
    expect(initializeInputDefault(edited, 3)).toBe(edited);
    const cleared = { initialized: true, value: null };
    expect(initializeInputDefault(cleared, 3)).toBe(cleared);
    expect(
      initializeInputDefault({ initialized: false, value: false }, true).value,
    ).toBe(false);
    const noDefault = initializeInputDefault<number>(
      { initialized: false, value: null },
      null,
    );
    expect(initializeInputDefault(noDefault, 3)).toBe(noDefault);
  });
});

import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  verifyProgram,
  initializeInputDefault,
} from "../index.ts";
const amount = (fields: string) =>
  `number "Q" {\n integer = true\n prompt = "Amount"\n ${fields}\n}`;
const single = (fields: string) =>
  `radio "Q" {\n prompt = "Choose"\n choices = [{value = 0, label = "Zero"}, {value = 1, label = "One"}]\n ${fields}\n}`;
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
  it("retains literal/expression defaults and zero through roundtrip", async () => {
    const p = await program(amount("default = 0\n disabled = Q.value == 0"));
    expect(p[0]).toMatchObject({
      default: "0",
      disabled: "Q.value == 0",
    });
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
    expect(verifyProgram(p).lowCount).toBe(0);
  });
  it.each([
    [amount('default = "wrong"'), "expects integer | null"],
    [
      amount("disabled = 1"),
      "this field takes true or false; `1` is a number. Compare it: `1 != 0`",
    ],
    [amount("default = Missing.value"), "undeclared"],
    [amount("disabled = Missing.value"), "undeclared"],
    [amount("disabled = true"), "required disabled input"],
    [single("default = null\n disabled = true"), "required disabled input"],
    [single("default = 7\n disabled = true"), "not a declared choice"],
    [amount("default = 1\n disabled = true\n min = 2"), "outside min and max"],
    [
      single("default = 1\n validation = [{expression = false}]"),
      "constant-false",
    ],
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
      expect(verifyProgram(await program(amount(fields))).lowCount).toBe(0);
    }
    const p = await program(
      amount("default = 1\n autoSet = {when = false, value = 2}"),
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
          await program(single(fields).replace('radio "Q"', 'checkbox "Q"')),
        ).lowCount,
      ).toBeGreaterThan(0);
    }
    expect(
      reasons(
        await program(
          single("default = 1").replace(
            'label = "One"',
            'label = "One", when = false',
          ),
        ),
      ),
    ).toContain("statically hidden");
    expect(
      reasons(
        await program(
          single("default = [0, 1]")
            .replace('radio "Q"', 'checkbox "Q"')
            .replace('label = "One"', 'label = "One", exclusive = true'),
        ),
      ),
    ).toContain("exclusive");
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

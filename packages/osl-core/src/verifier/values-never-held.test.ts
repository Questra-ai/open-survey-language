import { describe, expect, it } from "vitest";
import { compileHcl } from "../index.ts";
import { ProgramSchema } from "../types.ts";
import { verifyProgram } from "../verifier.ts";

/** Every finding, as `[path, level, reasons]`. */
async function findings(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return verifyProgram(ProgramSchema.parse(result.program)).triage.map((t) => [
    t.path,
    t.level,
    t.reasons,
  ]);
}

const survey = (expression: string, none = true) => `table "design" {
  rows    = [{ task = 1, size = 1 }, { task = 1, size = 2 }, { task = 2, size = 2 }, { task = 2, size = 1 }]
  columns = { task = "number", size = "number" }
}
forEach "tasks" {
  over = [1, 2]

  conjoint "pick" {
    prompt     = "Which would you take?"
    profiles   = lookupRows(design, "task", tasks.item)
    attributes = [{ name = "size", label = "Size", levels = [{ value = 1, label = "Small" }, { value = 2, label = "Large" }] }]
${none ? '    noneLabel  = "None of these"\n' : ""}  }
}
var "device" {
  expression = session.device.type
}
var "first" {
  expression = tasks[0].pick.value
}
var "all" {
  expression = [for pass in tasks : pass.pick.value]
}
var "coded" {
  expression = tasks[0].pick.none ? 0 : tasks[0].pick.value
}
var "probe" {
  expression = ${expression}
}`;
const reasons = async (expression: string) =>
  (await findings(survey(expression))).flatMap(([, level, found]) =>
    (found as string[]).map((reason) => `${level}: ${reason}`),
  );

describe("a value that is never held", () => {
  it("reports a device type that does not exist, with the word to use", async () => {
    expect(await reasons('session.device.type == "smartphone"')).toEqual([
      'medium: `session.device.type` is never "smartphone": it is "desktop", "tablet" or "mobile". Compare it with "mobile"',
    ]);
    for (const expression of [
      '"Desktop" != session.device.type',
      'device.value == "phone"',
      'contains(["phone", "tablet"], session.device.type)',
    ])
      expect(await reasons(expression), expression).toHaveLength(1);
    expect(await reasons('session.device.type == "watch"')).toEqual([
      'medium: `session.device.type` is never "watch": it is "desktop", "tablet" or "mobile"',
    ]);
  });

  it("reports a none option tested as 0, read directly or through a copy", async () => {
    expect(
      await reasons(
        "length([for pass in tasks : pass if pass.pick.value != 0])",
      ),
    ).toEqual([
      "medium: `pass.pick.value` is null when the none option was chosen, never 0, so comparing it with 0 does not find that choice. To test the none option, read `pass.pick.none`; to test that a profile was chosen, `!pass.pick.none`",
    ]);
    for (const expression of [
      "tasks[0].pick.value == 0",
      "first.value == 0",
      "contains(all.value, 0)",
      "length([for v in all.value : v if v != 0])",
    ])
      expect(await reasons(expression), expression).toHaveLength(1);
  });

  it("accepts the values that are held, and those it cannot know", async () => {
    for (const expression of [
      'session.device.type == "mobile"',
      'contains(["phone", "mobile"], session.device.type)',
      'session.device.os == "smartphone"',
      "tasks[0].pick.none",
      "tasks[0].pick.value == 2",
      "tasks[0].pick.value == null",
      "coded.value == 0",
      "[for pass in [{ value = 0 }] : pass.value == 0]",
    ])
      expect(await reasons(expression), expression).toEqual([]);
    expect(
      await findings(
        survey("first.value == 0", false).replace(
          "tasks[0].pick.none ? 0 : ",
          "",
        ),
      ),
    ).toEqual([]);
  });

  it("reads conditions and conditional text", async () => {
    const shown = await findings(`display "tip" {
  content = "%{ if session.device.type == "phone" }Turn it sideways.%{ endif } Ready?"
  when    = session.device.type != "phone"
}`);
    expect(shown.map(([path, level]) => [path, level])).toEqual([
      ["program[0].content", "medium"],
      ["program[0].when", "medium"],
    ]);
  });
});

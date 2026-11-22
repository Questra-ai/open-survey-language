import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  verifyProgram,
  type Program,
} from "../index.ts";
import { buildResourceScopes } from "../resources/scopes.ts";
import { resourceTypeEnvironment } from "./type-environment.ts";
import { formatValueType, inferExpressionType } from "./value-types.ts";
import { SESSION_MEMBER_SPECS } from "./globals.ts";

async function program(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}
const reasons = (p: Program) =>
  verifyProgram(p).triage.map((entry) => [
    entry.path,
    entry.level,
    entry.reasons,
  ]);

describe("session", () => {
  it("holds exactly five fields", () => {
    expect(SESSION_MEMBER_SPECS.map((spec) => spec.name)).toEqual([
      "device.type",
      "device.os",
      "device.browser",
      "locale",
      "elapsedSeconds",
    ]);
  });

  it("reads every field, typed", async () => {
    const p = await program(`var "mobile" {
  expression = session.device.type == "mobile" && session.device.os != "" && session.device.browser != ""
}
var "speeder" {
  expression = session.elapsedSeconds < 180
}
display "hello" {
  content = "Language: \${session.locale}"
}
`);
    expect(reasons(p)).toEqual([]);
    const index = buildResourceScopes(p);
    const env = resourceTypeEnvironment(index, index.byPath.get("program[0]")!);
    const type = (expression: string) =>
      formatValueType(inferExpressionType(expression, env));
    expect(type("session.device.type")).toBe("string");
    expect(type("session.locale")).toBe("string");
    expect(type("session.elapsedSeconds")).toBe("number");
    expect(type("session.device")).toBe(
      "{ type: string, os: string, browser: string }",
    );
  });

  it("reports anything else as a field session does not have", async () => {
    const p = await program(`var "a" {
  expression = session.device_type
}
var "b" {
  expression = session.device.model
}
var "c" {
  expression = session.device
}
var "d" {
  expression = session
}
var "e" {
  expression = session.user_agent
}
`);
    const fields =
      "session.device.type, session.device.os, session.device.browser, session.locale, session.elapsedSeconds";
    expect(reasons(p)).toEqual([
      [
        "program[0].expression",
        "low",
        [
          `expression references "session.device_type" but session does not expose ".device_type"; its fields are ${fields}`,
        ],
      ],
      [
        "program[1].expression",
        "low",
        [
          'expression references "session.device.model" but session.device does not expose ".model"; its fields are session.device.type, session.device.os, session.device.browser',
        ],
      ],
      [
        "program[2].expression",
        "low",
        [
          "session.device groups type, os, browser; read one of them, such as session.device.type",
        ],
      ],
      [
        "program[3].expression",
        "low",
        [`session is not a value; read one of its fields: ${fields}`],
      ],
      [
        "program[4].expression",
        "low",
        [
          `expression references "session.user_agent" but session does not expose ".user_agent"; its fields are ${fields}`,
        ],
      ],
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { compileHcl } from "../index.ts";
import { serializeProgramToHcl } from "../serialize-hcl.ts";
import {
  formatFunctionValueType,
  functionValueTypeAssignable,
  parseFunctionValueType,
} from "../shared/function-value-type.ts";
import type { Program } from "../types.ts";
import { verifyProgram } from "../verifier.ts";

describe("FunctionValueType", () => {
  it("parses nested array types and rejects bare array", () => {
    expect(parseFunctionValueType("integer", "t")).toBe("integer");
    expect(
      parseFunctionValueType(
        { type: "array", items: { type: "array", items: "number" } },
        "t",
      ),
    ).toEqual({
      type: "array",
      items: { type: "array", items: "number" },
    });
    expect(() => parseFunctionValueType("array", "t")).toThrow(/items/);
    expect(formatFunctionValueType({ type: "array", items: "boolean" })).toBe(
      "array<boolean>",
    );
  });

  it("assigns integer to number and nested arrays structurally", () => {
    expect(functionValueTypeAssignable("integer", "number")).toBe(true);
    expect(functionValueTypeAssignable("number", "integer")).toBe(false);
    expect(
      functionValueTypeAssignable(
        { type: "array", items: "integer" },
        { type: "array", items: "number" },
      ),
    ).toBe(true);
    expect(functionValueTypeAssignable("void", "number")).toBe(false);
  });
});

describe("function resource", () => {
  it("parses Percentage-shaped HCL with return =", async () => {
    const hcl = `
function "Percentage" {
  param "n" { type = "integer" }
  param "b" { type = "integer" }
  returns = "number"
  return = (n / b) * 100
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    const fn = parsed.program?.find(
      (r): r is Extract<Program[number], { kind: "function" }> =>
        r.kind === "function" && r.name === "Percentage",
    );
    expect(fn).toBeDefined();
    expect(fn?.returns).toBe("number");
    expect(fn?.body).toEqual([
      { kind: "param", name: "n", type: "integer" },
      { kind: "param", name: "b", type: "integer" },
      { kind: "return", value: "(n / b) * 100" },
    ]);
  });

  it("parses Pattern-shaped HCL with variadic, local, for, set", async () => {
    const hcl = `
function "Pattern" {
  param "flags" {
    type = {
      type  = "array"
      items = "boolean"
    }
    variadic = true
  }
  returns = {
    type  = "array"
    items = "number"
  }

  local "codes" {
    type = {
      type  = "array"
      items = "number"
    }
    value = []
  }
  for {
    over  = flags
    as    = "flag"
    index = "i"
    if {
      when = flag == true
      set {
        codes = append(codes, i + 1)
      }
    }
  }
  return = codes
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    const fn = parsed.program?.find(
      (r): r is Extract<Program[number], { kind: "function" }> =>
        r.kind === "function",
    );
    expect(fn?.returns).toEqual({ type: "array", items: "number" });
    const param = fn?.body.find((s) => s.kind === "param");
    expect(param).toMatchObject({
      kind: "param",
      name: "flags",
      variadic: true,
      type: { type: "array", items: "boolean" },
    });
    expect(fn?.body.some((s) => s.kind === "local")).toBe(true);
    expect(fn?.body.some((s) => s.kind === "for")).toBe(true);
    expect(fn?.body.some((s) => s.kind === "return")).toBe(true);
  });

  it("parses try/catch and raise", async () => {
    const hcl = `
function "Safe" {
  returns = "number"
  local "n" { value = 0 }
  try {
    set { n = 1 }
  }
  catch {
    as = "err"
    set { n = 0 }
  }
  if {
    when = n < 0
    raise {
      message = "bad"
    }
  }
  return = n
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    const fn = parsed.program?.find(
      (r): r is Extract<Program[number], { kind: "function" }> =>
        r.kind === "function",
    );
    const tryStmt = fn?.body.find((s) => s.kind === "try");
    expect(tryStmt).toMatchObject({
      kind: "try",
      catch: { as: "err" },
    });
    expect(fn?.body.some((s) => s.kind === "raise")).toBe(false);
    const ifStmt = fn?.body.find((s) => s.kind === "if");
    expect(
      ifStmt?.kind === "if" && ifStmt.body.some((s) => s.kind === "raise"),
    ).toBe(true);
  });

  it("rejects orphan catch", async () => {
    const hcl = `
function "Bad" {
  returns = "void"
  catch {
    set { x = 1 }
  }
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeDefined();
    expect(String(parsed.error)).toMatch(/catch without a preceding try/i);
  });

  it("parses nested function helpers and verifies calls", async () => {
    const hcl = `
function "Outer" {
  returns = "number"

  function "double" {
    param "x" { type = "number" }
    returns = "number"
    return = x * 2
  }

  return = double(3)
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("compile failed");
    const fn = parsed.program.find(
      (r): r is Extract<Program[number], { kind: "function" }> =>
        r.kind === "function" && r.name === "Outer",
    );
    const nested = fn?.body.find((s) => s.kind === "function");
    expect(nested).toMatchObject({
      kind: "function",
      name: "double",
      returns: "number",
    });
    const result = verifyProgram(parsed.program);
    const arityIssues = result.triage
      .flatMap((t) => t.reasons)
      .filter((r) => r.includes("argument"));
    expect(arityIssues).toEqual([]);
  });

  it("flags nested function deeper than one level", async () => {
    const hcl = `
function "Outer" {
  returns = "number"
  function "mid" {
    returns = "number"
    function "inner" {
      returns = "number"
      return = 1
    }
    return = inner()
  }
  return = mid()
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("compile failed");
    const result = verifyProgram(parsed.program);
    const reasons = result.triage.flatMap((t) => t.reasons);
    expect(
      reasons.some((r) => r.includes("cannot contain another nested function")),
    ).toBe(true);
  });

  it("round-trips try/catch, raise, nested function, and append", async () => {
    const hcl = `
function "Demo" {
  returns = {
    type  = "array"
    items = "number"
  }

  function "inc" {
    param "x" { type = "number" }
    returns = "number"
    return = x + 1
  }

  local "codes" {
    type = {
      type  = "array"
      items = "number"
    }
    value = []
  }
  try {
    set {
      codes = append(codes, inc(1))
    }
  }
  catch {
    raise {
      message = "failed"
    }
  }
  return = codes
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("compile failed");
    const out = serializeProgramToHcl(parsed.program);
    expect(out).toContain("try {");
    expect(out).toContain("catch {");
    expect(out).toContain("raise {");
    expect(out).toContain('function "inc"');
    expect(out).toContain("append(codes, inc(1))");
    const reparsed = await compileHcl(out);
    expect(reparsed.error).toBeUndefined();
    expect(reparsed.program).toEqual(parsed.program);
  });

  it("round-trips Percentage through serialize", async () => {
    const hcl = `
function "Percentage" {
  param "n" { type = "integer" }
  param "b" { type = "integer" }
  returns = "number"
  return = (n / b) * 100
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.program).toBeDefined();
    if (!parsed.program) throw new Error("compile failed");
    const out = serializeProgramToHcl(parsed.program);
    expect(out).toContain('function "Percentage"');
    expect(out).toContain('returns = "number"');
    expect(out).toContain("return = (n / b) * 100");
    const reparsed = await compileHcl(out);
    expect(reparsed.error).toBeUndefined();
    expect(reparsed.program).toEqual(parsed.program);
  });

  it("flags wrong-arity calls and host return mismatches", async () => {
    const hcl = `
function "Percentage" {
  param "n" { type = "integer" }
  param "b" { type = "integer" }
  returns = "number"
  return = (n / b) * 100
}

compute "badArity" {
  type       = "number"
  expression = Percentage(1)
}

compute "badHost" {
  type       = "string"
  expression = Percentage(1, 2)
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("compile failed");
    const result = verifyProgram(parsed.program);
    const reasons = result.triage.flatMap((t) => t.reasons);
    expect(reasons.some((r) => r.includes("called with 1 argument"))).toBe(
      true,
    );
    expect(
      reasons.some(
        (r) =>
          r.includes("returns number") && r.includes("host expects string"),
      ),
    ).toBe(true);
  });

  it("accepts regexall in function when without undeclared-identifier findings", async () => {
    const hcl = `
function "ValidateEmail" {
  param "s" { type = "string" }
  returns = "void"

  if {
    when = length(regexall("^[^@]+@[^@]+$", s)) == 0
    raise {
      message = "Invalid email"
    }
  }
}
`;
    const parsed = await compileHcl(hcl);
    expect(parsed.error).toBeUndefined();
    if (!parsed.program) throw new Error("compile failed");
    const result = verifyProgram(parsed.program);
    const reasons = result.triage.flatMap((t) => t.reasons);
    expect(reasons.some((r) => /undeclared|unknown.*regex/i.test(r))).toBe(
      false,
    );
  });
});

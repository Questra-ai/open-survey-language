import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  compileHcl,
  formatSourcePath,
  ProgramSchema,
  QuotaResourceSchema,
  resolveQuota,
  serializeProgramToHcl,
  verifyProgram,
} from "./index.ts";

const fixture = readFileSync(
  new URL("../../../fixtures/quota-targets.osl", import.meta.url),
  "utf8",
);
const parse = async (source: string) =>
  ProgramSchema.parse((await compileHcl(source)).program);

it("preserves native references and only recalculates dependent targets", async () => {
  const program = await parse(fixture);
  expect(verifyProgram(program).triage).toEqual([]);
  const output = serializeProgramToHcl(program);
  expect(output).toContain("of = recruitment.combined.limit");
  expect(await parse(output)).toEqual(program);
  const quotas = program.filter((q) => q.kind === "quota");
  const [study, recruitment, weekly, quarterly] = quotas;
  const targets = () =>
    [weekly!, quarterly!].flatMap((q) =>
      resolveQuota(program, q).cells.map((c) => c.limit),
    );
  expect(targets()).toEqual([80, 80, 300]);
  study!.cells[0]!.limit = 12000;
  expect(targets()).toEqual([80, 80, 300]);
  recruitment!.cells[0]!.limit = 1250;
  expect(targets()).toEqual([100, 80, 300]);
  expect(weekly!.cells[0]!.limit).toEqual({
    percent: 8,
    of: "recruitment.combined.limit",
  });
});

function quota(name: string, limit: unknown, period?: string) {
  return QuotaResourceSchema.parse({
    kind: "quota",
    name,
    period,
    cells: [{ name: "all", when: "true", limit }],
  });
}
const of = (name: string, percent = 50) => ({
  percent,
  of: name + ".all.limit",
});

it("uses the rounded integer at each forward reference without scaling periods", () => {
  const a = quota("a", of("b"));
  const b = quota("b", of("c", 8.5), "week");
  const c = quota("c", 100, "quarter");
  const program = [a, b, c];
  expect(verifyProgram(program).triage).toEqual([]);
  expect(resolveQuota(program, a).cells[0]!.limit).toBe(5);
  expect(resolveQuota(program, b).cells[0]!.limit).toBe(9);
});

it.each([
  [100, 0, 0],
  [0, 8, 0],
  [5000, 0.29, 15],
  [50_000_000, 0.000001, 1],
  [Number.MAX_SAFE_INTEGER, 100, Number.MAX_SAFE_INTEGER],
  [Number.MAX_SAFE_INTEGER, 50, 4503599627370496],
])("takes an exact independent share of %s at %s%%", (n, percent, expected) => {
  const target = quota("target", of("base", percent));
  expect(resolveQuota([quota("base", n), target], target).cells[0]!.limit).toBe(
    expected,
  );
});

it("rejects malformed limits, invalid periods and non-reference HCL", async () => {
  for (const limit of [
    -1,
    1.1,
    Number.MAX_SAFE_INTEGER + 1,
    of("q", -1),
    of("q", 100.1),
    of("q", 0.0000001),
    { percent: 10 },
    { percent: 8, of: "q.all.full" },
    { ...of("q"), extra: 2 },
  ])
    expect(() => quota("a", limit)).toThrow();
  expect(() => quota("a", 1, "rolling")).toThrow();
  await expect(
    parse(fixture.replace("limit = 1000", 'limit = ""')),
  ).rejects.toThrow();
  for (const ref of [
    '"recruitment.combined.limit"',
    "recruitment.combined.limit + 1",
  ])
    await expect(
      parse(fixture.replace("recruitment.combined.limit", ref)),
    ).rejects.toThrow();
});

it("rejects missing, wrong-kind and ambiguous bases even at zero percent", async () => {
  const target = quota("target", of("base", 0));
  const wrongKind = await parse('param "base" { type = "number" }');
  for (const program of [
    [target],
    [...wrongKind, target],
    [quota("base", 1), quota("base", 2), target],
  ]) {
    expect(
      verifyProgram(program).triage.some((t) => t.path.endsWith(".limit.of")),
    ).toBe(true);
    expect(() => resolveQuota(program, target)).toThrow(/base.all.limit/);
  }
});

it("reports each cycle member and distinguishes a dependent failure", () => {
  const program = [
    quota("a", of("b")),
    quota("b", of("a")),
    quota("self", of("self")),
    quota("other", of("a")),
  ];
  expect(verifyProgram(program).triage.flatMap((t) => t.reasons)).toEqual([
    "Circular quota limit reference.",
    "Circular quota limit reference.",
    "Circular quota limit reference.",
    'Cannot resolve quota limit "a.all.limit".',
  ]);
  expect(() => resolveQuota(program, program[0]!)).toThrow(/Circular/);
});

it("can look ahead in a loop without leaking its quota to the outer scope", async () => {
  const source = `forEach "visits" {
  over = [1,2]
  quota "child" {
    cell "all" {
      when = true
      limit = { percent = 50, of = hidden.all.limit }
    }
  }
  quota "hidden" {
    cell "all" {
      when = true
      limit = 9
    }
  }
}
quota "outer" {
  cell "all" {
    when = true
    limit = { percent = 50, of = hidden.all.limit }
  }
}`;
  const program = await parse(source);
  const loop = program[0];
  if (loop?.kind !== "forEach" || loop.body[0]?.kind !== "quota") throw Error();
  expect(resolveQuota(program, loop.body[0]).cells[0]!.limit).toBe(5);
  const findings = verifyProgram(program).triage;
  expect(findings.map((t) => t.path)).toEqual(["program[1].cells[0].limit.of"]);
  expect(formatSourcePath(source, findings[0]!.path).line).toBe(19);
});

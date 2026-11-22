import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  verifyProgram,
} from "../index.ts";
import { resourceReferenceGraph } from "./references.ts";

const question = (ref: string) =>
  `oneOf "Q" {\n page = ${ref}\n prompt = "Choose"\n choices = [{value = 1, label = "Intro"}]\n}`;
async function program(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}
describe("declared pages", () => {
  it("preserves forward references and meaningful labels through roundtrip", async () => {
    const source = `${question("Intro.id")}\npage "Outro" {}\npage "Intro" {}`;
    const p = await program(source);
    expect(p[0]).toMatchObject({
      page: { kind: "resourceReference", targetKind: "page", name: "Intro" },
      choices: { choices: [{ label: "Intro" }] },
    });
    const graph = resourceReferenceGraph(p);
    expect(graph.findings).toEqual([]);
    expect(graph.edges).toEqual([
      {
        from: "program[0]",
        to: "program[2]",
        path: "program[0].page",
        relation: "membership",
        targetKind: "page",
      },
    ]);
    expect(graph.pageOrder).toEqual(["program[1]", "program[2]"]);
    const hcl = serializeProgramToHcl(p);
    expect(hcl).toContain("page = Intro.id");
    expect(hcl).toContain('label = "Intro"');
    expect(await program(hcl)).toEqual(p);
    expect(verifyProgram(p).lowCount).toBe(0);
  });
  it.each([
    "Intro",
    '"Intro"',
    '"Intro.id"',
    '"${Intro.id}"',
    'Intro["id"]',
    "Intro.id.extra",
    "Intro.telemetry",
    "true ? Intro.id : Intro.id",
    '"${Intro}"',
    '"$${Intro}"',
    "Intro.value",
    "[Intro]",
    "true",
    '{name = "Intro"}',
  ])("rejects non-native reference %s", async (ref) => {
    expect(
      (await compileHcl(`${question(ref)}\npage "Intro" {}`)).error,
    ).toBeDefined();
  });
  it.each(["# comment", "// comment", "/* comment */"])(
    "accepts reference trivia %s",
    async (comment) => {
      expect(
        resourceReferenceGraph(
          await program(`${question(`Intro.id ${comment}`)}\npage "Intro" {}`),
        ).findings,
      ).toEqual([]);
    },
  );
  it.each([
    [question("Missing.id"), "not declared"],
    [
      `${question("Intro.id")}\ncompute "Intro" {\n type = "integer"\n expression = 1\n}`,
      "requires page, found compute",
    ],
    [`${question("Intro.id")}\npage "Intro" {}\npage "Intro" {}`, "ambiguous"],
    ['page "Intro" {}\npage "Intro" {}', "duplicate page"],
  ])("rejects invalid graph %#", async (source, message) => {
    const graph = resourceReferenceGraph(await program(source));
    expect(graph.findings.some((f) => f.reason.includes(message))).toBe(true);
    expect(graph.pageOrder).toBeUndefined();
  });
  it("supports nested memberships without implicit inheritance or loop-name confusion", async () => {
    const p = await program(
      `page "Intro" {}\ngroup "G" {\n page = Intro.id\n ${question("Intro.id")}\n}\nforEach "Loop" {\n over = [1]\n as = "item"\n scalar "Intro" {\n scalar = "text"\n prompt = "local"\n page = Intro.id\n}\n}`,
    );
    const graph = resourceReferenceGraph(p);
    expect(graph.findings).toEqual([]);
    expect(graph.edges.map((edge) => edge.path)).toEqual([
      "program[1].page",
      "program[1].body[0].page",
      "program[2].body[0].page",
    ]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });
  it("rejects nested page declarations in HCL and normalized programs", async () => {
    expect(
      (await compileHcl('group "G" {\n page "Intro" {}\n}')).error,
    ).toContain("top-level");
    const graph = resourceReferenceGraph([
      { kind: "group", name: "G", body: [{ kind: "page", name: "Intro" }] },
    ]);
    expect(graph.findings.some((f) => f.reason.includes("top-level"))).toBe(
      true,
    );
  });
  it("rejects unknown page fields", async () => {
    expect(
      (await compileHcl('page "Intro" {page = Other.id}')).error,
    ).toBeDefined();
  });
});

describe("page order is document order", () => {
  const text = (name: string, page?: string) =>
    `scalar "${name}" {\n scalar = "text"\n prompt = "${name}"${page ? `\n page = ${page}.id` : ""}\n}`;
  it("orders page positions: a declared page where it is declared, an unassigned element where it is written", async () => {
    const p = await program(
      [
        text("first"), // 0: a page of its own
        'page "Details" {}', // 1: the page's position
        'compute "Flag" {\n type = "boolean"\n expression = true\n}', // 2: shows nothing
        text("second"), // 3: a page of its own
        text("b", "Details"), // 4: on Details, wherever it is written
        'group "G" {\n' + text("inner") + "\n}", // 5: a position of its own
        text("a", "Details"), // 6
        'page "Empty" {}', // 7
      ].join("\n"),
    );
    const graph = resourceReferenceGraph(p);
    expect(graph.findings).toEqual([]);
    expect(graph.pageOrder).toEqual([
      "program[0]",
      "program[1]",
      "program[3]",
      "program[5]",
      "program[7]",
    ]);
    // A page's elements, in the order they are written.
    expect(
      graph.edges
        .filter((edge) => edge.to === "program[1]")
        .map((edge) => edge.from),
    ).toEqual(["program[4]", "program[6]"]);
    expect(verifyProgram(p).lowCount).toBe(0);
  });
  it("never puts a loop on a page: it sits where it is written", async () => {
    const p = await program(
      [
        'page "Details" {}', // 0
        text("a", "Details"), // 1
        'forEach "Each" {\n over = ["x", "y"]\n as = item\n page = Details.id\n' +
          text("inner") +
          "\n}", // 2
        'group "G" {\n page = Details.id\n' + text("grouped") + "\n}", // 3: on Details
      ].join("\n"),
    );
    const graph = resourceReferenceGraph(p);
    expect(graph.findings).toEqual([]);
    expect(graph.pageOrder).toEqual(["program[0]", "program[2]"]);
  });
  it("judges reachability at the page's position, not where its elements are written", async () => {
    const unreachable = async (source: string) =>
      verifyProgram(await program(source))
        .triage.filter((t) => t.reasons.some((r) => r.includes("unreachable")))
        .map((t) => [t.path, t.reasons.join(" ")] as const);
    const stop =
      'terminationReason "Done" { label = "Done" }\nterminate "Stop" { code = "Done" }';
    // Declared before the terminate, its element written after it: reachable.
    expect(
      await unreachable(`page "P" {}\n${stop}\n${text("q", "P")}`),
    ).toEqual([]);
    // Declared after the terminate, its element written before it: dead.
    const early = await unreachable(`${text("q", "P")}\n${stop}\npage "P" {}`);
    expect(early.map(([path]) => path)).toEqual(["program[0]"]);
    expect(early[0]![1]).toContain(
      "it is on page `P`, which is declared after the unconditional terminate `Stop`",
    );
    // An unassigned element written after the terminate is still dead.
    expect(
      (await unreachable(`${stop}\n${text("q")}`)).map(([path]) => path),
    ).toEqual(["program[2]"]);
  });
  it("lands a goto on the page of its target, and skips by page position", async () => {
    const unreachable = async (source: string) =>
      verifyProgram(await program(source))
        .triage.filter((t) => t.reasons.some((r) => r.includes("unreachable")))
        .map((t) => t.path);
    // `jump` lands on P, where `b` is: `x` is skipped; `a` shares the
    // landing page and `y` follows it, so both are reachable.
    expect(
      await unreachable(
        [
          'goto "jump" { target = "b" }',
          text("x"),
          'page "P" {}',
          text("a", "P"),
          text("y"),
          text("b", "P"),
        ].join("\n"),
      ),
    ).toEqual(["program[1]"]);
    // A target whose page is declared before the goto: abstain.
    expect(
      await unreachable(
        [
          'page "P" {}',
          'goto "jump" { target = "b" }',
          text("x"),
          text("b", "P"),
        ].join("\n"),
      ),
    ).toEqual([]);
  });
});

describe("explicit page identity", () => {
  it("does not treat equal strings or wrong-kind identity expressions as page relationships", async () => {
    expect(
      ProgramSchema.safeParse([
        {
          kind: "scalar",
          name: "Q",
          scalar: "text",
          prompt: "Text",
          page: "Intro",
        },
      ]).success,
    ).toBe(false);
    const p = await program(
      'compute "Intro" {\n type = "string"\n expression = "Intro"\n}\n' +
        question("Intro.id"),
    );
    expect(resourceReferenceGraph(p).findings[0]?.reason).toContain(
      "requires page, found compute",
    );
  });
});

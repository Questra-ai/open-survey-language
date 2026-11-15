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
    const source = `${question("Intro.id")}\npage "Outro" { after = Intro.id }\npage "Intro" {}`;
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
      {
        from: "program[1]",
        to: "program[2]",
        path: "program[1].after",
        relation: "order",
        targetKind: "page",
      },
    ]);
    expect(graph.pageOrder).toEqual(["program[2]", "program[1]"]);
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
    ['page "Intro" {after = Intro.id}', "cycle"],
    [
      'page "Intro" {after = Outro.id}\npage "Outro" {after = Intro.id}',
      "cycle",
    ],
    [
      'page "A" {after = B.id}\npage "B" {after = C.id}\npage "C" {after = A.id}',
      "cycle",
    ],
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
  it.each(["section", "slot", "label"])(
    "rejects removed resource %s without removing choice or reason labels",
    async (key) => {
      expect(
        (
          await compileHcl(
            question("Intro.id").replace("page = Intro.id", `${key} = "old"`),
          )
        ).error,
      ).toContain("not supported");
      expect(
        (await compileHcl('terminationReason "Stop" {label = "Meaningful"}'))
          .error,
      ).toBeUndefined();
    },
  );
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
  it("rejects unknown page fields and legacy normalized string relationships", async () => {
    expect(
      (await compileHcl('page "Intro" {page = Other.id}')).error,
    ).toBeDefined();
    expect(
      ProgramSchema.safeParse([{ kind: "page", name: "Intro", after: "Other" }])
        .success,
    ).toBe(false);
  });
});

describe("explicit page identity and removed dwell metadata", () => {
  it.each([0, 1, -1, '"5"', "Intro.telemetry.elapsedSeconds"])(
    "rejects authored dwell value %s on pages and shared resources",
    async (value) => {
      for (const source of [
        `page "Intro" { minDwellSeconds = ${value} }`,
        question("Intro.id").replace(
          'prompt = "Choose"',
          `minDwellSeconds = ${value}\n prompt = "Choose"`,
        ) + '\npage "Intro" {}',
        `present "Text" {\n content = "Read"\n minDwellSeconds = ${value}\n}`,
      ])
        expect((await compileHcl(source)).error).toContain(
          "minDwellSeconds is not supported",
        );
    },
  );
  it.each([
    "Intro",
    '"Intro.id"',
    '"${Intro.id}"',
    "Intro.telemetry",
    'Intro["id"]',
  ])("rejects legacy or computed after reference %s", async (reference) => {
    expect(
      (
        await compileHcl(
          `page "Intro" {}\npage "Next" { after = ${reference} }`,
        )
      ).error,
    ).toContain("identity reference");
  });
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

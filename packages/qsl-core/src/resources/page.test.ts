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
  it("preserves forward references, provenance and meaningful labels through roundtrip", async () => {
    const source = `${question("Intro")}\npage "Outro" { after = Intro }\npage "Intro" {\n minDwellSeconds = 0\n source = {startLine = 1, endLine = 2, excerpt = "source"}\n}`;
    const p = await program(source);
    expect(p[0]).toMatchObject({
      page: { kind: "resourceReference", targetKind: "page", name: "Intro" },
      choices: { choices: [{ label: "Intro" }] },
    });
    expect(p[2]).toMatchObject({
      minDwellSeconds: 0,
      source: { excerpt: "source" },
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
    expect(hcl).toContain("page = Intro");
    expect(hcl).toContain('label = "Intro"');
    expect(await program(hcl)).toEqual(p);
    expect(verifyProgram(p).lowCount).toBe(0);
  });
  it.each([
    '"Intro"',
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
          await program(`${question(`Intro ${comment}`)}\npage "Intro" {}`),
        ).findings,
      ).toEqual([]);
    },
  );
  it.each([
    [question("Missing"), "not declared"],
    [
      `${question("Intro")}\ncompute "Intro" {\n type = "integer"\n expression = 1\n}`,
      "requires page, found compute",
    ],
    [`${question("Intro")}\npage "Intro" {}\npage "Intro" {}`, "ambiguous"],
    ['page "Intro" {}\npage "Intro" {}', "duplicate page"],
    ['page "Intro" {after = Intro}', "cycle"],
    ['page "Intro" {after = Outro}\npage "Outro" {after = Intro}', "cycle"],
    [
      'page "A" {after = B}\npage "B" {after = C}\npage "C" {after = A}',
      "cycle",
    ],
  ])("rejects invalid graph %#", async (source, message) => {
    const graph = resourceReferenceGraph(await program(source));
    expect(graph.findings.some((f) => f.reason.includes(message))).toBe(true);
    expect(graph.pageOrder).toBeUndefined();
  });
  it("supports nested memberships without implicit inheritance or loop-name confusion", async () => {
    const p = await program(
      `page "Intro" {}\ngroup "G" {\n page = Intro\n ${question("Intro")}\n}\nforEach "Loop" {\n over = [1]\n as = "item"\n scalar "Intro" {\n scalar = "text"\n prompt = "local"\n page = Intro\n}\n}`,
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
            question("Intro").replace("page = Intro", `${key} = "old"`),
          )
        ).error,
      ).toContain("removed");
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
      (await compileHcl('page "Intro" {page = Other}')).error,
    ).toBeDefined();
    expect(
      ProgramSchema.safeParse([{ kind: "page", name: "Intro", after: "Other" }])
        .success,
    ).toBe(false);
  });
});

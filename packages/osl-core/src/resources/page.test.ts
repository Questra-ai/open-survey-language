import { describe, expect, it } from "vitest";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  verifyProgram,
} from "../index.ts";

async function program(source: string) {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}
const text = (name: string) => `text "${name}" {\n prompt = "${name}"\n}`;
const reasons = async (source: string) =>
  verifyProgram(await program(source)).triage.map(
    (t) => [t.path, t.reasons.join(" ")] as const,
  );

describe("pages nest their elements", () => {
  it("parses nested elements, minSeconds and when, and roundtrips", async () => {
    const p = await program(
      [
        text("first"),
        'page "about" {\n minSeconds = 5\n when = first.value != "skip"\n' +
          text("age") +
          "\n" +
          text("city") +
          "\n}",
      ].join("\n"),
    );
    expect(p[1]).toEqual({
      kind: "page",
      name: "about",
      minSeconds: 5,
      when: 'first.value != "skip"',
      body: [
        { kind: "text", name: "age", prompt: "age" },
        { kind: "text", name: "city", prompt: "city" },
      ],
    });
    const hcl = serializeProgramToHcl(p);
    expect(hcl).toContain('page "about" {\n  minSeconds = 5');
    expect(await program(hcl)).toEqual(p);
    expect(verifyProgram(p).triage).toEqual([]);
  });

  it("keeps names flat: a nested element is referenced by its own name", async () => {
    expect(
      await reasons(
        [
          'page "about" {\n' + text("age") + "\n}",
          'text "after" {\n prompt = "${age.value}"\n when = age.value != "skip"\n}',
        ].join("\n"),
      ),
    ).toEqual([]);
    const viaPage = await reasons(
      [
        'page "about" {\n' + text("age") + "\n}",
        'text "after" {\n prompt = "x"\n when = about.age.answered\n}',
      ].join("\n"),
    );
    expect(viaPage.map(([path]) => path)).toEqual(["program[1].when"]);
    expect(viaPage[0]![1]).toContain('page does not expose ".age"');
  });

  it("exposes elapsedSeconds and no other outputs", async () => {
    expect(
      await reasons(
        [
          'page "about" {\n' + text("age") + "\n}",
          'var "spent" {\n type = "number"\n expression = about.elapsedSeconds\n}',
          'text "after" {\n prompt = "x"\n when = about.elapsedSeconds != null && about.elapsedSeconds >= 5\n}',
        ].join("\n"),
      ),
    ).toEqual([]);
    const found = await reasons(
      [
        'page "about" {\n' + text("age") + "\n}",
        'text "after" {\n prompt = "x"\n when = about.presented\n}',
      ].join("\n"),
    );
    expect(found[0]![1]).toContain('page does not expose ".presented"');
  });

  it("holds a group to shuffle within the screen, and sits in groups and loops", async () => {
    expect(
      await reasons(
        [
          'page "P" {\n group "G" {\n randomize = true\n' +
            text("a") +
            "\n" +
            text("b") +
            "\n}\n}",
          'group "sections" {\n randomize = true\n page "A" {\n' +
            text("c") +
            '\n}\n page "B" {\n' +
            text("d") +
            "\n}\n}",
          'forEach "each" {\n over = [1, 2]\n page "perPass" {\n' +
            text("e") +
            "\n}\n}",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("supports allowBack on pages and outer groups, and forbids allowBack on a group inside a page", async () => {
    const p = await program(
      [
        'group "screener" {\n allowBack = false\n page "intro" {\n  allowBack = true\n' +
          text("q1") +
          "\n }\n}",
      ].join("\n"),
    );
    expect(p[0]).toMatchObject({
      kind: "group",
      name: "screener",
      allowBack: false,
      body: [{ kind: "page", name: "intro", allowBack: true }],
    });
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
    expect(verifyProgram(p).triage).toEqual([]);

    expect(
      await reasons(
        'page "P" {\n group "G" {\n  allowBack = false\n' +
          text("a") +
          "\n }\n}",
      ),
    ).toEqual([
      [
        "program[0].body[0].allowBack",
        'group "G" is inside page "P": back-navigation applies to a whole screen, so write `allowBack` on the page instead',
      ],
    ]);
  });

  it("never holds another page, at any depth, nor routing", async () => {
    const found = await reasons(
      [
        'page "outer" {\n page "inner" {}\n group "G" {\n page "deep" {}\n}\n}',
        'page "P" {\n' + text("q") + '\n skip "s" { to = q }\n}',
      ].join("\n"),
    );
    expect(found).toEqual([
      [
        "program[0].body[0]",
        'page "inner" is inside page "outer"; a page cannot contain another page',
      ],
      [
        "program[0].body[1].body[0]",
        'page "deep" is inside page "outer"; a page cannot contain another page',
      ],
      [
        "program[1].body[1]",
        'page "P" cannot hold a skip: a page holds questions, display, var and groups',
      ],
      [
        "program[1].body[1].to",
        'skip destination "q" comes before the skip; a skip only jumps forward',
      ],
    ]);
  });

  it("rejects a fractional minSeconds and drops an element's page field", async () => {
    expect(
      ProgramSchema.safeParse([
        { kind: "page", name: "P", body: [], minSeconds: 1.5 },
      ]).success,
    ).toBe(false);
    expect(
      ProgramSchema.parse([
        { kind: "text", name: "Q", prompt: "Q", page: "P" },
      ])[0],
    ).not.toHaveProperty("page");
  });
});

describe("page order is document order", () => {
  const stop =
    'outcome "Done" { disposition = "complete" }\nterminate "Stop" { outcome = Done }';
  it("judges a page at its position", async () => {
    const found = await reasons(
      `${stop}\npage "P" {\n${text("q")}\n}\n${text("r")}`,
    );
    expect(found.map(([path]) => path)).toEqual(["program[2]", "program[3]"]);
    expect(found[0]![1]).toContain(
      "`P` is unreachable: it appears after the unconditional terminate `Stop`",
    );
  });
  it("lands a skip to a nested element on its page", async () => {
    const found = await reasons(
      [
        'skip "jump" { to = b }',
        text("x"),
        'page "P" {\n' + text("a") + "\n" + text("b") + "\n}",
        text("y"),
      ].join("\n"),
    );
    expect(found.map(([path]) => path)).toEqual(["program[1]"]);
  });
  it("flags a page whose when is the constant false", async () => {
    const found = await reasons(`page "P" {\n when = false\n${text("q")}\n}`);
    expect(found.map(([path]) => path)).toEqual(["program[0].when"]);
  });
});

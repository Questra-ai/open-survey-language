import { describe, expect, it } from "vitest";
import type { Program, Resource } from "./types.ts";
import { verifyProgram } from "./verifier.ts";

const baseRadio = (overrides: Partial<Resource> = {}): Resource =>
  ({
    kind: "radio",
    name: "S1",
    prompt: "Pick one of these.",
    choices: {
      kind: "static",
      choices: [
        { value: 1, label: "Yes" },
        { value: 2, label: "No" },
      ],
    },
    ...overrides,
  }) as Resource;

const baseCheckbox = (overrides: Partial<Resource> = {}): Resource =>
  ({
    kind: "checkbox",
    name: "M1",
    prompt: "Pick all that apply.",
    choices: {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        { value: 2, label: "B" },
      ],
    },
    ...overrides,
  }) as Resource;

const program = (...resources: Resource[]): Program => resources;

describe("verifyProgram", () => {
  describe("duplicate top-level resource names", () => {
    it("flags a second top-level resource sharing a name with the first as low", () => {
      const r = verifyProgram(
        program(baseRadio({ name: "Q1" }), baseRadio({ name: "Q1" })),
      );
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1]" &&
          t.reasons.some((reason) =>
            reason.includes("duplicate top-level resource name"),
          ),
      );
      expect(finding?.level).toBe("low");
      expect(finding?.reasons[0]).toContain('"Q1"');
      expect(finding?.reasons[0]).toContain("program[0]");
    });

    it("does not flag the first occurrence of a duplicate name", () => {
      const r = verifyProgram(
        program(baseRadio({ name: "Q1" }), baseRadio({ name: "Q1" })),
      );
      const finding = r.triage.find(
        (t) =>
          t.path === "program[0]" &&
          t.reasons.some((reason) =>
            reason.includes("duplicate top-level resource name"),
          ),
      );
      expect(finding).toBeUndefined();
    });

    it("flags a name collision across kinds (pick vs choiceList)", () => {
      const r = verifyProgram(
        program(
          {
            kind: "pick",
            name: "productCells",
            from: "[1, 2]",
          } as Resource,
          {
            kind: "choiceList",
            name: "productCells",
            choices: [
              { value: 1, label: "A" },
              { value: 2, label: "B" },
            ],
          } as Resource,
        ),
      );
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1]" &&
          t.reasons.some((reason) =>
            reason.includes("duplicate top-level resource name"),
          ),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags a forEach body resource colliding with a top-level resource", () => {
      const r = verifyProgram(
        program(baseRadio({ name: "Q1" }), {
          kind: "forEach",
          name: "loop",
          over: "[1, 2]",
          body: [baseRadio({ name: "Q1" })],
        } as Resource),
      );
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].body[0]" &&
          t.reasons.some((reason) =>
            reason.includes("duplicate top-level resource name"),
          ),
      );
      expect(finding?.level).toBe("low");
    });
  });

  describe("metadata blocks", () => {
    const metadata = (name: string, locale = "en-US"): Resource =>
      ({ kind: "metadata", name, locale }) as Resource;

    it("flags every metadata block after the first as low", () => {
      const r = verifyProgram(
        program(
          metadata("Study"),
          baseRadio(),
          metadata("Study again", "fr"),
          metadata("And again"),
        ),
      );
      expect(
        r.triage.map((t) => [t.path, t.level, t.reasons] as const),
      ).toEqual([
        [
          "program[2]",
          "low",
          [
            "a survey has one metadata block and this is another. Remove this block, or move its fields into the first",
          ],
        ],
        [
          "program[3]",
          "low",
          [
            "a survey has one metadata block and this is another. Remove this block, or move its fields into the first",
          ],
        ],
      ]);
    });

    it("accepts one metadata block wherever it is written, and none", () => {
      expect(
        verifyProgram(program(baseRadio(), metadata("Study"))).triage,
      ).toEqual([]);
      expect(verifyProgram(program(baseRadio())).triage).toEqual([]);
    });
  });

  describe("name case", () => {
    const display = (name: string, when: string): Resource =>
      ({ kind: "display", name, content: "Thanks.", when }) as Resource;

    it("does not resolve a reference that differs from the declared name in case", () => {
      const r = verifyProgram(
        program(
          baseRadio({ name: "Q1" }),
          display("lower", "q1.value == 1"),
          display("exact", "Q1.value == 1"),
        ),
        { undeclaredIdentifierLevel: "low" },
      );
      expect(r.triage.map((t) => [t.path, t.level, t.reasons])).toEqual([
        [
          "program[1].when",
          "low",
          [
            'expression references undeclared identifier "q1"; names are case-sensitive, and "Q1" is declared',
          ],
        ],
      ]);
    });

    it("keeps two names that differ only in case apart", () => {
      const r = verifyProgram(
        program(
          baseRadio({ name: "Q1" }),
          { kind: "number", name: "q1", prompt: "How many?" } as Resource,
          display("picked", 'Q1.selected.label == "Yes"'),
          display("counted", "q1.value > 3"),
        ),
        { undeclaredIdentifierLevel: "low" },
      );
      expect(r.triage).toEqual([]);
    });

    it("reads a pipe by the same rule", () => {
      const r = verifyProgram(
        program(baseRadio({ name: "Brand" }), {
          kind: "display",
          name: "echo",
          content:
            "You chose ${brand.selected.label}, not ${Brand.selected.label}.",
        } as Resource),
        { undeclaredIdentifierLevel: "low" },
      );
      expect(r.triage.map((t) => [t.path, t.reasons])).toEqual([
        [
          "program[1].content",
          [
            'expression references undeclared identifier "brand"; names are case-sensitive, and "Brand" is declared',
          ],
        ],
      ]);
    });
  });

  describe("expression scope", () => {
    it("flags text left over after an expression instead of dropping it", () => {
      const r = verifyProgram(
        program(
          baseRadio(),
          baseCheckbox({
            when: "S1.value == 1 S1.value == 2",
          } as Partial<Resource>),
          baseCheckbox({
            name: "M2",
            when: "S1.value == 1 // screened in\n",
          } as Partial<Resource>),
        ),
      );
      expect(r.triage.map((t) => [t.path, t.level, t.reasons])).toEqual([
        [
          "program[1].when",
          "low",
          [
            'expression failed to parse: unexpected text after the expression: "S1.value == 2"',
          ],
        ],
      ]);
    });

    it("flags two expressions joined by a comma, and an assignment", () => {
      const r = verifyProgram(
        program(
          baseRadio(),
          baseCheckbox({
            when: "S1.value == 1, S1.value == 2",
          } as Partial<Resource>),
          baseCheckbox({
            name: "M2",
            when: "S1.value = 1",
          } as Partial<Resource>),
          baseCheckbox({
            name: "M3",
            when: "S1.value == 1",
          } as Partial<Resource>),
        ),
      );
      expect(r.triage.map((t) => [t.path, t.level, t.reasons])).toEqual([
        [
          "program[1].when",
          "low",
          [
            "expression failed to parse: a comma separates two expressions, and a field holds one: write a list as `[a, b]`",
          ],
        ],
        [
          "program[2].when",
          "low",
          [
            "expression failed to parse: `=` assigns a value, which an expression never does; compare with `==`",
          ],
        ],
      ]);
    });

    it("flags `when` referencing an undeclared identifier", () => {
      const ask = baseRadio({
        when: "contains(NotARealQ, 1)",
      } as Partial<Resource>);
      const r = verifyProgram(program(ask));
      const finding = r.triage.find((t) => t.path.endsWith(".when"));
      expect(finding?.level).toBe("medium");
    });

    it("accepts `when` referencing an upstream input binding", () => {
      const r = verifyProgram(
        program(
          baseRadio(),
          baseRadio({
            name: "S2",
            when: "S1.value == 1",
          } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find(
        (t) => t.path.endsWith(".when") && t.path.includes("[1]"),
      );
      expect(finding).toBeUndefined();
    });

    it("accepts forward references — quota at the top of the program referencing an input declared later", () => {
      // A `quota` is often written at the top of the survey, before the
      // questions its cells read. The runtime evaluates quotas at end-of-interview, so
      // forward-referencing a question declared later is semantically
      // valid. The verifier matches that semantic by pre-seeding the
      // declared scope with every named resource.
      const quota = {
        kind: "quota",
        name: "productCell",
        cells: [
          { name: "powder", when: "contains(Q0A.value, 1)", limit: 320 },
          { name: "cream", when: "contains(Q0A.value, 2)", limit: 320 },
        ],
      } as unknown as Resource;
      const Q0A = baseCheckbox({ name: "Q0A" } as Partial<Resource>);
      const r = verifyProgram(program(quota, Q0A));
      const finding = r.triage.find((t) =>
        t.path.startsWith("program[0].cells"),
      );
      expect(finding).toBeUndefined();
    });

    it("treats `length` and `contains` as builtin functions", () => {
      const r = verifyProgram(
        program(
          baseCheckbox({ name: "Q1" } as Partial<Resource>),
          baseRadio({
            name: "S2",
            when: "length(Q1.value) > 0 && contains(Q1.value, 1)",
          } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find(
        (t) => t.path.endsWith(".when") && t.path.includes("[1]"),
      );
      expect(finding).toBeUndefined();
    });
  });

  describe("choice-value existence in expressions", () => {
    // The classic prose-typo failure mode the check is designed to catch:
    // the prose says "Ask S6 if selected Cereal at S5" but author writes
    // `contains(S6.value, 5)` (wrong question). S6 has no item with value 5;
    // S5 does — and the finding should point that out so a reviewer can
    // resolve the typo.
    it("flags `contains(<binding>.value, <V>)` when V is not a choice of the binding", () => {
      const S5 = baseCheckbox({
        name: "S5",
        choices: {
          kind: "static",
          choices: [
            { value: 5, label: "Cereal" },
            { value: 6, label: "Yogurt" },
          ],
        },
      } as Partial<Resource>);
      const S6 = baseCheckbox({
        name: "S6",
        choices: {
          kind: "static",
          choices: [{ value: 1, label: "Kroger" }],
        },
      } as Partial<Resource>);
      const term = {
        kind: "terminate",
        when: "!contains(S6.value, 5)",
      } as unknown as Resource;
      const r = verifyProgram(program(S5, S6, term));
      const finding = r.triage.find(
        (t) =>
          t.path.startsWith("program[2]") &&
          t.reasons.some((reason) =>
            reason.includes("S6`'s choices do not include"),
          ),
      );
      expect(finding?.level).toBe("medium");
      expect(
        finding?.reasons.some((r) => r.includes("IS declared on `S5`")),
      ).toBe(true);
    });

    it("flags `<binding>.value == <V>` when V is not a choice of the binding", () => {
      const S2 = baseRadio({
        name: "S2",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Yes" },
            { value: 2, label: "No" },
          ],
        },
      } as Partial<Resource>);
      const next = baseRadio({
        name: "S3",
        when: "S2.value == 99",
      } as Partial<Resource>);
      const r = verifyProgram(program(S2, next));
      const finding = r.triage.find(
        (t) =>
          t.path.startsWith("program[1]") &&
          t.reasons.some((reason) =>
            reason.includes("S2`'s choices do not include"),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("also flags the symmetric form `<V> == <binding>.value`", () => {
      const S2 = baseRadio({
        name: "S2",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Yes" },
            { value: 2, label: "No" },
          ],
        },
      } as Partial<Resource>);
      const next = baseRadio({
        name: "S3",
        when: "99 == S2.value",
      } as Partial<Resource>);
      const r = verifyProgram(program(S2, next));
      const finding = r.triage.find(
        (t) =>
          t.path.startsWith("program[1]") &&
          t.reasons.some((reason) =>
            reason.includes("S2`'s choices do not include"),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("also flags `<binding>.value == <V>` (explicit `.value` accessor)", () => {
      const S2 = baseRadio({
        name: "S2",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Yes" },
            { value: 2, label: "No" },
          ],
        },
      } as Partial<Resource>);
      const next = baseRadio({
        name: "S3",
        when: "S2.value == 99",
      } as Partial<Resource>);
      const r = verifyProgram(program(S2, next));
      const finding = r.triage.find(
        (t) =>
          t.path.startsWith("program[1]") &&
          t.reasons.some((reason) =>
            reason.includes("S2`'s choices do not include"),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("does NOT flag a valid value reference", () => {
      const S2 = baseRadio({
        name: "S2",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Yes" },
            { value: 2, label: "No" },
          ],
        },
      } as Partial<Resource>);
      const next = baseRadio({
        name: "S3",
        when: "S2.value == 1",
      } as Partial<Resource>);
      const r = verifyProgram(program(S2, next));
      const finding = r.triage.find(
        (t) =>
          t.path.startsWith("program[1]") &&
          t.reasons.some((reason) => reason.includes("choices do not include")),
      );
      expect(finding).toBeUndefined();
    });

    it("does NOT flag when the binding's choices come from an expression", () => {
      // Q1 takes its choices from another question's picks; the verifier
      // doesn't statically know its choice set, so any value reference is
      // unverifiable. Skip rather than false-positive.
      const Q0 = baseCheckbox({
        name: "Q0",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
      } as Partial<Resource>);
      const Q1 = baseCheckbox({
        name: "Q1",
        choices: { kind: "expression", expression: "Q0.selected" },
      } as Partial<Resource>);
      const next = baseRadio({
        name: "Q2",
        when: "contains(Q1.value, 999)",
      } as Partial<Resource>);
      const r = verifyProgram(program(Q0, Q1, next));
      const finding = r.triage.find(
        (t) =>
          t.path.startsWith("program[2]") &&
          t.reasons.some((reason) =>
            reason.includes("Q1`'s choices do not include"),
          ),
      );
      expect(finding).toBeUndefined();
    });

    it("does NOT flag when the value side is computed (not a literal)", () => {
      // `contains(Q1.value, otherVar.value)` — the right-hand value is a
      // runtime expression. Skip rather than guess.
      const Q1 = baseCheckbox({
        name: "Q1",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
      } as Partial<Resource>);
      const helper = {
        kind: "var",
        name: "TARGET",
        type: "number",
        expression: "1",
      } as unknown as Resource;
      const next = baseRadio({
        name: "Q2",
        when: "contains(Q1.value, TARGET.value)",
      } as Partial<Resource>);
      const r = verifyProgram(program(Q1, helper, next));
      const finding = r.triage.find(
        (t) =>
          t.path.startsWith("program[2]") &&
          t.reasons.some((reason) =>
            reason.includes("Q1`'s choices do not include"),
          ),
      );
      expect(finding).toBeUndefined();
    });

    it('lists multiple "did you mean" suggestions when the value lives on several bindings', () => {
      // Code 1 is a valid choice on both S5 and S6 — when the author
      // writes `contains(S7.value, 1)` and S7 has no item 1, the finding
      // should mention both S5 and S6 as candidates.
      const S5 = baseCheckbox({
        name: "S5",
        choices: { kind: "static", choices: [{ value: 1, label: "A" }] },
      } as Partial<Resource>);
      const S6 = baseCheckbox({
        name: "S6",
        choices: { kind: "static", choices: [{ value: 1, label: "A" }] },
      } as Partial<Resource>);
      const S7 = baseCheckbox({
        name: "S7",
        choices: { kind: "static", choices: [{ value: 99, label: "X" }] },
      } as Partial<Resource>);
      const term = {
        kind: "terminate",
        when: "contains(S7.value, 1)",
      } as unknown as Resource;
      const r = verifyProgram(program(S5, S6, S7, term));
      const finding = r.triage.find(
        (t) =>
          t.path.startsWith("program[3]") &&
          t.reasons.some((reason) =>
            reason.includes("S7`'s choices do not include"),
          ),
      );
      expect(finding?.level).toBe("medium");
      expect(
        finding?.reasons.some((r) => r.includes("`S5`") && r.includes("`S6`")),
      ).toBe(true);
    });

    it("emits at most one finding per (binding, value) pair within a single expression", () => {
      // The same erroneous pair appearing on both sides of a logical OR
      // should produce a single finding, not two — the author only needs
      // to be told once.
      const S2 = baseRadio({
        name: "S2",
        choices: { kind: "static", choices: [{ value: 1, label: "A" }] },
      } as Partial<Resource>);
      const next = baseRadio({
        name: "S3",
        when: "contains(S2.value, 99) || S2.value == 99",
      } as Partial<Resource>);
      const r = verifyProgram(program(S2, next));
      const findings = r.triage.filter(
        (t) =>
          t.path.startsWith("program[1]") &&
          t.reasons.some((reason) =>
            reason.includes("S2`'s choices do not include"),
          ),
      );
      // Same triage entry may aggregate multiple reasons, but the
      // (binding, value) dedup should keep the unique-reason count to 1.
      expect(findings.length).toBe(1);
      const reasonsForPair = findings[0]!.reasons.filter((r) =>
        r.includes("S2`'s choices do not include"),
      );
      expect(reasonsForPair.length).toBe(1);
    });
  });

  describe("runtime member-access (.presented / .value / .answered)", () => {
    it("does NOT flag `S1.presented` — input bindings expose presented", () => {
      const r = verifyProgram(
        program(
          baseRadio(),
          baseRadio({ name: "S2", when: "S1.presented" } as Partial<Resource>),
        ),
      );
      const expr = r.triage.filter((t) => t.path.endsWith(".when"));
      expect(
        expr.find((t) => t.reasons.some((r) => r.includes("presented"))),
      ).toBeUndefined();
    });

    it("does NOT flag `S1.value` — input bindings expose value", () => {
      const r = verifyProgram(
        program(
          baseRadio(),
          baseRadio({
            name: "S2",
            when: "S1.value === 1",
          } as Partial<Resource>),
        ),
      );
      expect(
        r.triage.find((t) => t.reasons.some((r) => r.includes("value"))),
      ).toBeUndefined();
    });

    it("flags `<choiceList>.value` because choiceList does not expose value", () => {
      // choiceList is a dictionary entry; it has no runtime value /
      // presented / answered.
      const r = verifyProgram(
        program(
          {
            kind: "choiceList",
            name: "Brands",
            choices: [{ value: 1, label: "Acme" }],
          } as Resource,
          baseRadio({ when: "Brands.value" } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((r) =>
          r.includes('choiceList does not expose ".value"'),
        ),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags `<choiceList>.presented` because choiceList does not expose presented", () => {
      const r = verifyProgram(
        program(
          {
            kind: "choiceList",
            name: "Brands",
            choices: [{ value: 1, label: "Acme" }],
          } as Resource,
          baseRadio({ when: "Brands.presented" } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((r) =>
          r.includes('choiceList does not expose ".presented"'),
        ),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags `quota.value` in var routing as low (blocking)", () => {
      const r = verifyProgram(
        program(
          {
            kind: "quota",
            name: "Q4",
            cells: [{ name: "total", when: "true", limit: 99999 }],
          } as Resource,
          {
            kind: "var",
            name: "tagStart",
            expression: "Q4.value == 1 ? 1 : 2",
            choices: [
              { value: 1, label: "A" },
              { value: 2, label: "B" },
            ],
          } as Resource,
        ),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) =>
          reason.includes('quota does not expose ".value"'),
        ),
      );
      expect(finding?.level).toBe("low");
    });
  });

  describe("array-binding scalar comparison", () => {
    // The idiom for `checkbox` / `rank` (array-valued answers) is
    // `contains(Q.value, v)` / `!contains(Q.value, v)`. A literal
    // `Q.value == v` / `Q.value != v` always evaluates against the
    // entire array vs. a scalar — never matches any non-empty selection.
    // The verifier surfaces this with a concrete rewrite hint.

    it("flags `checkbox` `.value` `==` against a numeric literal and steers to `contains`", () => {
      const ask: Resource = baseCheckbox({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14.value == 99",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) =>
            reason.includes("contains(S14.value, 99)"),
          ),
      );
      expect(finding?.level).toBe("medium");
      const text = finding!.reasons.join(" ");
      expect(text).toContain("multi-select");
      expect(text).toContain("checkbox");
    });

    it("flags `checkbox` `.value` `!=` against a numeric literal and steers to `!contains`", () => {
      const ask: Resource = baseCheckbox({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14.value != 12",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) =>
            reason.includes("!contains(S14.value, 12)"),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("flags `checkbox` `==` against a string literal with quoted suggestion", () => {
      const ask: Resource = baseCheckbox({
        name: "S14",
        choices: {
          kind: "static",
          choices: [
            { value: "a", label: "A" },
            { value: "b", label: "B" },
          ],
        },
      } as Partial<Resource>);
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: 'S14.value == "a"',
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) =>
            reason.includes('contains(S14.value, "a")'),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("flags `rank` `==` and reports the binding as ranked", () => {
      const ask: Resource = {
        kind: "rank",
        name: "R1",
        prompt: "Rank these.",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
      } as Resource;
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "R1.value == 1",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes("rank")),
      );
      expect(finding?.level).toBe("medium");
      const text = finding!.reasons.join(" ");
      expect(text).toContain("ranked");
      expect(text).toContain("contains(R1.value, 1)");
    });

    it("does NOT flag `radio` `==` (single-select scalar comparison is canonical)", () => {
      const ask: Resource = baseRadio({ name: "Q4" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "Q4.value == 1",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes("contains(")),
      );
      expect(finding).toBeUndefined();
    });

    it("does NOT flag `Q.value == null` (presence-guard idiom — separate check)", () => {
      const ask: Resource = baseCheckbox({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14.value == null",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes("contains(")),
      );
      expect(finding).toBeUndefined();
    });

    it("does NOT flag `length(Q.value) == 0` (the LHS is a function call, not the binding)", () => {
      const ask: Resource = baseCheckbox({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "length(S14.value) == 0",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes("contains(")),
      );
      expect(finding).toBeUndefined();
    });

    it("flags both sides of a compound expression", () => {
      const a: Resource = baseCheckbox({ name: "S14" });
      const b: Resource = baseCheckbox({ name: "S15" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14.value != 99 && S15.value != 99",
      } as Resource;
      const r = verifyProgram(program(a, b, t));
      const finding = r.triage.find((f) => f.path === "program[2].when");
      expect(finding).toBeDefined();
      const text = finding!.reasons.join(" ");
      expect(text).toContain("!contains(S14.value, 99)");
      expect(text).toContain("!contains(S15.value, 99)");
    });

    it("dedupes a single (binding, op, value) triple within one expression", () => {
      const ask: Resource = baseCheckbox({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14.value == 99 || S14.value == 99",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find((f) => f.path === "program[1].when");
      expect(finding).toBeDefined();
      const matches = finding!.reasons.filter((reason) =>
        reason.includes("contains(S14.value, 99)"),
      );
      expect(matches.length).toBe(1);
    });
  });

  describe("forEach scope", () => {
    it("flags bare references to a body resource from outside the loop as undeclared", () => {
      const fe: Resource = {
        kind: "forEach",
        name: "claimsLoop",
        over: "[1]",
        body: [
          {
            kind: "maxdiff",
            name: "Q1",
            prompt: "Which?",
            set: "claimsLoop.item",
            items: {
              kind: "static",
              choices: [{ value: 1, label: "Claim 1" }],
            },
            mostLabel: "Most",
            leastLabel: "Least",
          },
        ],
      } as Resource;
      const after: Resource = {
        kind: "var",
        name: "Q2",
        expression: "Q1.most",
      } as Resource;
      const r = verifyProgram(program(fe, after));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].expression" &&
          t.reasons.some((reason) => reason.includes("undeclared identifier")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("keeps sibling-within-body bare references valid", () => {
      const fe: Resource = {
        kind: "forEach",
        name: "claimsLoop",
        over: "[1]",
        body: [
          {
            kind: "maxdiff",
            name: "Q1",
            prompt: "Which?",
            set: "claimsLoop.item",
            items: {
              kind: "static",
              choices: [{ value: 1, label: "Claim 1" }],
            },
            mostLabel: "Most",
            leastLabel: "Least",
          },
          {
            kind: "var",
            name: "Q1Echo",
            expression: "Q1.most",
          },
        ],
      } as Resource;
      const r = verifyProgram(program(fe));
      const finding = r.triage.find((t) => t.path.endsWith(".expression"));
      expect(finding).toBeUndefined();
    });

    it("accepts `over = [for x in src : x if pred]` list comprehension cleanly", () => {
      // The canonical per-item filtering form. The iter var is in scope
      // for both the body and the `if` filter; outer bindings remain
      // accessible.
      const grid: Resource = {
        kind: "radioGrid",
        name: "Q2",
        prompt: "Concerns?",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
        columns: {
          kind: "static",
          choices: [
            { value: 1, label: "Low" },
            { value: 2, label: "High" },
          ],
        },
      };
      const fe: Resource = {
        kind: "forEach",
        name: "L1",
        over: "[for r in Q2.rows : r if r.value != 99]",
        body: [],
      } as Resource;
      const r = verifyProgram(program(grid, fe));
      const finding = r.triage.find((t) =>
        t.path.startsWith("program[1].over"),
      );
      expect(finding).toBeUndefined();
    });

    it("flags references to undeclared identifiers inside a for-comprehension filter", () => {
      // The iter var (`r`) is in scope for the filter; references to
      // anything else must resolve through the program scope, and an
      // unknown name is flagged.
      const grid: Resource = {
        kind: "radioGrid",
        name: "Q2",
        prompt: "Concerns?",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
        columns: {
          kind: "static",
          choices: [
            { value: 1, label: "Low" },
            { value: 2, label: "High" },
          ],
        },
      };
      const fe: Resource = {
        kind: "forEach",
        name: "L1",
        over: "[for r in Q2.rows : r if r.value != Qbogus.value]",
        body: [],
      } as Resource;
      const r = verifyProgram(program(grid, fe));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].over" &&
          t.reasons.some((reason) =>
            reason.includes('undeclared identifier "Qbogus"'),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("flags `<grid>.rows.<prop>` as a broadcast and steers to a for-comprehension", () => {
      // `.rows` on a grid returns an array of rows; bare member
      // access on the array is forbidden. Verifier should suggest the for-comprehension form.
      const grid: Resource = {
        kind: "radioGrid",
        name: "Q2",
        prompt: "Concerns?",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
        columns: {
          kind: "static",
          choices: [
            { value: 1, label: "Low" },
            { value: 2, label: "High" },
          ],
        },
      };
      const c: Resource = {
        kind: "var",
        name: "rowLabels",
        expression: "Q2.rows.label",
      } as Resource;
      const r = verifyProgram(program(grid, c));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].expression" &&
          t.reasons.some((reason) =>
            reason.includes("[for it in Q2.rows : it.label]"),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("accepts `over = condition ? <source> : null` ternary for whole-loop gating", () => {
      // Whole-loop gating moved from `when` into `over`. A ternary that
      // evaluates to `null` skips the loop; the verifier must accept the
      // shape without spurious findings.
      const upstream = baseRadio({ name: "Q0" });
      const fe: Resource = {
        kind: "forEach",
        name: "L1",
        over: "Q0.value == 1 ? [1, 2, 3] : null",
        body: [],
      } as Resource;
      const r = verifyProgram(program(upstream, fe));
      const finding = r.triage.find((t) =>
        t.path.startsWith("program[1].over"),
      );
      expect(finding).toBeUndefined();
    });
  });

  describe("group scope", () => {
    it("leaks child names into outer scope", () => {
      const g: Resource = {
        kind: "group",
        name: "TourismBlock",
        randomize: true,
        body: [
          {
            kind: "checkbox",
            name: "Q18",
            prompt: "Benefits?",
            choices: {
              kind: "static",
              choices: [{ value: 1, label: "A" }],
            },
          },
        ],
      } as Resource;
      const after: Resource = {
        kind: "var",
        name: "echo",
        items: "integer",
        expression: "Q18.value",
      } as Resource;
      const r = verifyProgram(program(g, after));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].expression" &&
          t.reasons.some((reason) => reason.includes("undeclared")),
      );
      expect(finding).toBeUndefined();
    });

    it("accepts nested groups without flattening their presentation boundaries", () => {
      const g: Resource = {
        kind: "group",
        name: "Outer",
        body: [
          {
            kind: "group",
            name: "Inner",
            body: [],
          },
        ],
      } as Resource;
      const r = verifyProgram(program(g));
      expect(r.triage.filter((t) => t.level === "low")).toEqual([]);
    });

    it("rejects unsupported body kinds", () => {
      const g: Resource = {
        kind: "group",
        name: "Outer",
        body: [
          {
            kind: "skip",
            name: "Skip",
            to: "Q18",
          },
        ],
      } as Resource;
      const r = verifyProgram(program(g));
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) =>
          reason.includes('does not allow body kind "skip"'),
        ),
      );
      expect(finding?.level).toBe("low");
    });
  });

  describe("content markup", () => {
    it("flags HTML outside the allowed tags in prompt", () => {
      const ask = baseRadio({ prompt: "A <strong>bold thing." });
      const r = verifyProgram(program(ask));
      const finding = r.triage.find((t) =>
        t.reasons.some((r) => r.includes("<strong> is not allowed")),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags an allowed tag that is never closed", () => {
      const ask = baseRadio({ prompt: "An <u>underlined thing." });
      const r = verifyProgram(program(ask));
      const finding = r.triage.find((t) =>
        t.reasons.some((r) => r.includes("<u> is never closed")),
      );
      expect(finding?.level).toBe("low");
    });

    it("accepts Markdown with the allowed tags", () => {
      const ask = baseRadio({
        prompt:
          'A **bold** <u>underlined</u> <span style="color: #c00">red</span> thing.<br>Next line.',
      });
      expect(verifyProgram(program(ask)).triage).toEqual([]);
    });
  });

  describe("native HCL templating in Content", () => {
    it("does not flag a `${ident}` slot that resolves in scope", () => {
      const r = verifyProgram(
        program(
          baseRadio({ name: "S1" } as Partial<Resource>),
          baseRadio({
            name: "S2",
            prompt: "You picked ${S1.value}, continue?",
          } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find(
        (t) => t.path.endsWith(".prompt") && t.path.includes("[1]"),
      );
      expect(finding).toBeUndefined();
    });

    it("flags a `${ident}` slot that does not resolve", () => {
      const r = verifyProgram(
        program(
          baseRadio({
            name: "S1",
            prompt: "Hello, ${MissingBinding}!",
          } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((r) => r.includes("MissingBinding")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("accepts a function call inside a `${...}` slot", () => {
      const r = verifyProgram(
        program(
          baseCheckbox({ name: "Q1" } as Partial<Resource>),
          baseRadio({
            name: "S2",
            prompt: "You selected ${length(Q1.value)} items.",
          } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find(
        (t) => t.path.endsWith(".prompt") && t.path.includes("[1]"),
      );
      expect(finding).toBeUndefined();
    });
  });

  describe("table files", () => {
    it("accepts table.from naming a stored file", () => {
      const table: Resource = {
        kind: "table",
        name: "brandSegments",
        from: "brands.csv",
      } as Resource;
      const r = verifyProgram(program(table));
      expect(r.triage.filter((t) => t.path.endsWith(".from"))).toEqual([]);
    });

    it("flags a table.from that is not a valid file name", () => {
      const r = verifyProgram(
        program(
          { kind: "table", name: "a", from: "../brands.csv" } as Resource,
          { kind: "table", name: "b", from: "" } as Resource,
        ),
      );
      expect(
        r.triage
          .filter((t) => t.path.endsWith(".from"))
          .map((t) => [t.level, t.reasons]),
      ).toEqual([
        [
          "low",
          [
            'file("../brands.csv"): a file name is segments separated by `/`: it must not start or end with `/`, and no segment may be empty, `.` or `..`',
          ],
        ],
        ["low", ['file(""): a file name must not be empty']],
      ]);
    });
  });

  describe("a design table's versions", () => {
    const design = (columns?: Record<string, string>): Resource =>
      ({
        kind: "table",
        name: "claimDesign",
        from: "claims.csv",
        ...(columns ? { columns } : {}),
      }) as Resource;
    const pick = (overrides: Record<string, unknown> = {}): Resource =>
      ({
        kind: "pick",
        name: "claimSet",
        from: "claimDesign.versions",
        ...overrides,
      }) as Resource;
    const reasons = (r: ReturnType<typeof verifyProgram>) =>
      r.triage.map((t) => [t.path, t.level, t.reasons]);

    it("are offered with or without declared columns, and a pick of them reads version and tasks", () => {
      for (const table of [
        design(),
        design({ version: "number", task: "number", item: "number" }),
      ])
        expect(
          reasons(
            verifyProgram(
              program(table, pick(), {
                kind: "var",
                name: "firstItem",
                expression:
                  "length(claimSet.value) == 0 ? null : claimSet.value[0].tasks[0][0].item",
              } as Resource),
            ),
          ),
        ).toEqual([]);
    });

    it("require declared columns to include version and task", () => {
      expect(
        reasons(verifyProgram(program(design({ item: "number" }), pick()))),
      ).toEqual([
        [
          "program[1].from",
          "low",
          [
            'expression references "claimDesign.versions" but table "claimDesign" does not expose ".versions": a table offers `.versions` only where its columns include "version" and "task", the columns of a research design',
          ],
        ],
      ]);
    });

    it("type a row by the declared columns", () => {
      const r = verifyProgram(
        program(
          design({ version: "number", task: "number", item: "number" }),
          pick(),
          {
            kind: "var",
            name: "label",
            expression: "claimSet.value[0].tasks[0][0].label",
          } as Resource,
        ),
      );
      expect(r.triage.map((t) => t.path)).toEqual(["program[2].expression"]);
    });
  });

  describe("maxdiff resource", () => {
    const maxdiff = (overrides: Record<string, unknown> = {}): Resource =>
      ({
        kind: "maxdiff",
        name: "Q1",
        prompt: "Which most/least?",
        set: "claimsLoop.item",
        items: {
          kind: "static",
          choices: [
            { value: 1, label: "Claim 1" },
            { value: 2, label: "Claim 2" },
          ],
        },
        mostLabel: "Most",
        leastLabel: "Least",
        ...overrides,
      }) as Resource;
    const loop = (...body: Resource[]): Resource =>
      ({
        kind: "forEach",
        name: "claimsLoop",
        over: "claimSet.value[0].tasks",
        body,
      }) as Resource;
    const designed = (...resources: Resource[]) =>
      verifyProgram(
        program(
          {
            kind: "table",
            name: "claimDesign",
            from: "claims.csv",
          } as Resource,
          {
            kind: "pick",
            name: "claimSet",
            from: "claimDesign.versions",
          } as Resource,
          ...resources,
        ),
      );

    it("flags a set that references an undeclared identifier", () => {
      const finding = verifyProgram(
        program(maxdiff({ set: "undeclaredSet" })),
      ).triage.find(
        (t) =>
          t.path.endsWith(".set") &&
          t.reasons.some((reason) => reason.includes("undeclaredSet")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("accepts a set bound to a loop over a picked version's tasks and types most and least from items", () => {
      const r = designed(
        loop(maxdiff(), {
          kind: "var",
          name: "best",
          expression: "Q1.most.value + 1",
        } as Resource),
        {
          kind: "var",
          name: "worst",
          expression: '[for pass in claimsLoop : pass.Q1.least.label == "x"]',
        } as Resource,
      );
      expect(r.triage).toEqual([]);
    });

    it("has no value", () => {
      const r = designed(
        loop(maxdiff(), {
          kind: "var",
          name: "v",
          expression: "Q1.value",
        } as Resource),
      );
      expect(r.triage.map((t) => t.path)).toEqual([
        "program[2].body[1].expression",
      ]);
    });
  });

  describe("conjoint resource", () => {
    const conjoint = (overrides: Record<string, unknown> = {}): Resource =>
      ({
        kind: "conjoint",
        name: "Q5",
        prompt: "Which?",
        profiles: "phoneTasks.item",
        attributes: {
          kind: "static",
          choices: [
            {
              name: "brand",
              label: "Brand",
              levels: {
                kind: "static",
                choices: [
                  { value: "acme", label: "Acme" },
                  { value: "bolt", label: "Bolt" },
                ],
              },
            },
          ],
        },
        ...overrides,
      }) as Resource;
    const inLoop = (ask: Resource, expression: string, ...shared: Resource[]) =>
      verifyProgram(
        program(
          ...shared,
          {
            kind: "table",
            name: "phoneDesign",
            from: "phones.csv",
          } as Resource,
          {
            kind: "pick",
            name: "phoneSet",
            from: "phoneDesign.versions",
          } as Resource,
          {
            kind: "forEach",
            name: "phoneTasks",
            over: "phoneSet.value[0].tasks",
            body: [ask, { kind: "var", name: "probe", expression } as Resource],
          } as Resource,
        ),
      ).triage.map((t) => [t.path, t.reasons]);

    it("flags profiles that reference an undeclared identifier", () => {
      const finding = verifyProgram(
        program(conjoint({ profiles: "undeclaredTask" })),
      ).triage.find(
        (t) =>
          t.path.endsWith(".profiles") &&
          t.reasons.some((reason) => reason.includes("undeclaredTask")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("types selected by attribute name and offers none only with noneLabel", () => {
      expect(inLoop(conjoint(), 'Q5.selected.brand.value == "acme"')).toEqual(
        [],
      );
      expect(inLoop(conjoint(), "Q5.selected.price")).toEqual([
        [
          "program[2].body[1].expression",
          ['expression object does not expose member "price"'],
        ],
      ]);
      expect(inLoop(conjoint({ noneLabel: "None" }), "Q5.none")).toEqual([]);
      expect(inLoop(conjoint(), "Q5.none")).toEqual([
        [
          "program[2].body[1].expression",
          [
            'expression references "Q5.none" but conjoint "Q5" does not expose ".none": a conjoint has `.none` only where it offers a none option with `noneLabel`',
          ],
        ],
      ]);
    });

    it("reads levels from a shared list and types them from it", () => {
      const brands = {
        kind: "choiceList",
        name: "brands",
        choices: [
          { value: 1, label: "Acme" },
          { value: 2, label: "Bolt" },
        ],
      } as Resource;
      const fromList = (expression: string) =>
        conjoint({
          attributes: {
            kind: "static",
            choices: [
              {
                name: "brand",
                label: "Brand",
                levels: { kind: "expression", expression },
              },
            ],
          },
        });
      expect(
        inLoop(
          fromList("brands.choices"),
          "Q5.selected.brand.value + 1",
          brands,
        ),
      ).toEqual([]);
      expect(
        inLoop(fromList("brands.choices"), "Q5.selected.price", brands),
      ).toEqual([
        [
          "program[3].body[1].expression",
          ['expression object does not expose member "price"'],
        ],
      ]);
      expect(
        inLoop(fromList("missing.choices"), "Q5.answered").map(
          ([path]) => path,
        ),
      ).toEqual(["program[2].body[0].attributes.choices[0].levels.expression"]);
      expect(inLoop(fromList('"acme"'), "Q5.answered")).toEqual([
        [
          "program[2].body[0].attributes.choices[0].levels.expression",
          [
            "expression produces string but this field expects Array<{ value: string | number | boolean, label: string }>",
            "literal expression result violates schema: Invalid input: expected array, received string",
          ],
        ],
      ]);
    });

    it("reads the attributes from a shared list", () => {
      const shared = {
        kind: "var",
        name: "phoneAttributes",
        expression:
          '[{ name = "brand", label = "Brand", levels = [{ value = 1, label = "Acme" }] }]',
      } as Resource;
      const fromList = (expression: string) =>
        conjoint({ attributes: { kind: "expression", expression } });
      expect(
        inLoop(
          fromList("phoneAttributes.value"),
          "Q5.selected.brand.label",
          shared,
        ),
      ).toEqual([]);
      expect(
        inLoop(fromList("missing"), "Q5.answered").map(([path]) => path),
      ).toEqual(["program[2].body[0].attributes.expression"]);
      expect(inLoop(fromList("1"), "Q5.answered")).toEqual([
        [
          "program[2].body[0].attributes.expression",
          [
            "expression produces integer but this field expects Array<{ name: string, label: string, levels: Array<{ value: string | number | boolean, label: string }> }>",
            "literal expression result violates schema: Invalid input: expected array, received number",
          ],
        ],
      ]);
    });
  });

  describe("self-referential choice gates", () => {
    it("flags a checkbox choice whose when references the parent question", () => {
      const m = baseCheckbox({
        name: "Q_BEVS",
        choices: {
          kind: "static",
          choices: [
            { value: "dripCoffee", label: "Drip coffee" },
            { value: "espresso", label: "Espresso" },
            {
              value: "decafCoffee",
              label: "Decaf coffee",
              when: 'contains(Q_BEVS.value, "dripCoffee")',
            },
          ],
        },
      });
      const r = verifyProgram(program(m));
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) =>
          reason.includes('references its own parent "Q_BEVS"'),
        ),
      );
      expect(finding?.level).toBe("medium");
      expect(finding?.path).toContain(".choices[2].when");
    });

    it("flags a choice in a group whose when references the parent question", () => {
      const o = baseRadio({
        name: "Q_TAG",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            {
              key: "more",
              label: "More",
              choices: [{ value: 2, label: "B", when: "Q_TAG.value == 1" }],
            },
          ],
        },
      });
      const r = verifyProgram(program(o));
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) =>
          reason.includes('references its own parent "Q_TAG"'),
        ),
      );
      expect(finding?.level).toBe("medium");
      expect(finding?.path).toContain(".choices[1].choices[0].when");
    });

    it("does not flag a choice whose when references an UPSTREAM question", () => {
      const upstream = baseRadio({
        name: "Q_AGE",
        choices: {
          kind: "static",
          choices: [
            { value: "under40", label: "Under 40" },
            { value: "over40", label: "40 or older" },
          ],
        },
      });
      const m = baseCheckbox({
        name: "Q_BEVS",
        choices: {
          kind: "static",
          choices: [
            { value: "dripCoffee", label: "Drip coffee" },
            {
              value: "decafCoffee",
              label: "Decaf coffee",
              when: 'Q_AGE.value == "over40"',
            },
          ],
        },
      });
      const r = verifyProgram(program(upstream, m));
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) =>
          reason.includes("references its own parent"),
        ),
      );
      expect(finding).toBeUndefined();
    });
  });

  describe("endpoint-only labelled rating scales", () => {
    it("allows a dense 1–5 radio with blank interior labels", () => {
      const r = verifyProgram(
        program(
          baseRadio({
            name: "MQ1",
            choices: {
              kind: "static",
              choices: [
                { value: 1, label: "Strongly resonates" },
                { value: 2, label: "" },
                { value: 3, label: "" },
                { value: 4, label: "" },
                { value: 5, label: "Doesn't resonate at all" },
              ],
            },
          }),
        ),
      );
      const emptyLabelFindings = r.triage.filter((t) =>
        t.reasons.some((reason) => reason.includes("choice label is empty")),
      );
      expect(emptyLabelFindings).toHaveLength(0);
    });

    it("allows endpoint-only labels on a grid's column scale", () => {
      const r = verifyProgram(
        program({
          kind: "radioGrid",
          name: "GRID1",
          prompt: "Rate each item.",
          rows: {
            kind: "static",
            choices: [{ value: "r1", label: "Item A" }],
          },
          columns: {
            kind: "static",
            choices: [
              { value: 1, label: "Low" },
              { value: 2, label: "" },
              { value: 3, label: "" },
              { value: 4, label: "" },
              { value: 5, label: "High" },
            ],
          },
        }),
      );
      const emptyColFindings = r.triage.filter((t) =>
        t.reasons.some((reason) => reason.includes("choice label is empty")),
      );
      expect(emptyColFindings).toHaveLength(0);
    });

    it("flags blank endpoint labels on a numeric scale", () => {
      const r = verifyProgram(
        program(
          baseRadio({
            name: "MQ1",
            choices: {
              kind: "static",
              choices: [
                { value: 1, label: "" },
                { value: 2, label: "" },
                { value: 3, label: "" },
                { value: 4, label: "" },
                { value: 5, label: "High" },
              ],
            },
          }),
        ),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) => reason.includes("choice label is empty")),
      );
      expect(finding).toBeDefined();
    });

    it("flags non-dense numeric codeframes with interior blanks", () => {
      const r = verifyProgram(
        program(
          baseRadio({
            name: "MQ1",
            choices: {
              kind: "static",
              choices: [
                { value: 1, label: "Low" },
                { value: 3, label: "" },
                { value: 5, label: "High" },
              ],
            },
          }),
        ),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) => reason.includes("choice label is empty")),
      );
      expect(finding).toBeDefined();
    });
  });

  describe("reachability", () => {
    const findUnreachable = (
      r: ReturnType<typeof verifyProgram>,
      path: string,
    ) =>
      r.triage.find(
        (t) =>
          t.path === path &&
          t.reasons.some((reason) => reason.includes("is unreachable")),
      );

    const anyUnreachable = (r: ReturnType<typeof verifyProgram>) =>
      r.triage.find((t) =>
        t.reasons.some((reason) => reason.includes("is unreachable")),
      );

    it("flags a question after an unconditional terminate", () => {
      const r = verifyProgram(
        program(
          baseRadio({ name: "Q1" }),
          {
            kind: "terminate",
            name: "finish",
            outcome: "screenOut",
          } as Resource,
          baseRadio({ name: "Q2", prompt: "Never reached." }),
        ),
      );
      const finding = findUnreachable(r, "program[2]");
      expect(finding?.level).toBe("low");
      expect(finding?.reasons[0]).toContain("unconditional terminate");
      expect(finding?.reasons[0]).toContain("`finish`");
      expect(finding?.relatedPaths).toEqual(["program[1]"]);
    });

    it("does not flag a question after a CONDITIONAL terminate", () => {
      const r = verifyProgram(
        program(
          baseRadio({ name: "Q1" }),
          {
            kind: "terminate",
            name: "screen",
            outcome: "screenOut",
            when: "Q1.value == 2",
          } as Resource,
          baseRadio({ name: "Q2", prompt: "Still reachable." }),
        ),
      );
      expect(anyUnreachable(r)).toBeUndefined();
    });

    it("does not flag when the terminate is the last step", () => {
      const r = verifyProgram(
        program(baseRadio({ name: "Q1" }), {
          kind: "terminate",
          name: "complete",
          outcome: "screenOut",
        } as Resource),
      );
      expect(anyUnreachable(r)).toBeUndefined();
    });

    it("flags a step skipped inside an unconditional skip span", () => {
      const r = verifyProgram(
        program(
          baseRadio({ name: "Q1" }),
          { kind: "skip", name: "jump", to: "Q3" } as Resource,
          baseRadio({ name: "Q2", prompt: "Skipped over." }),
          baseRadio({ name: "Q3", prompt: "Landing spot." }),
        ),
      );
      // Q2 is between the unconditional skip and its target → unreachable.
      const skipped = findUnreachable(r, "program[2]");
      expect(skipped?.level).toBe("low");
      expect(skipped?.reasons[0]).toContain("unconditional skip");
      expect(skipped?.relatedPaths).toEqual(["program[1]"]);
      // Q3 is the jump target → reachable, not flagged.
      expect(findUnreachable(r, "program[3]")).toBeUndefined();
    });

    it("does not flag a span behind a CONDITIONAL skip", () => {
      const r = verifyProgram(
        program(
          baseRadio({ name: "Q1" }),
          {
            kind: "skip",
            name: "jump",
            to: "Q3",
            when: "Q1.value == 1",
          } as Resource,
          baseRadio({ name: "Q2", prompt: "Reachable for some." }),
          baseRadio({ name: "Q3", prompt: "Landing spot." }),
        ),
      );
      expect(anyUnreachable(r)).toBeUndefined();
    });

    it("does not flag a post-terminate step that a skip can jump to", () => {
      const r = verifyProgram(
        program(
          baseRadio({ name: "Q1" }),
          {
            kind: "skip",
            name: "rescue",
            to: "Q2",
            when: "Q1.value == 2",
          } as Resource,
          {
            kind: "terminate",
            name: "finish",
            outcome: "screenOut",
          } as Resource,
          baseRadio({ name: "Q2", prompt: "Reachable via the skip." }),
        ),
      );
      // Q2 follows an unconditional terminate but is a skip target → revived.
      expect(anyUnreachable(r)).toBeUndefined();
    });

    it("flags a question whose own `when` is constant false", () => {
      const r = verifyProgram(
        program(baseRadio({ name: "Q1", when: "false" })),
      );
      const finding = r.triage.find(
        (t) =>
          t.path === "program[0].when" &&
          t.reasons.some((reason) => reason.includes("can never display")),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags a question after an unconditional terminate inside a forEach body", () => {
      const r = verifyProgram(
        program({
          kind: "forEach",
          name: "loop",
          over: "Q0.selected",
          body: [
            baseRadio({ name: "L1" }),
            {
              kind: "terminate",
              name: "bodyFinish",
              outcome: "screenOut",
            } as Resource,
            baseRadio({ name: "L2", prompt: "Dead in the loop." }),
          ],
        } as Resource),
      );
      const finding = findUnreachable(r, "program[0].body[2]");
      expect(finding?.level).toBe("low");
      expect(finding?.relatedPaths).toEqual(["program[0].body[1]"]);
    });
  });

  describe("textHighlight", () => {
    const highlight = (text: string, overrides: Record<string, unknown> = {}) =>
      ({
        kind: "textHighlight",
        name: "Q4",
        prompt: "Mark what you like.",
        text,
        markers: [
          { value: "like", label: "Like", color: "#39B54A" },
          { value: "dislike", label: "Dislike" },
        ],
        ...overrides,
      }) as Resource;
    const findings = (...resources: Resource[]) =>
      verifyProgram(program(...resources)).triage.map((t) => [
        t.path,
        t.reasons,
      ]);

    it("accepts units written as links, an image unit and ordinary links", () => {
      expect(
        findings(
          highlight(
            '[Our cleaner](#cleaner) removes [stains](#stains) [results may vary], see [terms](https://example.org) and [![Pack](${file("pack.png").url})](#pack).',
          ),
          {
            kind: "var",
            name: "liked",
            expression: 'Q4.value.pack == "like"',
          } as Resource,
        ),
      ).toEqual([]);
    });

    it("reads an escape in the passage as text, not as a slot", () => {
      expect(
        findings(highlight("[Type $${x](#type) and [%%{y](#other) there.")),
      ).toEqual([]);
    });

    it("requires at least two units", () => {
      expect(findings(highlight("Only [one](#one) unit."))).toEqual([
        [
          "program[0].text",
          [
            'textHighlight "Q4" has one unit; write at least two, each as a link [phrase](#key)',
          ],
        ],
      ]);
    });

    it("flags duplicate keys, a key that is not a name and a unit inside another", () => {
      expect(
        findings(
          highlight(
            "[a](#one) [b](#one) [c](#not-a-name) [[d](#inner) e](#outer)",
          ),
        ),
      ).toEqual([
        [
          "program[0].text",
          [
            'unit "c" has the target "#not-a-name"; a unit\'s key is a name of letters, digits and underscores that starts with a letter, such as [c](#unit1)',
            'unit "inner" is inside another unit; units cannot be nested',
            'unit key "one" is used twice; every unit needs its own key',
          ],
        ],
      ]);
    });

    it("flags a min that the units cannot satisfy and an unknown unit read", () => {
      expect(
        findings(highlight("[a](#a) [b](#b)", { min: 3 }), {
          kind: "var",
          name: "c",
          expression: "Q4.value.c",
        } as Resource),
      ).toEqual([
        ["program[0].min", ["min is 3, but the text has only 2 units"]],
        [
          "program[1].expression",
          ['expression object does not expose member "c"'],
        ],
      ]);
    });
  });
});

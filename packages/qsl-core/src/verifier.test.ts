import { describe, expect, it } from "vitest";
import type { Program, Resource } from "./types.ts";
import { verifyProgram } from "./verifier.ts";

const baseOneOf = (overrides: Partial<Resource> = {}): Resource =>
  ({
    kind: "oneOf",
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

const baseManyOf = (overrides: Partial<Resource> = {}): Resource =>
  ({
    kind: "manyOf",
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
        program(baseOneOf({ name: "Q1" }), baseOneOf({ name: "Q1" })),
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
        program(baseOneOf({ name: "Q1" }), baseOneOf({ name: "Q1" })),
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

    it("flags a name collision across kinds (sample vs choiceList)", () => {
      const r = verifyProgram(
        program(
          {
            kind: "sample",
            name: "productCells",
            pickN: 2,
            rounds: 1,
            strategy: { algorithm: "random" },
            items: [
              { value: 1, label: "A" },
              { value: 2, label: "B" },
            ],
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
        program(baseOneOf({ name: "Q1" }), {
          kind: "forEach",
          name: "loop",
          over: "[1, 2]",
          as: "i",
          body: [baseOneOf({ name: "Q1" })],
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

  describe("section/page tags (free-form strings)", () => {
    it("does NOT flag a `section` tag — section is now a free-form grouping label", () => {
      // Pre-demotion these were structural references with a scope check;
      // post-demotion any string is valid.
      const ask = baseOneOf({ section: "Screener" } as Partial<Resource>);
      const r = verifyProgram(program(ask));
      const finding = r.triage.find((t) => t.path.endsWith(".section"));
      expect(finding).toBeUndefined();
    });

    it("does NOT flag a `page` tag — page is now a free-form grouping label", () => {
      const ask = baseOneOf({ page: "demos" } as Partial<Resource>);
      const r = verifyProgram(program(ask));
      const finding = r.triage.find((t) => t.path.endsWith(".page"));
      expect(finding).toBeUndefined();
    });
  });

  describe("entryTrace", () => {
    it("flags entryTrace on non-text scalars", () => {
      const ask = {
        kind: "scalar",
        name: "N1",
        prompt: "Age",
        scalar: "integer",
        entryTrace: { intervalSeconds: 0.5 },
      } as Resource;
      const r = verifyProgram(program(ask));
      const finding = r.triage.find((t) => t.path.endsWith(".entryTrace"));
      expect(finding?.level).toBe("low");
      expect(finding?.reasons.some((reason) => reason.includes("text"))).toBe(
        true,
      );
    });

    it("flags entryTrace together with repeat", () => {
      const ask = {
        kind: "scalar",
        name: "R1",
        prompt: "Reasons",
        scalar: "text",
        repeat: { min: 1, max: 3 },
        entryTrace: { intervalSeconds: 0.5 },
      } as Resource;
      const r = verifyProgram(program(ask));
      const finding = r.triage.find(
        (t) =>
          t.path.endsWith(".entryTrace") &&
          t.reasons.some((reason) => reason.includes("repeat")),
      );
      expect(finding?.level).toBe("low");
    });

    it("accepts entryTrace on paragraph scalars", () => {
      const ask = {
        kind: "scalar",
        name: "QC1",
        prompt: "Describe",
        scalar: "paragraph",
        entryTrace: { intervalSeconds: 0.5 },
      } as Resource;
      const r = verifyProgram(program(ask));
      const finding = r.triage.find((t) => t.path.endsWith(".entryTrace"));
      expect(finding).toBeUndefined();
    });
  });

  describe("expression scope", () => {
    it("flags `when` referencing an undeclared identifier", () => {
      const ask = baseOneOf({
        when: "contains(NotARealQ, 1)",
      } as Partial<Resource>);
      const r = verifyProgram(program(ask));
      const finding = r.triage.find((t) => t.path.endsWith(".when"));
      expect(finding?.level).toBe("medium");
    });

    it("accepts `when` referencing an upstream input binding", () => {
      const r = verifyProgram(
        program(
          baseOneOf(),
          baseOneOf({
            name: "S2",
            when: "contains(S1, 1)",
          } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find(
        (t) => t.path.endsWith(".when") && t.path.includes("[1]"),
      );
      expect(finding).toBeUndefined();
    });

    it("flags `*Percent` quota buckets when `metadata.totalRespondents` is missing", () => {
      // `maxPercent` / `minPercent` anchor against the study-wide
      // `metadata.totalRespondents` — without it the percentage has no
      // denominator. Surface a low-confidence finding pointing at the
      // offending bucket field.
      const metadata = { kind: "metadata", name: "X" } as unknown as Resource;
      const Q1 = baseManyOf({ name: "Q1" } as Partial<Resource>);
      const quota = {
        kind: "quota",
        name: "percentBucket",
        buckets: [
          { name: "uncapped", when: "contains(Q1, 1)", maxPercent: 20 },
        ],
      } as unknown as Resource;
      const r = verifyProgram(program(metadata, quota, Q1));
      const finding = r.triage.find((t) => t.path.endsWith(".maxPercent"));
      expect(finding?.level).toBe("low");
      expect(
        finding?.reasons.some((reason) => reason.includes("totalRespondents")),
      ).toBe(true);
    });

    it("accepts `*Percent` quota buckets when `metadata.totalRespondents` is declared", () => {
      const metadata = {
        kind: "metadata",
        name: "X",
        totalRespondents: 800,
      } as unknown as Resource;
      const Q1 = baseManyOf({ name: "Q1" } as Partial<Resource>);
      const quota = {
        kind: "quota",
        name: "percentBucket",
        buckets: [
          { name: "uncapped", when: "contains(Q1, 1)", maxPercent: 20 },
        ],
      } as unknown as Resource;
      const r = verifyProgram(program(metadata, quota, Q1));
      const finding = r.triage.find((t) => t.path.endsWith(".maxPercent"));
      expect(finding).toBeUndefined();
    });

    it("accepts forward references — quota at the top of the program referencing an input declared later", () => {
      // Models commonly declare `quota` blocks at the top of the program
      // (mirroring research convention: sample plan / quotas before
      // questions). The runtime evaluates quotas at end-of-interview, so
      // forward-referencing a question declared later is semantically
      // valid. The verifier matches that semantic by pre-seeding the
      // declared scope with every named resource.
      const quota = {
        kind: "quota",
        name: "productCell",
        buckets: [
          { name: "powder", when: "contains(Q0A, 1)", target: 320 },
          { name: "cream", when: "contains(Q0A, 2)", target: 320 },
        ],
      } as unknown as Resource;
      const Q0A = baseManyOf({ name: "Q0A" } as Partial<Resource>);
      const r = verifyProgram(program(quota, Q0A));
      const finding = r.triage.find((t) =>
        t.path.startsWith("program[0].buckets"),
      );
      expect(finding).toBeUndefined();
    });

    it("treats `length` and `contains` as builtin functions", () => {
      const r = verifyProgram(
        program(
          baseManyOf({ name: "Q1" } as Partial<Resource>),
          baseOneOf({
            name: "S2",
            when: "length(Q1) > 0 && contains(Q1, 1)",
          } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find(
        (t) => t.path.endsWith(".when") && t.path.includes("[1]"),
      );
      expect(finding).toBeUndefined();
    });

    it("accepts the bare-body `choice` filter form on a fromSelections source", () => {
      // The IR's `ChoiceSource.filter` accepts either an arrow predicate
      // (`c => c.value !== 99`) or a bare-body expression with the implicit
      // single-arg param (`choice.value !== 99`). The verifier injects
      // `choice` as a builtin in this position so the bare-body form does
      // not produce a spurious "undeclared identifier" finding.
      const r = verifyProgram(
        program(
          baseOneOf({ name: "S1" } as Partial<Resource>),
          baseManyOf({
            name: "S2",
            choices: {
              kind: "fromSelections",
              sourceName: "S1",
              filter: "choice.value !== 99",
            },
          } as unknown as Partial<Resource>),
        ),
      );
      const finding = r.triage.find((t) => t.path.endsWith(".filter"));
      expect(finding).toBeUndefined();
    });

    it("also accepts the `c` and `item` aliases as the implicit filter param", () => {
      for (const param of ["c", "item"]) {
        const r = verifyProgram(
          program(
            baseOneOf({ name: "S1" } as Partial<Resource>),
            baseManyOf({
              name: "S2",
              choices: {
                kind: "fromSelections",
                sourceName: "S1",
                filter: `${param}.value !== 99`,
              },
            } as unknown as Partial<Resource>),
          ),
        );
        const finding = r.triage.find((t) => t.path.endsWith(".filter"));
        expect(finding, `param ${param}`).toBeUndefined();
      }
    });
  });

  describe("choice-value existence in expressions", () => {
    // The classic prose-typo failure mode the check is designed to catch:
    // the prose says "Ask S6 if selected Cereal at S5" but author writes
    // `contains(S6, 5)` (wrong question). S6 has no item with value 5;
    // S5 does — and the finding should point that out so a reviewer can
    // resolve the typo.
    it("flags `contains(<binding>, <V>)` when V is not a choice of the binding", () => {
      const S5 = baseManyOf({
        name: "S5",
        choices: {
          kind: "static",
          choices: [
            { value: 5, label: "Cereal" },
            { value: 6, label: "Yogurt" },
          ],
        },
      } as Partial<Resource>);
      const S6 = baseManyOf({
        name: "S6",
        choices: {
          kind: "static",
          choices: [{ value: 1, label: "Kroger" }],
        },
      } as Partial<Resource>);
      const term = {
        kind: "terminate",
        when: "!contains(S6, 5)",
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

    it("flags `<binding> == <V>` when V is not a choice of the binding", () => {
      const S2 = baseOneOf({
        name: "S2",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Yes" },
            { value: 2, label: "No" },
          ],
        },
      } as Partial<Resource>);
      const next = baseOneOf({
        name: "S3",
        when: "S2 == 99",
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

    it("also flags the symmetric form `<V> == <binding>`", () => {
      const S2 = baseOneOf({
        name: "S2",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Yes" },
            { value: 2, label: "No" },
          ],
        },
      } as Partial<Resource>);
      const next = baseOneOf({
        name: "S3",
        when: "99 == S2",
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
      const S2 = baseOneOf({
        name: "S2",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Yes" },
            { value: 2, label: "No" },
          ],
        },
      } as Partial<Resource>);
      const next = baseOneOf({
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
      const S2 = baseOneOf({
        name: "S2",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "Yes" },
            { value: 2, label: "No" },
          ],
        },
      } as Partial<Resource>);
      const next = baseOneOf({
        name: "S3",
        when: "S2 == 1",
      } as Partial<Resource>);
      const r = verifyProgram(program(S2, next));
      const finding = r.triage.find(
        (t) =>
          t.path.startsWith("program[1]") &&
          t.reasons.some((reason) => reason.includes("choices do not include")),
      );
      expect(finding).toBeUndefined();
    });

    it("does NOT flag when the binding is not statically choice-backed (fromSelections source)", () => {
      // Q1 sources its choices from another ask (transitive); the
      // verifier doesn't statically know its choice set, so any value
      // reference is unverifiable. Skip rather than false-positive.
      const Q0 = baseManyOf({
        name: "Q0",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
      } as Partial<Resource>);
      const Q1 = baseManyOf({
        name: "Q1",
        choices: { kind: "fromSelections", sourceName: "Q0" },
      } as Partial<Resource>);
      const next = baseOneOf({
        name: "Q2",
        when: "contains(Q1, 999)",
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
      // `contains(Q1, otherCompute.value)` — the right-hand value is a
      // runtime expression. Skip rather than guess.
      const Q1 = baseManyOf({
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
        kind: "compute",
        name: "TARGET",
        type: "integer",
        expression: "1",
      } as unknown as Resource;
      const next = baseOneOf({
        name: "Q2",
        when: "contains(Q1, TARGET.value)",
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
      // Code 1 is a valid choice on both S5 and S6 — when the model
      // writes `contains(S7, 1)` and S7 has no item 1, the finding
      // should mention both S5 and S6 as candidates.
      const S5 = baseManyOf({
        name: "S5",
        choices: { kind: "static", choices: [{ value: 1, label: "A" }] },
      } as Partial<Resource>);
      const S6 = baseManyOf({
        name: "S6",
        choices: { kind: "static", choices: [{ value: 1, label: "A" }] },
      } as Partial<Resource>);
      const S7 = baseManyOf({
        name: "S7",
        choices: { kind: "static", choices: [{ value: 99, label: "X" }] },
      } as Partial<Resource>);
      const term = {
        kind: "terminate",
        when: "contains(S7, 1)",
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
      // should produce a single finding, not two — the model only needs
      // to be told once.
      const S2 = baseOneOf({
        name: "S2",
        choices: { kind: "static", choices: [{ value: 1, label: "A" }] },
      } as Partial<Resource>);
      const next = baseOneOf({
        name: "S3",
        when: "contains(S2, 99) || S2 == 99",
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
          baseOneOf(),
          baseOneOf({ name: "S2", when: "S1.presented" } as Partial<Resource>),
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
          baseOneOf(),
          baseOneOf({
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
          baseOneOf({ when: "Brands.value" } as Partial<Resource>),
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
          baseOneOf({ when: "Brands.presented" } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((r) =>
          r.includes('choiceList does not expose ".presented"'),
        ),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags `quota.value` in compute routing as low (blocking)", () => {
      const r = verifyProgram(
        program(
          {
            kind: "quota",
            name: "Q4",
            buckets: [{ name: "total", when: "true", max: 99999 }],
          } as Resource,
          {
            kind: "compute",
            name: "tagStart",
            type: "single",
            choices: {
              kind: "static",
              choices: [
                { value: 1, label: "A", when: "Q4.value == 1" },
                { value: 2, label: "B", when: "Q4.value == 2" },
              ],
            },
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

  describe("terminate", () => {
    it("accepts arbitrary researcher-defined codes", () => {
      // Termination codes are author-defined — there is no fixed canonical
      // enum. The verifier accepts any non-empty code that resolves to a
      // declared `terminationReason` resource.
      const r = verifyProgram(
        program({
          kind: "terminate",
          name: "T1",
          code: "CustomTermCode",
        } as Resource),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((r) => r.includes("terminate")),
      );
      expect(finding).toBeUndefined();
    });

    it("forward-jumps to a target declared later are silent", () => {
      // `goto` is the entire point of forward jumping. The verifier only
      // flags goto when the target is declared NOWHERE in the program; a
      // jump to a target that appears later in document order is the
      // normal, intended use and should produce no finding.
      const r = verifyProgram(
        program(
          baseOneOf(),
          { kind: "goto", name: "JumpAhead", target: "S99" } as Resource,
          baseOneOf({ name: "S99", prompt: "Way later." } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find((t) => t.path.endsWith(".target"));
      expect(finding).toBeUndefined();
    });

    it("flags a goto whose target is declared nowhere as medium", () => {
      // A broken goto target is a real broken-program reference —
      // downstream platform adapters reject it at upload time, so the
      // verifier elevates it past the advisory tier.
      const r = verifyProgram(
        program(baseOneOf(), {
          kind: "goto",
          name: "JumpAhead",
          target: "NoSuchAsk",
        } as Resource),
      );
      const finding = r.triage.find((t) => t.path.endsWith(".target"));
      expect(finding?.level).toBe("medium");
      expect(finding?.reasons[0]).toMatch(/not declared anywhere/);
      expect(finding?.reasons[0]).toMatch(/section\/page tag/);
    });

    it("flags a goto whose target is a terminate resource as medium", () => {
      const r = verifyProgram(
        program(
          baseOneOf(),
          {
            kind: "goto",
            name: "JumpToEnd",
            target: "terminate1",
            when: "S1.value == 99",
          } as Resource,
          {
            kind: "terminate",
            name: "terminate1",
            code: "screenOut",
            when: "true",
          } as Resource,
        ),
      );
      const finding = r.triage.find((t) => t.path.endsWith(".target"));
      expect(finding?.level).toBe("medium");
      expect(finding?.reasons[0]).toMatch(/terminate resource/);
      expect(finding?.reasons[0]).toMatch(/choice.*terminate/);
    });

    it("flags a goto whose target is another goto as medium", () => {
      const r = verifyProgram(
        program(
          baseOneOf(),
          { kind: "goto", name: "goto1", target: "goto2" } as Resource,
          { kind: "goto", name: "goto2", target: "S99" } as Resource,
          baseOneOf({ name: "S99", prompt: "Later." } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find(
        (t) => t.path === "program[1].target" && t.level === "medium",
      );
      expect(finding?.reasons[0]).toMatch(/goto resource/);
    });

    it("accepts canonical terminate reasons", () => {
      const r = verifyProgram(
        program({
          kind: "terminate",
          name: "T1",
          code: "screenOut",
        } as Resource),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((r) => r.includes("terminate reason")),
      );
      expect(finding).toBeUndefined();
    });
  });

  describe("array-binding scalar comparison", () => {
    // The canonical idiom for `manyOf` / `orderOf` (array-valued
    // bindings) is `contains(Q, v)` / `!contains(Q, v)`. A literal
    // `Q == v` / `Q != v` / `Q.value == v` always evaluates against the
    // entire array vs. a scalar — never matches any non-empty selection.
    // The verifier surfaces this with a concrete rewrite hint.

    it("flags `manyOf` bare-name `==` against a numeric literal and steers to `contains`", () => {
      const ask: Resource = baseManyOf({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14 == 99",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes("contains(S14, 99)")),
      );
      expect(finding?.level).toBe("medium");
      const text = finding!.reasons.join(" ");
      expect(text).toContain("multi-select");
      expect(text).toContain("manyOf");
    });

    it("flags `manyOf` `.value` `!=` against a numeric literal and steers to `!contains`", () => {
      const ask: Resource = baseManyOf({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14.value != 12",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes("!contains(S14, 12)")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("flags `manyOf` `==` against a string literal with quoted suggestion", () => {
      const ask: Resource = baseManyOf({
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
        when: 'S14 == "a"',
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes('contains(S14, "a")')),
      );
      expect(finding?.level).toBe("medium");
    });

    it("flags `orderOf` `==` and reports the binding as ranked", () => {
      const ask: Resource = {
        kind: "orderOf",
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
        when: "R1 == 1",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes("orderOf")),
      );
      expect(finding?.level).toBe("medium");
      const text = finding!.reasons.join(" ");
      expect(text).toContain("ranked");
      expect(text).toContain("contains(R1, 1)");
    });

    it("does NOT flag `oneOf` `==` (single-select scalar comparison is canonical)", () => {
      const ask: Resource = baseOneOf({ name: "Q4" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "Q4 == 1",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes("contains(")),
      );
      expect(finding).toBeUndefined();
    });

    it("does NOT flag `Q == null` (presence-guard idiom — separate check)", () => {
      const ask: Resource = baseManyOf({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14 == null",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find(
        (f) =>
          f.path === "program[1].when" &&
          f.reasons.some((reason) => reason.includes("contains(")),
      );
      expect(finding).toBeUndefined();
    });

    it("does NOT flag `length(Q) == 0` (the LHS is a function call, not the binding)", () => {
      const ask: Resource = baseManyOf({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "length(S14) == 0",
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
      const a: Resource = baseManyOf({ name: "S14" });
      const b: Resource = baseManyOf({ name: "S15" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14 != 99 && S15 != 99",
      } as Resource;
      const r = verifyProgram(program(a, b, t));
      const finding = r.triage.find((f) => f.path === "program[2].when");
      expect(finding).toBeDefined();
      const text = finding!.reasons.join(" ");
      expect(text).toContain("!contains(S14, 99)");
      expect(text).toContain("!contains(S15, 99)");
    });

    it("dedupes a single (binding, op, value) triple within one expression", () => {
      const ask: Resource = baseManyOf({ name: "S14" });
      const t: Resource = {
        kind: "terminate",
        name: "terminate1",
        when: "S14 == 99 || S14 == 99",
      } as Resource;
      const r = verifyProgram(program(ask, t));
      const finding = r.triage.find((f) => f.path === "program[1].when");
      expect(finding).toBeDefined();
      const matches = finding!.reasons.filter((reason) =>
        reason.includes("contains(S14, 99)"),
      );
      expect(matches.length).toBe(1);
    });
  });

  describe("matrix shape sanity", () => {
    it("flags pickOne matrix with <2 cols", () => {
      const matrix: Resource = {
        kind: "matrix",
        name: "S1",
        prompt: "Rate.",
        rows: { kind: "static", choices: [{ value: 1, label: "r" }] },
        cols: { kind: "static", choices: [{ value: 1, label: "c" }] },
        answer: { kind: "pickOne" },
      } as Resource;
      const r = verifyProgram(program(matrix));
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) => reason.includes("pickOne")),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags allocate matrix without rowSum or colSum", () => {
      const matrix: Resource = {
        kind: "matrix",
        name: "S1",
        prompt: "Allocate.",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "r1" },
            { value: 2, label: "r2" },
          ],
        },
        cols: {
          kind: "static",
          choices: [
            { value: 1, label: "c1" },
            { value: 2, label: "c2" },
          ],
        },
        answer: { kind: "allocate", scalar: "integer" },
      } as Resource;
      const r = verifyProgram(program(matrix));
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) => reason.includes("rowSum")),
      );
      expect(finding?.level).toBe("low");
    });
  });

  describe("forEach scope", () => {
    it("introduces `as` binding inside body", () => {
      const fe: Resource = {
        kind: "forEach",
        name: "L1",
        over: "[1, 2, 3]",
        as: "item",
        body: [
          baseOneOf({
            name: "S2",
            when: "item === 1",
          } as Partial<Resource>),
        ],
      } as Resource;
      const r = verifyProgram(program(fe));
      const finding = r.triage.find(
        (t) => t.path.includes(".body") && t.path.endsWith(".when"),
      );
      expect(finding).toBeUndefined();
    });

    it("flags references to `item` outside the loop body", () => {
      const fe: Resource = {
        kind: "forEach",
        name: "L1",
        over: "[1]",
        as: "item",
        body: [],
      } as Resource;
      const after = baseOneOf({
        name: "S2",
        when: "item === 1",
      } as Partial<Resource>);
      const r = verifyProgram(program(fe, after));
      const finding = r.triage.find(
        (t) => t.path.endsWith(".when") && !t.path.includes(".body"),
      );
      expect(finding?.level).toBe("medium");
    });

    it("allows `<loopName>.<bodyResourceName>` cross-boundary access from outside the loop", () => {
      const fe: Resource = {
        kind: "forEach",
        name: "claimsLoop",
        over: "[1, 2, 3]",
        as: "claim",
        body: [
          {
            kind: "maxdiffPick",
            name: "Q1",
            prompt: "Which?",
            items: "claim",
            leftLabel: "Most",
            rightLabel: "Least",
          },
        ],
      } as Resource;
      const after: Resource = {
        kind: "compute",
        name: "Q2",
        type: "array",
        expression: "[for it in claimsLoop.Q1 : it.most]",
      } as Resource;
      const r = verifyProgram(program(fe, after));
      const expressionFinding = r.triage.find(
        (t) => t.path === "program[1].expression",
      );
      expect(expressionFinding).toBeUndefined();
    });

    it("flags bare references to a body resource from outside the loop as undeclared", () => {
      const fe: Resource = {
        kind: "forEach",
        name: "claimsLoop",
        over: "[1]",
        as: "claim",
        body: [
          {
            kind: "maxdiffPick",
            name: "Q1",
            prompt: "Which?",
            items: "claim",
            leftLabel: "Most",
            rightLabel: "Least",
          },
        ],
      } as Resource;
      const after: Resource = {
        kind: "compute",
        name: "Q2",
        type: "array",
        expression: "Q1",
      } as Resource;
      const r = verifyProgram(program(fe, after));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].expression" &&
          t.reasons.some((reason) => reason.includes("undeclared identifier")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("rejects member access on `<loopName>.<bodyName>` and steers to a for-comprehension", () => {
      const fe: Resource = {
        kind: "forEach",
        name: "claimsLoop",
        over: "[1]",
        as: "claim",
        body: [
          {
            kind: "maxdiffPick",
            name: "Q1",
            prompt: "Which?",
            items: "claim",
            leftLabel: "Most",
            rightLabel: "Least",
          },
        ],
      } as Resource;
      const after: Resource = {
        kind: "compute",
        name: "Q2",
        type: "array",
        expression: "claimsLoop.Q1.most",
      } as Resource;
      const r = verifyProgram(program(fe, after));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].expression" &&
          t.reasons.some((reason) =>
            reason.includes("[for it in claimsLoop.Q1 : it.most]"),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("keeps sibling-within-body bare references valid", () => {
      const fe: Resource = {
        kind: "forEach",
        name: "claimsLoop",
        over: "[1]",
        as: "claim",
        body: [
          {
            kind: "maxdiffPick",
            name: "Q1",
            prompt: "Which?",
            items: "claim",
            leftLabel: "Most",
            rightLabel: "Least",
          },
          {
            kind: "compute",
            name: "Q1Echo",
            type: "value",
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
      const matrix: Resource = {
        kind: "matrix",
        name: "Q2",
        prompt: "Concerns?",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
        cols: {
          kind: "static",
          choices: [
            { value: 1, label: "Low" },
            { value: 2, label: "High" },
          ],
        },
        answer: { kind: "pickOne" },
      } as Resource;
      const fe: Resource = {
        kind: "forEach",
        name: "L1",
        over: "[for r in Q2.rows : r if r.value != 99]",
        as: "concern",
        body: [],
      } as Resource;
      const r = verifyProgram(program(matrix, fe));
      const finding = r.triage.find((t) =>
        t.path.startsWith("program[1].over"),
      );
      expect(finding).toBeUndefined();
    });

    it("flags references to undeclared identifiers inside a for-comprehension filter", () => {
      // The iter var (`r`) is in scope for the filter; references to
      // anything else must resolve through the program scope, and an
      // unknown name is flagged.
      const matrix: Resource = {
        kind: "matrix",
        name: "Q2",
        prompt: "Concerns?",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
        cols: {
          kind: "static",
          choices: [
            { value: 1, label: "Low" },
            { value: 2, label: "High" },
          ],
        },
        answer: { kind: "pickOne" },
      } as Resource;
      const fe: Resource = {
        kind: "forEach",
        name: "L1",
        over: "[for r in Q2.rows : r if r.value != Qbogus.value]",
        as: "concern",
        body: [],
      } as Resource;
      const r = verifyProgram(program(matrix, fe));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].over" &&
          t.reasons.some((reason) =>
            reason.includes('undeclared identifier "Qbogus"'),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("flags `<matrix>.rows.<prop>` as a broadcast and steers to a for-comprehension", () => {
      // `.rows` on a matrix returns an array of row Choices; bare member
      // access on the array is forbidden (one of the most common LLM
      // failure modes). Verifier should suggest the for-comprehension form.
      const matrix: Resource = {
        kind: "matrix",
        name: "Q2",
        prompt: "Concerns?",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
        cols: {
          kind: "static",
          choices: [
            { value: 1, label: "Low" },
            { value: 2, label: "High" },
          ],
        },
        answer: { kind: "pickOne" },
      } as Resource;
      const c: Resource = {
        kind: "compute",
        name: "rowLabels",
        type: "array",
        expression: "Q2.rows.label",
      } as Resource;
      const r = verifyProgram(program(matrix, c));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].expression" &&
          t.reasons.some((reason) =>
            reason.includes("[for it in Q2.rows : it.label]"),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("flags `<matrix>.r<digits>` shorthand and steers to `<matrix>.value[<digits>]`", () => {
      // Decipher / Confirmit row-ID convention (`r1`, `r2`) is a common
      // LLM hallucination — the canonical IR access is
      // `Q.value[<rowCode>]`. The verifier should emit a targeted
      // rewrite hint rather than the generic "matrix does not expose
      // .r1" message.
      const matrix: Resource = {
        kind: "matrix",
        name: "Q30",
        prompt: "Rate each",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
        cols: {
          kind: "static",
          choices: [
            { value: 1, label: "Low" },
            { value: 5, label: "High" },
          ],
        },
        answer: { kind: "rate", scalar: "number", scale: { min: 1, max: 5 } },
      } as Resource;
      const ask: Resource = baseOneOf({
        name: "Q31",
        when: "Q30.r1 == 5",
      });
      const r = verifyProgram(program(matrix, ask));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].when" &&
          t.reasons.some((reason) => reason.includes("Q30.value[1]")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("flags `<matrix>.c<digits>` shorthand and steers to `<matrix>.value[<rowCode>][<digits>]`", () => {
      const matrix: Resource = {
        kind: "matrix",
        name: "Q30",
        prompt: "Rate each",
        rows: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            { value: 2, label: "B" },
          ],
        },
        cols: {
          kind: "static",
          choices: [
            { value: 1, label: "Low" },
            { value: 5, label: "High" },
          ],
        },
        answer: { kind: "rate", scalar: "number", scale: { min: 1, max: 5 } },
      } as Resource;
      const ask: Resource = baseOneOf({
        name: "Q31",
        when: "Q30.c1 == 5",
      });
      const r = verifyProgram(program(matrix, ask));
      const finding = r.triage.find(
        (t) =>
          t.path === "program[1].when" &&
          t.reasons.some((reason) =>
            reason.includes("Q30.value[<rowCode>][1]"),
          ),
      );
      expect(finding?.level).toBe("medium");
    });

    it("accepts `over = condition ? <source> : null` ternary for whole-loop gating", () => {
      // Whole-loop gating moved from `when` into `over`. A ternary that
      // evaluates to `null` skips the loop; the verifier must accept the
      // shape without spurious findings.
      const upstream = baseOneOf({ name: "Q0" });
      const fe: Resource = {
        kind: "forEach",
        name: "L1",
        over: "Q0.value == 1 ? [1, 2, 3] : null",
        as: "item",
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
        randomize: "flip",
        body: [
          {
            kind: "manyOf",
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
        kind: "compute",
        name: "echo",
        type: "array",
        items: "integer",
        expression: "Q18",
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
            kind: "goto",
            name: "Skip",
            target: "Q18",
          },
        ],
      } as Resource;
      const r = verifyProgram(program(g));
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) =>
          reason.includes('does not allow body kind "goto"'),
        ),
      );
      expect(finding?.level).toBe("low");
    });
  });

  describe("html balance", () => {
    it("flags unbalanced <strong> in prompt", () => {
      const ask = baseOneOf({ prompt: "A <strong>bold thing." });
      const r = verifyProgram(program(ask));
      const finding = r.triage.find((t) =>
        t.reasons.some((r) => r.includes("strong")),
      );
      expect(finding?.level).toBe("medium");
    });
  });

  describe("native HCL templating in Content", () => {
    it("does not flag a `${ident}` slot that resolves in scope", () => {
      const r = verifyProgram(
        program(
          baseOneOf({ name: "S1" } as Partial<Resource>),
          baseOneOf({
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
          baseOneOf({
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
          baseManyOf({ name: "Q1" } as Partial<Resource>),
          baseOneOf({
            name: "S2",
            prompt: "You selected ${length(Q1)} items.",
          } as Partial<Resource>),
        ),
      );
      const finding = r.triage.find(
        (t) => t.path.endsWith(".prompt") && t.path.includes("[1]"),
      );
      expect(finding).toBeUndefined();
    });
  });

  describe("sample resource", () => {
    const baseSample = (overrides: Record<string, unknown> = {}): Resource =>
      ({
        kind: "sample",
        name: "productCells",
        pickN: 2,
        rounds: 1,
        items: [
          { value: 1, label: "Powder" },
          { value: 2, label: "Cream" },
          { value: 3, label: "Spray" },
        ],
        strategy: { algorithm: "random" },
        ...overrides,
      }) as Resource;

    it("accepts a leastFill sample whose balanceOn references upstream bindings", () => {
      const r = verifyProgram(
        program(
          baseOneOf({ name: "hS2b" } as Partial<Resource>),
          baseSample({
            strategy: {
              algorithm: "leastFill",
              balanceOn: ["hS2b"],
            },
          }),
        ),
      );
      const finding = r.triage.find((t) =>
        t.path.includes(".strategy.balanceOn"),
      );
      expect(finding).toBeUndefined();
    });

    it("flags balanceOn that references an undeclared identifier", () => {
      const r = verifyProgram(
        program(
          baseSample({
            strategy: {
              algorithm: "leastFill",
              balanceOn: ["undeclaredCovariate"],
            },
          }),
        ),
      );
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) => reason.includes("undeclaredCovariate")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("flags `when` expression that references an undeclared identifier", () => {
      const r = verifyProgram(program(baseSample({ when: "NotARealQ == 1" })));
      const finding = r.triage.find(
        (t) =>
          t.path.endsWith(".when") &&
          t.reasons.some((reason) => reason.includes("NotARealQ")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("declares <name>.assigned as in-scope for downstream computes", () => {
      const r = verifyProgram(
        program(baseSample(), {
          kind: "compute",
          name: "Q0A",
          type: "array",
          expression: "flatten(productCells.assigned)",
        } as Resource),
      );
      // The compute's expression should not flag productCells (declared as
      // a sample) nor `.assigned` (registered as an applicable member).
      const finding = r.triage.find(
        (t) =>
          t.path.includes("[1]") &&
          t.reasons.some((reason) => reason.includes("productCells")),
      );
      expect(finding).toBeUndefined();
    });
  });

  describe("cross resource", () => {
    const baseCross = (overrides: Record<string, unknown> = {}): Resource =>
      ({
        kind: "cross",
        name: "vacationDesign",
        conceptsPerTask: 3,
        tasksPerVersion: 12,
        versions: 100,
        attributes: [
          {
            name: "location",
            levels: [
              { value: "aruba", label: "Aruba" },
              { value: "bermuda", label: "Bermuda" },
            ],
          },
          {
            name: "price",
            levels: [
              { value: "p1500", label: "$1,500" },
              { value: "p2000", label: "$2,000" },
            ],
          },
        ],
        strategy: { algorithm: "balancedOverlap" },
        ...overrides,
      }) as Resource;

    it("declares <name>.assigned as in-scope for downstream conjointPick", () => {
      const loop: Resource = {
        kind: "forEach",
        name: "tasksLoop",
        over: "vacationDesign.assigned",
        as: "task",
        body: [
          {
            kind: "conjointPick",
            name: "Q5",
            prompt: "Which package?",
            profiles: "task",
          },
        ],
      } as Resource;
      const r = verifyProgram(program(baseCross(), loop));
      const finding = r.triage.find(
        (t) =>
          t.path.endsWith(".over") &&
          t.reasons.some((reason) => reason.includes("vacationDesign")),
      );
      expect(finding).toBeUndefined();
    });

    it("accepts versionAssignment leastFill and quota without new triage", () => {
      const loop: Resource = {
        kind: "forEach",
        name: "tasksLoop",
        over: "vacationDesign.assigned",
        as: "task",
        body: [
          {
            kind: "conjointPick",
            name: "Q5",
            prompt: "Which package?",
            profiles: "task",
          },
        ],
      } as Resource;

      for (const versionAssignment of ["leastFill", "quota"] as const) {
        const r = verifyProgram(
          program(baseCross({ versionAssignment }), loop),
        );
        const assignmentFindings = r.triage.filter((t) =>
          t.path.includes("versionAssignment"),
        );
        expect(assignmentFindings).toEqual([]);
        expect(
          r.triage.find(
            (t) =>
              t.path.endsWith(".over") &&
              t.reasons.some((reason) => reason.includes("vacationDesign")),
          ),
        ).toBeUndefined();
      }
    });

    it("accepts designFile pointing at a resolved file asset", () => {
      const file: Resource = {
        kind: "file",
        name: "pricingCbcDesign",
        source: { kind: "questra", fileId: "pricing-cbc.csv" },
        mimeType: "text/csv",
      } as Resource;
      const r = verifyProgram(
        program(
          file,
          baseCross({
            designFile: "pricingCbcDesign",
            strategy: undefined,
          }),
        ),
      );
      const designFindings = r.triage.filter((t) =>
        t.path.includes("designFile"),
      );
      expect(designFindings).toEqual([]);
      const unused = r.triage.find((t) =>
        t.reasons.some(
          (reason) =>
            reason.includes("pricingCbcDesign") &&
            reason.includes("declared but"),
        ),
      );
      expect(unused).toBeUndefined();
    });

    it("accepts table.from pointing at a file asset", () => {
      const file: Resource = {
        kind: "file",
        name: "brands",
        source: { kind: "questra", fileId: "brands.csv" },
        mimeType: "text/csv",
      } as Resource;
      const table: Resource = {
        kind: "table",
        name: "brandSegments",
        from: "brands",
      } as Resource;
      const r = verifyProgram(program(file, table));
      const fromFindings = r.triage.filter((t) => t.path.endsWith(".from"));
      expect(fromFindings).toEqual([]);
    });

    it("flags table.from that is not a file asset", () => {
      const ask = baseOneOf({ name: "QP3" });
      const table: Resource = {
        kind: "table",
        name: "brandSegments",
        from: "QP3",
      } as Resource;
      const r = verifyProgram(program(ask, table));
      const finding = r.triage.find(
        (t) =>
          t.path.endsWith(".from") &&
          t.reasons.some((reason) => reason.includes("file asset")),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags designFile that is not a declared resource", () => {
      const r = verifyProgram(
        program(
          baseCross({
            designFile: "missingDesign",
            strategy: undefined,
          }),
        ),
      );
      const finding = r.triage.find(
        (t) =>
          t.path.endsWith(".designFile") &&
          t.reasons.some((reason) => reason.includes("missingDesign")),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags designFile that references a non-file asset", () => {
      const image: Resource = {
        kind: "image",
        name: "logo",
        source: { kind: "questra", fileId: "logo.png" },
        mimeType: "image/png",
      } as Resource;
      const r = verifyProgram(
        program(
          image,
          baseCross({
            designFile: "logo",
            strategy: undefined,
          }),
        ),
      );
      const finding = r.triage.find(
        (t) =>
          t.path.endsWith(".designFile") &&
          t.reasons.some((reason) => reason.includes("file asset")),
      );
      expect(finding?.level).toBe("low");
    });

    it("flags designFile with a pending file source", () => {
      const file: Resource = {
        kind: "file",
        name: "pricingCbcDesign",
        source: { kind: "pending", reason: "awaiting upload" },
        mimeType: "text/csv",
      } as Resource;
      const r = verifyProgram(
        program(
          file,
          baseCross({
            designFile: "pricingCbcDesign",
            strategy: undefined,
          }),
        ),
      );
      const finding = r.triage.find(
        (t) =>
          t.path.endsWith(".designFile") &&
          t.reasons.some((reason) => reason.includes("pending")),
      );
      expect(finding?.level).toBe("low");
    });
  });

  describe("maxdiffPick resource", () => {
    it("flags items that reference an undeclared identifier", () => {
      const ask: Resource = {
        kind: "maxdiffPick",
        name: "Q1",
        prompt: "Which most/least?",
        items: "undeclaredSet",
        leftLabel: "Most",
        rightLabel: "Least",
      } as Resource;
      const r = verifyProgram(program(ask));
      const finding = r.triage.find(
        (t) =>
          t.path.endsWith(".items") &&
          t.reasons.some((reason) => reason.includes("undeclaredSet")),
      );
      expect(finding?.level).toBe("medium");
    });

    it("accepts items bound to the per-iteration `as` of an enclosing forEach over <sample>.assigned", () => {
      const sample: Resource = {
        kind: "sample",
        name: "claimSets",
        pickN: 4,
        rounds: 12,
        items: [
          { value: 1, label: "Claim 1" },
          { value: 2, label: "Claim 2" },
          { value: 3, label: "Claim 3" },
          { value: 4, label: "Claim 4" },
        ],
        strategy: { algorithm: "balanced" },
      } as Resource;
      const loop: Resource = {
        kind: "forEach",
        name: "claimsLoop",
        over: "claimSets.assigned",
        as: "claim",
        body: [
          {
            kind: "maxdiffPick",
            name: "Q1",
            prompt: "Which most/least?",
            items: "claim",
            leftLabel: "Most",
            rightLabel: "Least",
          },
        ],
      } as Resource;
      const r = verifyProgram(program(sample, loop));
      const finding = r.triage.find((t) => t.path.endsWith(".items"));
      expect(finding).toBeUndefined();
    });
  });

  describe("conjointPick resource", () => {
    it("flags profiles that reference an undeclared identifier", () => {
      const ask: Resource = {
        kind: "conjointPick",
        name: "Q5",
        prompt: "Which?",
        profiles: "undeclaredTask",
      } as Resource;
      const r = verifyProgram(program(ask));
      const finding = r.triage.find(
        (t) =>
          t.path.endsWith(".profiles") &&
          t.reasons.some((reason) => reason.includes("undeclaredTask")),
      );
      expect(finding?.level).toBe("medium");
    });
  });

  describe("self-referential choice gates", () => {
    it("flags a manyOf choice whose showIf references the parent ask", () => {
      const m = baseManyOf({
        name: "Q_BEVS",
        choices: {
          kind: "static",
          choices: [
            { value: "dripCoffee", label: "Drip coffee" },
            { value: "espresso", label: "Espresso" },
            {
              value: "decafCoffee",
              label: "Decaf coffee",
              showIf: 'contains(Q_BEVS, "dripCoffee")',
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
      expect(finding?.path).toContain(".choices[2].showIf");
    });

    it("flags a oneOf choice whose when is invalid on a presented input", () => {
      const o = baseOneOf({
        name: "Q_TAG",
        choices: {
          kind: "static",
          choices: [
            { value: 1, label: "A" },
            {
              value: 2,
              label: "B",
              when: "Q_TAG.value == 1",
            },
          ],
        },
      });
      const r = verifyProgram(program(o));
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) =>
          reason.includes("declares `when` on a presented input"),
        ),
      );
      expect(finding?.level).toBe("medium");
      expect(finding?.path).toContain(".choices[1].when");
    });

    it("does not flag a choice whose showIf references an UPSTREAM ask", () => {
      const upstream = baseOneOf({
        name: "Q_AGE",
        choices: {
          kind: "static",
          choices: [
            { value: "under40", label: "Under 40" },
            { value: "over40", label: "40 or older" },
          ],
        },
      });
      const m = baseManyOf({
        name: "Q_BEVS",
        choices: {
          kind: "static",
          choices: [
            { value: "dripCoffee", label: "Drip coffee" },
            {
              value: "decafCoffee",
              label: "Decaf coffee",
              showIf: 'Q_AGE.value == "over40"',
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
    it("allows a dense 1–5 oneOf with blank interior labels", () => {
      const r = verifyProgram(
        program(
          baseOneOf({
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

    it("allows endpoint-only labels on a rate matrix column scale", () => {
      const r = verifyProgram(
        program({
          kind: "matrix",
          name: "GRID1",
          prompt: "Rate each item.",
          rows: {
            kind: "static",
            choices: [{ value: "r1", label: "Item A" }],
          },
          cols: {
            kind: "static",
            choices: [
              { value: 1, label: "Low" },
              { value: 2, label: "" },
              { value: 3, label: "" },
              { value: 4, label: "" },
              { value: 5, label: "High" },
            ],
          },
          answer: { kind: "rate", scalar: "integer" },
        } as Resource),
      );
      const emptyColFindings = r.triage.filter((t) =>
        t.reasons.some((reason) =>
          reason.includes("rate matrix col has empty label"),
        ),
      );
      expect(emptyColFindings).toHaveLength(0);
    });

    it("flags blank endpoint labels on a numeric scale", () => {
      const r = verifyProgram(
        program(
          baseOneOf({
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
          baseOneOf({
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
          baseOneOf({ name: "Q1" }),
          { kind: "terminate", name: "finish", code: "screenOut" } as Resource,
          baseOneOf({ name: "Q2", prompt: "Never reached." }),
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
          baseOneOf({ name: "Q1" }),
          {
            kind: "terminate",
            name: "screen",
            code: "screenOut",
            when: "Q1.value == 2",
          } as Resource,
          baseOneOf({ name: "Q2", prompt: "Still reachable." }),
        ),
      );
      expect(anyUnreachable(r)).toBeUndefined();
    });

    it("does not flag when the terminate is the last step", () => {
      const r = verifyProgram(
        program(baseOneOf({ name: "Q1" }), {
          kind: "terminate",
          name: "complete",
          code: "screenOut",
        } as Resource),
      );
      expect(anyUnreachable(r)).toBeUndefined();
    });

    it("flags a step skipped inside an unconditional goto span", () => {
      const r = verifyProgram(
        program(
          baseOneOf({ name: "Q1" }),
          { kind: "goto", name: "jump", target: "Q3" } as Resource,
          baseOneOf({ name: "Q2", prompt: "Skipped over." }),
          baseOneOf({ name: "Q3", prompt: "Landing spot." }),
        ),
      );
      // Q2 is between the unconditional goto and its target → unreachable.
      const skipped = findUnreachable(r, "program[2]");
      expect(skipped?.level).toBe("low");
      expect(skipped?.reasons[0]).toContain("unconditional goto");
      expect(skipped?.relatedPaths).toEqual(["program[1]"]);
      // Q3 is the jump target → reachable, not flagged.
      expect(findUnreachable(r, "program[3]")).toBeUndefined();
    });

    it("does not flag a span behind a CONDITIONAL goto", () => {
      const r = verifyProgram(
        program(
          baseOneOf({ name: "Q1" }),
          {
            kind: "goto",
            name: "jump",
            target: "Q3",
            when: "Q1.value == 1",
          } as Resource,
          baseOneOf({ name: "Q2", prompt: "Reachable for some." }),
          baseOneOf({ name: "Q3", prompt: "Landing spot." }),
        ),
      );
      expect(anyUnreachable(r)).toBeUndefined();
    });

    it("does not flag a post-terminate step that a goto can jump to", () => {
      const r = verifyProgram(
        program(
          baseOneOf({ name: "Q1" }),
          {
            kind: "goto",
            name: "rescue",
            target: "Q2",
            when: "Q1.value == 2",
          } as Resource,
          { kind: "terminate", name: "finish", code: "screenOut" } as Resource,
          baseOneOf({ name: "Q2", prompt: "Reachable via the goto." }),
        ),
      );
      // Q2 follows an unconditional terminate but is a goto target → revived.
      expect(anyUnreachable(r)).toBeUndefined();
    });

    it("flags a question whose own `when` is constant false", () => {
      const r = verifyProgram(
        program(baseOneOf({ name: "Q1", when: "false" })),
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
          as: "row",
          body: [
            baseOneOf({ name: "L1" }),
            {
              kind: "terminate",
              name: "bodyFinish",
              code: "screenOut",
            } as Resource,
            baseOneOf({ name: "L2", prompt: "Dead in the loop." }),
          ],
        } as Resource),
      );
      const finding = findUnreachable(r, "program[0].body[2]");
      expect(finding?.level).toBe("low");
      expect(finding?.relatedPaths).toEqual(["program[0].body[1]"]);
    });
  });

  describe("textHighlight", () => {
    it("flags minHighlights greater than maxHighlights", () => {
      const r = verifyProgram(
        program({
          kind: "textHighlight",
          name: "Q4",
          prompt: "?",
          tokens: {
            kind: "text",
            text: "Hello world",
          },
          markers: [
            { value: 1, label: "Positive", color: "#39B54A" },
            { value: 2, label: "Negative", color: "#ED1C24" },
          ],
          minHighlights: 5,
          maxHighlights: 2,
        } as Resource),
      );
      const finding = r.triage.find((t) => t.path.includes("minHighlights"));
      expect(finding?.level).toBe("medium");
      expect(
        finding?.reasons.some((reason) =>
          /minHighlights.*maxHighlights/.test(reason),
        ),
      ).toBe(true);
    });

    it("flags blank tokens.text", () => {
      const r = verifyProgram(
        program({
          kind: "textHighlight",
          name: "Q4",
          prompt: "?",
          tokens: { kind: "text", text: "   " },
          markers: [{ value: 1, label: "Like", color: "green" }],
        } as Resource),
      );
      const finding = r.triage.find((t) => t.path.includes("tokens.text"));
      expect(finding?.level).toBe("low");
      expect(finding?.reasons.some((reason) => /blank/.test(reason))).toBe(
        true,
      );
    });
  });
});

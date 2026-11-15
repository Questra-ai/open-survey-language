import { describe, expect, it } from "vitest";

import type { ManyOfResource } from "../resources/many-of.ts";
import type { OneOfResource } from "../resources/one-of.ts";
import type { Identifier } from "../shared/identifier.ts";

import { synthesizeChoiceTerminates } from "./choice-terminates.ts";

function oneOf(name: string, choices: OneOfResource["choices"]): OneOfResource {
  return {
    kind: "oneOf",
    name: name as Identifier,
    prompt: "p",
    choices,
  };
}

function manyOf(
  name: string,
  choices: ManyOfResource["choices"],
): ManyOfResource {
  return {
    kind: "manyOf",
    name: name as Identifier,
    prompt: "p",
    choices,
  };
}

describe("synthesizeChoiceTerminates", () => {
  it("returns [] when no choice carries terminate", () => {
    const r = oneOf("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        { value: 2, label: "B" },
      ],
    });
    expect(synthesizeChoiceTerminates(r)).toEqual([]);
  });

  it("returns [] for non-static choice sources", () => {
    const r = oneOf("S1", {
      kind: "fromSelections",
      sourceName: "P" as Identifier,
    });
    expect(synthesizeChoiceTerminates(r)).toEqual([]);
  });

  it("oneOf, single flagged choice → equality predicate", () => {
    const r = oneOf("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        { value: 2, label: "B", terminate: { code: "TermS1" as Identifier } },
      ],
    });
    const synth = synthesizeChoiceTerminates(r);
    expect(synth).toHaveLength(1);
    expect(synth[0]!.name).toBe("S1_term");
    expect(synth[0]!.code).toBe("TermS1");
    expect(synth[0]!.when).toBe("S1.value == 2");
  });

  it("oneOf, multiple choices same code → unioned with ||", () => {
    const r = oneOf("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        { value: 4, label: "D", terminate: { code: "TermS1" as Identifier } },
        { value: 5, label: "E", terminate: { code: "TermS1" as Identifier } },
      ],
    });
    const [t] = synthesizeChoiceTerminates(r);
    expect(t!.when).toBe("S1.value == 4 || S1.value == 5");
  });

  it("oneOf, mixed codes → one synthetic per bucket, named by code", () => {
    const r = oneOf("S1", {
      kind: "static",
      choices: [
        { value: 4, label: "D", terminate: { code: "TermA" as Identifier } },
        { value: 5, label: "E", terminate: { code: "TermB" as Identifier } },
      ],
    });
    const synth = synthesizeChoiceTerminates(r);
    expect(synth.map((s) => s.name).sort()).toEqual([
      "S1_term_TermA",
      "S1_term_TermB",
    ]);
  });

  it("manyOf, multiple choices same code → unioned contains", () => {
    const r = manyOf("M1", {
      kind: "static",
      choices: [
        { value: "red", label: "Red" },
        {
          value: "none",
          label: "None",
          terminate: { code: "TermM" as Identifier },
        },
        {
          value: "never",
          label: "Never",
          terminate: { code: "TermM" as Identifier },
        },
      ],
    });
    const [t] = synthesizeChoiceTerminates(r);
    expect(t!.when).toBe('contains(M1, "none") || contains(M1, "never")');
  });

  it("defaults missing code to screenOut", () => {
    const r = oneOf("S1", {
      kind: "static",
      choices: [{ value: 1, label: "A", terminate: {} }],
    });
    const [t] = synthesizeChoiceTerminates(r);
    expect(t!.code).toBe("screenOut");
  });

  it("preserves first non-empty message in a bucket", () => {
    const r = oneOf("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A", terminate: { code: "X" as Identifier } },
        {
          value: 2,
          label: "B",
          terminate: { code: "X" as Identifier, message: "Sorry" },
        },
      ],
    });
    const [t] = synthesizeChoiceTerminates(r);
    expect(t!.message).toBe("Sorry");
  });

  it("boolean and number value literals are unquoted; strings quoted", () => {
    const r = oneOf("Mix", {
      kind: "static",
      choices: [
        { value: true, label: "Y", terminate: { code: "X" as Identifier } },
      ],
    });
    expect(synthesizeChoiceTerminates(r)[0]!.when).toBe("Mix.value == true");
  });

  it("escapes embedded quotes in string values", () => {
    const r = manyOf("Q", {
      kind: "static",
      choices: [
        {
          value: 'has"quote',
          label: "X",
          terminate: { code: "X" as Identifier },
        },
      ],
    });
    expect(synthesizeChoiceTerminates(r)[0]!.when).toBe(
      'contains(Q, "has\\"quote")',
    );
  });
});

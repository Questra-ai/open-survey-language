import { describe, expect, it } from "vitest";

import type { CheckboxResource } from "../resources/checkbox.ts";
import type { RadioResource } from "../resources/radio.ts";
import type { Identifier } from "../shared/identifier.ts";

import { synthesizeChoiceTerminates } from "./choice-terminates.ts";

function radio(name: string, choices: RadioResource["choices"]): RadioResource {
  return {
    kind: "radio",
    name: name as Identifier,
    prompt: "p",
    choices,
  };
}

function checkbox(
  name: string,
  choices: CheckboxResource["choices"],
): CheckboxResource {
  return {
    kind: "checkbox",
    name: name as Identifier,
    prompt: "p",
    choices,
  };
}

describe("synthesizeChoiceTerminates", () => {
  it("returns [] when no choice carries terminate", () => {
    const r = radio("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        { value: 2, label: "B" },
      ],
    });
    expect(synthesizeChoiceTerminates(r)).toEqual([]);
  });

  it("returns [] for non-static choice sources", () => {
    const r = radio("S1", {
      kind: "fromSelections",
      sourceName: "P" as Identifier,
    });
    expect(synthesizeChoiceTerminates(r)).toEqual([]);
  });

  it("radio, single flagged choice → equality predicate", () => {
    const r = radio("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        { value: 2, label: "B", terminate: { code: "TermS1" as Identifier } },
      ],
    });
    const synth = synthesizeChoiceTerminates(r);
    expect(synth).toHaveLength(1);
    expect(synth[0]!.name).toBe("S1_term");
    expect(synth[0]!.outcome).toBe("TermS1");
    expect(synth[0]!.when).toBe("S1.value == 2");
  });

  it("radio, multiple choices same code → unioned with ||", () => {
    const r = radio("S1", {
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

  it("radio, mixed codes → one synthetic per bucket, named by code", () => {
    const r = radio("S1", {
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

  it("checkbox, multiple choices same code → unioned contains", () => {
    const r = checkbox("M1", {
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
    const r = radio("S1", {
      kind: "static",
      choices: [{ value: 1, label: "A", terminate: {} }],
    });
    const [t] = synthesizeChoiceTerminates(r);
    expect(t!.outcome).toBe("screenOut");
  });

  it("preserves first non-empty message in a bucket", () => {
    const r = radio("S1", {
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
    const r = radio("Mix", {
      kind: "static",
      choices: [
        { value: true, label: "Y", terminate: { code: "X" as Identifier } },
      ],
    });
    expect(synthesizeChoiceTerminates(r)[0]!.when).toBe("Mix.value == true");
  });

  it("escapes embedded quotes in string values", () => {
    const r = checkbox("Q", {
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

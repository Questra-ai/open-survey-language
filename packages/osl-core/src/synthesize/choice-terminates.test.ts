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

  it("returns [] for choices produced by an expression", () => {
    const r = radio("S1", {
      kind: "expression",
      expression: "P.selected",
    });
    expect(synthesizeChoiceTerminates(r)).toEqual([]);
  });

  it("radio, single flagged choice → equality predicate", () => {
    const r = radio("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        {
          value: 2,
          label: "B",
          terminate: { outcome: "TermS1" as Identifier },
        },
      ],
    });
    const synth = synthesizeChoiceTerminates(r);
    expect(synth).toHaveLength(1);
    expect(synth[0]!.name).toBe("S1_term");
    expect(synth[0]!.outcome).toBe("TermS1");
    expect(synth[0]!.when).toBe("S1.value == 2");
  });

  it("radio, multiple choices same outcome → unioned with ||", () => {
    const r = radio("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        {
          value: 4,
          label: "D",
          terminate: { outcome: "TermS1" as Identifier },
        },
        {
          value: 5,
          label: "E",
          terminate: { outcome: "TermS1" as Identifier },
        },
      ],
    });
    const [t] = synthesizeChoiceTerminates(r);
    expect(t!.when).toBe("S1.value == 4 || S1.value == 5");
  });

  it("radio, mixed outcomes → one synthetic per bucket, named by outcome", () => {
    const r = radio("S1", {
      kind: "static",
      choices: [
        { value: 4, label: "D", terminate: { outcome: "TermA" as Identifier } },
        { value: 5, label: "E", terminate: { outcome: "TermB" as Identifier } },
      ],
    });
    const synth = synthesizeChoiceTerminates(r);
    expect(synth.map((s) => s.name).sort()).toEqual([
      "S1_term_TermA",
      "S1_term_TermB",
    ]);
  });

  it("checkbox, multiple choices same outcome → containsAny", () => {
    const r = checkbox("M1", {
      kind: "static",
      choices: [
        { value: "red", label: "Red" },
        {
          value: "none",
          label: "None",
          terminate: { outcome: "TermM" as Identifier },
        },
        {
          value: "never",
          label: "Never",
          terminate: { outcome: "TermM" as Identifier },
        },
      ],
    });
    const [t] = synthesizeChoiceTerminates(r);
    expect(t!.when).toBe('containsAny(M1.value, ["none", "never"])');
  });

  it("collects terminating choices inside groups", () => {
    const r = radio("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A" },
        {
          key: "exits",
          label: "Exits",
          choices: [
            { value: 8, label: "B", terminate: { outcome: "X" as Identifier } },
          ],
        },
      ],
    });
    const [t] = synthesizeChoiceTerminates(r);
    expect(t!.outcome).toBe("X");
    expect(t!.when).toBe("S1.value == 8");
  });

  it("boolean and number value literals are unquoted; strings quoted", () => {
    const r = radio("Mix", {
      kind: "static",
      choices: [
        { value: true, label: "Y", terminate: { outcome: "X" as Identifier } },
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
          terminate: { outcome: "X" as Identifier },
        },
      ],
    });
    expect(synthesizeChoiceTerminates(r)[0]!.when).toBe(
      'contains(Q.value, "has\\"quote")',
    );
  });

  it("ends with the built-in screenOut when no outcome is named, and carries each message", () => {
    const r = radio("S1", {
      kind: "static",
      choices: [
        { value: 1, label: "A", terminate: {} },
        { value: 2, label: "B", terminate: { message: "Sorry." } },
        { value: 3, label: "C", terminate: { message: "Sorry." } },
        {
          value: 4,
          label: "D",
          terminate: { outcome: "TermA" as Identifier, message: "Bye." },
        },
      ],
    });
    expect(synthesizeChoiceTerminates(r)).toEqual([
      {
        kind: "terminate",
        name: "S1_term_screenOut_1",
        outcome: "screenOut",
        when: "S1.value == 1",
      },
      {
        kind: "terminate",
        name: "S1_term_screenOut_2",
        outcome: "screenOut",
        message: "Sorry.",
        when: "S1.value == 2 || S1.value == 3",
      },
      {
        kind: "terminate",
        name: "S1_term_TermA",
        outcome: "TermA",
        message: "Bye.",
        when: "S1.value == 4",
      },
    ]);
  });
});

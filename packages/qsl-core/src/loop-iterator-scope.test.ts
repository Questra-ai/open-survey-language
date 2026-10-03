import { expect, it } from "vitest";
import type { Program } from "./types.ts";
import { verifyProgram } from "./verifier.ts";

it("distinguishes lexical iterators from loop resources and restores scope after nested bodies", () => {
  const p: Program = [
    {
      kind: "forEach",
      name: "Outer",
      as: "item",
      over: '[{value:1,label:"One"}]',
      body: [
        {
          kind: "forEach",
          name: "Inner",
          as: "item",
          over: 'item.value == 1 ? [{value:2,label:"Two"}] : null',
          body: [
            {
              kind: "scalar",
              name: "Answer",
              scalar: "number",
              prompt: "Answer",
              validation: [
                {
                  kind: "expression",
                  expression: "Answer.value == item.value",
                },
              ],
            },
          ],
        },
        {
          kind: "scalar",
          name: "Sibling",
          scalar: "number",
          prompt: "Sibling",
          validation: [
            { kind: "expression", expression: "Sibling.value == item.value" },
          ],
        },
      ],
    },
    {
      kind: "compute",
      name: "Leaked",
      type: "number",
      expression: "item.value",
    },
    {
      kind: "compute",
      name: "BadLoop",
      type: "number",
      expression: "Outer.value",
    },
  ];
  const result = verifyProgram(p);
  expect(result.triage.filter((t) => t.path.startsWith("program[0]"))).toEqual(
    [],
  );
  expect(
    result.triage
      .find((t) => t.path.startsWith("program[1]"))
      ?.reasons.join(" "),
  ).toContain('undeclared identifier "item"');
  expect(
    result.triage
      .find((t) => t.path.startsWith("program[2]"))
      ?.reasons.join(" "),
  ).toContain("forEach does not expose");
});

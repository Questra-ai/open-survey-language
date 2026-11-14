import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compileHcl } from "../index.ts";
import {
  RESOURCE_KINDS,
  ProgramSchema,
  getResourceKind,
  type Resource,
} from "../resources/index.ts";
import { visitDynamicFields } from "../shared/dynamic-fields.ts";
import { verifyProgram } from "./index.ts";

const boundaries = new Set(RESOURCE_KINDS.map((kind) => kind.schema));

describe("automatic dynamic field validation", () => {
  it.each([
    "all-resources",
    "connected",
    "research",
    "matrix",
    "cross",
    "recording",
    "weekend",
    "oneof-contract",
  ])("checks every instantiated dynamic leaf in %s", async (example) => {
    const compiled = await compileHcl(
      readFileSync(`examples/${example}.osl`, "utf8"),
    );
    expect(compiled.error).toBeUndefined();
    const program = ProgramSchema.parse(compiled.program);
    let checked = 0;
    const visitResources = (resources: Resource[], prefix: string) => {
      resources.forEach((resource, i) => {
        const resourcePath = `${prefix}[${i}]`;
        visitDynamicFields(
          getResourceKind(resource.kind)!.schema,
          resource,
          (site, value) => {
            if (
              site.contract.kind === "specialized" ||
              // Plain display text is translatable but has no dynamic checks.
              site.contract.kind === "text" ||
              typeof value !== "string"
            )
              return;
            const path = `${resourcePath}.${site.path}`;
            const mutated = structuredClone(program);
            const keys = path
              .replace(/^program/, "")
              .replace(/\[(\d+)\]/g, ".$1")
              .split(".")
              .filter(Boolean);
            let container: any = mutated;
            for (const key of keys.slice(0, -1)) container = container[key];
            container[keys.at(-1)!] =
              site.contract.kind === "content"
                ? "${MissingDynamic.value}"
                : "MissingDynamic.value";
            const result = verifyProgram(mutated);
            expect(
              result.triage.some(
                (finding) =>
                  finding.path === path &&
                  finding.reasons.some((reason) =>
                    reason.includes("MissingDynamic"),
                  ),
              ),
              path,
            ).toBe(true);
            if (
              site.contract.kind === "expression" &&
              site.contract.expected !== "any" &&
              site.contract.expected !== "resourceValue"
            ) {
              container[keys.at(-1)!] =
                site.contract.expected === "boolean" ||
                site.contract.expected === "number"
                  ? '"wrong type"'
                  : "false";
              expect(
                verifyProgram(mutated).triage.some(
                  (finding) =>
                    finding.path === path &&
                    finding.reasons.some((reason) =>
                      reason.includes("expression produces"),
                    ),
                ),
                `typed ${path}`,
              ).toBe(true);
            }
            checked += 1;
          },
          boundaries,
        );
        if (resource.kind === "forEach" || resource.kind === "group")
          visitResources(resource.body, `${resourcePath}.body`);
      });
    };
    visitResources(program, "program");
    expect(checked).toBeGreaterThan(0);
  });
  it("checks optional choice text, allocation targets, constraints and filter scope", () => {
    const program = ProgramSchema.parse([
      {
        kind: "oneOf",
        name: "Q",
        prompt: "Pick",
        choices: {
          kind: "static",
          choices: [
            {
              value: 1,
              label: "${MissingLabel}",
              otherSpecify: { prompt: "${MissingOther}" },
              groupLabel: "${MissingGroup}",
            },
          ],
        },
      },
      {
        kind: "oneOf",
        name: "Next",
        prompt: "Next",
        choices: {
          kind: "fromSelections",
          sourceName: "Q",
          filter: "choice.value == 1",
        },
        input: { orderFrom: "[1]" },
        validation: [{ kind: "expression", expression: "MissingBound > 0" }],
        noAnswer: { code: "none", label: "${MissingNoAnswer}" },
      },
    ]);
    const result = verifyProgram(program);
    for (const name of [
      "MissingLabel",
      "MissingOther",
      "MissingGroup",
      "MissingBound",
      "MissingNoAnswer",
    ])
      expect(
        result.triage.some((finding) =>
          finding.reasons.some((reason) => reason.includes(name)),
        ),
        name,
      ).toBe(true);
    expect(
      result.triage.some((finding) =>
        finding.reasons.some((reason) =>
          reason.includes('undeclared identifier "choice"'),
        ),
      ),
    ).toBe(false);
  });
});

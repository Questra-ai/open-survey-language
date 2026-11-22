import { describe, expect, it } from "vitest";
import { z } from "zod";
import { expressionField } from "./expression.ts";
import { resolveDynamicField, visitDynamicFields } from "./dynamic-fields.ts";
import { schemaValueType } from "./schema-value-type.ts";
import { literalResultIssues } from "./expression-result.ts";
import {
  inferExpressionType,
  valueTypeAssignable,
  type ValueType,
} from "../expressions/value-types.ts";
import { ProgramSchema } from "../resources/index.ts";
import { verifyProgram } from "../verifier/index.ts";
const PointSchema = z.object({
  sku: z.string().min(1),
  position: z.object({ x: z.number().nonnegative(), y: z.number() }),
  tags: z.array(z.string()).optional(),
});
const PointsSchema = z.array(PointSchema).min(1);
const good = '[{sku="A",position={x=1,y=-2}}]';
const env = {
  resolve: (name: string): ValueType =>
    name === "Points" ? schemaValueType(PointsSchema) : "any",
  call: (): ValueType => "any",
};
describe("ordinary structural result schemas", () => {
  it.each([
    [good, true],
    ['[{sku="A",position={x=1,y=2},tags=["blue"]}]', true],
    ['[{sku="A",position={x=1}}]', false],
    ['[{sku="A",position={x="wrong",y=2}}]', false],
    ['[{sku="A",position={x=1,y=2},tags=[3]}]', false],
    ["[true]", false],
    ["Points", true],
  ])("projects nested required/optional shapes for %s", (source, valid) => {
    expect(
      valueTypeAssignable(
        inferExpressionType(source, env),
        schemaValueType(PointsSchema),
      ),
    ).toBe(valid);
  });
  it("retains unions, nullability, records and lazy schema references", () => {
    const schema = z
      .union([z.lazy(() => PointSchema), z.record(z.string(), z.number())])
      .nullable();
    expect(valueTypeAssignable("null", schemaValueType(schema))).toBe(true);
    expect(valueTypeAssignable("boolean", schemaValueType(schema))).toBe(false);
    expect(schemaValueType(z.record(z.string(), z.number()))).toEqual({
      type: "record",
      values: "number",
    });
  });
  it("does not treat optional produced properties as guaranteed and accepts object records", () => {
    expect(
      valueTypeAssignable(
        schemaValueType(z.object({ x: z.number().optional() })),
        schemaValueType(z.object({ x: z.number() })),
      ),
    ).toBe(false);
    expect(
      valueTypeAssignable(
        inferExpressionType("{a=1,b=2}", env),
        schemaValueType(z.record(z.string(), z.number())),
      ),
    ).toBe(true);
    expect(
      valueTypeAssignable(
        inferExpressionType('{a=1,b="wrong"}', env),
        schemaValueType(z.record(z.string(), z.number())),
      ),
    ).toBe(false);
  });
  it("checks literal constraints without pretending to evaluate dynamic values", () => {
    expect(literalResultIssues(good, PointsSchema)).toEqual([]);
    expect(literalResultIssues("[]", PointsSchema)?.length).toBe(1);
    expect(
      literalResultIssues('[{sku="",position={x=-1,y=2}}]', PointsSchema)
        ?.length,
    ).toBe(2);
    expect(literalResultIssues("Points.value", PointsSchema)).toBeUndefined();
    expect(
      literalResultIssues('fetch("anything")', PointsSchema),
    ).toBeUndefined();
    expect(
      literalResultIssues('"red"', z.enum(["blue", "green"]))?.length,
    ).toBe(1);
  });
  it("visits a new domain with generic parent-dependent bindings and named parameters", () => {
    const schema = z.object({
      rows: expressionField(PointsSchema),
      predicate: expressionField(z.boolean(), {
        bindings: {
          names: ["point"],
          parameter: true,
          type: (context) => {
            expect(context.parent).toEqual({
              rows: good,
              predicate: "p => p.position.x > 0",
            });
            return schemaValueType(PointSchema);
          },
        },
      }),
    });
    const value = { rows: good, predicate: "p => p.position.x > 0" };
    const visited: string[] = [];
    visitDynamicFields(schema, value, (site, source) => {
      const resolved = resolveDynamicField(site, {
        root: value,
        parent: site.parent,
        path: site.path,
        resource: () => undefined,
        expression: (s) => inferExpressionType(s, env),
        output: () => "any",
      })!;
      const actual = inferExpressionType(source as string, {
        ...env,
        locals: resolved.locals,
        implicitParameterType: resolved.implicitParameterType,
      });
      expect(valueTypeAssignable(actual, resolved.expected)).toBe(true);
      if (site.path === "predicate") {
        expect(
          valueTypeAssignable(
            inferExpressionType("point.position.x", {
              ...env,
              locals: resolved.locals,
            }),
            "number",
          ),
        ).toBe(true);
        expect(
          valueTypeAssignable(
            inferExpressionType("p => p.sku", {
              ...env,
              implicitParameterType: resolved.implicitParameterType,
            }),
            resolved.expected,
          ),
        ).toBe(false);
      }
      visited.push(site.path);
    });
    expect(visited).toEqual(["rows", "predicate"]);
  });
  it("uses structural choice schemas through the production verifier, including references", () => {
    const program = (expression: string) =>
      ProgramSchema.parse([
        {
          kind: "radio",
          name: "Q",
          prompt: "Pick",
          choices: { kind: "expression", expression },
        },
      ]);
    expect(verifyProgram(program('[{value=1,label="One"}]')).triage).toEqual(
      [],
    );
    expect(
      verifyProgram(program("[{value=1,label=2}]")).triage.some((f) =>
        f.reasons.some((r) => r.includes("expression produces")),
      ),
    ).toBe(true);
    expect(
      verifyProgram(
        program('[{value=1,label="One",locked=false}]'),
      ).triage.some((f) =>
        f.reasons.some((r) =>
          r.includes("literal expression result violates schema"),
        ),
      ),
    ).toBe(true);
    expect(
      verifyProgram(program("Missing.value")).triage.length,
    ).toBeGreaterThan(0);
  });
});

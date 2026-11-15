import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineResource, outputSchema, outputIsArray } from "./definition.ts";
import { expressionField } from "../shared/expression.ts";
import { visitDynamicFields } from "../shared/dynamic-fields.ts";

describe("resource declaration contract", () => {
  const schema = z.object({
    kind: z.literal("synthetic"),
    amount: expressionField(z.number().nonnegative()),
  });
  const members = {
    rows: {
      schema: z.array(z.object({ sku: z.string() })).nullable(),
      description: "Rows",
      example: "Inventory.rows",
    },
    value: {
      schema: z.number(),
      description: "Amount",
      example: "Inventory.value",
      type: () => "integer" as const,
    },
  };
  const spec = defineResource({
    kind: "synthetic",
    schema,
    authoring: "named",
    description: "Synthetic",
    members,
    outputPolicy: "closed",
    fromHcl: () => ({ kind: "synthetic", amount: "1" }),
  });
  it("derives snapshot validation and nullable array/member facts without parallel declarations", () => {
    expect(spec.closedOutputs).toBe(true);
    expect(
      spec.outputType?.({ kind: "synthetic", amount: "1" }, "constructor", {
        resource: () => undefined,
        expression: () => "any",
      }),
    ).toBeUndefined();
    expect(spec.exposes).toEqual({
      value: true,
      answered: false,
      presented: false,
    });
    expect(spec.outputs?.rows).toEqual({ available: true, array: true });
    const snapshot = outputSchema(members);
    expect(snapshot.safeParse({ rows: [{ sku: "A" }], value: 1 }).success).toBe(
      true,
    );
    expect(snapshot.safeParse({ rows: [{ sku: 1 }], value: 1 }).success).toBe(
      false,
    );
    expect(
      snapshot.safeParse({ rows: null, value: 1, surprise: true }).success,
    ).toBe(false);
    expect(
      spec.outputType?.({ kind: "synthetic", amount: "1" }, "value", {
        resource: () => undefined,
        expression: () => "any",
      }),
    ).toBe("integer");
    expect(
      outputIsArray({
        type: "union",
        options: ["string", { type: "array", items: "string" }],
      }),
    ).toBeUndefined();
  });
  it("retains automatic dynamic metadata without resource verifier calls", () => {
    const seen: string[] = [];
    visitDynamicFields(
      schema,
      { kind: "synthetic", amount: "Inventory.value" },
      (site) => seen.push(site.path),
    );
    expect(seen).toEqual(["amount"]);
  });
});

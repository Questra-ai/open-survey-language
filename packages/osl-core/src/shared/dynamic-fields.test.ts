import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  RESOURCE_KINDS,
  RESOURCE_SOURCE_PATHS,
  getResourceKind,
} from "../resources/index.ts";
import { ContentSchema } from "./content.ts";
import { ExpressionSchema, expressionField } from "./expression.ts";
import {
  dynamicField,
  dynamicFieldInventory,
  visitDynamicFields,
} from "./dynamic-fields.ts";

describe("schema-linked dynamic contracts", () => {
  it("visits wrapped leaves, array elements and only the matching union branch", () => {
    const schema = z.object({
      message: ContentSchema.optional(),
      values: z
        .array(z.union([z.number(), expressionField("number")]))
        .default([]),
      absent: z.object({ message: ContentSchema }).optional(),
      source: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("static"), label: ContentSchema }),
        z.object({
          kind: z.literal("expression"),
          expression: ExpressionSchema,
        }),
      ]),
    });
    const sites: string[] = [];
    visitDynamicFields(
      schema,
      {
        message: "Hi",
        values: [1, "N.value"],
        source: { kind: "static", label: "Hello" },
      },
      (site) => sites.push(site.path),
    );
    expect(sites).toEqual(["message", "values[1]", "source.label"]);
    expect(dynamicFieldInventory(schema).map((site) => site.path)).toEqual([
      "message",
      "values[*]",
      "absent.message",
      "source.label",
      "source.expression",
    ]);
  });
  it("does not add metadata to JSON Schema or change normalized values", () => {
    expect(z.toJSONSchema(ExpressionSchema)).toEqual(
      z.toJSONSchema(z.string().min(1)),
    );
    expect(ContentSchema.parse("${A}")).toBe("${A}");
    expect(() =>
      dynamicField(ContentSchema, { kind: "content", scope: "resource" }),
    ).toThrow("already has");
  });
  it("enumerates all resource schemas without crossing resource scope boundaries", () => {
    const boundaries = new Set(RESOURCE_KINDS.map((kind) => kind.schema));
    // The generated catalog is read from the manifest's imports, so the loop
    // below must cover every kind the manifest registers.
    expect(RESOURCE_KINDS.map((kind) => kind.kind).sort()).toEqual(
      Object.keys(RESOURCE_SOURCE_PATHS).sort(),
    );
    for (const kind of RESOURCE_KINDS) {
      const inventory = dynamicFieldInventory(kind.schema, boundaries);
      for (const site of inventory) {
        if (site.contract.kind === "specialized") {
          expect(site.contract.hook).toBe("resource.verify");
          expect(kind.verify).toBeTypeOf("function");
          expect(site.contract.reason.length).toBeGreaterThan(10);
        }
      }
      if (kind.exposes.value)
        expect(
          kind.outputType,
          `${kind.kind} needs a produced-value contract (explicit unknown is permitted)`,
        ).toBeTypeOf("function");
      if (kind.inputBinding) {
        expect(inventory.some((site) => site.path === "prompt")).toBe(true);
        expect(
          inventory.some((site) => site.path === "validation[*].expression"),
        ).toBe(true);
      }
    }
    expect(
      dynamicFieldInventory(getResourceKind("forEach")!.schema, boundaries).map(
        (site) => site.path,
      ),
    ).toEqual(["over"]);
  });
  it("preserves contracts across refinements and descriptive clones", () => {
    const schema = z.object({
      source: ExpressionSchema.min(2).describe("Source"),
      content: ContentSchema.max(100).optional(),
    });
    expect(
      dynamicFieldInventory(schema).map((site) => [
        site.path,
        site.contract.kind,
      ]),
    ).toEqual([
      ["source", "expression"],
      ["content", "content"],
    ]);
    const visited: string[] = [];
    visitDynamicFields(
      schema,
      { source: "Q.value", content: "${Q.value}" },
      (site) => visited.push(site.path),
    );
    expect(visited).toEqual(["source", "content"]);
  });
});

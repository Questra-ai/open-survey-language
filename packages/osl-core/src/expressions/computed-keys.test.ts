import { expect, it } from "vitest";
import { mapChildren, parseExpression } from "./parse.ts";

it("preserves literal versus expression keys when a compiler requests them", () => {
  const literal = parseExpression('obj["index"]', {
    preserveComputedKeys: true,
  });
  const dynamic = parseExpression("obj[index]", { preserveComputedKeys: true });
  expect(literal).toMatchObject({
    ok: true,
    node: { computedKey: { t: "lit", v: "index" } },
  });
  expect(dynamic).toMatchObject({
    ok: true,
    node: { computedKey: { t: "ident", name: "index" } },
  });
  expect(parseExpression('obj["index"]')).toEqual(
    parseExpression("obj[index]"),
  );
});
it("preserves nested computed key expressions through child transforms", () => {
  const parsed = parseExpression("obj[index.value + 1]", {
    preserveComputedKeys: true,
  });
  if (!parsed.ok) throw new Error(parsed.error);
  const visited: string[] = [];
  mapChildren(parsed.node, (node) => {
    visited.push(node.t);
    return node;
  });
  expect(visited).toEqual(["ident", "bin"]);
});

it("parses deeply nested computed keys without rebuilding each subtree twice", () => {
  let expression = "0";
  for (let i = 0; i < 100; i++) expression = `items[${expression}]`;
  expect(parseExpression(expression, { preserveComputedKeys: true }).ok).toBe(
    true,
  );
  expect(parseExpression(expression).ok).toBe(true);
});

it("preserves code-generation source and compiler key AST together", () => {
  expect(
    parseExpression('obj["index"]', {
      preserveComputedKeys: true,
      preserveComputedSource: true,
    }),
  ).toMatchObject({
    ok: true,
    node: { prop: '"index"', computedKey: { t: "lit", v: "index" } },
  });
  expect(
    parseExpression('obj["index"]', { preserveComputedSource: true }),
  ).toMatchObject({
    ok: true,
    node: { prop: '"index"' },
  });
});

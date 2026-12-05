import { describe, expect, it } from "vitest";
import { parseExpression, type Node } from "./parse.ts";

function parse(expr: string): Node {
  const parsed = parseExpression(expr);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.node;
}

describe("for-expressions", () => {
  it("parses a list comprehension with an `if` filter", () => {
    expect(parse("[for r in Q.rows : r if Q.value[r.value] == 1]").t).toBe(
      "listFor",
    );
  });
  it("parses a two-symbol iteration `[for k, v in obj : ...]`", () => {
    const node = parse("[for k, v in obj : v]");
    if (node.t !== "listFor") throw new Error("expected listFor");
    expect(node.keyVar).toBe("k");
    expect(node.valueVar).toBe("v");
  });
  it("parses an object comprehension", () => {
    const node = parse("{for c in Q.selected : c.value => c.label}");
    if (node.t !== "objectFor") throw new Error("expected objectFor");
    expect(node.grouping).toBe(false);
  });
  it("parses an object comprehension with grouping `...`", () => {
    const node = parse("{for c in items : c.region => c.value...}");
    if (node.t !== "objectFor") throw new Error("expected objectFor");
    expect(node.grouping).toBe(true);
  });
  it("supports nested for-expressions in body and source position", () => {
    expect(
      parse("[for r in grid.rows : [for c in grid.columns : c.label]]").t,
    ).toBe("listFor");
    expect(parse("[for x in [for y in arr : y.foo] : x]").t).toBe("listFor");
  });
  it("handles ternaries inside the body without confusing the for-separator", () => {
    const node = parse('[for x in arr : x.foo > 0 ? "yes" : "no"]');
    if (node.t !== "listFor") throw new Error("expected listFor");
    expect(node.body.t).toBe("cond");
  });
});

describe("splat expressions", () => {
  it("parses `arr[*].foo` and bare `arr[*]` as list comprehensions", () => {
    expect(parse("arr[*].foo").t).toBe("listFor");
    expect(parse("arr[*]").t).toBe("listFor");
    expect(parse("arr[ * ].foo").t).toBe("listFor");
  });
  it("lifts a splat inside a call argument", () => {
    const node = parse("length(Q.selected[*].label)");
    if (node.t !== "call") throw new Error("expected call");
    expect(node.args[0]!.t).toBe("listFor");
  });
});

describe("HCL object-literal syntax (`{ key = value }`)", () => {
  it("parses a bare HCL object literal with `=` separators", () => {
    const node = parse("{ a = 1, b = 2 }");
    if (node.t !== "obj") throw new Error("expected obj");
    expect(node.entries.map(([k]) => k)).toEqual(["a", "b"]);
  });
  it("parses an object literal as the body of a `for`-expression", () => {
    const node = parse("[for r in arr : { label = r.label, code = r.value }]");
    if (node.t !== "listFor") throw new Error("expected listFor");
    if (node.body.t !== "obj") throw new Error("expected obj body");
    expect(node.body.entries.map(([k]) => k)).toEqual(["label", "code"]);
  });
  it("does not rewrite comparison operators inside an object literal", () => {
    const node = parse(
      "{ flag = Q.value == 1, count = length(Q.value) >= 5, mismatch = a != b }",
    );
    if (node.t !== "obj") throw new Error("expected obj");
    expect(node.entries.length).toBe(3);
  });
  it("preserves `=` inside string values", () => {
    const node = parse('{ a = "x = y", b = c }');
    if (node.t !== "obj") throw new Error("expected obj");
    const value = node.entries.find(([k]) => k === "a")?.[1];
    if (value?.t !== "lit") throw new Error("expected lit");
    expect(value.v).toBe("x = y");
  });
  it("handles nested object literals", () => {
    const node = parse("{ outer = { inner = { deep = 1 } } }");
    if (node.t !== "obj") throw new Error("expected obj");
    const outer = node.entries[0]![1];
    if (outer.t !== "obj") throw new Error("expected nested obj");
    expect(outer.entries[0]![1].t).toBe("obj");
  });
  it("does not rewrite `=` outside braces", () => {
    expect(parse("Q.value == 1").t).toBe("bin");
  });
});

describe("the end of an expression", () => {
  it.each([
    ["a b", "b"],
    ["Q1.value == 1 Q2.value == 2", "Q2.value == 2"],
    ["a) + b", ") + b"],
    ["a; b", "; b"],
    ["contains(Q1.value, 1) }", "}"],
    ["[1, 2] 3", "3"],
    ['"yes" "no"', '"no"'],
    ["[for c in Q1.selected : c.label] extra", "extra"],
    ["a /* note */ b", "b"],
  ])("refuses text left over after %s", (source, rest) => {
    const parsed = parseExpression(source);
    expect(parsed).toEqual({
      ok: false,
      error: `unexpected text after the expression: ${JSON.stringify(rest)}`,
    });
  });

  it("shortens a long leftover in the message", () => {
    const parsed = parseExpression(`a ${"b".repeat(80)}`);
    expect(parsed).toEqual({
      ok: false,
      error: `unexpected text after the expression: ${JSON.stringify(`${"b".repeat(40)}…`)}`,
    });
  });

  it.each([
    "a ",
    "  a\n",
    "a\t\r\n",
    "a /* note */",
    "a // note",
    "a /* one */ // two\n",
    "(a)",
    "a /* note */ + b",
    "Q1.value == 1 &&\n  Q2.value == 2\n",
  ])("accepts trailing space and comments in %j", (source) => {
    expect(parseExpression(source)).toEqual(parseExpression(source.trim()));
    expect(parseExpression(source).ok).toBe(true);
  });
});

describe("strings whose slots quote strings", () => {
  it.each([
    ['"${lookup(t, "code", x, "label")}"', '${lookup(t, "code", x, "label")}'],
    ['"Hi ${f("a")} and ${g("b", "c")}!"', 'Hi ${f("a")} and ${g("b", "c")}!'],
    [
      '"%{ if Q1.value == "a" }yes%{ else }no%{ endif }"',
      '%{ if Q1.value == "a" }yes%{ else }no%{ endif }',
    ],
    ['"${f("say \\"hi\\"")}"', '${f("say \\"hi\\"")}'],
    ['"${f("x ${g("y")}")}"', '${f("x ${g("y")}")}'],
    ['"$${literal} \\"q\\""', '$${literal} "q"'],
  ])("reads %s as one string holding the slot as written", (source, text) => {
    expect(parse(source)).toEqual({ t: "lit", v: text });
  });

  it("reads them inside lists, objects, conditionals and for-expressions", () => {
    const node = parse(
      'Q1.value == 1 ? [for c in ["a"] : { value = c, label = "${lookup(t, "k", c, "v")} x" }] : [{ value = "z", label = "${f("z")}" }]',
    ) as Extract<Node, { t: "cond" }>;
    expect(node.t).toBe("cond");
    expect(node.alt).toEqual({
      t: "arr",
      items: [
        {
          t: "obj",
          entries: [
            ["value", { t: "lit", v: "z" }],
            ["label", { t: "lit", v: '${f("z")}' }],
          ],
        },
      ],
    });
    expect((node.cons as Extract<Node, { t: "listFor" }>).body).toEqual({
      t: "obj",
      entries: [
        ["value", { t: "ident", name: "c" }],
        ["label", { t: "lit", v: '${lookup(t, "k", c, "v")} x' }],
      ],
    });
  });

  it("still refuses a string that never closes", () => {
    expect(parseExpression('"${f("a")}').ok).toBe(false);
  });
});

describe("what an expression is made of", () => {
  it.each([
    ["a, b", "a comma"],
    ["(Q1.value, Q2.value)", "a comma"],
    ["a = 1", "`=` assigns"],
    ["Q1.value += 1", "`+=` assigns"],
    ["[for c in Q1.selected : c.label if c.value = 1]", "`=` assigns"],
    ["f(a = 1)", "`=` assigns"],
    ["Q1.value ? a = 1 : 2", "`=` assigns"],
    ["a++", "`++` changes"],
    ["new Date()", "not part of an expression"],
    ["this", "not part of an expression"],
  ])("refuses %s", (source, reason) => {
    const parsed = parseExpression(source);
    expect(parsed.ok, source).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain(reason);
  });

  it.each([
    "a == b",
    "[a, b]",
    "f(a, b)",
    "{ a = 1, b = 2 }",
    "{ a: 1 }",
    "[for c in Q1.selected : c.label if c.value == 1]",
    "{for c in Q1.selected : c.value => c.label}",
    "Q1.value >= 1 ? Q1.value <= 3 : !Q2.answered",
    '"a = 1, b = 2"',
  ])("accepts %s", (source) => {
    expect(parseExpression(source).ok).toBe(true);
  });
});

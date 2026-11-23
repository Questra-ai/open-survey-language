import { describe, expect, it } from "vitest";
import { parseExpression, type Node } from "./parse.ts";
import { renderExpression } from "./render.ts";

function parse(expr: string): Node {
  const parsed = parseExpression(expr);
  if (!parsed.ok) throw new Error(`${expr}: ${parsed.error}`);
  return parsed.node;
}

describe("renderExpression", () => {
  // Each source is written with only the parentheses its grouping needs, so
  // the rendered text is the source itself and parses back to the same tree.
  it.each([
    // `||` under `&&`, and the reverse.
    "contains([1, 2, 5], r.value) && (Q2.value[r.value] == 2 || Q2.value[r.value] == 3)",
    "contains(Q1.value, 1) && (Q2.value[1] == 2 || Q2.value[1] == 3)",
    "(a || b) && (c || d)",
    "a && b || c && d",
    "a || b && c",
    "a && (b && c)",
    "a || (b || c) || d",
    // Logical and conditional operands of comparison, arithmetic and prefix
    // operators.
    "(a || b) == c",
    "a == (b && c)",
    "(a ? b : c) + 1",
    "1 + (a ? b : c)",
    "!(a && b)",
    "!(a == b)",
    "-(a + b)",
    "!(a ? b : c)",
    // A conditional under each kind of parent.
    "(a ? b : c) ? d : e",
    "a ? b ? c : d : e",
    "a ? b : c ? d : e",
    "(a ? b : c) && d",
    "a || (b ? c : d)",
    "(a ? b : c).value",
    "(a ? f : g)(x)",
    "a || b ? c && d : e || f",
    // Binary operators of different precedence, and of the same precedence
    // on the right-hand side.
    "(a + b) * c",
    "a * (b + c)",
    "a + b * c",
    "a - (b - c)",
    "a - b - c",
    "a / (b * c)",
    "a % (b % c)",
    "a == b == c",
    "a == (b == c)",
    "a < b == c > d",
    "a + b < c * (d - e)",
    "a - (b + c) > 0 && (d || e) != f",
    // Prefix operators.
    "-a + b",
    "-(-a)",
    "!!a",
    "-a.b",
    "(-a).b",
    "a - -b",
    // Exponentiation is right-associative and takes no prefix operand.
    "a ** b ** c",
    "(a ** b) ** c",
    "(-a) ** b",
    "-(a ** b)",
    "a * b ** c",
    "(a * b) ** c",
    // Nullish coalescing does not mix with `&&` or `||` ungrouped.
    "a ?? b ?? c",
    "(a && b) ?? c",
    "a || (b ?? c)",
    "a ?? b + c",
    // Grouped operands inside the forms that carry expressions.
    "f((a || b) && c, [d * (e + f)])",
    "[for r in Q2.rows : r if contains([1, 2], r.value) && (Q2.value[r.value] == 2 || Q2.value[r.value] == 3)]",
    "[for k, v in obj : (v + 1) * k]",
    "{for c in Q1.selected : c.value => (c.rank + 1) * 2 if !(c.locked || c.exclusive)}",
    "Q2.value[(i + 1) * 2]",
    "(x) => (x + 1) * 2",
    "((x) => x)(1)",
    "a ? (x) => x : b",
  ])("keeps the grouping of %s", (source) => {
    const rendered = renderExpression(parse(source));
    expect(rendered).toBe(source);
    expect(parse(rendered)).toEqual(parse(source));
  });

  // A template is written between backticks, the form the parser reads as
  // one, so it stays a template wherever it sits in an expression.
  it.each([
    "`Hello, ${Q1.value}!`",
    "`${Q1.value}`",
    "`${a}${b}`",
    "`no slots`",
    'Q1.answered ? `Hello, ${Q1.value}!` : "Hello"',
    "concat([`a ${Q1.value}`], [`b ${Q2.value} c`])",
    "contains(`${a}-${b}`, c) && d",
    "`a ${b}` == c",
    "lower(`${a.label} (${b.label})`)",
    "{ label: `Pick ${n.value}`, value: 1 }",
    "[for c in Q1.selected : `${c.label}: ${c.value}`]",
    "`${a ? `yes ${b}` : c} done`",
    "`${(a || b) && c} and ${[1, 2]}`",
    "`sum ${a + b * c}`",
  ])("keeps the template in %s", (source) => {
    const rendered = renderExpression(parse(source));
    expect(rendered).toBe(source);
    expect(parse(rendered)).toEqual(parse(source));
  });

  it("escapes template text so it reads back as the same text", () => {
    const tpl = (...quasis: string[]): Node => ({
      t: "tpl",
      quasis,
      exprs: quasis.slice(1).map(() => ({ t: "ident", name: "x" }) as Node),
    });
    for (const node of [
      tpl("a `tick` and a \\ slash"),
      tpl("costs $", " or ${literal}, {braces} and $"),
      tpl('say "hi"\nnext\tline\r', " 'end'"),
      tpl("", ""),
      tpl("  and \u0001"),
    ]) {
      const rendered = renderExpression(node);
      expect(rendered.startsWith("`") && rendered.endsWith("`")).toBe(true);
      expect(rendered).not.toContain("\n");
      expect(parse(rendered)).toEqual(node);
      // And nested in another expression.
      const nested: Node = { t: "arr", items: [node, { t: "lit", v: 1 }] };
      expect(parse(renderExpression(nested))).toEqual(nested);
    }
  });

  it("leaves a string that only looks like a template a string", () => {
    const source = 'concat(["a ${Q1.value}"], "`b`")';
    expect(renderExpression(parse(source))).toBe(source);
  });

  it("writes no parentheses the grouping does not need", () => {
    expect(renderExpression(parse("((a * b) + c) > (d) && (!(e))"))).toBe(
      "a * b + c > d && !e",
    );
    expect(renderExpression(parse("(a ? (b) : (c || d))"))).toBe(
      "a ? b : c || d",
    );
    expect(renderExpression(parse("(Q1.value) == (1)"))).toBe("Q1.value == 1");
  });

  it("groups operands of trees built without source text", () => {
    const or: Node = {
      t: "log",
      op: "||",
      children: [
        { t: "ident", name: "a" },
        { t: "ident", name: "b" },
      ],
    };
    const and: Node = {
      t: "log",
      op: "&&",
      children: [or, { t: "ident", name: "c" }, or],
    };
    expect(renderExpression(and)).toBe("(a || b) && c && (a || b)");

    const minusOne: Node = { t: "lit", v: -1 };
    expect(renderExpression({ t: "unary", op: "-", arg: minusOne })).toBe(
      "-(-1)",
    );
    expect(
      renderExpression({
        t: "member",
        obj: minusOne,
        prop: "value",
        computed: false,
      }),
    ).toBe("(-1).value");
    expect(
      renderExpression({
        t: "bin",
        op: "-",
        left: { t: "ident", name: "a" },
        right: minusOne,
      }),
    ).toBe("a - -1");
  });
});

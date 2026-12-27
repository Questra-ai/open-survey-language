import { describe, expect, it } from "vitest";
import { parseExpression } from "./expressions/parse.ts";
import { renderExpression } from "./expressions/render.ts";
import {
  ProgramSchema,
  compileHcl,
  serializeProgramToHcl,
  verifyProgram,
  type Program,
} from "./index.ts";
import {
  expressionListLabels,
  replaceExpressionLabel,
} from "./choice-literals.ts";
import { literalExpressionValue } from "./shared/expression-result.ts";

async function program(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}

/** A survey with `template` as wording and as an expression. */
const survey = (template: string) => `number "Q" {
  prompt = "How many?"
}

display "D" {
  content = ${template}
}

var "V" {
  type       = "text"
  expression = ${template}
}
`;

/** What `template` is held as, once in wording and once in an expression. */
async function held(template: string): Promise<[string, string]> {
  const p = await program(survey(template));
  expect(verifyProgram(p).triage).toEqual([]);
  expect(await program(serializeProgramToHcl(p))).toEqual(p);
  return [
    (p[1] as { content: string }).content,
    (p[2] as { expression: string }).expression,
  ];
}

const IF = "%{if Q.value == 1}x%{endif}";

describe("a sign before a slot or a directive", () => {
  // Template between quotes, the wording it is held as (the same where left
  // out) and the expression's template literal (the wording where left out).
  it.each<[what: string, source: string, wording?: string, literal?: string]>([
    ["a dollar sign before a slot", 'Cost ${"$"}${Q.value}'],
    ["a per cent sign before a condition", `Save 5\${"%"}${IF}`],
    [
      "a per cent sign at the end of a branch",
      'It is ${Q.value > 3 ? "20%" : "10%"} now',
      'It is %{if Q.value > 3}20${"%"}%{else}10${"%"}%{endif} now',
    ],
    [
      "a condition before a slot",
      '${Q.value > 3 ? "$" : "%"}${Q.value}',
      '%{if Q.value > 3}$%{else}${"%"}%{endif}${Q.value}',
    ],
    ["several signs", '${"$$$"}${Q.value}'],
    [
      "several signs, each in a slot",
      '${"$"}${"$"}${Q.value}',
      '${"$$"}${Q.value}',
    ],
    ["a dollar and a per cent sign before a condition", `\${"$%"}${IF}`],
    [
      "a per cent and a dollar sign before a slot",
      '${"%$"}${Q.value}',
      '%${"$"}${Q.value}',
    ],
    [
      "a nested template",
      '${"by ${"$"}${Q.value}"} now',
      'by ${"$"}${Q.value} now',
    ],
    ["a sign as a code point", "\\u0024${Q.value}", '${"$"}${Q.value}'],
    ["signs that need no slot", `US$${IF}, 5%\${Q.value}, 5%, $5 and %`],
    ["signs written in front of an escape", "$$${x}", undefined, "$\\${x}"],
    ["both escapes", "$${x} 5%%{x}", undefined, "\\${x} 5%{x}"],
    ["an escaped condition", "Type %%{if x}", undefined, 'Type ${"%"}{if x}'],
    ["a sign before a brace", 'Type ${"$"}{x}', "Type $${x}", "Type \\${x}"],
    [
      "a branch that ends in a sign, before a brace",
      '${Q.value > 3 ? "$" : "%"}{x}',
      '%{if Q.value > 3}$%{else}${"%"}%{endif}{x}',
    ],
  ])("keeps %s", async (_, source, wording = source, literal = wording) => {
    expect(await held(`"${source}"`)).toEqual([wording, `\`${literal}\``]);
  });

  it("keeps signs in a heredoc", async () => {
    const [wording] = await held(
      `<<-EOT\n    Cost \${"$"}\${Q.value}\n    5\${"%"}${IF}, $\${x}\n  EOT`,
    );
    expect(wording).toBe(`Cost \${"$"}\${Q.value}\n5\${"%"}${IF}, $\${x}\n`);
  });

  it("keeps a long run of signs, without trying every start in it", async () => {
    const signs = "$".repeat(1500) + "%".repeat(1500);
    const text = `${signs} or \${"${signs}"}${IF}`;
    const start = performance.now();
    expect(await held(`"${text}"`)).toEqual([text, `\`${text}\``]);
    // About 0.1 s; trying every start takes half a minute.
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it("reads the slot of an expression's template, and the sign beside it", () => {
    expect(parseExpression('`Cost ${"$"}${Q.value}`')).toMatchObject({
      node: {
        t: "tpl",
        quasis: ["Cost ", "", ""],
        exprs: [
          { t: "lit", v: "$" },
          { t: "member", prop: "value" },
        ],
      },
    });
  });

  it("still checks a value written after a sign", async () => {
    const p = await program(survey('"Cost ${"$"}${nowhere.value}"'));
    expect(verifyProgram(p).triage.map((t) => t.path)).toEqual([
      "program[1].content",
      "program[2].expression",
    ]);
  });

  it("keeps every element when nested text holds a lone brace", async () => {
    const p = await program(`display "A" {
  content = "\${"$$"}\${upper("}")} $\${ {"
}

display "B" {
  content = "Still here"
}
`);
    expect(p.map((element) => element.name)).toEqual(["A", "B"]);
    expect(await program(serializeProgramToHcl(p))).toEqual(p);
  });
});

describe("a condition in an expression's text", () => {
  it.each([IF, "%{if Q.value == 1}a%{else}b%{endif}"])(
    "is written as a condition: %s",
    async (template) => {
      const text = `Then ${template}`;
      expect(await held(`"${text}"`)).toEqual([text, `\`${text}\``]);
    },
  );

  it("is written as a loop when it is one", async () => {
    const loop = '"%{for n in [1, 2]}${n}${"%"}%{endfor}"';
    const p = await program(survey(loop));
    const hcl = serializeProgramToHcl(p);
    expect(hcl).toContain(`expression = ${loop}`);
    expect(await program(hcl)).toEqual(p);
  });

  it("is written as text when nothing closes it", async () => {
    const hcl = serializeProgramToHcl(
      ProgramSchema.parse([
        {
          kind: "var",
          name: "V",
          expression: "`Type %{if x} here, ${session.locale}`",
        },
      ]),
    );
    expect(hcl).toContain('"Type %%{if x} here, ${session.locale}"');
  });
});

describe("a sign where text is plain", () => {
  const input = (attribute: string) => `text "T" {
  prompt = "How much?"
  ${attribute}
}
`;

  it("is text before a brace", async () => {
    const [text] = await program(
      input('placeholder = "Such as ${"$"}{5} or 5${"%"}{x}"'),
    );
    expect(text).toMatchObject({ placeholder: "Such as ${5} or 5%{x}" });
  });

  // The template, and the value or condition in it.
  it.each([
    ['Such as ${"$"}${T.value}', "${T.value}"],
    ['Such as ${"US$"}${T.value}', "${T.value}"],
    ['Save 5${"%"}%{if T.answered}x%{endif}', "%{if T.answered}"],
    ['Save ${"$%"}%{if T.answered}x%{endif}', "%{if T.answered}"],
  ])("does not hide what follows it: %s", async (template, read) => {
    const sequence = read.slice(0, 2);
    for (const attribute of [
      `placeholder = "${template}"`,
      `pattern = "${template}"`,
      `annotations = { "acme/note" = "${template}" }`,
    ]) {
      const { error } = await compileHcl(input(attribute));
      const at = attribute.indexOf(read) + 3;
      const name = attribute.split(" ")[0]!;
      expect(error).toContain(`survey.osl:3,${at}-${at + 2}: ${name}`);
      if (name !== "pattern")
        expect(error).toContain(`for a literal \`${sequence}\``);
    }
  });
});

describe("signs in an expression's strings", () => {
  const text = 'Pay ${"$"}${Q.value}';

  it("are rendered as they are written", () => {
    const parsed = parseExpression(`upper("${text}")`);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(renderExpression(parsed.node)).toBe(`upper("${text}")`);
  });

  it("are kept by a new choice label", () => {
    const list = '[{ value = 1, label = "One" }, { value = 2, label = "Two" }]';
    const labels = (source: string) => expressionListLabels(source, "choices");
    const once = replaceExpressionLabel(list, "choices.1.label", text, labels);
    const twice = replaceExpressionLabel(once, "choices.2.label", text, labels);
    expect(twice).toBe(
      `[{ value = 1, label = "${text}" }, { value = 2, label = "${text}" }]`,
    );
  });

  it("are literal data when nothing beside them is read", () => {
    expect(literalExpressionValue('`Type ${"%"}{if x}`')).toEqual({
      known: true,
      value: "Type %{if x}",
    });
    expect(literalExpressionValue('`Cost ${"$"}${Q.value}`')).toEqual({
      known: false,
    });
  });
});

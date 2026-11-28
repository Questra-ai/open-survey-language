import { describe, expect, it } from "vitest";
import { compileHcl } from "../index.ts";
import { ProgramSchema, type Program } from "../types.ts";
import { verifyProgram } from "../verifier.ts";
import { serializeProgramToHcl } from "../serialize-hcl.ts";
import { buildResourceScopes } from "./scopes.ts";
import { resourceTypeEnvironment } from "../expressions/type-environment.ts";
import {
  formatValueType,
  inferExpressionType,
} from "../expressions/value-types.ts";

async function program(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}

/** Every finding, as `[path, level, reasons]`. */
async function findings(source: string) {
  return verifyProgram(await program(source)).triage.map((t) => [
    t.path,
    t.level,
    t.reasons,
  ]);
}

/** The static type of an expression as seen from the last element. */
async function typeOf(source: string, expression: string) {
  const p = await program(source);
  const index = buildResourceScopes(p);
  const scope = index.byPath.get(`program[${p.length - 1}]`)!;
  return formatValueType(
    inferExpressionType(expression, resourceTypeEnvironment(index, scope)),
  );
}

const products = `choiceList "products" {
  choices = [
    { value = 1, label = "Acme" },
    { value = 2, label = "Bolt" },
    { value = 3, label = "Cask" },
    { value = 4, label = "Dune" },
    { value = 5, label = "Echo" }
  ]
}`;

const asked = `radio "ageBracket" {
  prompt  = "How old are you?"
  choices = [{ value = 1, label = "Under 35" }, { value = 2, label = "35 or over" }]
}
radio "gender" {
  prompt  = "Which describes you?"
  choices = [{ value = 1, label = "Woman" }, { value = 2, label = "Man" }, { value = 3, label = "Another way" }]
}
checkbox "brands" {
  prompt  = "Which brands do you buy?"
  choices = [{ value = 1, label = "Acme" }, { value = 2, label = "Bolt" }, { value = 3, label = "Cask" }]
}
number "age" {
  prompt = "Your age?"
}
text "city" {
  prompt = "Your city?"
}`;

const design = `table "claimDesign" {
  from    = file("claim-design.csv")
  columns = { version = "number", task = "number", item = "number" }
}`;

describe("pick", () => {
  it("picks from a choice list's choices, balanced, and gives a list of choice records", async () => {
    const source = `${products}
${asked}
pick "productPool" {
  from      = products.choices
  count     = 2
  balanceOn = [ageBracket.value, gender.value, contains(brands.value, 3)]
}
var "firstLabel" {
  expression = productPool.value[0].label
}`;
    expect(await findings(source)).toEqual([]);
    expect(await typeOf(source, "productPool.value")).toBe(
      "Array<{ value: integer, label: string }>",
    );
    expect(await typeOf(source, "length(productPool.value)")).toBe("number");
    expect(await typeOf(source, "[for p in productPool.value : p.value]")).toBe(
      "Array<integer>",
    );
  });

  it("picks one version of a design and loops over its tasks", async () => {
    const source = `${design}
choiceList "claims" {
  choices = [{ value = 1, label = "Removes stains" }, { value = 2, label = "Leaves no streaks" }]
}
pick "claimSet" {
  from = claimDesign.versions
}
forEach "claimTask" {
  over = claimSet.value[0].tasks

  maxdiff "priorities" {
    prompt     = "Which matters most, and which least?"
    set        = claimTask.item
    items      = claims.choices
    mostLabel  = "Most"
    leastLabel = "Least"
  }
}
var "version" {
  expression = claimSet.value[0].version
}`;
    expect(await findings(source)).toEqual([]);
    expect(await typeOf(source, "claimSet.value[0].tasks")).toBe(
      "Array<Array<{ item: number | null, task: number | null, version: number | null }>>",
    );
    expect(await typeOf(source, "claimSet.value[0].version")).toBe("number");
  });

  it("accepts any list expression OSL allows for choices", async () => {
    expect(
      await findings(`${products}
pick "pool" {
  from   = concat(products.choices, [{ value = 9, label = "Fig" }])
  count  = 3
  method = "random"
}
pick "literal" {
  from = [{ value = 1, label = "A" }, { value = 2, label = "B" }]
}`),
    ).toEqual([]);
  });

  it("requires from to be a list", async () => {
    expect(
      await findings(`${asked}
pick "pool" {
  from = age.value
}`),
    ).toEqual([
      [
        "program[5].from",
        "low",
        [
          "expression produces number | null but this field expects Array<unknown>",
        ],
      ],
    ]);
  });

  it("offers versions only on a design table", async () => {
    expect(
      await findings(`table "plain" {
  from    = file("plain.csv")
  columns = { item = "number" }
}
pick "p" {
  from = plain.versions
}`),
    ).toEqual([
      [
        "program[1].from",
        "low",
        [
          'expression references "plain.versions" but table "plain" does not expose ".versions": a table offers `.versions` only where its columns include "version" and "task", the columns of a research design',
        ],
      ],
    ]);
    expect(
      await findings(`table "anyDesign" {
  from = file("design.csv")
}
pick "p" {
  from = anyDesign.versions
}`),
    ).toEqual([]);
  });

  it("refuses a count that is not a whole number of at least 1", async () => {
    for (const count of ["0", "1.5", '"two"', "products.choices"])
      expect(
        (
          await compileHcl(`${products}
pick "p" {
  from  = products.choices
  count = ${count}
}`)
        ).error,
      ).toContain('pick "p" count must be a whole number of at least 1');
  });

  it("refuses an unknown method", async () => {
    expect(
      (
        await compileHcl(`${products}
pick "p" {
  from   = products.choices
  method = "roundRobin"
}`)
      ).error,
    ).toContain(
      'pick "p" method must be "leastFill" or "random", not "roundRobin"',
    );
  });

  it("requires from", async () => {
    expect((await compileHcl(`pick "p" {\n  count = 1\n}\n`)).error).toContain(
      'pick "p" must declare `from`',
    );
  });

  it("refuses balanceOn with a random draw", async () => {
    expect(
      await findings(`${products}
${asked}
pick "p" {
  from      = products.choices
  method    = "random"
  balanceOn = [gender.value]
}`),
    ).toEqual([
      [
        "program[6].balanceOn",
        "low",
        [
          'balanceOn applies only to least fill: a random draw keeps no counts to balance. Remove balanceOn, or leave out method = "random"',
        ],
      ],
    ]);
  });

  it("balances only on categories", async () => {
    expect(
      await findings(`${products}
${asked}
var "ageBand" {
  expression = age.value < 35 ? 1 : 2
  choices    = [{ value = 1, label = "Under 35" }, { value = 2, label = "35 or over" }]
}
var "isAdult" {
  expression = age.value >= 18
}
pick "ok" {
  from      = products.choices
  balanceOn = [gender.value, ageBand.value, isAdult.value, age.value >= 35, contains(brands.value, 1)]
}`),
    ).toEqual([]);
    expect(
      await findings(`${products}
${asked}
pick "bad" {
  from      = products.choices
  balanceOn = [age.value, city.value, brands.value]
}`),
    ).toEqual([
      [
        "program[6].balanceOn[0]",
        "low",
        [
          "balanceOn entry `age.value` is a raw number, not a category: least fill keeps one tally per value, so balance on a band instead, such as a `var` with `choices` or a yes/no comparison like `age.value >= 35`",
        ],
      ],
      [
        "program[6].balanceOn[1]",
        "low",
        [
          "balanceOn entry `city.value` is free text, not a category: least fill keeps one tally per value, so balance on a coded `var` or a yes/no test of the text instead",
        ],
      ],
      [
        "program[6].balanceOn[2]",
        "low",
        [
          "balanceOn entry `brands.value` is a list, such as a multi-choice answer, not a category: balance on whether it holds one choice, such as `contains(brands.value, 1)`",
        ],
      ],
    ]);
  });

  it("balances only on what is asked or worked out before the pick", async () => {
    expect(
      await findings(`${products}
pick "early" {
  from      = products.choices
  balanceOn = [gender.value, contains(brands.value, 3)]
}
${asked}`),
    ).toEqual([
      [
        "program[1].balanceOn[0]",
        "low",
        [
          'balanceOn entry `gender.value` reads radio "gender", which comes after pick "early": a pick is made when the respondent reaches it, so balanceOn reads only what is asked or worked out before it. Move the pick after "gender", or balance on something earlier',
        ],
      ],
      [
        "program[1].balanceOn[1]",
        "low",
        [
          'balanceOn entry `contains(brands.value, 3)` reads checkbox "brands", which comes after pick "early": a pick is made when the respondent reaches it, so balanceOn reads only what is asked or worked out before it. Move the pick after "brands", or balance on something earlier',
        ],
      ],
    ]);
  });

  it("reads a param wherever it is written, and the current pass of an enclosing loop", async () => {
    expect(
      await findings(`${products}
forEach "wave" {
  over = [{ value = 1, label = "One" }, { value = 2, label = "Two" }]

  pick "p" {
    from      = products.choices
    balanceOn = [wave.item.value == 1, panel.value]
  }
}
param "panel" {
  type    = "number"
  choices = [{ value = 1, label = "A" }, { value = 2, label = "B" }]
}`),
    ).toEqual([]);
  });

  it("gives a pick to those for whom when holds", async () => {
    expect(
      await findings(`${products}
${asked}
pick "p" {
  from = products.choices
  when = gender.value == 1
}`),
    ).toEqual([]);
    expect(
      await findings(`${products}
${asked}
pick "p" {
  from = products.choices
  when = age.value
}`),
    ).toEqual([
      [
        "program[6].when",
        "low",
        [
          "this field takes true or false; `age.value` is a number or null. Compare it: `age.value != null && age.value != 0`",
        ],
      ],
    ]);
  });

  it("has only a value", async () => {
    expect(
      await findings(`${products}
pick "p" {
  from = products.choices
}
var "v" {
  expression = p.answered
}`),
    ).toEqual([
      [
        "program[2].expression",
        "low",
        [
          'expression references "p.answered" but pick does not expose ".answered"',
        ],
      ],
    ]);
  });

  it("writes every field back to the same pick", async () => {
    const source = `${products}
${asked}
pick "productPool" {
  from      = products.choices
  count     = 2
  method    = "leastFill"
  balanceOn = [ageBracket.value, contains(brands.value, 3)]
  when      = gender.value != 3
}
`;
    const first = await program(source);
    const written = serializeProgramToHcl(first);
    expect(written).toContain(
      "balanceOn = [ageBracket.value, contains(brands.value, 3)]",
    );
    expect(await program(written)).toEqual(first);
    expect(first.at(-1)).toEqual({
      kind: "pick",
      name: "productPool",
      from: "products.choices",
      count: 2,
      method: "leastFill",
      balanceOn: ["ageBracket.value", "contains(brands.value, 3)"],
      when: "gender.value != 3",
    });
  });
});

describe("percentage-full assignment", () => {
  const targets = `target "small" {
    values = [1, 2]
    n = 50
  }
  target "large" {
    values = [2, 3]
    n = 150
  }`;
  const survey = `pick "pool" {
    from = [1, 2, 3]
    count = 2
    ${targets}
  }
  quota "recruit" {
    method = "leastFill"
    outcome = overQuota
    cell "small" {
      when = true
      limit = 50
    }
    cell "large" {
      when = true
      limit = 150
    }
  }`;

  it("preserves overlapping groups, typed keys, cell limits and the quota method through serialization", async () => {
    const normalized = await program(survey);
    expect(normalized[0]).toMatchObject({
      targets: [
        { name: "large", values: [2, 3], n: 150 },
        { name: "small", values: [1, 2], n: 50 },
      ],
    });
    expect(normalized[1]).toMatchObject({
      method: "leastFill",
      cells: [{ limit: 150 }, { limit: 50 }],
    });
    expect(await findings(survey)).toEqual([]);
    expect(await program(serializeProgramToHcl(normalized))).toEqual(
      normalized,
    );
  });

  it("checks typed coverage and leaves file-backed version membership to the host", async () => {
    const bad = await findings(survey.replace("[1, 2, 3]", '["1", 2, 3]'));
    expect(JSON.stringify(bad)).toContain("No target covers candidate");
    expect(JSON.stringify(bad)).toContain("outside the pick");
    expect(
      await findings(
        design + "\n" + survey.replace("[1, 2, 3]", "claimDesign.versions"),
      ),
    ).toEqual([]);
    expect(
      JSON.stringify(
        await findings(survey.replace("count = 2", 'method = "random"')),
      ),
    ).toContain("random pick cannot declare");
  });

  it("rejects duplicate keys, names, empty groups and invalid Ns", async () => {
    for (const source of [
      survey.replace("[1, 2]", "[1, 1]"),
      survey.replace('"large"', '"small"'),
      survey.replace("[1, 2]", "[]"),
      survey.replace("n = 50", "n = 0"),
      survey.replace("n = 50", "n = 1.5"),
    ]) {
      const result = await compileHcl(source);
      expect(
        result.error || !ProgramSchema.safeParse(result.program).success,
      ).toBeTruthy();
    }
  });
});

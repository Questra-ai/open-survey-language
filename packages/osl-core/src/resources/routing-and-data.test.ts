import { describe, expect, it } from "vitest";
import { compileHcl } from "../index.ts";
import { ProgramSchema, type Program } from "../types.ts";
import { verifyProgram } from "../verifier.ts";
import { buildResourceScopes } from "./scopes.ts";
import { resourceTypeEnvironment } from "../expressions/type-environment.ts";
import { formatValueType } from "../expressions/value-types.ts";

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

/** The static type of `<name>.<member>` as seen from the last element. */
async function typeOf(source: string, name: string, member: string) {
  const p = await program(source);
  const index = buildResourceScopes(p);
  const scope = index.byPath.get(`program[${p.length - 1}]`)!;
  return formatValueType(
    resourceTypeEnvironment(index, scope).resolve(name, member),
  );
}

const S1 = `radio "S1" {
  prompt  = "Age band?"
  choices = [{ value = 1, label = "Under 18" }, { value = 2, label = "18 or over" }]
}`;
const later = (name: string) => `display "${name}" {\n  content = "${name}"\n}`;

describe("outcome and terminate", () => {
  it("ends with a declared outcome", async () => {
    expect(
      await findings(`${S1}
outcome "underage" {
  disposition = "screenOut"
  label       = "Under 18"
  message     = "Thank you. This study is for adults only."
}
terminate "S1_out" {
  when    = S1.value == 1
  outcome = underage
  message = "Thank you for your interest."
}`),
    ).toEqual([]);
  });

  it("reports an outcome that is not declared, or is not an outcome", async () => {
    expect(
      await findings(`${S1}
terminate "S1_out" { outcome = underage }`),
    ).toEqual([
      ["program[1].outcome", "low", ['outcome "underage" is not declared']],
    ]);
    expect(
      await findings(`${S1}
terminate "S1_out" { outcome = S1 }`),
    ).toEqual([
      [
        "program[1].outcome",
        "low",
        [
          '"S1" is not an outcome; `terminate.outcome` must name a declared `outcome` or a built-in one (`screenOut`, `complete` or `overQuota`)',
        ],
      ],
    ]);
  });

  it("ends with a built-in outcome when none is named, or when one is named", async () => {
    expect(
      await findings(`${S1}
terminate "S1_out" {
  when    = S1.value == 1
  message = "Thank you for your interest."
}
terminate "quality" {
  when    = session.elapsedSeconds < 60
  outcome = screenOut
}
terminate "early" { outcome = complete }`),
    ).toEqual([]);
  });

  it("reports an outcome declared with a built-in name, and says where its wording goes", async () => {
    const reason = (name: string) =>
      `outcome "${name}" is built in: every survey has the outcomes \`screenOut\`, \`complete\` and \`overQuota\` without declaring them. Give its wording in \`metadata\` as \`defaultOutcomes = { ${name} = { message = "…" } }\`, or give this outcome another name to count these exits separately`;
    expect(
      await findings(`outcome "screenOut" { message = "Thank you for your time." }
outcome "complete" {
  disposition = "complete"
  message     = "Thank you."
}
outcome "overQuota" { disposition = "screenOut" }`),
    ).toEqual([
      ["program[0]", "low", [reason("screenOut")]],
      ["program[1]", "low", [reason("complete")]],
      ["program[2]", "low", [reason("overQuota")]],
    ]);
  });

  it("exposes nothing to expressions", async () => {
    expect(
      await findings(`outcome "done" { disposition = "complete" }
terminate "finish" { outcome = done }
var "v" { expression = finish.presented || done.label }`),
    ).toEqual([
      [
        "program[2].expression",
        "low",
        [
          'expression references "finish.presented" but terminate does not expose ".presented"',
          'expression references "done.label" but outcome does not expose ".label"',
        ],
      ],
    ]);
  });
});

describe("skip", () => {
  it("jumps forward to a later question, display or page", async () => {
    expect(
      await findings(`${S1}
skip "afterS1" {
  when = S1.value == 1
  to   = Q9
}
${later("Q2")}
${later("Q9")}`),
    ).toEqual([]);
  });

  it("reports a destination that is missing, not a question, display or page, or earlier", async () => {
    const reasons = async (source: string) =>
      (await findings(source)).filter(([path]) => path === "program[2].to");
    expect(
      await reasons(`${S1}\n${later("Q2")}\nskip "s" { to = Q9 }`),
    ).toEqual([
      ["program[2].to", "low", ['skip destination "Q9" is not declared']],
    ]);
    expect(
      await reasons(
        `${S1}\noutcome "o" { disposition = "complete" }\nskip "s" { to = o }`,
      ),
    ).toEqual([
      [
        "program[2].to",
        "low",
        [
          'skip destination "o" is not a question, display or page: it names a `outcome`',
        ],
      ],
    ]);
    expect(
      await reasons(`${S1}\n${later("Q2")}\nskip "s" { to = Q2 }`),
    ).toEqual([
      [
        "program[2].to",
        "low",
        [
          'skip destination "Q2" comes before the skip; a skip only jumps forward',
        ],
      ],
    ]);
  });

  it("never jumps into a group whose order is randomized", async () => {
    const group = (randomize: string) => `${S1}
skip "s" { to = Q3 }
group "block" {
  ${randomize}
  ${later("Q2")}
  ${later("Q3")}
}`;
    expect(await findings(group(""))).toEqual([]);
    expect(await findings(group("randomize = true"))).toEqual([
      [
        "program[1].to",
        "low",
        [
          'a skip cannot jump into, out of or within group "block", whose order is randomized: "further on" has no fixed meaning there',
        ],
      ],
    ]);
  });

  it("lands on a page it names, judged at the page's position", async () => {
    const page = (name: string, body: string) => `page "${name}" {\n${body}\n}`;
    expect(
      await findings(`${S1}
skip "toEnd" {
  when = S1.value == 1
  to   = closing
}
${page("middle", later("Q2"))}
${page("closing", later("Q9"))}`),
    ).toEqual([]);
    expect(
      await findings(`${S1}
${page("opening", later("Q2"))}
skip "back" { to = opening }`),
    ).toEqual([
      [
        "program[2].to",
        "low",
        [
          'skip destination "opening" comes before the skip; a skip only jumps forward',
        ],
      ],
    ]);
    expect(
      await findings(`${S1}
skip "s" {
  when = S1.value == 1
  to   = second
}
group "block" {
  randomize = true
  ${page("first", later("Q2"))}
  ${page("second", later("Q3"))}
}`),
    ).toEqual([
      [
        "program[1].to",
        "low",
        [
          'a skip cannot jump into, out of or within group "block", whose order is randomized: "further on" has no fixed meaning there',
        ],
      ],
    ]);
  });

  it("makes the pages an unconditional skip passes over unreachable, not the page it lands on", async () => {
    expect(
      await findings(`${S1}
skip "always" { to = closing }
page "middle" {
${later("Q2")}
}
page "closing" {
${later("Q9")}
}`),
    ).toEqual([
      [
        "program[2]",
        "low",
        [
          "`middle` is unreachable: the unconditional skip `always` always jumps to `closing`, skipping every step in between for all respondents. Add a `when` to the skip, re-point it, or move this step out of the skipped range.",
        ],
      ],
    ]);
  });
});

describe("quota", () => {
  const gender = (outcome: string) => `${S1}
outcome "quotaFull" { disposition = "overQuota" }
outcome "screened" { disposition = "screenOut" }
quota "gender" {
  ${outcome}
  cell "male" {
    when  = S1.value == 1
    limit = 500
  }
  cell "female" {
    when  = S1.value == 2
    limit = 500
  }
}`;

  it("ends with an outcome only when that outcome is over quota", async () => {
    expect(await findings(gender(""))).toEqual([]);
    expect(await findings(gender("outcome = quotaFull"))).toEqual([]);
    expect(await findings(gender("outcome = overQuota"))).toEqual([]);
    expect(await findings(gender("outcome = screened"))).toEqual([
      [
        "program[3].outcome",
        "low",
        [
          'outcome "screened" has the disposition "screenOut"; `quota.outcome` must name an outcome whose disposition is "overQuota"',
        ],
      ],
    ]);
    expect(await findings(gender("outcome = missing"))).toEqual([
      ["program[3].outcome", "low", ['outcome "missing" is not declared']],
    ]);
    expect(await findings(gender("outcome = screenOut"))).toEqual([
      [
        "program[3].outcome",
        "low",
        [
          'outcome "screenOut" has the disposition "screenOut"; `quota.outcome` must name an outcome whose disposition is "overQuota"',
        ],
      ],
    ]);
  });

  it("exposes each cell’s full flag and planned limit alongside the matched cells", async () => {
    const source = `${gender("")}
skip "toOverflow" {
  when = gender.male.full && gender.male.limit > 0 && contains(gender.cells, "female")
  to   = Q20
}
${later("Q20")}`;
    expect(await findings(source)).toEqual([]);
    expect(await typeOf(source, "gender", "male")).toBe(
      "{ full: boolean, limit: integer }",
    );
    expect(await typeOf(source, "gender", "cells")).toBe("Array<string>");
  });

  it("reports a cell it does not have and a member a cell does not have", async () => {
    expect(
      await findings(`${gender("")}
var "v" { expression = gender.other.full || gender.value == 1 }
var "w" { expression = gender.male.count > 1 }`),
    ).toEqual([
      [
        "program[4].expression",
        "low",
        [
          'expression references "gender.other" but quota does not expose ".other"',
          'expression references "gender.value" but quota does not expose ".value"',
        ],
      ],
      [
        "program[5].expression",
        "low",
        ['expression object does not expose member "count"'],
      ],
    ]);
  });
});

describe("param", () => {
  const region = (extra = "") => `param "region" {
  type    = "text"
  default = "us"
  choices = [
    { value = "us", label = "United States" },
    { value = "uk", label = "United Kingdom" }
  ]
  ${extra}
}`;

  it("exposes value, supplied and, with choices, selected", async () => {
    const source = `${region()}
param "panelSize" {
  type    = "number"
  integer = true
}
param "panelId" { type = "text" }
var "v" {
  expression = region.supplied && region.selected.label == "United States" && panelSize.value > 1 && panelId.value != ""
}`;
    expect(await findings(source)).toEqual([]);
    expect(await typeOf(source, "region", "value")).toBe("string");
    expect(await typeOf(source, "panelSize", "value")).toBe("integer | null");
    expect(await typeOf(source, "region", "selected")).toBe(
      "{ value: string | number | boolean, label: string } | null",
    );
  });

  it("reports selected without choices, members nobody answers and undeclared values", async () => {
    expect(
      await findings(`${region()}
param "panelId" { type = "text" }
var "v" {
  expression = panelId.selected.label == "x" || region.answered || region.value == "fr"
}`),
    ).toEqual([
      [
        "program[2].expression",
        "low",
        [
          'expression references value "fr" on `region`, but `region`\'s choices do not include it (declared values: "us", "uk")',
          'expression references "panelId.selected" but param "panelId" does not expose ".selected": a param has `.selected` only where it declares `choices`',
          'expression references "region.answered" but param does not expose ".answered"',
        ],
      ],
    ]);
  });

  it("checks the default against the type and the declared choices", async () => {
    expect(
      await findings(region().replace('default = "us"', 'default = "fr"')),
    ).toEqual([
      [
        "program[0].default",
        "low",
        ['default "fr" is not one of the declared choices of param "region"'],
      ],
    ]);
    expect(
      await findings('param "n" {\n  type = "number"\n  default = "ten"\n}'),
    ).toEqual([
      [
        "program[0].default",
        "low",
        ["expression produces string but this field expects number"],
      ],
    ]);
  });
});

describe("var", () => {
  it("infers its type, holds a record and checks a declared type", async () => {
    const source = `param "customerId" { type = "text" }
table "customers" {
  from    = file("customers.csv")
  columns = { id = "text", segment = "text" }
}
var "customer" {
  expression = lookupRow(customers, "id", customerId.value)
}
var "isAdult" {
  expression = customerId.value != ""
}
var "segment" {
  type       = "text"
  expression = customer.value.segment
}`;
    expect(await findings(source)).toEqual([]);
    expect(await typeOf(source, "isAdult", "value")).toBe("boolean");
    expect(
      await findings('var "n" {\n  type = "number"\n  expression = "ten"\n}'),
    ).toEqual([
      [
        "program[0].expression",
        "low",
        ["expression produces string but this field expects number"],
      ],
    ]);
  });

  it("labels its values with choices, read through selected", async () => {
    const source = `${S1}
var "band" {
  expression = S1.value == 1 ? 1 : 2
  choices = [
    { value = 1, label = "Minor" },
    { value = 2, label = "Adult" }
  ]
}
var "bands" {
  expression = [1, 2]
  choices = [{ value = 1, label = "Minor" }, { value = 2, label = "Adult" }]
}
var "plain" { expression = 3 }
display "d" {
  content = "\${band.selected.label} \${plain.value}"
}`;
    expect(await findings(source)).toEqual([]);
    expect(await typeOf(source, "band", "selected")).toBe(
      "{ value: string | number | boolean, label: string } | null",
    );
    expect(await typeOf(source, "bands", "selected")).toBe(
      "Array<{ value: string | number | boolean, label: string }>",
    );
    expect(
      await findings(`${source}
var "w" { expression = plain.selected.label == "x" || band.value == 3 }`),
    ).toEqual([
      [
        "program[5].expression",
        "low",
        [
          "expression references value `3` on `band`, but `band`'s choices do not include it (declared values: `1`, `2`)",
          'expression references "plain.selected" but var "plain" does not expose ".selected": a var has `.selected` only where it declares `choices`',
        ],
      ],
    ]);
  });

  it("reports a field read from a list, in an expression and in a loop's wording", async () => {
    const survey = (code: string, task: string) => `table "design" {
  rows    = [{ task = 1, size = 1 }, { task = 1, size = 2 }]
  columns = { task = "number", size = "number" }
}
var "drinks" {
  expression = [for row in [1, 2] : [for code in [11, 12] : { row = row, code = code }]]
}
var "codes" {
  expression = ${code}
}
forEach "tasks" {
  over = [for t in [1, 2] : lookupRows(design, "task", t)]

  display "intro" {
    content = "Choice \${${task}} of 2"
  }
}`;
    expect(
      await findings(
        survey(
          "[for d in drinks.value : [for e in d : e.code]]",
          "tasks.item[0].task",
        ),
      ),
    ).toEqual([]);
    expect(
      await findings(
        survey("[for d in drinks.value : d.code]", "tasks.item.task"),
      ),
    ).toEqual([
      [
        "program[2].expression",
        "medium",
        [
          '`d` is a list, which does not expose member "code": only a record has fields. Read it from one entry, as `d[0].code`, or from each, as `[for it in d : it.code]`',
        ],
      ],
      [
        "program[3].body[0].content",
        "medium",
        [
          '`tasks.item` is a list, which does not expose member "task": only a record has fields. Read it from one entry, as `tasks.item[0].task`, or from each, as `[for it in tasks.item : it.task]`',
        ],
      ],
    ]);
    // No entry has the field either, so there is nothing to read.
    expect(
      await findings(survey("drinks.value.code", "tasks.item.offer")),
    ).toEqual([
      [
        "program[2].expression",
        "low",
        [
          '`drinks.value` is a list, which does not expose member "code": only a record has fields',
        ],
      ],
      [
        "program[3].body[0].content",
        "low",
        [
          '`tasks.item` is a list, which does not expose member "offer": only a record has fields',
        ],
      ],
    ]);
  });

  it("reports a choice value the var cannot hold", async () => {
    expect(
      await findings(`var "v" {
  type       = "number"
  expression = 1
  choices    = [{ value = "a", label = "A" }]
}`),
    ).toEqual([
      [
        "program[0].choices[0].value",
        "low",
        ['choice value "a" is not a value var "v" can hold (number)'],
      ],
    ]);
  });
});

describe("table", () => {
  const customers = `param "customerId" { type = "text" }
table "customers" {
  from    = file("customers.csv")
  columns = { id = "text", segment = "text", visits = "number" }
}`;

  it("checks every lookup's column names against the declared columns", async () => {
    expect(
      await findings(`${customers}
var "ok" {
  expression = [lookup(customers, "id", customerId.value, "segment"), lookupRow(customers, "id", customerId.value), lookupRows(customers, "segment", "a"), column(customers, "visits"), rows(customers)]
}`),
    ).toEqual([]);
    expect(
      await findings(`${customers}
var "bad" {
  expression = [lookup(customers, "ID", customerId.value, "tier"), lookupRow(customers, "segmnt", 1), lookupRows(customers, "x", 1), column(customers, "visit")]
}`),
    ).toEqual([
      [
        "program[2].expression",
        "low",
        [
          'lookup reads column "ID", which table "customers" does not declare; its columns are "id", "segment", "visits"',
          'lookup reads column "tier", which table "customers" does not declare; its columns are "id", "segment", "visits"',
          'lookupRow reads column "segmnt", which table "customers" does not declare; its columns are "id", "segment", "visits"',
          'lookupRows reads column "x", which table "customers" does not declare; its columns are "id", "segment", "visits"',
          'column reads column "visit", which table "customers" does not declare; its columns are "id", "segment", "visits"',
        ],
      ],
    ]);
  });

  describe("a column read from a row", () => {
    const stores = `${customers}
table "stores" {
  from    = file("stores.csv")
  columns = { code = "number", city = "text" }
}
table "depots" {
  from    = file("depots.csv")
  columns = { code = "number", town = "text" }
}
table "kiosks" { from = file("kiosks.csv") }
param "area" { type = "number" }
var "store" { expression = lookupRow(stores, "code", area.value) }`;
    const undeclared =
      'row reads column "area_code", which table "stores" does not declare; its columns are "city", "code"';

    it.each([
      [
        "the filter of a for",
        "[for s in rows(stores) : s.city if s.area_code == area.value]",
      ],
      [
        "the body of a for",
        "[for s in rows(stores) : { value = s.area_code, label = s.city }]",
      ],
      ["a matched row", 'lookupRow(stores, "code", area.value).area_code'],
      [
        "matched rows",
        '[for s in lookupRows(stores, "code", area.value) : s.area_code]',
      ],
      ["a splat", "rows(stores)[*].area_code"],
      ["one row of the list", "rows(stores)[0].area_code"],
      ["a quoted name", '[for s in rows(stores) : s["area_code"]]'],
      [
        "a list function",
        "[for s in top(shuffle(rows(stores)), 2) : s.area_code]",
      ],
      ["a row a var holds", "store.value.area_code"],
      [
        "text in the body of a for",
        '[for s in rows(stores) : { value = s.code, label = "In ${s.area_code}" }]',
      ],
      [
        "a file name in text",
        '[for s in rows(stores) : "![${s.city}](${file("maps/${s.area_code}.png").url})"]',
      ],
      [
        "the condition of a slot in text",
        '[for s in rows(stores) : "${s.city}${s.area_code == 3 ? " (near)" : ""}"]',
      ],
      [
        "a condition written in text",
        '[for s in rows(stores) : "${s.city}%{ if s.area_code == 3 } (near)%{ endif }"]',
      ],
    ])("is an error in %s", async (_where, expression) => {
      expect(
        await findings(`${stores}\nvar "v" { expression = ${expression} }`),
      ).toEqual([["program[7].expression", "low", [undeclared]]]);
    });

    it("is an error in a question's choices, a loop and its wording", async () => {
      expect(
        await findings(`${stores}
radio "city" {
  prompt  = "Which city?"
  choices = [for s in rows(stores) : { value = s.code, label = s.city } if s.area_code == area.value]
}
forEach "visit" {
  over = [for s in rows(stores) : s if s.area_code == area.value]
  display "where" { content = "In \${visit.item.area_code}" }
}`),
      ).toEqual([
        ["program[7].choices.expression", "low", [undeclared]],
        ["program[8].body[0].content", "low", [undeclared]],
        ["program[8].over", "low", [undeclared]],
      ]);
    });

    it("names every table a row may come from when none declares it", async () => {
      expect(
        await findings(`${stores}
var "v" { expression = [for s in (area.value == 1 ? rows(stores) : rows(depots)) : s.area_code] }`),
      ).toEqual([
        [
          "program[7].expression",
          "low",
          [
            'row reads column "area_code", which none of its tables declares: table "stores" has "city", "code"; table "depots" has "code", "town"',
          ],
        ],
      ]);
    });

    it.each([
      [
        "declared columns",
        "[for s in rows(stores) : s.city if s.code == area.value]",
      ],
      [
        "a declared column of a row that may be missing",
        "store.value != null ? store.value.city : null",
      ],
      [
        "a table that does not declare its columns",
        "[for k in rows(kiosks) : k.anything]",
      ],
      [
        "a column one of the tables declares",
        "[for s in (area.value == 1 ? rows(stores) : rows(depots)) : s.town]",
      ],
      [
        "rows that may come from a table without declared columns",
        "[for s in concat(rows(stores), rows(kiosks)) : s.anything]",
      ],
      [
        "a name worked out while the survey runs",
        "[for s in rows(stores) : s[customerId.value]]",
      ],
      [
        "a record built from a row",
        "[for s in [for r in rows(stores) : { area_code = r.code }] : s.area_code]",
      ],
      [
        "declared columns in text",
        '[for s in rows(stores) : "${s.city} %{ if s.code == 3 }(near)%{ else }${s.code}%{ endif }"]',
      ],
      [
        "text whose slots are escaped",
        '[for s in rows(stores) : "${s.city} $${s.area_code} %%{ if s.area_code }"]',
      ],
    ])("accepts %s", async (_what, expression) => {
      expect(
        await findings(`${stores}\nvar "v" { expression = ${expression} }`),
      ).toEqual([]);
    });
  });

  describe("a name read in text inside a for", () => {
    const labels = (text: string) =>
      findings(`checkbox "kind" {
  prompt  = "Which?"
  choices = [{ value = 1, label = "One" }, { value = 2, label = "Two" }]
}
forEach "visit" {
  over = kind.selected
  text "note" { prompt = "Why?" }
}
var "v" { expression = [for c in kind.selected : ${text}] }`);

    it("must be declared", async () => {
      expect(await labels('"${c.label} ${knd.value}"')).toEqual([
        [
          "program[2].expression",
          "medium",
          ['expression references undeclared identifier "knd"'],
        ],
      ]);
    });

    it("is read through its value", async () => {
      const [found] = await labels('"${c.label} ${kind}"');
      expect(found?.[2].join()).toContain("kind.value");
    });

    it("is guarded by the condition written around it", async () => {
      const note = "${visit[1].note.value}%{ endif }";
      expect(
        await labels(`"\${c.label}%{ if length(visit) > 1 }${note}"`),
      ).toEqual([]);
      expect(await labels(`"\${c.label}%{ if c.value == 1 }${note}"`)).toEqual([
        ["program[2].expression", "low", [expect.stringContaining("visit[1]")]],
      ]);
    });
  });

  it("leaves columns unchecked without a declaration or a literal name", async () => {
    expect(
      await findings(`param "customerId" { type = "text" }
table "customers" { from = file("customers.csv") }
var "v" {
  expression = lookup(customers, "anything", customerId.value, customerId.value)
}`),
    ).toEqual([]);
  });

  it("checks inline rows against the declared columns", async () => {
    expect(
      await findings(`table "t" {
  rows    = [{ code = "a", score = 1 }, { code = "b", score = "high", extra = true }, { code = "c" }]
  columns = { code = "text", score = "number" }
}`),
    ).toEqual([
      [
        "program[0].rows[1]",
        "low",
        [
          'table "t" does not declare a column "extra"; its columns are "code", "score"',
          'table "t" column "score" is number, but this row holds "high"',
        ],
      ],
    ]);
  });
});

describe("display", () => {
  it("exposes presented and nothing else", async () => {
    expect(
      await findings(`display "intro" {
  content = "Welcome."
}
var "v" { expression = intro.presented || intro.value == 1 }`),
    ).toEqual([
      [
        "program[1].expression",
        "low",
        [
          'expression references "intro.value" but display does not expose ".value"',
        ],
      ],
    ]);
  });
});

describe("a field of a value that has none", () => {
  const visit = (friday: string, saturday: string) => `${S1}
var "visit" {
  expression = S1.value == 1 ? ${friday} : ${saturday}
}
`;

  it("is reported in an expression, a condition and wording", async () => {
    expect(
      await findings(`${visit('"on Friday"', '"on Saturday"')}
var "day" { expression = visit.value.weekday }
display "open" {
  content = "Open \${visit.value.weekday}"
  when    = visit.value.weekend == true
}
var "band" { expression = S1.value.label }`),
    ).toEqual([
      [
        "program[2].expression",
        "low",
        [
          'a value that is text does not expose member "weekday": only a record has fields',
        ],
      ],
      [
        "program[3].content",
        "low",
        [
          'a value that is text does not expose member "weekday": only a record has fields',
        ],
      ],
      [
        "program[3].when",
        "low",
        [
          'a value that is text does not expose member "weekend": only a record has fields',
        ],
      ],
      [
        "program[4].expression",
        "low",
        [
          'a value that is a number does not expose member "label": only a record has fields',
        ],
      ],
    ]);
  });

  it("is not reported when the value is, or may be, a record that has it", async () => {
    for (const friday of ['{ label = "on Friday", weekend = false }', "null"])
      expect(
        await findings(`${visit(friday, '{ label = "on Saturday", weekend = true }')}
display "open" {
  content = "Open \${visit.value.label}"
  when    = visit.value.weekend == true
}
var "band" { expression = S1.selected.label }`),
      ).toEqual([]);
  });
});

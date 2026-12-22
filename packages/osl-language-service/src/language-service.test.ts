import { createLanguageService } from "./index.ts";
import { parse } from "@cdktf/hcl2json";
const parseOslDocument = (text: string) => parsePortable(text, {}, parse);
import { createTextIndex } from "@questra-ai/osl-core/source";
import { describe, expect, it } from "vitest";
import {
  completeOsl,
  definitionOsl,
  hoverOsl,
  parseOslDocument as parsePortable,
} from "./language-service.ts";

const VALID_HCL = `
metadata {
  name = "Smoke"
}

number "Q1" {
  prompt = "How old are you?"
  when   = session.locale == "en"
}

text "Q2" {
  when   = Q1.presented
  prompt = "Thanks"
}
`;

describe("parseOslDocument", () => {
  it("compiles valid HCL into a program and source scan", async () => {
    const doc = await parseOslDocument(VALID_HCL);
    expect(doc.program?.map((resource) => resource.kind)).toEqual([
      "metadata",
      "number",
      "text",
    ]);
    expect(doc.scan.map((block) => block.label ?? block.kind)).toEqual([
      "metadata",
      "Q1",
      "Q2",
    ]);
    expect(doc.diagnostics).toEqual([]);
  });

  it("maps verifier findings onto the offending attribute range", async () => {
    const text = `
text "Q1" {
  when   = MissingQuestion.presented
  prompt = "?"
}
`;
    const doc = await parseOslDocument(text);
    const diagnostic = doc.diagnostics.find((item) =>
      item.message.includes("MissingQuestion"),
    );
    expect(diagnostic?.source).toBe("osl-verify");
    expect(diagnostic?.range.start.line).toBe(2);
  });

  it("reports verifier diagnostics for undeclared identifiers and unknown functions", async () => {
    const text = `
text "S4a" {
  prompt = "State?"
}

var "Region" {
  type = "text"
  expression = regionFromState(S4a.value, Area.value)
}
`;
    const doc = await parseOslDocument(text);
    expect(
      doc.diagnostics
        .filter((item) => item.code === "low")
        .map((item) => [item.severity, item.message]),
    ).toEqual([
      [
        "error",
        'unknown function "regionFromState"\nexpression references undeclared identifier "Area"',
      ],
    ]);
  });

  it("reports unknown resource kinds and attributes from structural diagnostics", async () => {
    const text = `
metadata {
  name = "Smoke"
}

question "Q1" {
  prompt = "How old are you?"
}
`;
    const doc = await parseOslDocument(text);
    const unknownKind = doc.diagnostics.find(
      (item) => item.code === "unknown-kind",
    );
    expect(unknownKind?.message).toContain("question");
    expect(unknownKind?.severity).toBe("error");

    const textWithBadAttr = `
radio "Q1" {
  question = "Pick one"
  choices = {
    kind = "static"
    choices = [{ value = 1, label = "A" }]
  }
}
`;
    const attrDoc = await parseOslDocument(textWithBadAttr);
    const unknownAttr = attrDoc.diagnostics.find(
      (item) => item.code === "unknown-attribute",
    );
    expect(unknownAttr?.message).toContain("question");
    expect(unknownAttr?.severity).toBe("error");
  });

  it("names the element, nested block and attribute a schema error finds missing", async () => {
    const text = `
radio "AGE" {
  prompt  = "Age?"
  choices = [{ value = 1, label = "Young" }, { value = 2, label = "Old" }]
}

outcome "ageFull" {
  disposition = "overQuota"
}

quota "ageQuota" {
  outcome = ageFull
  cell "young" {
    when  = AGE.value == 1
    limit = 50
  }
  cell "old" {
    when = AGE.value == 2
  }
}
`;
    const doc = await parseOslDocument(text);
    const schema = doc.diagnostics.filter((item) => item.code === "schema");
    expect(schema.map((item) => item.message)).toEqual([
      'cell "old" of quota "ageQuota" has no usable limit: expected a nonnegative integer or { percent = 0 to 100 (up to six decimal places), of = quota.cell.limit }',
    ]);

    // A value the compiler cannot read is reported the same way.
    const unreadable = await parseOslDocument(
      text.replace("limit = 50", 'limit = "fifty"'),
    );
    expect(
      unreadable.diagnostics
        .filter((item) => item.code === "schema")
        .map((item) => item.message),
    ).toContain(
      'cell "young" of quota "ageQuota" has no usable limit: expected a nonnegative integer or { percent = 0 to 100 (up to six decimal places), of = quota.cell.limit }',
    );

    // An issue about a value the program has keeps the schema's own message.
    const option = await parseOslDocument(
      text.replace('disposition = "overQuota"', 'disposition = "full"'),
    );
    expect(
      option.diagnostics
        .filter((item) => item.code === "schema")
        .map((item) => item.message),
    ).toEqual([
      'Invalid option: expected one of "complete"|"screenOut"|"overQuota"',
      'cell "old" of quota "ageQuota" has no usable limit: expected a nonnegative integer or { percent = 0 to 100 (up to six decimal places), of = quota.cell.limit }',
    ]);
  });

  it("maps HCL parser line/column errors to the reported source location", async () => {
    const text = `
metadata {
  name = "Bad"
}

var "Broken" {
  type = "number"
  expression = Choices.filter(c => c.enabled).map(c => c.value)
}
`;
    const doc = await parseOslDocument(text);
    const diagnostic = doc.diagnostics[0];
    expect(diagnostic?.source).toBe("osl-hcl");
    expect(diagnostic?.code).toBe("parse");
    expect(diagnostic?.range.start.line).toBe(
      positionOf(text, "Choices.filter").line,
    );
    expect(diagnostic?.range.start.character).toBeGreaterThan(20);
  });

  it("places a quoted outcome or skip destination at its value", async () => {
    const text = `outcome "done" {
  disposition = "complete"
}
terminate "stop" {
  outcome = "done"
}
`;
    const doc = await parseOslDocument(text);
    expect(doc.diagnostics).toEqual([
      {
        range: {
          start: positionOf(text, '"done"\n}'),
          end: { line: 4, character: 18 },
        },
        severity: "error",
        source: "osl-hcl",
        code: "parse",
        message:
          "HCL compile error: survey.osl:5,13-19: outcome must name a declared outcome without quotes, for example `outcome = screenedOut`",
      },
    ]);
  });

  it("navigates from an outcome reference and a skip destination to their declarations", async () => {
    const text = `outcome "done" {
  disposition = "complete"
}
skip "jump" {
  to = closing
}
display "closing" {
  content = "Bye"
}
terminate "stop" {
  outcome = done
}
`;
    const doc = await parseOslDocument(text);
    expect(doc.diagnostics).toEqual([]);
    expect(
      definitionOsl(doc, positionOf(text, "done\n}"))?.range.start,
    ).toEqual({ line: 0, character: 9 });
    expect(
      definitionOsl(doc, positionOf(text, "closing\n}"))?.range.start,
    ).toEqual({ line: 6, character: 9 });
  });
});

describe("completeOsl", () => {
  it("suggests resource kinds at top level", async () => {
    const doc = await parseOslDocument("\n");
    const completions = completeOsl(doc, { line: 0, character: 0 });
    const labels = completions.map((item) => item.label);
    expect(labels).toContain("radio");
    expect(labels).toContain("checkbox");
    expect(labels).toContain("text");
    expect(labels).toContain("radioGrid");
    expect(labels).toContain("checkboxGrid");
    expect(labels).toContain("numberGrid");
    expect(labels).toContain("textGrid");
    expect(labels).toContain("maxdiff");
    expect(labels).toContain("conjoint");
    expect(labels).toContain("pick");
  });

  it("suggests missing attributes inside a radio block", async () => {
    const text = `radio "Q1" {\n  \n}`;
    const doc = await parseOslDocument(text);
    const completions = completeOsl(doc, { line: 1, character: 2 });
    expect(completions.map((item) => item.label)).toEqual(
      expect.arrayContaining(["prompt", "choices", "when"]),
    );
  });

  it("suggests in-scope identifiers inside expressions", async () => {
    const doc = await parseOslDocument(VALID_HCL);
    const position = positionOf(VALID_HCL, "Q1.presented");
    const completions = completeOsl(doc, position);
    expect(completions.map((item) => item.label)).toContain("Q1");
    expect(completions.map((item) => item.label)).toContain("contains");
    expect(completions.map((item) => item.label)).not.toContain(
      "regionFromState",
    );
  });
});

describe("quota cells", () => {
  const text = `radio "S2" {
  prompt  = "Gender?"
  choices = [{ value = 1, label = "Male" }, { value = 2, label = "Female" }]
}
quota "gender" {
  cell "male" {
    when  = S2.value == 1
    limit = 500
  }
}
var "routed" {
  expression = gender.male.full
}
`;
  it("offers each cell and the matched cells, and describes a cell", async () => {
    const doc = await parseOslDocument(text);
    expect(doc.diagnostics).toEqual([]);
    const at = positionOf(text, "male.full");
    expect(
      completeOsl(doc, at).map((item) => [item.label, item.detail]),
    ).toEqual([
      ["male", "{ full: boolean, limit: integer }"],
      [
        "cells",
        expect.stringMatching(/^Array<string> — The names of the cells/),
      ],
    ]);
    expect(
      hoverOsl(doc, { line: at.line, character: at.character + 1 })?.contents
        .value,
    ).toBe(
      "**gender.male** → { full: boolean, limit: integer }\n\nQuota cell. `.limit` is the planned integer target. `.full` is true once the cell has reached its `limit`.",
    );
  });
});

describe("outcome references", () => {
  const text = `metadata {
  name = "Outcomes"
  defaultOutcomes = {
    screenOut = { message = "Thank you for your time." }
    
  }
}
outcome "quotaFull" {
  disposition = "overQuota"
}
outcome "underage" {
  disposition = "screenOut"
}
radio "S1" {
  prompt  = "Age band?"
  choices = [{ value = 1, label = "Under 18", terminate = { outcome = underage } }, { value = 2, label = "18 or over" }]
}
terminate "S1_out" {
  outcome = complete
}
quota "bands" {
  outcome = quotaFull
  cell "older" {
    when  = S1.value == 2
    limit = 100
  }
}
`;
  /** The labels and details offered at the end of `needle`. */
  const offered = async (needle: string, source = text) => {
    const doc = await parseOslDocument(source);
    const at = createTextIndex(source).positionAt(
      source.indexOf(needle) + needle.length,
    );
    return completeOsl(doc, at).map((item) => [item.label, item.detail]);
  };
  const hover = async (needle: string, source = text) => {
    const doc = await parseOslDocument(source);
    const at = positionOf(source, needle);
    return hoverOsl(doc, { line: at.line, character: at.character + 1 })
      ?.contents.value;
  };

  it("offers the declared outcomes and the built-in ones", async () => {
    const all = [
      ["quotaFull", "outcome (overQuota)"],
      ["underage", "outcome (screenOut)"],
      ["screenOut", "built-in outcome (screenOut)"],
      ["complete", "built-in outcome (complete)"],
      ["overQuota", "built-in outcome (overQuota)"],
    ];
    expect(await offered("  outcome = ")).toEqual(all);
    expect(await offered("terminate = { outcome = ")).toEqual(all);
    expect(await offered('quota "bands" {\n  outcome = ')).toEqual([
      ["quotaFull", "outcome (overQuota)"],
      ["overQuota", "built-in outcome (overQuota)"],
    ]);
  });

  it("offers the built-in outcomes as defaultOutcomes keys, and label and message in each", async () => {
    const outcomes = [
      ["screenOut", "built-in outcome"],
      ["complete", "built-in outcome"],
      ["overQuota", "built-in outcome"],
    ];
    expect(await offered('Thank you for your time." }\n    ')).toEqual(
      outcomes,
    );
    expect(
      await offered(
        'Thank you for your time." }\n    co',
        text.replace("}\n    \n", "}\n    co\n"),
      ),
    ).toEqual([["complete", "built-in outcome"]]);
    expect(await offered("screenOut = { ")).toEqual([
      ["label", "plain text"],
      ["message", "content"],
    ]);
    expect(
      await offered('defaultOutcomes = {\n    screenOut = { message = "'),
    ).toEqual(expect.not.arrayContaining([["label", "plain text"]]));
  });

  it("describes a built-in outcome where it is named and where metadata words it", async () => {
    const doc = await parseOslDocument(text);
    expect(doc.diagnostics).toEqual([]);
    expect(await hover("complete\n}")).toBe(
      '**complete** — built-in outcome\n\nDisposition `complete`. A respondent who finishes the survey without an earlier outcome ends with it, as does a terminate that names `complete`.\n\nIts wording is in `metadata`: `defaultOutcomes = { complete = { label = "…", message = "…" } }`. An exit closes with its own `message`, else that default message, else the host\'s wording; a declared outcome whose disposition is `complete` and that has no message of its own closes with that default message too.',
    );
    expect(await hover("screenOut = {")).toMatch(
      /^\*\*defaultOutcomes\.screenOut\*\* — built-in outcome\n\nDisposition `screenOut`\./,
    );
    expect(await hover('message = "Thank you for your time')).toMatch(
      /^\*\*defaultOutcomes\.screenOut\.message\*\*\n\nThe closing text/,
    );
  });

  it("points an outcome named after a built-in one to metadata.defaultOutcomes", async () => {
    const source = `${text}outcome "overQuota" {\n  disposition = "overQuota"\n}\n`;
    const doc = await parseOslDocument(source);
    expect(doc.diagnostics.map((d) => [d.code, d.message])).toEqual([
      [
        "low",
        'outcome "overQuota" is built in: every survey has the outcomes `screenOut`, `complete` and `overQuota` without declaring them. Give its wording in `metadata` as `defaultOutcomes = { overQuota = { message = "…" } }`, or give this outcome another name to count these exits separately',
      ],
    ]);
    expect(await hover('overQuota" {\n  disposition', source)).toMatch(
      /^\*\*overQuota\*\*\n\n`overQuota` is a built-in outcome, and is never declared\. Give its wording in `metadata`: `defaultOutcomes = \{ overQuota = \{ message = "…" \} \}`\./,
    );
  });

  it("offers progressBar object keys and hover docs for progressBar and allowBack", async () => {
    const source = `metadata {
  name        = "Study"
  progressBar = {
    position = "top"
    
  }
  allowBack   = true
}
`;
    const doc = await parseOslDocument(source);
    expect(doc.diagnostics).toEqual([]);
    const completions = completeOsl(
      doc,
      positionOf(source, 'position = "top"\n    '),
    ).map((item) => [item.label, item.detail]);
    expect(completions).toEqual([
      ["position", '"top" | "bottom"'],
      ["showPercentage", "boolean"],
    ]);
    expect(
      hoverOsl(doc, positionOf(source, 'position = "top"'))?.contents.value,
    ).toMatch(/^\*\*progressBar\.position\*\*\n\nWhere the progress bar sits/);
    expect(
      hoverOsl(doc, positionOf(source, "allowBack   = true"))?.contents.value,
    ).toMatch(/return to earlier pages/);
  });
});

describe("hoverOsl", () => {
  it("shows resource-kind documentation", async () => {
    const doc = await parseOslDocument(VALID_HCL);
    const hover = hoverOsl(doc, positionOf(VALID_HCL, 'number "Q1"'));
    expect(hover?.contents.value).toContain("Number input");
  });
});

describe("definitionOsl", () => {
  it("jumps from an identifier reference to its declaration label", async () => {
    const doc = await parseOslDocument(VALID_HCL);
    const location = definitionOsl(doc, positionOf(VALID_HCL, "Q1.presented"));
    expect(location?.range.start.line).toBe(5);
    expect(location?.range.start.character).toBe(8);
  });

  it("treats a name written in another case as another name", async () => {
    const text = VALID_HCL.replace("Q1.presented", "q1.presented");
    const doc = await parseOslDocument(text);
    expect(
      doc.diagnostics.map((item) => [item.severity, item.code, item.message]),
    ).toEqual([
      [
        "error",
        "low",
        'expression references undeclared identifier "q1"; names are case-sensitive, and "Q1" is declared',
      ],
    ]);
    expect(
      definitionOsl(doc, positionOf(text, "q1.presented")),
    ).toBeUndefined();
  });
});

function positionOf(text: string, needle: string) {
  const offset = text.indexOf(needle);
  if (offset === -1) throw new Error(`Could not find ${needle}`);
  return createTextIndex(text).positionAt(offset);
}

describe("session and file members", () => {
  const text = `var "mobile" {
  expression = session.device.type == "mobile" && session.locale == "fr"
}
display "terms" {
  content = "\${file("terms.txt").text} ![Logo](\${file("logo.png").url})"
}
`;
  it("offers and describes exactly the session fields", async () => {
    const doc = await parseOslDocument(text);
    expect(doc.diagnostics).toEqual([]);
    const root = positionOf(text, "device.type");
    expect(completeOsl(doc, root).map((item) => item.label)).toEqual([
      "device",
      "locale",
      "elapsedSeconds",
    ]);
    const device = positionOf(text, "type ==");
    expect(
      completeOsl(doc, device).map((item) => [item.label, item.detail]),
    ).toEqual([
      ["type", "session.device.type -> string"],
      ["os", "session.device.os -> string"],
      ["browser", "session.device.browser -> string"],
    ]);
    expect(
      hoverOsl(doc, { line: device.line, character: device.character + 1 })
        ?.contents.value,
    ).toBe(
      '**session.device.type -> string**\n\nThe kind of device the respondent is using: `"desktop"`, `"tablet"` or `"mobile"`.',
    );
    const locale = positionOf(text, "locale ==");
    expect(
      hoverOsl(doc, { line: locale.line, character: locale.character + 1 })
        ?.contents.value,
    ).toContain("**session.locale -> string**");
  });

  it("offers and describes the members a file is read through", async () => {
    const doc = await parseOslDocument(text);
    const member = positionOf(text, "text}");
    expect(completeOsl(doc, member).map((item) => item.label)).toEqual([
      "url",
      "text",
      "json",
    ]);
    expect(
      hoverOsl(doc, { line: member.line, character: member.character + 1 })
        ?.contents.value,
    ).toBe(
      "**file(…).text**\n\nThe file's contents as text, for piping a passage kept in a file.",
    );
  });
});

it("completes calendar periods, resolves quota cells and pinpoints invalid bases", async () => {
  const source = `quota "caps" {
  period = "week"
  cell "z" {
    when = true
    limit = { percent = 8, of = base.bad.limit }
  }
  cell "a" {
    when = true
    limit = 80
  }
}
quota "base" {
  cell "all" {
    when = true
    limit = 1000
  }
}`;
  const doc = await parseOslDocument(source);
  expect(doc.diagnostics).toEqual([
    {
      code: "low",
      severity: "error",
      source: "osl-verify",
      message: 'Expected a visible quota cell limit, found "base.bad.limit".',
      range: {
        start: { line: 4, character: 32 },
        end: { line: 4, character: 46 },
      },
    },
  ]);
  expect(completeOsl(doc, { line: 1, character: 12 })).toContainEqual(
    expect.objectContaining({
      label: "quarter",
      insertText: '"quarter"',
      replacementRange: {
        start: { line: 1, character: 11 },
        end: { line: 1, character: 17 },
      },
    }),
  );
  expect(hoverOsl(doc, { line: 1, character: 4 })?.contents.value).toContain(
    "ISO week",
  );
  expect(hoverOsl(doc, { line: 4, character: 6 })?.contents.value).toContain(
    "halves up",
  );
  expect(
    completeOsl(doc, { line: 4, character: 14 }).map((c) => c.label),
  ).toEqual(["percent", "of"]);
  expect(
    completeOsl(doc, { line: 4, character: 32 }).map((c) => c.label),
  ).toEqual(["caps.a.limit", "base.all.limit"]);
  const fixed = await parseOslDocument(source.replace("base.bad", "base.all"));
  expect(fixed.diagnostics).toEqual([]);
  expect(
    definitionOsl(fixed, { line: 4, character: 38 })?.range.start.line,
  ).toBe(12);
  expect(hoverOsl(fixed, { line: 4, character: 43 })?.contents.value).toContain(
    "integer",
  );
});

it("renames only the owning quota or its referenced cell, including template reads", async () => {
  const source = `quota "base" {
    cell "all" {
      when = true
      limit = 1000
    }
  }
  quota "other" {
    cell "all" {
      when = !base.all.full
      limit = { percent = 8, of = base.all.limit }
    }
  }
  # base.all.limit
  display "note" {
    content = "base.all.limit = \${base.all.limit}, literal $\${base.all.limit}"
  }`;
  const service = createLanguageService(parse);
  expect((await service.diagnostics(source)).diagnostics).toEqual([]);
  const at = source.indexOf("all.limit");
  const edits = service.quotaRename(source, at, "weekly")!.spans;
  expect(edits).toHaveLength(4);
  expect(service.references(source, at)).toHaveLength(4);
  expect(service.quotaRename(source, at, "cells")).toBeUndefined();
  expect(service.quotaRename(source, at - 3, "other")).toBeUndefined();
  expect(service.quotaRename(source, at - 3, "pool")?.spans).toHaveLength(4);
  let result = source;
  for (const { start, end } of edits.sort((a, b) => b.start - a.start))
    result = result.slice(0, start) + "weekly" + result.slice(end);
  expect(result).toContain("of = base.weekly.limit");
  expect(result).toContain(
    'content = "base.all.limit = ${base.weekly.limit}, literal $${base.all.limit}"',
  );
  expect((await service.diagnostics(result)).diagnostics).toEqual([]);
});

describe("the analysis of an open document", () => {
  const survey = (id: string) => `number "${id}" {
  prompt = "How many?"
}
var "Copy" {
  expression = ${id}.value
}
var "Again" {
  expression = Copy.value
}`;
  // The type of a var without a declared one is only known after a check.
  const typed = (
    service: ReturnType<typeof createLanguageService>,
    text: string,
  ) =>
    service
      .hover(text, text.lastIndexOf("value") + 1)!
      .markdown.includes("→ number");

  it("outlasts checks of other documents, until the document closes", async () => {
    const service = createLanguageService(parse);
    const first = survey("Visits");
    await service.diagnostics(first, { document: "first" });
    for (let edit = 0; edit < 12; edit++)
      await service.diagnostics(survey(`Edit${edit}`), { document: "second" });
    expect(typed(service, first)).toBe(true);
    service.close("first");
    expect(typed(service, first)).toBe(false);
  });

  it("is not replaced by a slower check of older text", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const older = survey("Older");
    const service = createLanguageService(async (name, text) => {
      if (text.includes("Older")) await held;
      return parse(name, text);
    });
    const slow = service.diagnostics(older, { document: "first" });
    const newer = survey("Newer");
    await service.diagnostics(newer, { document: "first" });
    release();
    await slow;
    for (let other = 0; other < 12; other++)
      await service.diagnostics(survey(`Other${other}`));
    expect(typed(service, newer)).toBe(true);
    expect(typed(service, older)).toBe(false);
  });
});

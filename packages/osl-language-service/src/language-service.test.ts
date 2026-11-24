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
      ["male", "{ full: boolean }"],
      [
        "cells",
        expect.stringMatching(/^Array<string> — The names of the cells/),
      ],
    ]);
    expect(
      hoverOsl(doc, { line: at.line, character: at.character + 1 })?.contents
        .value,
    ).toBe(
      "**gender.male** → { full: boolean }\n\nQuota cell. `.full` is true once the cell has reached its `limit`.",
    );
  });
});

describe("outcome references", () => {
  const text = `outcome "screenOut" {
  message = "Thank you for your time."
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
  const offered = async (needle: string) => {
    const doc = await parseOslDocument(text);
    const at = createTextIndex(text).positionAt(
      text.indexOf(needle) + needle.length,
    );
    return completeOsl(doc, at).map((item) => [item.label, item.detail]);
  };

  it("offers the declared outcomes and the built-ins the survey does not declare", async () => {
    const all = [
      ["screenOut", "built-in outcome, declared (screenOut)"],
      ["quotaFull", "outcome (overQuota)"],
      ["underage", "outcome (screenOut)"],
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

  it("describes a built-in outcome where it is named, and a declared one where it is declared", async () => {
    const doc = await parseOslDocument(text);
    expect(doc.diagnostics).toEqual([]);
    const at = positionOf(text, "complete\n}");
    expect(
      hoverOsl(doc, { line: at.line, character: at.character + 2 })?.contents
        .value,
    ).toBe(
      '**complete** — built-in outcome\n\nDisposition `complete`. A respondent who finishes the survey without a terminate ends with it, as does a terminate that names `complete`.\n\nThis survey does not declare it, so it has no message of its own: an exit\'s own `message` is shown, or else the host\'s wording. Declare `outcome "complete" { message = "…" }` to give every exit that ends with it this wording.',
    );
    const declared = positionOf(text, 'screenOut" {');
    expect(
      hoverOsl(doc, { line: declared.line, character: declared.character + 2 })
        ?.contents.value,
    ).toMatch(
      /^\*\*screenOut\*\*\n\nDeclares the built-in outcome `screenOut`: its `label` and `message` are the survey's default wording/,
    );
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

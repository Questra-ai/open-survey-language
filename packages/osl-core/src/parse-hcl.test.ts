import { describe, expect, it } from "vitest";
import { ProgramSchema } from "./types.ts";
import { compileHcl, scanProgramSource, scanTopLevelBlocks } from "./index.ts";
import { escapeHtmlAttributeQuotes } from "./parse-hcl/repair.ts";

describe("scanTopLevelBlocks", () => {
  it("captures top-level blocks in document order", () => {
    const src = `
metadata {
  name = "Test"
}

text "A1" {
  section = "screener"
  prompt  = "?"
}

text "A2" {
  section = "main"
  prompt  = "?"
}
`;
    const blocks = scanTopLevelBlocks(src);
    expect(
      blocks.map((b) => `${b.kind}${b.label ? `:${b.label}` : ""}`),
    ).toEqual(["metadata", "text:A1", "text:A2"]);
  });

  it("skips block keywords inside strings and comments", () => {
    const src = `
# text "Fake" {}
text "Q1" {
  prompt = "text \\"Q9\\" { fake } in string"
}
`;
    const blocks = scanTopLevelBlocks(src);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.kind).toBe("text");
    expect(blocks[0]!.label).toBe("Q1");
  });

  it("does not match attribute identifiers as blocks", () => {
    const src = `
metadata {
  locale = "en-US"
  name   = "X"
}
`;
    const blocks = scanTopLevelBlocks(src);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.kind).toBe("metadata");
  });

  it("treats `section` / `page` as attribute names, not block kinds", () => {
    // They're plain string attributes on any resource — no block-form kind exists.
    const src = `
metadata { name = "X" }
text "A1" {
  section = "screener"
  page    = "intro"
  prompt  = "?"
}
`;
    const blocks = scanTopLevelBlocks(src);
    expect(blocks.map((b) => b.kind)).toEqual(["metadata", "text"]);
  });
});

describe("scanProgramSource", () => {
  it("captures source ranges and direct attributes for top-level blocks", () => {
    const src = `
metadata {
  name = "Test"
}

text "A1" {
  section = "screener"
  prompt  = "?"
}
`;
    const blocks = scanProgramSource(src);
    expect(blocks.map((b) => b.kind)).toEqual(["metadata", "text"]);

    const ask = blocks[1]!;
    expect(ask.label).toBe("A1");
    expect(ask.range.start.line).toBe(5);
    expect(ask.range.end.line).toBe(8);
    expect(ask.kindRange.start.character).toBe(0);
    expect(ask.labelRange?.start.character).toBe(6);
    expect(ask.attributes.map((a) => a.key)).toEqual(["section", "prompt"]);
    expect(
      ask.attributes.find((a) => a.key === "prompt")?.range.start.line,
    ).toBe(7);
  });

  it("does not report nested object keys as block attributes", () => {
    const src = `
checkbox "A1" {
  prompt  = "?"
  choices = [{ value = 1, label = "A" }]
}
`;
    const [ask] = scanProgramSource(src);
    expect(ask?.attributes.map((a) => a.key)).toEqual(["prompt", "choices"]);
  });

  it("skips comments and strings while finding the matching block brace", () => {
    const src = `
text "A1" {
  # }
  prompt = "literal } brace"
}

terminate "End" {
  code = "done"
}
`;
    const blocks = scanProgramSource(src);
    expect(blocks.map((b) => `${b.kind}:${b.label}`)).toEqual([
      "text:A1",
      "terminate:End",
    ]);
    expect(blocks[0]?.range.end.line).toBe(4);
  });
});

describe("compileHcl", () => {
  it("preserves interleaved order across kinds", async () => {
    const hcl = `
metadata { name = "X" }
text "A1" {
  page = Screener.id
  prompt  = "?"
}
text "A2" {
  page = Main.id
  prompt  = "?"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const kinds = r.program!.map((p) => p.kind);
    expect(kinds).toEqual(["metadata", "text", "text"]);
    const texts = r.program!.filter((p) => p.kind === "text") as Array<{
      kind: "text";
      name: string;
      page?: { name: string };
    }>;
    expect(texts.map((a) => a.page?.name)).toEqual(["Screener", "Main"]);
  });

  it("reads native page references as typed relationships", async () => {
    const hcl = `
text "Q1" {
  page = Intro.id
  prompt  = "?"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const ask = r.program!.find((p) => p.kind === "text") as
      { page?: { name: string } } | undefined;
    expect(ask?.page).toEqual({
      kind: "resourceReference",
      targetKind: "page",
      name: "Intro",
    });
  });

  it("accepts bare-HCL runtime refs on `when`", async () => {
    const hcl = `
text "Q3" {
  prompt = "?"
}

text "Q4" {
  when   = Q3.presented
  prompt = "?"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const q4 = r.program!.find(
      (p) => p.kind === "text" && (p as { name: string }).name === "Q4",
    ) as { when?: string } | undefined;
    expect(q4?.when).toBe("Q3.presented");
  });

  it("reads a recording's limits and opt-out from the element", async () => {
    const hcl = `
recording "Q43" {
  prompt     = "Record a short recap."
  audioOnly  = true
  minSeconds = 30
  maxSeconds = 60
  optOut     = [{ value = "tech", label = "I cannot record" }]
  messages   = { range = "Record between 30 and 60 seconds." }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    expect(ProgramSchema.parse(r.program)).toEqual([
      {
        kind: "recording",
        name: "Q43",
        prompt: "Record a short recap.",
        audioOnly: true,
        minSeconds: 30,
        maxSeconds: 60,
        optOut: [{ value: "tech", label: "I cannot record" }],
        messages: { range: "Record between 30 and 60 seconds." },
      },
    ]);
  });

  it("accepts function-call expressions on `when`", async () => {
    const hcl = `
checkbox "S1" {
  prompt  = "?"
  choices = [
    { value = 1, label = "A" },
    { value = 2, label = "B" }
  ]
}

text "S2" {
  when   = contains(S1, 1) && length(S1) > 0
  prompt = "?"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const s2 = r.program!.find(
      (p) => p.kind === "text" && (p as { name: string }).name === "S2",
    ) as { when?: string } | undefined;
    expect(s2?.when).toBe("contains(S1, 1) && length(S1) > 0");
  });

  it("accepts quoted-literal expressions and reads them as string literal source", async () => {
    // `default = "fallback"` → the param's default becomes the
    // string-literal expression `"fallback"`.
    const hcl = `
param "PID" {
  type    = "text"
  from    = { kind = "queryString", key = "pid" }
  default = "fallback"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const recv = r.program!.find((p) => p.kind === "param") as
      { default?: string } | undefined;
    expect(recv?.default).toBe('"fallback"');
  });

  it("preserves native HCL templates in Content (prompt) verbatim", async () => {
    // `${...}` inside a quoted Content string is preserved as-is for
    // runtime substitution; we don't strip or escape it.
    const hcl = `
number "S1" {
  prompt = "What is your age?"
  integer = true
}

text "S2" {
  prompt = "You said ${"$"}{S1.value}, continue?"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const s2 = r.program!.find(
      (p) => p.kind === "text" && (p as { name: string }).name === "S2",
    ) as { prompt?: string } | undefined;
    expect(s2?.prompt).toBe("You said ${S1.value}, continue?");
  });

  it("preserves order inside forEach.body via native nested blocks", async () => {
    const hcl = `
forEach "loop" {
  over = Q1.selected
  as   = "brand"

  number "rating" {
    prompt = "Rate ?"
    integer = true
  }

  text "reason" {
    when   = rating.value <= 2
    prompt = "Why ?"
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const loop = r.program![0] as { kind: "forEach"; body: unknown[] };
    expect(loop.kind).toBe("forEach");
    expect(loop.body.length).toBe(2);
    expect((loop.body[0] as { name: string }).name).toBe("rating");
    expect((loop.body[1] as { name: string; when?: string }).when).toBe(
      "rating.value <= 2",
    );
  });

  it("parses group with randomize and nested asks", async () => {
    const hcl = `
group "TourismBlock" {
  randomize = "flip"

  checkbox "Q18" {
    prompt = "Benefits?"
    max    = 3
    choices = [
        { value = 1, label = "A" },
        { value = 2, label = "B" }
      ]
  }

  checkbox "Q19" {
    prompt = "Issues?"
    max    = 3
    choices = [
        { value = 1, label = "X" },
        { value = 2, label = "Y" }
      ]
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const g = r.program![0] as {
      kind: "group";
      name: string;
      randomize?: unknown;
      body: Array<{ kind: string; name: string }>;
    };
    expect(g.kind).toBe("group");
    expect(g.name).toBe("TourismBlock");
    expect(g.randomize).toBe("flip");
    expect(g.body.map((b) => b.name)).toEqual(["Q18", "Q19"]);
  });

  it("accepts `over = condition ? source : null` for whole-loop gating", async () => {
    const hcl = `
forEach "loop" {
  over = Q0.value == 1 ? Q1.selected : null
  as   = "brand"

  number "rating" {
    prompt = "Rate?"
    integer = true
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const loop = r.program![0] as {
      kind: "forEach";
      over: string;
      as: string;
    };
    expect(loop.kind).toBe("forEach");
    expect(loop.as).toBe("brand");
    expect(loop.over).toContain("Q1.selected");
    expect(loop.over).toContain("null");
  });

  it("accepts `over = [for x in source : x if pred]` for per-item filtering", async () => {
    const hcl = `
forEach "loop" {
  over = [for c in Q1.selected : c if c.value != 99]
  as   = "brand"

  number "rating" {
    prompt = "Rate?"
    integer = true
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const loop = r.program![0] as {
      kind: "forEach";
      over: string;
      as: string;
    };
    expect(loop.kind).toBe("forEach");
    expect(loop.over).toContain("for");
    expect(loop.over).toContain("Q1.selected");
  });

  it("preserves cross-kind document order inside forEach.body", async () => {
    // `display` before `radio` before `text` — proves the recursive
    // scanner recovers ordering across heterogeneous kinds inside a loop,
    // the same way the top-level scanner does across the program.
    const hcl = `
forEach "loop" {
  over = items
  as   = "item"

  display "intro" {
    content = "Round \${loopIndex}"
  }

  radio "rating" {
    prompt  = "Rate?"
    choices = [
      { value = 1, label = "Poor" },
      { value = 2, label = "Good" }
    ]
  }

  text "reason" {
    when   = rating.value <= 1
    prompt = "Why?"
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const loop = r.program![0] as {
      kind: "forEach";
      body: Array<{ kind: string; name: string }>;
    };
    expect(loop.body.map((b) => `${b.kind}:${b.name}`)).toEqual([
      "display:intro",
      "radio:rating",
      "text:reason",
    ]);
  });

  it("keeps template-expression string literals from corrupting forEach body scanning", async () => {
    const hcl = `
number "S7" {
  integer = true
  prompt = "\${S2.value == 5 ? "For about how many years have you been in your current position?" : "How many years have you been in practice? If less than a year, please enter \\"0\\"."}"
}

forEach "A2_loop" {
  over = A2_sets.tasks
  as   = "claim"

  display "A2_intro" {
    when    = loopIndex == 0
    content = "Next, we'd like you to compare benefits."
  }

  maxdiff "A2" {
    prompt     = "Least or most important?"
    set        = claim
    items      = [{ value = 1, label = "Claim 1" }, { value = 2, label = "Claim 2" }]
    mostLabel  = "Most important"
    leastLabel = "Least important"
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    expect(r.program?.map((resource) => resource.kind)).toEqual([
      "number",
      "forEach",
    ]);
    const loop = r.program![1] as {
      kind: "forEach";
      body: Array<{ kind: string; name: string }>;
    };
    expect(loop.body.map((b) => `${b.kind}:${b.name}`)).toEqual([
      "display:A2_intro",
      "maxdiff:A2",
    ]);
  });

  it("supports nested forEach (loop-in-loop)", async () => {
    const hcl = `
forEach "outer" {
  over = products
  as   = "product"

  display "header" {
    content = "\${product.label}"
  }

  forEach "inner" {
    over = product.claims
    as   = "claim"

    number "rating" {
      prompt = "Rate \${claim.label}"
      integer = true
    }
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const outer = r.program![0] as {
      kind: "forEach";
      name: string;
      body: Array<{
        kind: string;
        name: string;
        body?: Array<{ name: string }>;
      }>;
    };
    expect(outer.kind).toBe("forEach");
    expect(outer.name).toBe("outer");
    expect(outer.body.map((b) => b.kind)).toEqual(["display", "forEach"]);
    const inner = outer.body[1]!;
    expect(inner.name).toBe("inner");
    expect(inner.body?.map((b) => b.name)).toEqual(["rating"]);
  });

  it("keeps top-level and forEach-body label cursors independent", async () => {
    // A `radio "Q1"` at the top level and a `radio "Q1"` inside a forEach
    // body must be drawn from independent hcl2json subtrees. Per-frame
    // cursors guarantee neither cursor advances the other.
    const hcl = `
radio "Q1" {
  prompt  = "Top-level Q1"
  choices = [
    { value = 1, label = "Yes" }
  ]
}

forEach "loop" {
  over = items
  as   = "item"

  radio "Q1" {
    prompt  = "Loop-body Q1: \${item.label}"
    choices = [
      { value = 10, label = "Loop-A" }
    ]
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const top = r.program![0] as { kind: string; name: string; prompt: string };
    expect(top.kind).toBe("radio");
    expect(top.prompt).toBe("Top-level Q1");
    const loop = r.program![1] as {
      kind: "forEach";
      body: Array<{ kind: string; name: string; prompt: string }>;
    };
    expect(loop.body[0]!.prompt).toBe("Loop-body Q1: ${item.label}");
  });

  it("parses `autoSet = { when = ..., value = ... }` on input resources using bare expressions", async () => {
    const hcl = `
number "CNTMJR" {
  prompt = "?"
  integer = true
}

radio "Q1H" {
  prompt  = "Which one was the primary reason?"
  choices = [
    { value = 1, label = "Coverage" },
    { value = 2, label = "Cost" }
  ]
  autoSet = { when = CNTMJR.value < 2, value = Q1_NEW[0] }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const q1h = r.program!.find(
      (p) => p.kind === "radio" && (p as { name: string }).name === "Q1H",
    ) as { autoSet?: { when: string; value: string } } | undefined;
    expect(q1h?.autoSet).toEqual({
      when: "CNTMJR.value < 2",
      value: "Q1_NEW[0]",
    });
  });

  it("parses quota cells, the optional outcome reference and the quota's own when", async () => {
    const r = await compileHcl(`
outcome "quotaFull" { disposition = "overQuota" }

quota "productCell" {
  when    = S0A.value == 1
  outcome = quotaFull

  cell "powder" {
    when  = contains(Q0A.value, 1)
    limit = 320
  }
  cell "creamSoft" {
    when  = contains(Q0A.value, 2)
    limit = 0
  }
}
`);
    expect(r.error).toBeUndefined();
    const quota = ProgramSchema.parse(r.program)[1];
    expect(quota).toEqual({
      kind: "quota",
      name: "productCell",
      when: "S0A.value == 1",
      outcome: "quotaFull",
      cells: expect.arrayContaining([
        { name: "powder", when: "contains(Q0A.value, 1)", limit: 320 },
        { name: "creamSoft", when: "contains(Q0A.value, 2)", limit: 0 },
      ]),
    });
  });

  it("requires a limit on every quota cell and a cell block in every quota", async () => {
    const missing = await compileHcl(`
quota "q" {
  cell "a" { when = true }
}
`);
    expect(missing.error).toBeUndefined();
    const validated = ProgramSchema.safeParse(missing.program);
    expect(validated.success).toBe(false);
    if (!validated.success)
      expect(validated.error.issues.map((i) => i.path)).toEqual([
        [0, "cells", 0, "limit"],
      ]);

    for (const body of ["", 'bucket "a" {\n when = true\n target = 5\n}']) {
      const r = await compileHcl(`quota "q" {\n${body}\n}`);
      expect(r.error).toContain(
        'quota "q" must declare at least one `cell "..." { ... }` block',
      );
    }
    const unknown = await compileHcl(`
quota "q" {
  cell "a" {
    when = true
    limit = 5
    max = 10
  }
}
`);
    expect(unknown.error).toContain(
      'Unknown attribute "max" on quota cell "a"',
    );
  });

  it("rejects quota cells that share a name or are named cells", async () => {
    const r = await compileHcl(`
quota "q" {
  cell "cells" {
    when  = true
    limit = 1
  }
}
`);
    const validated = ProgramSchema.safeParse(r.program);
    expect(validated.success).toBe(false);
    if (!validated.success)
      expect(validated.error.issues.map((i) => [i.path, i.message])).toEqual([
        [
          [0, "cells", 0, "name"],
          'a quota cell cannot be named "cells": `<quota>.cells` lists the cells a respondent matched',
        ],
      ]);
  });

  it("reads outcome and skip destinations as references, never quoted names", async () => {
    const ok = await compileHcl(`
outcome "underage" { disposition = "screenOut" }
terminate "S1_out" { outcome = underage }
skip "afterQ5" { to = Q9 }
`);
    expect(ok.error).toBeUndefined();
    expect(ok.program).toMatchObject([
      {},
      { kind: "terminate", outcome: "underage" },
      { kind: "skip", to: "Q9" },
    ]);

    const quotedOutcome = await compileHcl(
      'outcome "underage" { disposition = "screenOut" }\nterminate "S1_out" { outcome = "underage" }',
    );
    expect(quotedOutcome.error).toBe(
      "HCL compile error: " +
        "survey.osl:2,32-42: outcome must name a declared outcome without quotes, for example `outcome = screenedOut`",
    );
    const quotedTo = await compileHcl('skip "afterQ5" { to = "Q9" }');
    expect(quotedTo.error).toBe(
      "HCL compile error: " +
        "survey.osl:1,23-27: to must name a later question or display without quotes, for example `to = Q9`",
    );
    const member = await compileHcl(
      'quota "q" {\n  outcome = x.id\n  cell "a" {\n    when = true\n    limit = 1\n  }\n}',
    );
    expect(member.error).toBe(
      "HCL compile error: " +
        "survey.osl:2,13-17: outcome must name a declared outcome without quotes, for example `outcome = quotaFull`",
    );
  });

  it("requires an outcome on every terminate and a disposition on every outcome", async () => {
    const r = await compileHcl('outcome "o" {}\nterminate "t" {}');
    expect(r.error).toBeUndefined();
    const validated = ProgramSchema.safeParse(r.program);
    expect(validated.success).toBe(false);
    if (!validated.success)
      expect(validated.error.issues.map((i) => i.path)).toEqual([
        [0, "disposition"],
        [1, "outcome"],
      ]);
  });

  it("accepts bare null expression literals", async () => {
    const hcl = `
var "Empty" {
  expression = null
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const empty = r.program!.find(
      (p) => p.kind === "var" && (p as { name: string }).name === "Empty",
    ) as { expression?: string } | undefined;
    expect(empty?.expression).toBe("null");
  });

  it("accepts HCL literal arrays and objects in expression attributes", async () => {
    const hcl = `
var "AssignedCells" {
  expression = [1, 2, 3]
}

checkbox "Q1" {
  prompt = "Pick some"
  default = [3, 1, 2]
  choices = [
    { value = 1, label = "A" },
    { value = 2, label = "B" },
    { value = 3, label = "C" }
  ]
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const assigned = r.program!.find(
      (p) =>
        p.kind === "var" && (p as { name: string }).name === "AssignedCells",
    ) as { expression?: string } | undefined;
    const q1 = r.program!.find(
      (p) => p.kind === "checkbox" && (p as { name: string }).name === "Q1",
    ) as { default?: string } | undefined;

    expect(assigned?.expression).toBe("[1, 2, 3]");
    expect(q1?.default).toBe("[3, 1, 2]");
  });

  it("parses a var's expression, optional type and labelled choices", async () => {
    const r = await compileHcl(`
var "ageBand" {
  type       = "number"
  expression = S1.value < 35 ? 1 : 2
  choices = [
    { value = 1, label = "18 to 34" },
    { value = 2, label = "35 and over" }
  ]
}
var "customer" {
  expression = lookupRow(customers, "id", customerId.value)
}
`);
    expect(r.error).toBeUndefined();
    expect(ProgramSchema.parse(r.program)).toEqual([
      {
        kind: "var",
        name: "ageBand",
        type: "number",
        expression: "S1.value < 35 ? 1 : 2",
        choices: [
          { value: 1, label: "18 to 34" },
          { value: 2, label: "35 and over" },
        ],
      },
      {
        kind: "var",
        name: "customer",
        expression: 'lookupRow(customers, "id", customerId.value)',
      },
    ]);
  });

  it("accepts exactly one spelling of each var type and requires an expression", async () => {
    for (const type of ["text", "number", "boolean", "date", "time"]) {
      const r = await compileHcl(
        `var "v" {\n  type = "${type}"\n  expression = x.value\n}`,
      );
      expect(ProgramSchema.safeParse(r.program).success, type).toBe(true);
    }
    for (const type of ["string", "integer", "null", "array", "single"]) {
      const r = await compileHcl(
        `var "v" {\n  type = "${type}"\n  expression = x.value\n}`,
      );
      expect(ProgramSchema.safeParse(r.program).success, type).toBe(false);
    }
    const missing = await compileHcl('var "v" { type = "text" }');
    const validated = ProgramSchema.safeParse(missing.program);
    expect(validated.success).toBe(false);
    if (!validated.success)
      expect(validated.error.issues.map((i) => i.path)).toEqual([
        [0, "expression"],
      ]);
  });

  it("reads choices on a var or param only as a literal list of value and label", async () => {
    const extra = await compileHcl(`
var "v" {
  expression = 1
  choices = [{ value = 1, label = "One", when = true }]
}
`);
    expect(extra.error).toContain(
      'Unknown attribute "when" on a var "v" choice; a choice here is `{ value, label }`',
    );
    const computed = await compileHcl(`
param "p" {
  type = "text"
  choices = brands.choices
}
`);
    expect(computed.error).toContain(
      'param "p" choices must be a list of `{ value, label }` entries',
    );
  });

  it("parses a param's type, integer flag, default and choices", async () => {
    const r = await compileHcl(`
param "panelSize" {
  type    = "number"
  integer = true
  default = 10
  choices = [
    { value = 10, label = "Small" },
    { value = 20, label = "Large" }
  ]
}
param "panelId" { type = "text" }
`);
    expect(r.error).toBeUndefined();
    expect(ProgramSchema.parse(r.program)).toEqual([
      {
        kind: "param",
        name: "panelSize",
        type: "number",
        integer: true,
        default: "10",
        choices: [
          { value: 10, label: "Small" },
          { value: 20, label: "Large" },
        ],
      },
      { kind: "param", name: "panelId", type: "text" },
    ]);
  });

  it("rejects param types and integer flags the language does not have", async () => {
    const cases: Array<[string, Array<[Array<string | number>, string]>]> = [
      ['type = "paragraph"', [[[0, "type"], "Invalid option"]]],
      [
        'type = "text"\n  integer = true',
        [
          [
            [0, "integer"],
            '`integer` applies only to a param with `type = "number"`',
          ],
        ],
      ],
      [
        'type = "number"\n  integer = true\n  choices = [{ value = 1.5, label = "x" }]',
        [
          [
            [0, "choices", 0, "value"],
            'choice value 1.5 is not a whole number, as `type = "number"` requires',
          ],
        ],
      ],
      [
        'type = "text"\n  choices = [{ value = 1, label = "x" }]',
        [
          [
            [0, "choices", 0, "value"],
            'choice value 1 is not a string, as `type = "text"` requires',
          ],
        ],
      ],
    ];
    for (const [body, expected] of cases) {
      const r = await compileHcl(`param "p" {\n  ${body}\n}`);
      const validated = ProgramSchema.safeParse(r.program);
      expect(validated.success, body).toBe(false);
      if (!validated.success)
        expect(
          validated.error.issues.map((i) => [
            i.path,
            i.message.startsWith("Invalid option")
              ? "Invalid option"
              : i.message,
          ]),
          body,
        ).toEqual(expected);
    }
  });

  it("drops a root when on a var, which is derived and never shown", async () => {
    const r = await compileHcl(`
radio "Q1" {
  prompt  = "Pick one"
  choices = [{ value = 1, label = "A" }]
}

var "Derived" {
  type = "number"
  expression = 1
  when = Q1.presented
}
`);
    expect(r.error).toBeUndefined();
    expect(r.program?.[1]).toEqual({
      kind: "var",
      name: "Derived",
      type: "number",
      expression: "1",
    });
  });

  it("parses table from file and inline rows", async () => {
    const fromFile = await compileHcl(`
table "brandSegments" {
  from  = file("Vehicle Brands.xlsx")
  sheet = "Brands"
}
`);
    expect(fromFile.error).toBeUndefined();
    const table = fromFile.program?.find(
      (resource) =>
        resource.kind === "table" && resource.name === "brandSegments",
    );
    expect(table).toMatchObject({
      kind: "table",
      name: "brandSegments",
      from: "Vehicle Brands.xlsx",
      sheet: "Brands",
    });

    const inline = await compileHcl(`
table "tiny" {
  rows = [
    { BrandCode = 1, Luxury = "Y" },
    { BrandCode = 48, Luxury = "Y" }
  ]
}
`);
    expect(inline.error).toBeUndefined();
    const tiny = inline.program?.find(
      (resource) => resource.kind === "table" && resource.name === "tiny",
    );
    expect(tiny).toMatchObject({
      kind: "table",
      name: "tiny",
      rows: [
        { BrandCode: 1, Luxury: "Y" },
        { BrandCode: 48, Luxury: "Y" },
      ],
    });
  });

  it("rejects table with both from and rows", async () => {
    const r = await compileHcl(`
table "t" {
  from = file("f.csv")
  rows = [{ A = 1 }]
}
`);
    expect(r.error).toContain("exactly one of `from` or `rows`");
  });

  it("parses declared table columns with either source", async () => {
    const r = await compileHcl(`
table "customers" {
  from    = file("customers.csv")
  columns = { id = "text", "last visit" = "text", visits = "number" }
}
table "tiny" {
  rows    = [{ code = "a", luxury = true }]
  columns = { code = "text", luxury = "boolean" }
}
`);
    expect(r.error).toBeUndefined();
    expect(ProgramSchema.parse(r.program)).toEqual([
      {
        kind: "table",
        name: "customers",
        from: "customers.csv",
        columns: { id: "text", "last visit": "text", visits: "number" },
      },
      {
        kind: "table",
        name: "tiny",
        rows: [{ code: "a", luxury: true }],
        columns: { code: "text", luxury: "boolean" },
      },
    ]);
    for (const columns of ['{ id = "date" }', "{}"]) {
      const bad = await compileHcl(
        `table "t" {\n  rows = [{ id = "a" }]\n  columns = ${columns}\n}`,
      );
      expect(ProgramSchema.safeParse(bad.program).success, columns).toBe(false);
    }
  });

  // Content must not hold these tags (the verifier reports them), but the
  // source is still repaired so the author sees that error, not a parse error.
  it("auto-repairs unescaped HTML attribute quotes in display video blocks", async () => {
    const hcl = `
display "VIDEOA" {
  content = "<video controls><source src="\${file("clip.mp4").url}" type="video/mp4"></video>"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const display = r.program?.find(
      (resource) => resource.kind === "display" && resource.name === "VIDEOA",
    );
    expect(display).toMatchObject({ kind: "display", name: "VIDEOA" });
    if (display?.kind === "display") {
      expect(display.content).toBe(
        '<video controls><source src="${file("clip.mp4").url}" type="video/mp4"></video>',
      );
    }
  });

  it("auto-repairs unescaped HTML attribute quotes in long display img blocks", async () => {
    const hcl = `
display "QC3" {
  content = "Please review the concept below. <img src="\${file("concept-mockup.png").url}" alt="Concept mockup">"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const display = r.program?.find(
      (resource) => resource.kind === "display" && resource.name === "QC3",
    );
    if (display?.kind === "display") {
      expect(display.content).toContain(
        '<img src="${file("concept-mockup.png").url}" alt="Concept mockup">',
      );
    }
  });

  it("escapeHtmlAttributeQuotes repairs ternary img content lines", () => {
    const line =
      '    content = "${email.label} <img src="${email.value == 1 ? file("email-1.png").url : file("email-2.png").url}" alt="${email.label}">"';
    const fixed = escapeHtmlAttributeQuotes(line);
    expect(fixed).toContain('src=\\"${email.value == 1 ? file("email-1.png")');
    expect(fixed).toContain('alt=\\"${email.label}\\"');
  });

  it("auto-repairs unescaped HTML attribute quotes inside forEach with ternary src", async () => {
    const hcl = `
choiceList "emailOrder" {
  choices = [
    { value = 1, label = "Email A" },
    { value = 2, label = "Email B" }
  ]
}

forEach "emailLoop" {
  over = emailOrder.choices
  as   = "email"

  display "emailStimulus" {
    content = "\${email.label} <img src="\${email.value == 1 ? file("email-1.png").url : file("email-2.png").url}" alt="\${email.label}">"
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const forEach = r.program?.find(
      (resource) =>
        resource.kind === "forEach" && resource.name === "emailLoop",
    );
    expect(forEach?.kind).toBe("forEach");
    if (forEach?.kind === "forEach") {
      const display = forEach.body.find(
        (resource) =>
          resource.kind === "display" && resource.name === "emailStimulus",
      );
      if (display?.kind === "display") {
        expect(display.content).toContain("${email.label}");
        expect(display.content).toContain("${email.label}");
        expect(display.content).toMatch(
          /<img src="[^"]*file\("email-1\.png"\)/,
        );
      }
    }
  });

  describe("assign resource", () => {
    it("parses a design reference and a condition, and nothing else", async () => {
      const r = await compileHcl(`
table "claimDesign" {
  from = file("claims.csv")
}

assign "claimSets" {
  design = claimDesign
  when   = S5.value == 1
}
`);
      expect(r.error).toBeUndefined();
      expect(ProgramSchema.parse(r.program)[1]).toEqual({
        kind: "assign",
        name: "claimSets",
        design: "claimDesign",
        when: "S5.value == 1",
      });
    });

    it("rejects a quoted design and a missing design", async () => {
      expect(
        (await compileHcl('assign "a" {\n  design = "claimDesign"\n}\n')).error,
      ).toContain(
        "design must name a declared table without quotes, for example `design = claimDesign`",
      );
      expect((await compileHcl('assign "a" {\n}\n')).error).toContain(
        'assign "a" must declare `design`',
      );
    });
  });

  describe("maxdiff resource", () => {
    it("parses a maxdiff in a loop over an assign's tasks", async () => {
      const r = await compileHcl(`
choiceList "claims" {
  choices = [{ value = 1, label = "Claim 1" }, { value = 2, label = "Claim 2" }]
}

forEach "claimTask" {
  over = claimSets.tasks
  as   = "task"

  maxdiff "Q1" {
    prompt     = "Which matters most, and which least?"
    set        = task
    items      = claims.choices
    mostLabel  = "Most important"
    leastLabel = "Least important"
    messages   = { required = "Pick one of each." }
  }
}
`);
      expect(r.error).toBeUndefined();
      const loop = ProgramSchema.parse(r.program)[1] as {
        body: unknown[];
      };
      expect(loop.body[0]).toEqual({
        kind: "maxdiff",
        name: "Q1",
        prompt: "Which matters most, and which least?",
        messages: { required: "Pick one of each." },
        set: "task",
        items: { kind: "expression", expression: "claims.choices" },
        mostLabel: "Most important",
        leastLabel: "Least important",
      });
    });

    it("reads a literal items list and requires its labels", async () => {
      const source = (extra: string) => `
maxdiff "Q1" {
  prompt     = "Most and least?"
  set        = []
  items      = [{ value = 1, label = "A" }, { value = 2, label = "B" }]
${extra}
}
`;
      const r = await compileHcl(
        source('  mostLabel = "Most"\n  leastLabel = "Least"'),
      );
      expect(r.error).toBeUndefined();
      expect(
        (ProgramSchema.parse(r.program)[0] as { items: unknown }).items,
      ).toEqual({
        kind: "static",
        choices: [
          { value: 1, label: "A" },
          { value: 2, label: "B" },
        ],
      });
      expect(
        (await compileHcl(source('  mostLabel = "Most"'))).error,
      ).toContain('maxdiff "Q1" must declare `leastLabel`');
    });
  });

  describe("conjoint resource", () => {
    it("parses profiles, attributes with their levels and a none option", async () => {
      const r = await compileHcl(`
conjoint "preferred" {
  prompt     = "Which would you choose?"
  profiles   = task
  attributes = [
    { name = "brand", label = "Brand", levels = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }] },
    { name = "price", label = "Price", levels = [{ value = 399, label = "$399" }] }
  ]
  noneLabel   = "None of these"
  annotations = { "osl/widget" = "card" }
}
`);
      expect(r.error).toBeUndefined();
      expect(ProgramSchema.parse(r.program)).toEqual([
        {
          kind: "conjoint",
          name: "preferred",
          prompt: "Which would you choose?",
          profiles: "task",
          attributes: {
            kind: "static",
            choices: [
              {
                name: "brand",
                label: "Brand",
                levels: {
                  kind: "static",
                  choices: [
                    { value: "acme", label: "Acme" },
                    { value: "bolt", label: "Bolt" },
                  ],
                },
              },
              {
                name: "price",
                label: "Price",
                levels: {
                  kind: "static",
                  choices: [{ value: 399, label: "$399" }],
                },
              },
            ],
          },
          noneLabel: "None of these",
          annotations: { "osl/widget": "card" },
        },
      ]);
    });

    it("reads attributes and levels that reference a shared list", async () => {
      const r = await compileHcl(`
choiceList "brands" {
  choices = [{ value = "acme", label = "Acme" }, { value = "bolt", label = "Bolt" }]
}

conjoint "byLevels" {
  prompt     = "Which would you choose?"
  profiles   = task
  attributes = [{ name = "brand", label = "Brand", levels = brands.choices }]
}

conjoint "byAttributes" {
  prompt     = "Which would you choose?"
  profiles   = task
  attributes = phoneAttributes.value
}
`);
      expect(r.error).toBeUndefined();
      const [, byLevels, byAttributes] = ProgramSchema.parse(r.program);
      expect(byLevels).toMatchObject({
        attributes: {
          kind: "static",
          choices: [
            {
              name: "brand",
              label: "Brand",
              levels: { kind: "expression", expression: "brands.choices" },
            },
          ],
        },
      });
      expect(byAttributes).toMatchObject({
        attributes: {
          kind: "expression",
          expression: "phoneAttributes.value",
        },
      });
    });

    it("rejects attributes that are neither a list nor an expression", async () => {
      expect(
        (
          await compileHcl(
            'conjoint "c" {\n  prompt = "P"\n  profiles = task\n  attributes = "brand"\n}\n',
          )
        ).error,
      ).toContain('conjoint "c" attributes must be a list such as');
    });

    it("rejects an unknown field on an attribute or a level", async () => {
      const source = (attribute: string) =>
        `conjoint "c" {\n  prompt = "P"\n  profiles = task\n  attributes = [${attribute}]\n}\n`;
      expect(
        (
          await compileHcl(
            source(
              '{ name = "brand", label = "Brand", levels = [{ value = 1, label = "A" }], randomize = true }',
            ),
          )
        ).error,
      ).toContain('Unknown attribute "randomize" on a conjoint attribute');
      expect(
        (
          await compileHcl(
            source(
              '{ name = "brand", label = "Brand", levels = [{ value = 1, label = "A", weight = 2 }] }',
            ),
          )
        ).error,
      ).toContain('Unknown attribute "weight" on a conjoint level');
    });
  });

  describe("textHighlight resource", () => {
    it("parses a passage, markers with an optional color and when, and counts", async () => {
      const r = await compileHcl(`
textHighlight "Q20" {
  prompt = "Highlight what you like."
  text   = "[Our new cleaner](#cleaner) removes [tough stains](#stains)."
  markers = [
    { value = "like", label = "Like", color = "#39B54A" },
    { value = "unsure", label = "Not sure", when = S1.value == 1 }
  ]
  min      = 1
  max      = 2
  optional = true
}
`);
      expect(r.error).toBeUndefined();
      expect(ProgramSchema.parse(r.program)).toEqual([
        {
          kind: "textHighlight",
          name: "Q20",
          prompt: "Highlight what you like.",
          optional: true,
          text: "[Our new cleaner](#cleaner) removes [tough stains](#stains).",
          markers: [
            { value: "like", label: "Like", color: "#39B54A" },
            { value: "unsure", label: "Not sure", when: "S1.value == 1" },
          ],
          min: 1,
          max: 2,
        },
      ]);
    });

    it("requires text and markers", async () => {
      expect(
        (
          await compileHcl(
            'textHighlight "Q" {\n  prompt = "P"\n  markers = []\n}\n',
          )
        ).error,
      ).toContain('textHighlight "Q" must declare `text`');
      expect(
        (
          await compileHcl(
            'textHighlight "Q" {\n  prompt = "P"\n  text = "[a](#a) [b](#b)"\n}\n',
          )
        ).error,
      ).toContain('textHighlight "Q" must declare `markers`');
    });
  });
});

it.each([true, false])(
  "round-trips explicit otherSpecify.required=%s",
  async (required) => {
    const source = `radio "Q" {
 prompt="Pick"
 choices=[{value="other",label="Other",otherSpecify={prompt="Details",required=${required}}}]
}`;
    const result = await compileHcl(source);
    expect(result.error).toBeUndefined();
    expect(result.program?.[0]).toMatchObject({
      choices: { choices: [{ otherSpecify: { prompt: "Details", required } }] },
    });
  },
);

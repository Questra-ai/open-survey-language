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

scalar "A1" {
  section = "screener"
  prompt  = "?"
  scalar  = "text"
}

scalar "A2" {
  section = "main"
  prompt  = "?"
  scalar  = "text"
}
`;
    const blocks = scanTopLevelBlocks(src);
    expect(
      blocks.map((b) => `${b.kind}${b.label ? `:${b.label}` : ""}`),
    ).toEqual(["metadata", "scalar:A1", "scalar:A2"]);
  });

  it("skips block keywords inside strings and comments", () => {
    const src = `
# scalar "Fake" {}
scalar "Q1" {
  prompt = "scalar \\"Q9\\" { fake } in string"
  scalar = "text"
}
`;
    const blocks = scanTopLevelBlocks(src);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.kind).toBe("scalar");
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
scalar "A1" {
  section = "screener"
  page    = "intro"
  prompt  = "?"
  scalar  = "text"
}
`;
    const blocks = scanTopLevelBlocks(src);
    expect(blocks.map((b) => b.kind)).toEqual(["metadata", "scalar"]);
  });
});

describe("scanProgramSource", () => {
  it("captures source ranges and direct attributes for top-level blocks", () => {
    const src = `
metadata {
  name = "Test"
}

scalar "A1" {
  section = "screener"
  prompt  = "?"
  scalar  = "text"
}
`;
    const blocks = scanProgramSource(src);
    expect(blocks.map((b) => b.kind)).toEqual(["metadata", "scalar"]);

    const ask = blocks[1]!;
    expect(ask.label).toBe("A1");
    expect(ask.range.start.line).toBe(5);
    expect(ask.range.end.line).toBe(9);
    expect(ask.kindRange.start.character).toBe(0);
    expect(ask.labelRange?.start.character).toBe(8);
    expect(ask.attributes.map((a) => a.key)).toEqual([
      "section",
      "prompt",
      "scalar",
    ]);
    expect(
      ask.attributes.find((a) => a.key === "prompt")?.range.start.line,
    ).toBe(7);
  });

  it("does not report nested object keys as block attributes", () => {
    const src = `
checkbox "A1" {
  prompt  = "?"
  choices = { kind = "static", choices = [{ value = 1, label = "A" }] }
}
`;
    const [ask] = scanProgramSource(src);
    expect(ask?.attributes.map((a) => a.key)).toEqual(["prompt", "choices"]);
  });

  it("skips comments and strings while finding the matching block brace", () => {
    const src = `
scalar "A1" {
  # }
  prompt = "literal } brace"
  scalar = "text"
}

terminate "End" {
  code = "done"
}
`;
    const blocks = scanProgramSource(src);
    expect(blocks.map((b) => `${b.kind}:${b.label}`)).toEqual([
      "scalar:A1",
      "terminate:End",
    ]);
    expect(blocks[0]?.range.end.line).toBe(5);
  });
});

describe("compileHcl", () => {
  it("preserves interleaved order across kinds", async () => {
    const hcl = `
metadata { name = "X" }
scalar "A1" {
  page = Screener.id
  prompt  = "?"
  scalar  = "text"
}
scalar "A2" {
  page = Main.id
  prompt  = "?"
  scalar  = "text"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const kinds = r.program!.map((p) => p.kind);
    expect(kinds).toEqual(["metadata", "scalar", "scalar"]);
    const scalars = r.program!.filter((p) => p.kind === "scalar") as Array<{
      kind: "scalar";
      name: string;
      page?: { name: string };
    }>;
    expect(scalars.map((a) => a.page?.name)).toEqual(["Screener", "Main"]);
  });

  it("reads native page references as typed relationships", async () => {
    const hcl = `
scalar "Q1" {
  page = Intro.id
  prompt  = "?"
  scalar  = "text"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const ask = r.program!.find((p) => p.kind === "scalar") as
      { page?: { name: string } } | undefined;
    expect(ask?.page).toEqual({
      kind: "resourceReference",
      targetKind: "page",
      name: "Intro",
    });
  });

  it("accepts bare-HCL runtime refs on `when`", async () => {
    const hcl = `
scalar "Q3" {
  prompt = "?"
  scalar = "text"
}

scalar "Q4" {
  when   = Q3.presented
  prompt = "?"
  scalar = "text"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const q4 = r.program!.find(
      (p) => p.kind === "scalar" && (p as { name: string }).name === "Q4",
    ) as { when?: string } | undefined;
    expect(q4?.when).toBe("Q3.presented");
  });

  it("reads `recording.recording` bounds", async () => {
    const hcl = `
recording "Q43" {
  prompt = "Record a short recap."
  recording = { minSeconds = 30, maxSeconds = 60, allowUpload = false }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const q43 = r.program!.find((p) => p.kind === "recording") as
      | {
          recording?: {
            minSeconds?: number;
            maxSeconds?: number;
            allowUpload?: boolean;
          };
        }
      | undefined;
    expect(q43?.recording).toEqual({
      minSeconds: 30,
      maxSeconds: 60,
      allowUpload: false,
    });
  });

  it("accepts function-call expressions on `when`", async () => {
    const hcl = `
checkbox "S1" {
  prompt  = "?"
  choices = { kind = "static", choices = [
    { value = 1, label = "A" },
    { value = 2, label = "B" }
  ]}
}

scalar "S2" {
  when   = contains(S1, 1) && length(S1) > 0
  prompt = "?"
  scalar = "text"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const s2 = r.program!.find(
      (p) => p.kind === "scalar" && (p as { name: string }).name === "S2",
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
scalar "S1" {
  prompt = "What is your age?"
  scalar = "integer"
}

scalar "S2" {
  prompt = "You said ${"$"}{S1.value}, continue?"
  scalar = "text"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const s2 = r.program!.find(
      (p) => p.kind === "scalar" && (p as { name: string }).name === "S2",
    ) as { prompt?: string } | undefined;
    expect(s2?.prompt).toBe("You said ${S1.value}, continue?");
  });

  it("preserves order inside forEach.body via native nested blocks", async () => {
    const hcl = `
forEach "loop" {
  over = Q1.selected
  as   = "brand"

  scalar "rating" {
    prompt = "Rate ?"
    scalar = "integer"
  }

  scalar "reason" {
    when   = rating.value <= 2
    prompt = "Why ?"
    scalar = "text"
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
    choices = {
      kind = "static"
      choices = [
        { value = 1, label = "A" },
        { value = 2, label = "B" }
      ]
    }
  }

  checkbox "Q19" {
    prompt = "Issues?"
    max    = 3
    choices = {
      kind = "static"
      choices = [
        { value = 1, label = "X" },
        { value = 2, label = "Y" }
      ]
    }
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

  scalar "rating" {
    prompt = "Rate?"
    scalar = "integer"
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

  scalar "rating" {
    prompt = "Rate?"
    scalar = "integer"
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
    // `display` before `radio` before `scalar` — proves the recursive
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
    choices = { kind = "static", choices = [
      { value = 1, label = "Poor" },
      { value = 2, label = "Good" }
    ]}
  }

  scalar "reason" {
    when   = rating.value <= 1
    prompt = "Why?"
    scalar = "text"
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
      "scalar:reason",
    ]);
  });

  it("keeps template-expression string literals from corrupting forEach body scanning", async () => {
    const hcl = `
scalar "S7" {
  scalar = "integer"
  prompt = "\${S2.value == 5 ? "For about how many years have you been in your current position?" : "How many years have you been in practice? If less than a year, please enter \\"0\\"."}"
}

forEach "A2_loop" {
  over = A2_maxdiff.assigned
  as   = "claim"

  display "A2_intro" {
    when    = loopIndex == 0
    content = "Next, we'd like you to compare benefits."
  }

  maxdiff "A2" {
    prompt     = "Least or most important?"
    items      = claim
    leftLabel  = "Least important"
    rightLabel = "Most important"
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    expect(r.program?.map((resource) => resource.kind)).toEqual([
      "scalar",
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

    scalar "rating" {
      prompt = "Rate \${claim.label}"
      scalar = "integer"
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
  choices = { kind = "static", choices = [
    { value = 1, label = "Yes" }
  ]}
}

forEach "loop" {
  over = items
  as   = "item"

  radio "Q1" {
    prompt  = "Loop-body Q1: \${item.label}"
    choices = { kind = "static", choices = [
      { value = 10, label = "Loop-A" }
    ]}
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
scalar "CNTMJR" {
  prompt = "?"
  scalar = "integer"
}

radio "Q1H" {
  prompt  = "Which one was the primary reason?"
  choices = { kind = "static", choices = [
    { value = 1, label = "Coverage" },
    { value = 2, label = "Cost" }
  ]}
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
  type       = "null"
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
  type       = "array"
  expression = [1, 2, 3]
}

radio "Q1" {
  prompt = "Pick one"
  input = { orderFrom = [3, 1, 2] }
  choices = { kind = "static", choices = [
    { value = 1, label = "A" },
    { value = 2, label = "B" },
    { value = 3, label = "C" }
  ]}
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const assigned = r.program!.find(
      (p) =>
        p.kind === "var" && (p as { name: string }).name === "AssignedCells",
    ) as { expression?: string } | undefined;
    const q1 = r.program!.find(
      (p) => p.kind === "radio" && (p as { name: string }).name === "Q1",
    ) as { input?: { orderFrom?: string } } | undefined;

    expect(assigned?.expression).toBe("[1, 2, 3]");
    expect(q1?.input?.orderFrom).toBe("[3, 1, 2]");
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
  content = "<video controls><source src="\${file("clip.mp4")}" type="video/mp4"></video>"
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
        '<video controls><source src="${file("clip.mp4")}" type="video/mp4"></video>',
      );
    }
  });

  it("auto-repairs unescaped HTML attribute quotes in long display img blocks", async () => {
    const hcl = `
display "QC3" {
  content = "Please review the concept below. <img src="\${file("concept-mockup.png")}" alt="Concept mockup">"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const display = r.program?.find(
      (resource) => resource.kind === "display" && resource.name === "QC3",
    );
    if (display?.kind === "display") {
      expect(display.content).toContain(
        '<img src="${file("concept-mockup.png")}" alt="Concept mockup">',
      );
    }
  });

  it("escapeHtmlAttributeQuotes repairs ternary img content lines", () => {
    const line =
      '    content = "${email.label} <img src="${email.value == 1 ? file("email-1.png") : file("email-2.png")}" alt="${email.label}">"';
    const fixed = escapeHtmlAttributeQuotes(line);
    expect(fixed).toContain('src=\\"${email.value == 1 ? file("email-1.png")');
    expect(fixed).toContain('alt=\\"${email.label}\\"');
  });

  it("auto-repairs unescaped HTML attribute quotes inside forEach with ternary src", async () => {
    const hcl = `
sample "emailOrder" {
  pickN  = 2
  rounds = 1
  strategy = { algorithm = "balanced" }
  items = [
    { value = 1, label = "Email A" },
    { value = 2, label = "Email B" }
  ]
}

forEach "emailLoop" {
  over = emailOrder.assigned
  as   = "email"

  display "emailStimulus" {
    content = "\${email.label} <img src="\${email.value == 1 ? file("email-1.png") : file("email-2.png")}" alt="\${email.label}">"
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

  it("parses Choice.group and structured randomizeRows on matrix", async () => {
    const hcl = `
metadata {
  name = "P"
  locale = "en-US"
}

matrix "S11" {
  prompt = "How often?"
  input = { randomizeRows = { groups = "shuffle", items = "pin" } }
  rows = {
    kind = "static"
    choices = [
      { value = "A", label = "VH1", group = "paramountNets" },
      { value = "B", label = "MTV", group = "paramountNets" },
      { value = "D", label = "CMT", group = "cmtCbs" },
      { value = 25, label = "The Cactus Channel" }
    ]
  }
  cols = {
    kind = "static"
    choices = [
      { value = 5, label = "Once a week or more" },
      { value = 1, label = "Never" }
    ]
  }
  answer = { kind = "pickOne" }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const matrix = r.program?.find(
      (resource) => resource.kind === "matrix" && resource.name === "S11",
    );
    expect(matrix?.kind).toBe("matrix");
    if (matrix?.kind !== "matrix") return;
    expect(matrix.input?.randomizeRows).toEqual({
      groups: "shuffle",
      items: "pin",
    });
    expect(matrix.rows.kind).toBe("static");
    if (matrix.rows.kind !== "static") return;
    expect(matrix.rows.choices.map((c) => c.group)).toEqual([
      "paramountNets",
      "paramountNets",
      "cmtCbs",
      undefined,
    ]);
  });

  describe("sample resource", () => {
    it("parses an inline-array form sample with leastFill strategy", async () => {
      const hcl = `
sample "productCells" {
  page   = Screener.id
  pickN  = 2
  rounds = 1
  when   = S0A == 1
  strategy = {
    algorithm = "leastFill"
    balanceOn = [hS2b, S3]
    quotaSheet = "StudyCells"
  }
  items = [
    { value = 1, label = "Powder Cleaner" },
    { value = 2, label = "Cream Cleanser" },
    { value = 3, label = "Multi-Purpose" }
  ]
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const sample = r.program![0] as {
        kind: string;
        name: string;
        page?: { name: string };
        pickN: number;
        rounds: number;
        when?: string;
        items: Array<{ value: number; label?: string }>;
        strategy: {
          algorithm: string;
          balanceOn?: string[];
          quotaSheet?: string;
        };
      };
      expect(sample.kind).toBe("sample");
      expect(sample.page?.name).toBe("Screener");
      expect(sample.name).toBe("productCells");
      expect(sample.pickN).toBe(2);
      expect(sample.rounds).toBe(1);
      expect(sample.when).toBe("S0A == 1");
      expect(sample.items).toHaveLength(3);
      expect(sample.items[0]).toEqual({ value: 1, label: "Powder Cleaner" });
      expect(sample.strategy.algorithm).toBe("leastFill");
      expect(sample.strategy.balanceOn).toEqual(["hS2b", "S3"]);
      expect(sample.strategy.quotaSheet).toBe("StudyCells");
    });

    it("parses block-form items as equivalent to inline-array form", async () => {
      const hcl = `
sample "claimSets" {
  pickN  = 4
  rounds = 12
  strategy = { algorithm = "balanced" }

  item {
    value = 1
    label = "Claim 1"
  }
  item {
    value = 2
    label = "Claim 2"
  }
  item {
    value = 3
    label = "Claim 3"
  }
  item {
    value = 4
    label = "Claim 4"
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const sample = r.program![0] as {
        kind: string;
        items: Array<{ value: number; label?: string }>;
        strategy: { algorithm: string };
      };
      expect(sample.kind).toBe("sample");
      expect(sample.items.map((it) => it.value)).toEqual([1, 2, 3, 4]);
      expect(sample.strategy).toEqual({
        algorithm: "balanced",
      });
    });

    it("rejects an unknown strategy.algorithm", async () => {
      const hcl = `
sample "bad" {
  pickN = 2
  rounds = 1
  strategy = { algorithm = "magic" }
  items = [
    { value = 1, label = "A" },
    { value = 2, label = "B" }
  ]
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toContain('strategy.algorithm = "magic" is unknown');
    });

    it("rejects missing items (neither inline nor block form)", async () => {
      const hcl = `
sample "bad" {
  pickN = 2
  rounds = 1
  strategy = { algorithm = "random" }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toContain("must declare items");
    });
  });

  describe("cross resource", () => {
    it("parses a block-form cross with prohibits", async () => {
      const hcl = `
cross "vacationDesign" {
  conceptsPerTask = 3
  tasksPerVersion = 12
  versions        = 100
  strategy        = { algorithm = "balancedOverlap" }

  attribute "location" {
    level {
      value = "aruba"
      label = "Aruba"
    }
    level {
      value = "bermuda"
      label = "Bermuda"
    }
    level {
      value = "bahamas"
      label = "Bahamas"
    }
  }
  attribute "price" {
    level {
      value = "p1500"
      label = "$1,500"
    }
    level {
      value = "p2000"
      label = "$2,000"
    }
  }

  prohibit {
    location = "bermuda"
    price    = "p1500"
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const cross = r.program![0] as {
        kind: string;
        conceptsPerTask: number;
        tasksPerVersion: number;
        versions: number;
        attributes: Array<{
          name: string;
          levels: Array<{ value: string; label?: string }>;
        }>;
        prohibits?: Array<Record<string, string>>;
        strategy: { algorithm: string };
        versionAssignment?: string;
      };
      expect(cross.kind).toBe("cross");
      expect(cross.conceptsPerTask).toBe(3);
      expect(cross.tasksPerVersion).toBe(12);
      expect(cross.versions).toBe(100);
      expect(cross.attributes.map((attr) => attr.name)).toEqual([
        "location",
        "price",
      ]);
      expect(cross.attributes[0]!.levels).toHaveLength(3);
      expect(cross.prohibits).toEqual([
        { location: "bermuda", price: "p1500" },
      ]);
      expect(cross.strategy).toEqual({
        algorithm: "balancedOverlap",
      });
      expect(cross.versionAssignment).toBeUndefined();
    });

    it("parses versionAssignment leastFill and defaults omitted strategy", async () => {
      const hcl = `
cross "vacationDesign" {
  conceptsPerTask   = 2
  tasksPerVersion   = 4
  versions          = 10
  versionAssignment = "leastFill"

  attribute "color" {
    level { value = "red" }
    level { value = "blue" }
  }
  attribute "size" {
    level { value = "s" }
    level { value = "l" }
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const cross = r.program![0] as {
        strategy: { algorithm: string };
        versionAssignment?: string;
      };
      expect(cross.strategy).toEqual({ algorithm: "balancedOverlap" });
      expect(cross.versionAssignment).toBe("leastFill");
    });

    it("parses conceptsPerTask/tasksPerVersion/versions with versionAssignment quota", async () => {
      const hcl = `
cross "vacationDesign" {
  conceptsPerTask   = 2
  tasksPerVersion   = 4
  versions          = 50
  strategy          = { algorithm = "random" }
  versionAssignment = "quota"

  attribute "color" {
    level { value = "red" }
    level { value = "blue" }
  }
  attribute "size" {
    level { value = "s" }
    level { value = "l" }
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const cross = r.program![0] as {
        conceptsPerTask: number;
        tasksPerVersion: number;
        versions: number;
        strategy: { algorithm: string };
        versionAssignment?: string;
      };
      expect(cross.conceptsPerTask).toBe(2);
      expect(cross.tasksPerVersion).toBe(4);
      expect(cross.versions).toBe(50);
      expect(cross.strategy).toEqual({ algorithm: "random" });
      expect(cross.versionAssignment).toBe("quota");
    });

    it("rejects an unknown versionAssignment", async () => {
      const hcl = `
cross "bad" {
  conceptsPerTask   = 2
  tasksPerVersion   = 1
  versions          = 1
  strategy          = { algorithm = "random" }
  versionAssignment = "magic"

  attribute "color" {
    level { value = "red" }
    level { value = "blue" }
  }
  attribute "size" {
    level { value = "s" }
    level { value = "l" }
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toContain('versionAssignment = "magic" is unknown');
    });

    it("parses an inline-array form cross", async () => {
      const hcl = `
cross "vacationDesignInline" {
  conceptsPerTask = 3
  tasksPerVersion = 12
  versions        = 100
  strategy        = { algorithm = "balancedOverlap" }

  attributes = [
    {
      name = "location"
      levels = [
        { value = "aruba",   label = "Aruba" },
        { value = "bermuda", label = "Bermuda" }
      ]
    },
    {
      name = "price"
      levels = [
        { value = "p1500", label = "$1,500" },
        { value = "p2000", label = "$2,000" }
      ]
    }
  ]

  prohibits = [
    { location = "bermuda", price = "p1500" }
  ]
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const cross = r.program![0] as {
        kind: string;
        attributes: Array<{ name: string }>;
        prohibits?: Array<Record<string, string>>;
      };
      expect(cross.kind).toBe("cross");
      expect(cross.attributes.map((attr) => attr.name)).toEqual([
        "location",
        "price",
      ]);
      expect(cross.prohibits).toEqual([
        { location: "bermuda", price: "p1500" },
      ]);
    });

    it("rejects a prohibit that references an unknown attribute via schema validation", async () => {
      // The cross parser is permissive about which attribute keys appear
      // in a prohibit; the schema's superRefine catches the bad reference.
      const hcl = `
cross "bad" {
  conceptsPerTask = 2
  tasksPerVersion = 1
  versions        = 1
  strategy        = { algorithm = "balancedOverlap" }

  attribute "location" {
    level {
      value = "aruba"
      label = "Aruba"
    }
    level {
      value = "bermuda"
      label = "Bermuda"
    }
  }
  attribute "price" {
    level {
      value = "p1500"
      label = "$1,500"
    }
    level {
      value = "p2000"
      label = "$2,000"
    }
  }

  prohibit {
    flavor = "vanilla"
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const cross = r.program![0]!;
      const validated = ProgramSchema.safeParse([cross]);
      expect(validated.success).toBe(false);
      const message = validated.success
        ? ""
        : validated.error.issues.map((iss) => iss.message).join(" | ");
      expect(message).toMatch(/unknown attribute "flavor"/);
    });

    it("rejects a prohibit that references an unknown level value via schema validation", async () => {
      const hcl = `
cross "bad" {
  conceptsPerTask = 2
  tasksPerVersion = 1
  versions        = 1
  strategy        = { algorithm = "balancedOverlap" }

  attribute "location" {
    level {
      value = "aruba"
      label = "Aruba"
    }
    level {
      value = "bermuda"
      label = "Bermuda"
    }
  }
  attribute "price" {
    level {
      value = "p1500"
      label = "$1,500"
    }
    level {
      value = "p2000"
      label = "$2,000"
    }
  }

  prohibit {
    location = "atlantis"
    price    = "p1500"
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const validated = ProgramSchema.safeParse([r.program![0]!]);
      expect(validated.success).toBe(false);
      const message = validated.success
        ? ""
        : validated.error.issues.map((iss) => iss.message).join(" | ");
      expect(message).toMatch(/level not declared on attribute "location"/);
    });

    it("parses import mode with designFile, required dimensions, and no strategy", async () => {
      const hcl = `
cross "pricingDesign" {
  designFile        = file("pricing-cbc.csv")
  conceptsPerTask   = 3
  tasksPerVersion   = 12
  versions          = 100
  versionAssignment = "leastFill"

  attribute "brand" {
    level {
      value = "A"
      label = "Brand A"
    }
    level {
      value = "B"
      label = "Brand B"
    }
  }
  attribute "price" {
    level {
      value = "low"
      label = "$9.99"
    }
    level {
      value = "high"
      label = "$14.99"
    }
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const cross = r.program!.find((p) => p.kind === "cross") as {
        designFile?: string;
        strategy?: unknown;
        conceptsPerTask?: number;
        tasksPerVersion?: number;
        versions?: number;
        versionAssignment?: string;
        attributes: unknown[];
      };
      expect(cross.designFile).toBe("pricing-cbc.csv");
      expect(cross.strategy).toBeUndefined();
      expect(cross.conceptsPerTask).toBe(3);
      expect(cross.tasksPerVersion).toBe(12);
      expect(cross.versions).toBe(100);
      expect(cross.versionAssignment).toBe("leastFill");
      expect(cross.attributes).toHaveLength(2);
      expect(ProgramSchema.safeParse(r.program!).success).toBe(true);
    });

    it("rejects designFile without conceptsPerTask", async () => {
      const hcl = `
cross "pricingDesign" {
  designFile = file("pricing-cbc.csv")
  tasksPerVersion = 12
  versions = 100
  attribute "brand" {
    level {
      value = "A"
      label = "Brand A"
    }
    level {
      value = "B"
      label = "Brand B"
    }
  }
  attribute "price" {
    level {
      value = "low"
      label = "$9.99"
    }
    level {
      value = "high"
      label = "$14.99"
    }
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toMatch(/conceptsPerTask/);
    });

    it("rejects designFile together with strategy", async () => {
      const hcl = `
cross "pricingDesign" {
  designFile = file("pricing-cbc.csv")
  conceptsPerTask = 2
  tasksPerVersion = 4
  versions = 10
  strategy   = { algorithm = "balancedOverlap" }
  attribute "brand" {
    level {
      value = "A"
      label = "Brand A"
    }
    level {
      value = "B"
      label = "Brand B"
    }
  }
  attribute "price" {
    level {
      value = "low"
      label = "$9.99"
    }
    level {
      value = "high"
      label = "$14.99"
    }
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toMatch(/designFile cannot declare strategy/);
    });

    it("rejects designFile together with prohibit", async () => {
      const hcl = `
cross "pricingDesign" {
  designFile = file("pricing-cbc.csv")
  conceptsPerTask = 2
  tasksPerVersion = 4
  versions = 10
  attribute "brand" {
    level {
      value = "A"
      label = "Brand A"
    }
    level {
      value = "B"
      label = "Brand B"
    }
  }
  attribute "price" {
    level {
      value = "low"
      label = "$9.99"
    }
    level {
      value = "high"
      label = "$14.99"
    }
  }
  prohibit {
    brand = "A"
    price = "high"
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toMatch(/designFile cannot declare prohibits/);
    });
  });

  describe("maxdiff resource", () => {
    it("parses a maxdiff wrapped in a forEach over <sample>.assigned", async () => {
      const hcl = `
sample "claimSets" {
  pickN  = 4
  rounds = 12
  strategy = { algorithm = "balanced" }
  items = [
    { value = 1, label = "Claim 1" },
    { value = 2, label = "Claim 2" },
    { value = 3, label = "Claim 3" },
    { value = 4, label = "Claim 4" },
    { value = 5, label = "Claim 5" }
  ]
}

forEach "claimsLoop" {
  over = claimSets.assigned
  as   = "claim"

  maxdiff "Q1" {
    prompt     = "Which message is most/least motivating?"
    items      = claim
    leftLabel  = "Most Motivating"
    rightLabel = "Least Motivating"
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const loop = r.program!.find((p) => p.kind === "forEach") as
        { kind: string; body: Array<Record<string, unknown>> } | undefined;
      expect(loop?.kind).toBe("forEach");
      const ask = loop?.body[0] as
        | {
            kind: string;
            items: string;
            leftLabel: string;
            rightLabel: string;
            prompt: string;
          }
        | undefined;
      expect(ask?.kind).toBe("maxdiff");
      expect(ask?.items).toBe("claim");
      expect(ask?.leftLabel).toBe("Most Motivating");
      expect(ask?.rightLabel).toBe("Least Motivating");
    });

    it("rejects a maxdiff missing leftLabel or rightLabel", async () => {
      const hcl = `
maxdiff "Q1" {
  prompt = "?"
  items  = something
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toContain("leftLabel");
    });
  });

  describe("conjoint resource", () => {
    it("parses a conjoint wrapped in a forEach over <cross>.assigned", async () => {
      const hcl = `
cross "vacationDesign" {
  conceptsPerTask = 3
  tasksPerVersion = 12
  versions        = 100
  strategy        = { algorithm = "balancedOverlap" }
  attribute "location" {
    level {
      value = "aruba"
      label = "Aruba"
    }
    level {
      value = "bermuda"
      label = "Bermuda"
    }
  }
  attribute "price" {
    level {
      value = "p1500"
      label = "$1,500"
    }
    level {
      value = "p2000"
      label = "$2,000"
    }
  }
}

forEach "tasksLoop" {
  over = vacationDesign.assigned
  as   = "task"

  conjoint "Q5" {
    prompt            = "Which package would you choose?"
    profiles          = task
    includeNoneOption = true
    noneLabel         = "None of these"
    display           = "card"
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const loop = r.program!.find((p) => p.kind === "forEach") as
        { kind: string; body: Array<Record<string, unknown>> } | undefined;
      expect(loop?.kind).toBe("forEach");
      const ask = loop?.body[0] as
        | {
            kind: string;
            profiles: string;
            includeNoneOption?: boolean;
            noneLabel?: string;
            display?: string;
          }
        | undefined;
      expect(ask?.kind).toBe("conjoint");
      expect(ask?.profiles).toBe("task");
      expect(ask?.includeNoneOption).toBe(true);
      expect(ask?.noneLabel).toBe("None of these");
      expect(ask?.display).toBe("card");
    });

    it("rejects an invalid display value", async () => {
      const hcl = `
conjoint "Q5" {
  prompt   = "?"
  profiles = x
  display  = "carousel"
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toContain('display = "carousel" is invalid');
    });
  });

  describe("textHighlight resource", () => {
    it('parses tokens.kind = "text" with colored markers', async () => {
      const hcl = `
textHighlight "Q4" {
  prompt = "Please review the concept below."
  instructions = "Highlight text that is Positive in green and Negative in red."
  tokens = {
    kind = "text"
    text = "Brand X delivers great value for families who want convenience without compromise."
  }
  markers = [
    { value = 1, label = "Positive", color = "#39B54A" },
    { value = 2, label = "Negative", color = "#ED1C24" },
  ]
  minHighlights = 1
  maxHighlights = 20
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const q = r.program!.find((p) => p.kind === "textHighlight") as
        | {
            kind: string;
            name: string;
            tokens: { kind: string; text: string; unit?: string };
            markers: Array<{ value: number; label: string; color: string }>;
            minHighlights?: number;
            maxHighlights?: number;
          }
        | undefined;
      expect(q?.kind).toBe("textHighlight");
      expect(q?.name).toBe("Q4");
      expect(q?.tokens).toEqual({
        kind: "text",
        text: "Brand X delivers great value for families who want convenience without compromise.",
      });
      expect(q?.markers).toEqual([
        { value: 1, label: "Positive", color: "#39B54A" },
        { value: 2, label: "Negative", color: "#ED1C24" },
      ]);
      expect(q?.minHighlights).toBe(1);
      expect(q?.maxHighlights).toBe(20);
      expect(ProgramSchema.safeParse(r.program!).success).toBe(true);
    });

    it('parses tokens.kind = "static" phrase units', async () => {
      const hcl = `
textHighlight "Q4" {
  prompt = "?"
  tokens = {
    kind = "static"
    choices = [
      { value = 1, label = "great value" },
      { value = 2, label = "without compromise" },
    ]
  }
  markers = [
    { value = 1, label = "Like", color = "green" },
    { value = 2, label = "Dislike", color = "red" },
  ]
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const q = r.program!.find((p) => p.kind === "textHighlight") as
        | {
            tokens: {
              kind: string;
              choices: Array<{ value: number; label: string }>;
            };
          }
        | undefined;
      expect(q?.tokens.kind).toBe("static");
      expect(q?.tokens.choices).toEqual([
        { value: 1, label: "great value" },
        { value: 2, label: "without compromise" },
      ]);
    });

    it("rejects markers missing color", async () => {
      const hcl = `
textHighlight "Q4" {
  prompt = "?"
  tokens = {
    kind = "text"
    text = "Hello world"
  }
  markers = [
    { value = 1, label = "Positive" },
  ]
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toContain("must declare `color`");
    });

    it("rejects unknown tokens kind", async () => {
      const hcl = `
textHighlight "Q4" {
  prompt = "?"
  tokens = {
    kind = "passage"
    text = "Hello"
  }
  markers = [
    { value = 1, label = "Positive", color = "#39B54A" },
  ]
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toMatch(/tokens\.kind.*"passage".*unknown/i);
    });

    it("rejects missing tokens or markers", async () => {
      const missingTokens = await compileHcl(`
textHighlight "Q4" {
  prompt = "?"
  markers = [
    { value = 1, label = "Positive", color = "#39B54A" },
  ]
}
`);
      expect(missingTokens.error).toContain("must declare `tokens`");

      const missingMarkers = await compileHcl(`
textHighlight "Q4" {
  prompt = "?"
  tokens = {
    kind = "text"
    text = "Hello"
  }
}
`);
      expect(missingMarkers.error).toContain("must declare `markers`");
    });
  });
});

it.each([true, false])(
  "round-trips explicit otherSpecify.required=%s",
  async (required) => {
    const source = `radio "Q" {
 prompt="Pick"
 choices={kind="static",choices=[{value="other",label="Other",otherSpecify={prompt="Details",required=${required}}}]}
}`;
    const result = await compileHcl(source);
    expect(result.error).toBeUndefined();
    expect(result.program?.[0]).toMatchObject({
      choices: { choices: [{ otherSpecify: { prompt: "Details", required } }] },
    });
  },
);

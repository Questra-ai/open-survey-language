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
manyOf "A1" {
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
  page = Screener
  prompt  = "?"
  scalar  = "text"
}
scalar "A2" {
  page = Main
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
  page = Intro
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

  it("reads `scalar.repeat` as the list-of-N idiom", async () => {
    const hcl = `
scalar "Q19" {
  prompt = "List up to three reasons."
  scalar = "paragraph"
  repeat = { min = 1, max = 3 }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const q19 = r.program!.find((p) => p.kind === "scalar") as
      { repeat?: { min: number; max: number; slots?: number } } | undefined;
    expect(q19?.repeat).toEqual({ min: 1, max: 3 });
  });

  it("reads `videoResponse.recording` bounds", async () => {
    const hcl = `
videoResponse "Q43" {
  prompt = "Record a short recap."
  recording = { minSeconds = 30, maxSeconds = 60, allowUpload = false }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const q43 = r.program!.find((p) => p.kind === "videoResponse") as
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

  it("rejects `scalar.repeat` on boolean / date scalars", async () => {
    const hcl = `
scalar "Q19" {
  prompt = "?"
  scalar = "boolean"
  repeat = { min = 1, max = 3 }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeDefined();
    expect(String(r.error)).toMatch(/repeat is only valid for/);
  });

  it("rejects `scalar.repeat` with max < min", async () => {
    const hcl = `
scalar "Q19" {
  prompt = "?"
  scalar = "text"
  repeat = { min = 3, max = 1 }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeDefined();
    expect(String(r.error)).toMatch(/repeat\.max .* must be >= repeat\.min/);
  });

  it("accepts function-call expressions on `when`", async () => {
    const hcl = `
manyOf "S1" {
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
    // `default = "fallback"` → the Receive's default becomes the
    // string-literal expression `"fallback"`.
    const hcl = `
receive "PID" {
  type    = "text"
  from    = { kind = "queryString", key = "pid" }
  default = "fallback"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const recv = r.program!.find((p) => p.kind === "receive") as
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
  separator = "segment"

  manyOf "Q18" {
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

  manyOf "Q19" {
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
      separator?: string;
      body: Array<{ kind: string; name: string }>;
    };
    expect(g.kind).toBe("group");
    expect(g.name).toBe("TourismBlock");
    expect(g.randomize).toBe("flip");
    expect(g.separator).toBe("segment");
    expect(g.body.map((b) => b.name)).toEqual(["Q18", "Q19"]);
  });

  it("rejects body = [...] array syntax on group", async () => {
    const hcl = `
group "TourismBlock" {
  randomize = true
  body = [{ kind = "manyOf", name = "Q18" }]
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeDefined();
    expect(r.error).toContain("native nested blocks");
  });

  it("rejects `forEach.where` with a migration message pointing at a list comprehension", async () => {
    // `where` was hard-removed: per-item filtering moved into `over` via
    // a list comprehension `[for x in src : x if pred]` so iteration
    // count and gating are both expressed by what `over` evaluates to.
    // The fromHcl error must mention `for` so the migration target is
    // unambiguous.
    const hcl = `
forEach "loop" {
  over  = Q1.selected
  as    = "brand"
  where = brand.value != 99

  scalar "rating" {
    prompt = "Rate?"
    scalar = "integer"
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeDefined();
    expect(r.error).toContain("`where` is no longer accepted");
    expect(r.error).toContain("for x in");
  });

  it("rejects `forEach.when` with a migration message pointing at ternary `over`", async () => {
    // `when` was hard-removed on `forEach` only. Whole-loop gating now
    // lives in `over` via `condition ? source : null` (null/undefined
    // skips the loop entirely).
    const hcl = `
forEach "loop" {
  over = Q1.selected
  as   = "brand"
  when = Q0.value == 1

  scalar "rating" {
    prompt = "Rate?"
    scalar = "integer"
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeDefined();
    expect(r.error).toContain("`when` is no longer accepted");
    expect(r.error).toContain("null");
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
    // `present` before `oneOf` before `scalar` — proves the recursive
    // scanner recovers ordering across heterogeneous kinds inside a loop,
    // the same way the top-level scanner does across the program.
    const hcl = `
forEach "loop" {
  over = items
  as   = "item"

  present "intro" {
    content = "<p>Round \${loopIndex}</p>"
  }

  oneOf "rating" {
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
      "present:intro",
      "oneOf:rating",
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

  present "A2_intro" {
    when    = loopIndex == 0
    content = "<p>Next, we'd like you to compare benefits.</p>"
  }

  maxdiffPick "A2" {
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
      "present:A2_intro",
      "maxdiffPick:A2",
    ]);
  });

  it("supports nested forEach (loop-in-loop)", async () => {
    const hcl = `
forEach "outer" {
  over = products
  as   = "product"

  present "header" {
    content = "<p>\${product.label}</p>"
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
    expect(outer.body.map((b) => b.kind)).toEqual(["present", "forEach"]);
    const inner = outer.body[1]!;
    expect(inner.name).toBe("inner");
    expect(inner.body?.map((b) => b.name)).toEqual(["rating"]);
  });

  it("rejects `body = [...]` array syntax on forEach with a clear error", async () => {
    const hcl = `
forEach "loop" {
  over = items
  as   = "item"
  body = [
    { kind = "scalar", name = "Q1", prompt = "?", scalar = "text" }
  ]
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeDefined();
    expect(r.error).toContain("`body = [");
    expect(r.error).toContain("native nested blocks");
  });

  it("keeps top-level and forEach-body label cursors independent", async () => {
    // A `oneOf "Q1"` at the top level and a `oneOf "Q1"` inside a forEach
    // body must be drawn from independent hcl2json subtrees. Per-frame
    // cursors guarantee neither cursor advances the other.
    const hcl = `
oneOf "Q1" {
  prompt  = "Top-level Q1"
  choices = { kind = "static", choices = [
    { value = 1, label = "Yes" }
  ]}
}

forEach "loop" {
  over = items
  as   = "item"

  oneOf "Q1" {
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
    expect(top.kind).toBe("oneOf");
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

oneOf "Q1H" {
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
      (p) => p.kind === "oneOf" && (p as { name: string }).name === "Q1H",
    ) as { autoSet?: { when: string; value: string } } | undefined;
    expect(q1h?.autoSet).toEqual({
      when: "CNTMJR.value < 2",
      value: "Q1_NEW[0]",
    });
  });

  it("flattens metadata totalRespondents to a top-level field", async () => {
    const hcl = `
metadata {
  name             = "Quota Study"
  locale           = "en-US"
  totalRespondents = 800
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    expect(r.program![0]).toMatchObject({
      kind: "metadata",
      name: "Quota Study",
      locale: "en-US",
      totalRespondents: 800,
    });
  });

  it("parses top-level quota resources with mixed constraint families", async () => {
    const hcl = `
metadata {
  name             = "Quota Study"
  totalRespondents = 800
}

quota "productCell" {
  bucket "powder" {
    when   = contains(Q0A, 1)
    target = 320
  }
  bucket "creamSoft" {
    when   = contains(Q0A, 2)
    target = 320
  }
}

quota "costSensitivity" {
  bucket "lowestPrice" {
    when = S10c == 1
    max  = 160
  }
  bucket "premiumOrNoFactor" {
    when = S10c == 3 || S10c == 4
    min  = 400
  }
  bucket "balanced" {
    when = S10c == 2
    min  = 100
    max  = 300
  }
  bucket "boutique" {
    when       = S10c == 5
    minPercent = 5
    maxPercent = 20
  }
}

quota "ageDistribution" {
  when = S0A == 1

  bucket "age18To34" { when = contains([1, 2], hS2b.value) }
  bucket "age35To54" { when = contains([3, 4], hS2b.value) }
  bucket "age55Plus" { when = hS2b.value == 5 }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();

    // Bucket order in the IR is hcl2json's labeled-key order (alphabetical).
    // This is intentional — bucket evaluation is parallel against each
    // respondent, so ordering has no execution semantics.
    const productCell = r.program!.find(
      (p) =>
        p.kind === "quota" && (p as { name: string }).name === "productCell",
    ) as { buckets: Array<{ name: string; when: string; target?: number }> };
    expect(productCell.buckets).toEqual(
      expect.arrayContaining([
        { name: "powder", when: "contains(Q0A, 1)", target: 320 },
        { name: "creamSoft", when: "contains(Q0A, 2)", target: 320 },
      ]),
    );
    expect(productCell.buckets).toHaveLength(2);

    const costSensitivity = r.program!.find(
      (p) =>
        p.kind === "quota" &&
        (p as { name: string }).name === "costSensitivity",
    ) as {
      buckets: Array<{
        name: string;
        when: string;
        target?: number;
        max?: number;
        min?: number;
        minPercent?: number;
        maxPercent?: number;
      }>;
    };
    expect(costSensitivity).not.toHaveProperty("total");
    expect(costSensitivity.buckets).toEqual(
      expect.arrayContaining([
        { name: "lowestPrice", when: "S10c == 1", max: 160 },
        { name: "premiumOrNoFactor", when: "S10c == 3 || S10c == 4", min: 400 },
        { name: "balanced", when: "S10c == 2", min: 100, max: 300 },
        {
          name: "boutique",
          when: "S10c == 5",
          minPercent: 5,
          maxPercent: 20,
        },
      ]),
    );

    const ageDistribution = r.program!.find(
      (p) =>
        p.kind === "quota" &&
        (p as { name: string }).name === "ageDistribution",
    ) as {
      when?: string;
      buckets: Array<{ name: string; when: string; target?: number }>;
    };
    expect(ageDistribution.when).toBe("S0A == 1");
    expect(ageDistribution.buckets).toEqual(
      expect.arrayContaining([
        { name: "age18To34", when: "contains([1, 2], hS2b.value)" },
        { name: "age35To54", when: "contains([3, 4], hS2b.value)" },
        { name: "age55Plus", when: "hS2b.value == 5" },
      ]),
    );
    // Tally buckets: no constraint fields at all.
    for (const bucket of ageDistribution.buckets) {
      expect(bucket.target).toBeUndefined();
    }
  });

  it("rejects quota buckets that combine `target` with `min` / `max`", async () => {
    const hcl = `
metadata { name = "X" }

quota "bad" {
  bucket "mixed" {
    when   = Q1 == 1
    target = 100
    max    = 50
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const validated = ProgramSchema.safeParse(r.program);
    expect(validated.success).toBe(false);
    if (!validated.success) {
      expect(
        validated.error.issues.some((i) => i.message.includes("target")),
      ).toBe(true);
    }
  });

  it("rejects quota buckets where `min` exceeds `max`", async () => {
    const hcl = `
metadata { name = "X" }

quota "bad" {
  bucket "inverted" {
    when = Q1 == 1
    min  = 200
    max  = 100
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const validated = ProgramSchema.safeParse(r.program);
    expect(validated.success).toBe(false);
    if (!validated.success) {
      expect(
        validated.error.issues.some((i) =>
          i.message.includes("less than or equal to `max`"),
        ),
      ).toBe(true);
    }
  });

  it("accepts `*Percent` buckets at the schema level — the verifier flags missing `metadata.totalRespondents`", async () => {
    const hcl = `
metadata { name = "X" }

quota "bad" {
  bucket "uncapped" {
    when       = Q1 == 1
    maxPercent = 20
  }
}

scalar "Q1" {
  prompt = "?"
  scalar = "integer"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const validated = ProgramSchema.safeParse(r.program);
    expect(validated.success).toBe(true);
  });

  it("accepts bare null expression literals", async () => {
    const hcl = `
compute "Empty" {
  type       = "null"
  expression = null
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const empty = r.program!.find(
      (p) => p.kind === "compute" && (p as { name: string }).name === "Empty",
    ) as { expression?: string } | undefined;
    expect(empty?.expression).toBe("null");
  });

  it("accepts HCL literal arrays and objects in expression attributes", async () => {
    const hcl = `
compute "AssignedCells" {
  type       = "array"
  expression = [1, 2, 3]
}

oneOf "Q1" {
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
        p.kind === "compute" &&
        (p as { name: string }).name === "AssignedCells",
    ) as { expression?: string } | undefined;
    const q1 = r.program!.find(
      (p) => p.kind === "oneOf" && (p as { name: string }).name === "Q1",
    ) as { input?: { orderFrom?: string } } | undefined;

    expect(assigned?.expression).toBe("[1, 2, 3]");
    expect(q1?.input?.orderFrom).toBe("[3, 1, 2]");
  });

  it("rejects `selectedIf` in HCL on compute choices", async () => {
    const hcl = `
oneOf "Q1" {
  prompt  = "Pick one"
  choices = { kind = "static", choices = [
    { value = 1, label = "A" },
    { value = 2, label = "B" }
  ]}
}

compute "Derived" {
  type = "multi"
  choices = {
    kind = "static"
    choices = [
      { value = 10, label = "A-derived", selectedIf = Q1.value == 1 },
      { value = 20, label = "B-derived", selectedIf = Q1.value == 2 }
    ]
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeDefined();
    expect(r.error).toContain("`selectedIf` is not valid HCL");
  });

  it("accepts flat compute coded values with descriptions", async () => {
    const hcl = `
oneOf "Q1" {
  prompt  = "Pick one"
  choices = { kind = "static", choices = [
    { value = 1, label = "A" },
    { value = 2, label = "B" }
  ]}
}

compute "Derived" {
  type = "multi"
  choices = [
    { value = 10, description = "A-derived", when = Q1.value == 1 },
    { value = 20, description = "B-derived", when = Q1.value == 2 }
  ]
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const derived = r.program!.find(
      (p) => p.kind === "compute" && (p as { name: string }).name === "Derived",
    ) as
      | {
          type?: "multi";
          choices?: {
            kind: "static";
            choices: Array<{ label?: string; when?: string }>;
          };
        }
      | undefined;
    expect(derived?.choices?.kind).toBe("static");
    expect(derived?.choices?.choices.map((choice) => choice.label)).toEqual([
      "A-derived",
      "B-derived",
    ]);
    expect(derived?.choices?.choices.map((choice) => choice.when)).toEqual([
      "Q1.value == 1",
      "Q1.value == 2",
    ]);
  });

  it("accepts nested compute choice blocks with when predicates", async () => {
    const hcl = `
oneOf "Q1" {
  prompt  = "Pick one"
  choices = { kind = "static", choices = [
    { value = 1, label = "A" },
    { value = 2, label = "B" }
  ]}
}

compute "Derived" {
  type = "multi"

  choice {
    value = 10
    description = "A-derived"
    when = Q1.value == 1
  }

  choice {
    value = 20
    when = Q1.value == 2
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const derived = r.program!.find(
      (p) => p.kind === "compute" && (p as { name: string }).name === "Derived",
    ) as
      | {
          type?: "multi";
          choices?: {
            kind: "static";
            choices: Array<{ label?: string; when?: string }>;
          };
        }
      | undefined;
    expect(derived?.type).toBe("multi");
    expect(derived?.choices?.choices.map((choice) => choice.label)).toEqual([
      "A-derived",
      "20",
    ]);
    expect(derived?.choices?.choices.map((choice) => choice.when)).toEqual([
      "Q1.value == 1",
      "Q1.value == 2",
    ]);
  });

  it("accepts page references on compute resources", async () => {
    const hcl = `
compute "Derived" {
  type = "integer"
  expression = 1
  page = Hidden
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const derived = r.program!.find(
      (p) => p.kind === "compute" && (p as { name: string }).name === "Derived",
    ) as ({ page?: { name: string } } & { kind: "compute" }) | undefined;
    expect(derived?.page?.name).toBe("Hidden");
  });

  it("rejects root when tags on compute resources", async () => {
    const hcl = `
oneOf "Q1" {
  prompt  = "Pick one"
  choices = { kind = "static", choices = [
    { value = 1, label = "A" }
  ]}
}

compute "Derived" {
  type = "integer"
  expression = 1
  when = Q1.presented
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    expect(r.program).toHaveLength(2);
    const derived = r.program?.find(
      (resource) => resource.kind === "compute" && resource.name === "Derived",
    );
    expect(derived).toMatchObject({
      kind: "compute",
      name: "Derived",
      type: "integer",
      expression: "1",
    });
    expect(derived).not.toHaveProperty("when");
  });

  it("auto-repairs root when on compute while preserving choice-level when", async () => {
    const hcl = `
oneOf "Q1" {
  prompt  = "Pick one"
  choices = { kind = "static", choices = [
    { value = 1, label = "A" }
  ]}
}

compute "PRI_TEXT" {
  when = Q1.presented
  type = "single"

  choice {
    value       = 1
    description = "Voice issue"
    when        = contains(Q1, 1)
  }
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const compute = r.program?.find(
      (resource) => resource.kind === "compute" && resource.name === "PRI_TEXT",
    );
    expect(compute).toMatchObject({
      kind: "compute",
      name: "PRI_TEXT",
      type: "single",
    });
    expect(compute).not.toHaveProperty("when");
    if (compute?.kind === "compute" && compute.type === "single") {
      expect(compute.choices.kind).toBe("static");
      if (compute.choices.kind === "static") {
        expect(compute.choices.choices[0]?.when).toBe("contains(Q1, 1)");
      }
    }
  });

  it("parses minDwellSeconds on present resources", async () => {
    const hcl = `
present "concept" {
    page            = Concept
  minDwellSeconds = 10
  content         = "<p>Read carefully.</p>"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const present = r.program?.find(
      (resource) => resource.kind === "present" && resource.name === "concept",
    );
    expect(present).toMatchObject({
      kind: "present",
      name: "concept",
      minDwellSeconds: 10,
    });
  });

  it("parses local filename media sources", async () => {
    const r = await compileHcl(`
image "logo" {
  source   = "embedded-001.png"
  mimeType = "image/png"
  alt      = "Logo"
}

file "brands" {
  source   = "Vehicle Brands.xlsx"
  mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
}
`);
    expect(r.error).toBeUndefined();
    expect(
      r.program?.find(
        (resource) => resource.kind === "image" && resource.name === "logo",
      ),
    ).toMatchObject({
      kind: "image",
      name: "logo",
      source: { kind: "local", filename: "embedded-001.png" },
      mimeType: "image/png",
    });
    expect(
      r.program?.find(
        (resource) => resource.kind === "file" && resource.name === "brands",
      ),
    ).toMatchObject({
      kind: "file",
      name: "brands",
      source: { kind: "local", filename: "Vehicle Brands.xlsx" },
    });
  });

  it("parses table from file and inline rows", async () => {
    const fromFile = await compileHcl(`
file "vehicleBrandsXlsx" {
  source   = "questra://files/brands"
  mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
}

table "brandSegments" {
  from  = vehicleBrandsXlsx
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
      from: "vehicleBrandsXlsx",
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
file "f" {
  source   = "questra://files/x"
  mimeType = "text/csv"
}
table "t" {
  from = f
  rows = [{ A = 1 }]
}
`);
    expect(r.error).toBeDefined();
  });

  it("parses entryTrace = true as 0.5s on paragraph scalars", async () => {
    const hcl = `
scalar "QC1" {
  scalar     = "paragraph"
  prompt     = "Describe…"
  entryTrace = true
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const qc1 = r.program?.find(
      (resource) => resource.kind === "scalar" && resource.name === "QC1",
    );
    expect(qc1).toMatchObject({
      kind: "scalar",
      name: "QC1",
      entryTrace: { intervalSeconds: 0.5 },
    });
  });

  it("parses entryTrace = { intervalSeconds } and otherSpecify.entryTrace", async () => {
    const hcl = `
scalar "QC3" {
  scalar     = "paragraph"
  prompt     = "…"
  entryTrace = { intervalSeconds = 1 }
}

oneOf "QV1" {
  prompt = "Pick"
  choices = [
    {
      value = 99
      label = "Other"
      otherSpecify = {
        prompt     = "Please specify:"
        entryTrace = true
      }
    }
  ]
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const qc3 = r.program?.find(
      (resource) => resource.kind === "scalar" && resource.name === "QC3",
    );
    expect(qc3).toMatchObject({
      entryTrace: { intervalSeconds: 1 },
    });
    const qv1 = r.program?.find(
      (resource) => resource.kind === "oneOf" && resource.name === "QV1",
    );
    expect(qv1?.kind).toBe("oneOf");
    if (qv1?.kind === "oneOf" && qv1.choices.kind === "static") {
      expect(qv1.choices.choices[0]?.otherSpecify).toEqual({
        prompt: "Please specify:",
        entryTrace: { intervalSeconds: 0.5 },
      });
    }
  });

  it("rejects entryTrace on non-text scalars and with repeat", async () => {
    const badKind = await compileHcl(`
scalar "N1" {
  scalar     = "integer"
  prompt     = "Age"
  entryTrace = true
}
`);
    expect(badKind.error).toBeDefined();

    const withRepeat = await compileHcl(`
scalar "R1" {
  scalar     = "text"
  prompt     = "Reasons"
  repeat     = { min = 1, max = 3 }
  entryTrace = true
}
`);
    expect(withRepeat.error).toBeDefined();
  });

  it("auto-repairs unescaped HTML attribute quotes in present video blocks", async () => {
    const hcl = `
video "videoA_clip" {
  source   = "questra://files/clip"
  mimeType = "video/mp4"
}

present "VIDEOA" {
  content = "<video controls><source src="\${videoA_clip.source}" type="\${videoA_clip.mimeType}"></video>"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const present = r.program?.find(
      (resource) => resource.kind === "present" && resource.name === "VIDEOA",
    );
    expect(present).toMatchObject({ kind: "present", name: "VIDEOA" });
    if (present?.kind === "present") {
      expect(present.content).toContain('src="${videoA_clip.source}"');
      expect(present.content).toContain('type="${videoA_clip.mimeType}"');
    }
  });

  it("auto-repairs unescaped HTML attribute quotes in long present img blocks", async () => {
    const hcl = `
image "conceptMockupCombined" {
  source = "questra://files/mockup"
  alt    = "Concept mockup"
}

present "QC3" {
  content = "<p>Please review the concept below.</p><img src="\${conceptMockupCombined.source}" alt="\${conceptMockupCombined.alt}">"
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toBeUndefined();
    const present = r.program?.find(
      (resource) => resource.kind === "present" && resource.name === "QC3",
    );
    if (present?.kind === "present") {
      expect(present.content).toContain(
        'src="${conceptMockupCombined.source}"',
      );
      expect(present.content).toContain('alt="${conceptMockupCombined.alt}"');
    }
  });

  it("escapeHtmlAttributeQuotes repairs ternary img content lines", () => {
    const line =
      '    content = "<p>${email.label}</p><img src="${email.value == 1 ? marketingEmail1.source : marketingEmail2.source}" alt="${email.label}">"';
    const fixed = escapeHtmlAttributeQuotes(line);
    expect(fixed).toContain('src=\\"${email.value == 1');
    expect(fixed).toContain('alt=\\"${email.label}\\"');
  });

  it("auto-repairs unescaped HTML attribute quotes inside forEach with ternary src", async () => {
    const hcl = `
image "marketingEmail1" { source = "questra://files/e1" }
image "marketingEmail2" { source = "questra://files/e2" }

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

  present "emailStimulus" {
    content = "<p>\${email.label}</p><img src="\${email.value == 1 ? marketingEmail1.source : marketingEmail2.source}" alt="\${email.label}">"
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
      const present = forEach.body.find(
        (resource) =>
          resource.kind === "present" && resource.name === "emailStimulus",
      );
      if (present?.kind === "present") {
        expect(present.content).toContain("${email.label}");
        expect(present.content).toContain("marketingEmail1.source");
        expect(present.content).toContain("marketingEmail2.source");
        expect(present.content).toMatch(
          /<img src="[^"]*marketingEmail1\.source/,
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

  it("rejects `anchorBottom = true` with a migration message pointing to `lockPosition`", async () => {
    const hcl = `
oneOf "Q1" {
  prompt = "Pick one:"
  choices = { kind = "static", choices = [
    { value = 1, label = "Alpha" },
    { value = 99, label = "None", anchorBottom = true }
  ]}
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toContain("lockPosition");
  });

  it("rejects per-choice `attributes` (lookup tables must be modeled as a separate compute)", async () => {
    const hcl = `
oneOf "S4a" {
  prompt = "In which state do you reside?"
  choices = { kind = "static", choices = [
    { value = "CT", label = "Connecticut", attributes = { region = "Northeast" } },
    { value = "AL", label = "Alabama",     attributes = { region = "South" } }
  ]}
}
`;
    const r = await compileHcl(hcl);
    expect(r.error).toContain("Per-choice `attributes` is not supported");
  });

  describe("sample resource", () => {
    it("parses an inline-array form sample with leastFill strategy", async () => {
      const hcl = `
sample "productCells" {
  page   = Screener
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

    it("rejects legacy strategy.family / method", async () => {
      const hcl = `
sample "bad" {
  pickN = 2
  rounds = 1
  strategy = { family = "designBalance", method = "balanced" }
  items = [
    { value = 1, label = "A" },
    { value = 2, label = "B" }
  ]
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toContain("strategy no longer uses `family` / `method`");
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

    it("parses contested.attributes on cross (placeholder CBC levels)", async () => {
      const hcl = `
cross "sbgDesign" {
  conceptsPerTask   = 2
  tasksPerVersion   = 4
  versions          = 10
  strategy          = { algorithm = "balancedOverlap" }
  contested = {
    attributes = {
      alternates = ["placeholder"]
      reason     = "CBC levels not authored in questionnaire"
    }
  }
  attribute "brand" {
    level {
      value = "a"
      label = "A"
    }
    level {
      value = "b"
      label = "B"
    }
  }
  attribute "price" {
    level {
      value = "p1"
      label = "$1"
    }
    level {
      value = "p2"
      label = "$2"
    }
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const cross = r.program![0] as {
        contested?: {
          attributes?: { alternates: string[]; reason: string };
        };
      };
      expect(cross.contested?.attributes?.alternates).toEqual(["placeholder"]);
      expect(cross.contested?.attributes?.reason).toContain("not authored");
    });

    it("parses contested.when on terminate (placeholder poison-pill predicates)", async () => {
      const hcl = `
terminationReason "TermQual" {
  disposition = "screenOut"
}

terminate "PoisonPill" {
  code = "TermQual"
  when = false
  contested = {
    when = {
      alternates = ["placeholder"]
      reason     = "string-match poison pill not expressible yet"
    }
  }
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toBeUndefined();
      const term = r.program!.find(
        (resource) =>
          resource.kind === "terminate" && resource.name === "PoisonPill",
      ) as {
        contested?: { when?: { alternates: string[]; reason: string } };
      };
      expect(term.contested?.when?.alternates).toEqual(["placeholder"]);
      expect(term.contested?.when?.reason).toContain("poison pill");
    });

    it("rejects legacy pickN on cross", async () => {
      const hcl = `
cross "bad" {
  pickN           = 2
  tasksPerVersion = 1
  versions        = 1
  strategy        = { algorithm = "random" }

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
      expect(r.error).toContain("no longer accepts `pickN`");
    });

    it("rejects legacy assignmentStrategy on cross", async () => {
      const hcl = `
cross "bad" {
  conceptsPerTask    = 2
  tasksPerVersion    = 1
  versions           = 1
  strategy           = { algorithm = "random" }
  assignmentStrategy = { family = "quota" }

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
      expect(r.error).toContain("no longer accepts `assignmentStrategy`");
    });

    it("rejects legacy strategy.family / method on cross", async () => {
      const hcl = `
cross "bad" {
  conceptsPerTask = 2
  tasksPerVersion = 1
  versions        = 1
  strategy        = { family = "designBalance", method = "dOptimal" }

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
      expect(r.error).toContain("strategy no longer uses `family` / `method`");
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
file "pricingCbcDesign" {
  source   = "questra://files/pricing-cbc.csv"
  mimeType = "text/csv"
}

cross "pricingDesign" {
  designFile        = pricingCbcDesign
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
      expect(cross.designFile).toBe("pricingCbcDesign");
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
file "pricingCbcDesign" {
  source   = "questra://files/pricing-cbc.csv"
  mimeType = "text/csv"
}

cross "pricingDesign" {
  designFile = pricingCbcDesign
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
file "pricingCbcDesign" {
  source   = "questra://files/pricing-cbc.csv"
  mimeType = "text/csv"
}

cross "pricingDesign" {
  designFile = pricingCbcDesign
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
file "pricingCbcDesign" {
  source   = "questra://files/pricing-cbc.csv"
  mimeType = "text/csv"
}

cross "pricingDesign" {
  designFile = pricingCbcDesign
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

  describe("maxdiffPick resource", () => {
    it("parses a maxdiffPick wrapped in a forEach over <sample>.assigned", async () => {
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

  maxdiffPick "Q1" {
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
      expect(ask?.kind).toBe("maxdiffPick");
      expect(ask?.items).toBe("claim");
      expect(ask?.leftLabel).toBe("Most Motivating");
      expect(ask?.rightLabel).toBe("Least Motivating");
    });

    it("rejects a maxdiffPick missing leftLabel or rightLabel", async () => {
      const hcl = `
maxdiffPick "Q1" {
  prompt = "?"
  items  = something
}
`;
      const r = await compileHcl(hcl);
      expect(r.error).toContain("leftLabel");
    });
  });

  describe("conjointPick resource", () => {
    it("parses a conjointPick wrapped in a forEach over <cross>.assigned", async () => {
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

  conjointPick "Q5" {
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
      expect(ask?.kind).toBe("conjointPick");
      expect(ask?.profiles).toBe("task");
      expect(ask?.includeNoneOption).toBe(true);
      expect(ask?.noneLabel).toBe("None of these");
      expect(ask?.display).toBe("card");
    });

    it("rejects an invalid display value", async () => {
      const hcl = `
conjointPick "Q5" {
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
    const source = `oneOf "Q" {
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

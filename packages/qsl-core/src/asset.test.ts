import { describe, expect, it } from "vitest";
import {
  CANONICAL_MIME_TYPES,
  MediaSourceSchema,
  extractPendingPlaceholderName,
  mediaCategoryFromMime,
  parseMediaSourceShorthand,
  pendingPlaceholderUri,
  renderMediaSourceShorthand,
} from "./shared/media-source.ts";
import {
  ImageResourceSchema,
  FileResourceSchema,
  assetKindForMime,
  getAssetResources,
  getPendingAssets,
  isAssetKind,
} from "./resources/asset.ts";
import { ProgramSchema, type Program } from "./types.ts";
import { compileHcl } from "./index.ts";
import { verifyProgram } from "./verifier.ts";

// ---------------------------------------------------------------------------
// MediaSource schema + URI shorthand
// ---------------------------------------------------------------------------

describe("MediaSource", () => {
  it("parses each concrete kind via schema", () => {
    expect(
      MediaSourceSchema.safeParse({ kind: "questra", fileId: "abc" }).success,
    ).toBe(true);
    expect(
      MediaSourceSchema.safeParse({ kind: "url", url: "https://x.test/y" })
        .success,
    ).toBe(true);
    expect(
      MediaSourceSchema.safeParse({
        kind: "data",
        dataUri: "data:image/png;base64,iVBORw0KGgo=",
      }).success,
    ).toBe(true);
  });

  it("parses pending with and without reason", () => {
    expect(MediaSourceSchema.safeParse({ kind: "pending" }).success).toBe(true);
    expect(
      MediaSourceSchema.safeParse({
        kind: "pending",
        reason: "awaiting client upload",
      }).success,
    ).toBe(true);
  });

  it("rejects unknown source kind", () => {
    const r = MediaSourceSchema.safeParse({ kind: "magic", value: 1 });
    expect(r.success).toBe(false);
  });

  it("rejects data: source without the data: prefix", () => {
    expect(
      MediaSourceSchema.safeParse({ kind: "data", dataUri: "plain string" })
        .success,
    ).toBe(false);
  });
});

describe("parseMediaSourceShorthand", () => {
  it("recognizes questra://files/{id}", () => {
    expect(parseMediaSourceShorthand("questra://files/abc")).toEqual({
      kind: "questra",
      fileId: "abc",
    });
  });

  it("recognizes https/http URLs", () => {
    expect(parseMediaSourceShorthand("https://x.test/y")).toEqual({
      kind: "url",
      url: "https://x.test/y",
    });
    expect(parseMediaSourceShorthand("http://x.test/y")).toEqual({
      kind: "url",
      url: "http://x.test/y",
    });
  });

  it("recognizes data: URIs", () => {
    expect(
      parseMediaSourceShorthand("data:image/png;base64,iVBORw0KGgo="),
    ).toEqual({
      kind: "data",
      dataUri: "data:image/png;base64,iVBORw0KGgo=",
    });
  });

  it("treats bare filenames as local sources", () => {
    expect(parseMediaSourceShorthand("logo.png")).toEqual({
      kind: "local",
      filename: "logo.png",
    });
    expect(parseMediaSourceShorthand("Vehicle Brands.xlsx")).toEqual({
      kind: "local",
      filename: "Vehicle Brands.xlsx",
    });
  });

  it("returns undefined for empty strings, reserved pending, and unknown URI schemes", () => {
    expect(parseMediaSourceShorthand("")).toBeUndefined();
    expect(parseMediaSourceShorthand("   ")).toBeUndefined();
    expect(parseMediaSourceShorthand("pending")).toBeUndefined();
    expect(parseMediaSourceShorthand("ftp://x.test")).toBeUndefined();
  });
});

describe("renderMediaSourceShorthand", () => {
  it("round-trips concrete kinds with parseMediaSourceShorthand", () => {
    const sources = [
      "questra://files/abc",
      "https://x.test/y",
      "data:image/png;base64,iVBORw0KGgo=",
      "embedded-001.png",
    ];
    for (const uri of sources) {
      const parsed = parseMediaSourceShorthand(uri)!;
      expect(renderMediaSourceShorthand(parsed)).toBe(uri);
    }
  });

  it("returns undefined for pending sources", () => {
    expect(renderMediaSourceShorthand({ kind: "pending" })).toBeUndefined();
    expect(
      renderMediaSourceShorthand({ kind: "pending", reason: "foo" }),
    ).toBeUndefined();
  });
});

describe("pending placeholder URIs", () => {
  it("round-trips through pending<>extract helpers", () => {
    const uri = pendingPlaceholderUri("headerLogo");
    expect(uri).toBe("questra://pending/headerLogo");
    expect(extractPendingPlaceholderName(uri)).toBe("headerLogo");
  });

  it("returns undefined for non-pending URIs", () => {
    expect(
      extractPendingPlaceholderName("questra://files/abc"),
    ).toBeUndefined();
    expect(extractPendingPlaceholderName("https://x.test")).toBeUndefined();
  });
});

describe("mediaCategoryFromMime", () => {
  it("classifies the canonical taxonomy", () => {
    for (const mime of CANONICAL_MIME_TYPES) {
      const cat = mediaCategoryFromMime(mime);
      expect(["image", "video", "audio", "unknown"]).toContain(cat);
      if (mime.startsWith("image/")) expect(cat).toBe("image");
      if (mime.startsWith("video/")) expect(cat).toBe("video");
      if (mime.startsWith("audio/")) expect(cat).toBe("audio");
    }
  });

  it("returns unknown for missing or unrecognized MIME", () => {
    expect(mediaCategoryFromMime(undefined)).toBe("unknown");
    expect(mediaCategoryFromMime("application/octet-stream")).toBe("unknown");
    expect(mediaCategoryFromMime("plaintext")).toBe("unknown");
  });
});

describe("assetKindForMime", () => {
  it("maps MIME leading segment to the asset kind", () => {
    expect(assetKindForMime("image/png")).toBe("image");
    expect(assetKindForMime("video/mp4")).toBe("video");
    expect(assetKindForMime("audio/mp3")).toBe("audio");
    expect(assetKindForMime("application/pdf")).toBe("file");
    expect(assetKindForMime("text/csv")).toBe("file");
  });

  it("falls back to file for unknown or absent MIME", () => {
    expect(assetKindForMime(undefined)).toBe("file");
    expect(assetKindForMime("octet-stream")).toBe("file");
  });
});

describe("isAssetKind", () => {
  it("recognizes the four asset kinds", () => {
    expect(isAssetKind("image")).toBe(true);
    expect(isAssetKind("video")).toBe(true);
    expect(isAssetKind("audio")).toBe(true);
    expect(isAssetKind("file")).toBe(true);
  });

  it("rejects non-asset kinds", () => {
    expect(isAssetKind("scalar")).toBe(false);
    expect(isAssetKind("media")).toBe(false);
    expect(isAssetKind("videoResponse")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Asset resource schemas
// ---------------------------------------------------------------------------

describe("ImageResourceSchema", () => {
  it("accepts a fully-resolved declaration", () => {
    const r = ImageResourceSchema.safeParse({
      kind: "image",
      name: "logo",
      source: { kind: "questra", fileId: "abc" },
      mimeType: "image/png",
      alt: "Logo",
      width: 200,
      height: 100,
    });
    expect(r.success).toBe(true);
  });

  it("accepts a pending declaration with no mimeType", () => {
    const r = ImageResourceSchema.safeParse({
      kind: "image",
      name: "pendingThing",
      source: { kind: "pending" },
    });
    expect(r.success).toBe(true);
  });

  it("rejects when source is omitted (parser is responsible for normalizing)", () => {
    // The schema is the in-memory shape — `source` is required here.
    // The HCL parser normalizes an absent attribute to `{ kind: 'pending' }`
    // before constructing the IR.
    const r = ImageResourceSchema.safeParse({
      kind: "image",
      name: "thing",
    });
    expect(r.success).toBe(false);
  });

  it("rejects identifier-shaped name violations", () => {
    expect(
      ImageResourceSchema.safeParse({
        kind: "image",
        name: "has-hyphen",
        source: { kind: "pending" },
      }).success,
    ).toBe(false);
  });

  it("rejects a mismatched kind discriminator", () => {
    expect(
      ImageResourceSchema.safeParse({
        kind: "file",
        name: "logo",
        source: { kind: "pending" },
      }).success,
    ).toBe(false);
  });
});

describe("FileResourceSchema", () => {
  it("accepts a generic file declaration", () => {
    const r = FileResourceSchema.safeParse({
      kind: "file",
      name: "report",
      source: { kind: "url", url: "https://x.test/report.pdf" },
      mimeType: "application/pdf",
    });
    expect(r.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// HCL parsing
// ---------------------------------------------------------------------------

describe("compileHcl — asset blocks", () => {
  it("parses an image block with a URI shorthand source", async () => {
    const r = await compileHcl(`
metadata { name = "x" }

image "logo" {
  source   = "questra://files/abc123"
  mimeType = "image/png"
  alt      = "Company logo"
  width    = 200
  height   = 100
}
`);
    expect(r.error).toBeUndefined();
    const program = ProgramSchema.parse(r.program!);
    const assets = getAssetResources(program);
    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({
      kind: "image",
      name: "logo",
      source: { kind: "questra", fileId: "abc123" },
      mimeType: "image/png",
      alt: "Company logo",
      width: 200,
      height: 100,
    });
  });

  it("parses each asset kind", async () => {
    const r = await compileHcl(`
metadata { name = "x" }
image "img" {
  source   = "questra://files/i"
  mimeType = "image/png"
}
video "clip" {
  source   = "https://x.test/v.mp4"
  mimeType = "video/mp4"
}
audio "tune" {
  source   = "https://x.test/a.mp3"
  mimeType = "audio/mp3"
}
file "doc" {
  source   = "https://x.test/d.pdf"
  mimeType = "application/pdf"
}
`);
    expect(r.error).toBeUndefined();
    const program = ProgramSchema.parse(r.program!);
    expect(getAssetResources(program).map((a) => a.kind)).toEqual([
      "image",
      "video",
      "audio",
      "file",
    ]);
  });

  it("parses each URI shorthand kind", async () => {
    const r = await compileHcl(`
metadata { name = "x" }
image "q" {
  source   = "questra://files/abc"
  mimeType = "image/png"
}
image "u" {
  source   = "https://x.test/y.png"
  mimeType = "image/png"
}
image "d" {
  source   = "data:image/png;base64,iVBORw0KGgo="
  mimeType = "image/png"
}
`);
    expect(r.error).toBeUndefined();
    const program = ProgramSchema.parse(r.program!);
    const assets = getAssetResources(program);
    expect(assets.map((a) => a.source)).toEqual([
      { kind: "questra", fileId: "abc" },
      { kind: "url", url: "https://x.test/y.png" },
      { kind: "data", dataUri: "data:image/png;base64,iVBORw0KGgo=" },
    ]);
  });

  it('normalizes an omitted source to { kind: "pending" }', async () => {
    const r = await compileHcl(`
metadata { name = "x" }
image "absent" {
  mimeType = "image/jpeg"
  alt      = "TBD"
}
`);
    expect(r.error).toBeUndefined();
    const program = ProgramSchema.parse(r.program!);
    expect(getAssetResources(program)[0]!.source).toEqual({ kind: "pending" });
  });

  it("parses an explicit pending source with a reason", async () => {
    const r = await compileHcl(`
metadata { name = "x" }
image "explicit" {
  source = { kind = "pending", reason = "awaiting client upload" }
}
`);
    expect(r.error).toBeUndefined();
    const program = ProgramSchema.parse(r.program!);
    expect(getAssetResources(program)[0]!.source).toEqual({
      kind: "pending",
      reason: "awaiting client upload",
    });
  });

  it("parses an explicit object source for each concrete kind", async () => {
    const r = await compileHcl(`
metadata { name = "x" }
image "q" {
  source   = { kind = "questra", fileId = "abc" }
  mimeType = "image/png"
}
image "u" {
  source   = { kind = "url", url = "https://x.test/y" }
  mimeType = "image/png"
}
image "d" {
  source   = { kind = "data", dataUri = "data:image/png;base64,iVBORw0KGgo=" }
  mimeType = "image/png"
}
`);
    expect(r.error).toBeUndefined();
    const program = ProgramSchema.parse(r.program!);
    expect(getAssetResources(program).map((a) => a.source.kind)).toEqual([
      "questra",
      "url",
      "data",
    ]);
  });

  it("errors on an unrecognized URI shorthand", async () => {
    const r = await compileHcl(`
metadata { name = "x" }
image "bad" { source = "ftp://nope" }
`);
    expect(r.error).toBeDefined();
    expect(r.error).toMatch(/not a recognized shorthand/);
  });

  it("errors when source object lacks a kind discriminator", async () => {
    const r = await compileHcl(`
metadata { name = "x" }
image "bad" { source = { fileId = "abc" } }
`);
    expect(r.error).toBeDefined();
    expect(r.error).toMatch(/missing `kind` discriminator/);
  });

  it("errors when source.kind is unknown", async () => {
    const r = await compileHcl(`
metadata { name = "x" }
image "bad" { source = { kind = "magic", value = 1 } }
`);
    expect(r.error).toBeDefined();
    expect(r.error).toMatch(/source\.kind "magic" is not one of/);
  });

  it("preserves document order across mixed kinds", async () => {
    const r = await compileHcl(`
metadata { name = "x" }
image "logo" {
  source   = "questra://files/abc"
  mimeType = "image/png"
}
scalar "S1" {
  prompt = "see <img src=\\"\${logo.source}\\">"
  scalar = "text"
}
file "footer" {
  mimeType = "application/pdf"
}
`);
    expect(r.error).toBeUndefined();
    expect(r.program!.map((res) => res.kind)).toEqual([
      "metadata",
      "image",
      "scalar",
      "file",
    ]);
  });
});

// ---------------------------------------------------------------------------
// Verifier — per-resource and cross-resource asset checks
// ---------------------------------------------------------------------------

const programWith = (...resources: Program): Program => resources;

const baseScalar = (
  overrides: Partial<{ name: string; prompt: string; when: string }> = {},
): Program[number] => {
  const out: Record<string, unknown> = {
    kind: "scalar",
    name: overrides.name ?? "S1",
    scalar: "text",
    prompt: overrides.prompt ?? "?",
  };
  if (overrides.when !== undefined) out["when"] = overrides.when;
  return out as Program[number];
};

describe("verifyProgram — asset findings", () => {
  it("emits no findings for a clean program with referenced image", () => {
    const program = programWith(
      {
        kind: "image",
        name: "logo",
        source: { kind: "questra", fileId: "abc" },
        mimeType: "image/png",
        alt: "Logo",
      },
      baseScalar({
        prompt: 'See <img src="${logo.source}" alt="${logo.alt}">.',
      }),
    );
    const r = verifyProgram(program);
    const triage = r.triage.filter((t) =>
      t.reasons.some((reason) =>
        reason.includes("declared but no expression references it"),
      ),
    );
    expect(triage).toEqual([]);
  });

  it("flags a dangling expression reference via the standard scope check", () => {
    const program = programWith(
      baseScalar({ prompt: 'See <img src="${missing.source}">.' }),
    );
    const r = verifyProgram(program);
    const finding = r.triage.find((t) =>
      t.reasons.some((reason) =>
        reason.includes('undeclared identifier "missing"'),
      ),
    );
    expect(finding).toBeDefined();
  });

  it("flags accessing a non-exposed member on an image resource", () => {
    // `.source` / `.alt` / `.mimeType` / `.width` / `.height` /
    // `.durationMs` are exposed; anything else (`.value`, `.presented`,
    // `.foo`) should trip the member-exposes check.
    const program = programWith(
      {
        kind: "image",
        name: "logo",
        source: { kind: "questra", fileId: "abc" },
        mimeType: "image/png",
      },
      baseScalar({ prompt: 'See <img src="${logo.value}">.' }),
    );
    const r = verifyProgram(program);
    const finding = r.triage.find((t) =>
      t.reasons.some((reason) =>
        reason.includes('image does not expose ".value"'),
      ),
    );
    expect(finding).toBeDefined();
  });

  it("does NOT flag access to .source on an image resource", () => {
    const program = programWith(
      {
        kind: "image",
        name: "logo",
        source: { kind: "questra", fileId: "abc" },
        mimeType: "image/png",
      },
      baseScalar({ prompt: 'See <img src="${logo.source}">.' }),
    );
    const r = verifyProgram(program);
    const memberFinding = r.triage.find((t) =>
      t.reasons.some((reason) => reason.includes("does not expose")),
    );
    expect(memberFinding).toBeUndefined();
  });

  it("flags an unused asset declaration as medium", () => {
    const program = programWith(
      {
        kind: "image",
        name: "orphan",
        source: { kind: "questra", fileId: "abc" },
        mimeType: "image/png",
      },
      baseScalar({ prompt: "no reference" }),
    );
    const r = verifyProgram(program);
    const finding = r.triage.find((t) =>
      t.reasons.some((reason) =>
        reason.includes("declared but no expression references it"),
      ),
    );
    expect(finding?.level).toBe("medium");
  });

  it("counts a `when`-clause reference as a use (not unused)", () => {
    const program = programWith(
      {
        kind: "image",
        name: "gate",
        source: { kind: "questra", fileId: "abc" },
        mimeType: "image/png",
      },
      baseScalar({
        when: 'gate.source != ""',
        prompt: "irrelevant",
      }),
    );
    const r = verifyProgram(program);
    const finding = r.triage.find((t) =>
      t.reasons.some((reason) =>
        reason.includes("declared but no expression references it"),
      ),
    );
    expect(finding).toBeUndefined();
  });

  it("flags a non-canonical MIME as medium", () => {
    const program = programWith(
      {
        kind: "file",
        name: "odd",
        source: { kind: "questra", fileId: "abc" },
        mimeType: "application/octet-stream",
      },
      baseScalar({ prompt: 'See <a href="${odd.source}">.' }),
    );
    const r = verifyProgram(program);
    const finding = r.triage.find((t) =>
      t.reasons.some((reason) =>
        reason.includes("outside the canonical taxonomy"),
      ),
    );
    expect(finding?.level).toBe("medium");
  });

  it("flags a concrete source missing mimeType as low (per-resource rule)", () => {
    const program = programWith(
      {
        kind: "image",
        name: "noMime",
        source: { kind: "questra", fileId: "abc" },
      },
      baseScalar({ prompt: 'See <img src="${noMime.source}">.' }),
    );
    const r = verifyProgram(program);
    const finding = r.triage.find((t) =>
      t.reasons.some((reason) => reason.includes("but no `mimeType`")),
    );
    expect(finding?.level).toBe("low");
  });

  it("does not flag pending source as missing mimeType", () => {
    const program = programWith(
      { kind: "image", name: "pendingNoMime", source: { kind: "pending" } },
      baseScalar({ prompt: 'See <img src="${pendingNoMime.source}">.' }),
    );
    const r = verifyProgram(program);
    const finding = r.triage.find((t) =>
      t.reasons.some((reason) => reason.includes("but no `mimeType`")),
    );
    expect(finding).toBeUndefined();
  });

  describe("strictPending", () => {
    const program: Program = programWith(
      { kind: "image", name: "pending1", source: { kind: "pending" } },
      {
        kind: "image",
        name: "pending2",
        source: { kind: "pending", reason: "awaiting client upload" },
      },
      baseScalar({
        prompt:
          'See <img src="${pending1.source}"> and <img src="${pending2.source}">.',
      }),
    );

    it("does NOT flag pending sources by default", () => {
      const r = verifyProgram(program);
      const finding = r.triage.find((t) =>
        t.reasons.some((reason) => reason.includes("strict-pending mode")),
      );
      expect(finding).toBeUndefined();
    });

    it("flags pending sources as low when opt-in is enabled", () => {
      const r = verifyProgram(program, { strictPending: true });
      const findings = r.triage.filter((t) =>
        t.reasons.some((reason) => reason.includes("strict-pending mode")),
      );
      expect(findings).toHaveLength(2);
      expect(findings.every((f) => f.level === "low")).toBe(true);
      const reasons = findings.map((f) => f.reasons[0]).join(" ");
      expect(reasons).toContain("awaiting client upload");
      expect(reasons).toContain("no reason recorded");
    });
  });
});

// ---------------------------------------------------------------------------
// getPendingAssets / getAssetResources helpers
// ---------------------------------------------------------------------------

describe("getPendingAssets", () => {
  it("returns only assets with pending source", () => {
    const program = programWith(
      {
        kind: "image",
        name: "concrete",
        source: { kind: "questra", fileId: "abc" },
        mimeType: "image/png",
      },
      { kind: "image", name: "pending1", source: { kind: "pending" } },
      {
        kind: "file",
        name: "pending2",
        source: { kind: "pending", reason: "TBD" },
      },
      baseScalar({}),
    );
    const pending = getPendingAssets(program);
    expect(pending.map((a) => a.name)).toEqual(["pending1", "pending2"]);
  });

  it("returns empty when no assets or no pending", () => {
    expect(getPendingAssets([])).toEqual([]);
    expect(
      getPendingAssets(
        programWith({
          kind: "image",
          name: "concrete",
          source: { kind: "questra", fileId: "abc" },
          mimeType: "image/png",
        }),
      ),
    ).toEqual([]);
  });
});

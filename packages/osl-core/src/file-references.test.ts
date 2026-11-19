import { describe, expect, it } from "vitest";
import {
  FileNameSchema,
  ProgramSchema,
  Expressions,
  compileHcl,
  fileNameIssue,
  fileNameSegments,
  parseTranslationFile,
  referencedFiles,
  serializeProgramToHcl,
  verifyProgram,
  type Program,
  type TranslationFile,
} from "./index.ts";

async function program(source: string): Promise<Program> {
  const result = await compileHcl(source);
  expect(result.error).toBeUndefined();
  return ProgramSchema.parse(result.program);
}
const errors = (p: Program, files: TranslationFile[] = []) =>
  verifyProgram(p, { translations: files })
    .triage.filter((entry) => entry.level === "low")
    .map((entry) => ({ path: entry.path, reasons: entry.reasons }));

const survey = `metadata {
  name = "Files"
  locale = "en"
  locales = ["fr"]
  translations = { fr = { name = "Fichiers" } }
}
choiceList "brands" {
  choices = [{ value = "acme", label = "Acme" }, { value = "zenith", label = "Zenith" }]
  translations = {
    fr = { "choices.acme.label" = "Acme", "choices.zenith.label" = "Zénith" }
  }
}
present "welcome" {
  content = "![Our logo](\${file("logo.png")}) Welcome. [Terms](\${file("terms.pdf")})"
  translations = {
    fr = { content = "![Notre logo](\${file("logo-fr.png")}) Bienvenue. [Conditions](\${file("terms.pdf")})" }
  }
}
table "segments" {
  from = file("segments.csv")
}
cross "design" {
  designFile = file("design.csv")
  conceptsPerTask = 2
  tasksPerVersion = 3
  versions = 4
  attribute "brand" {
    levels = [{ value = "a" }, { value = "b" }]
  }
  attribute "price" {
    levels = [{ value = 1 }, { value = 2 }]
  }
}
compute "clip" {
  type = "string"
  expression = file("intro.mp4")
}
forEach "eachBrand" {
  over = brands
  as = "brand"
  scalar "opinion" {
    scalar = "text"
    prompt = "![\${brand.label}](\${file("pack-\${brand.value}.png")}) What do you think of \${brand.label}?"
    translations = {
      fr = { prompt = "![\${brand.label}](\${file("pack-\${brand.value}-fr.png")}) Que pensez-vous de \${brand.label} ?" }
    }
  }
}
`;

describe("file(name)", () => {
  it("is a standard function that returns a string", () => {
    const spec = Expressions.STANDARD_FUNCTIONS.find((f) => f.name === "file");
    expect(spec).toMatchObject({
      signature: "file(name: string) -> string",
      resultType: "string",
    });
  });

  it("limits a name to 1–255 characters, as `/`-separated segments without `\\` or control characters", () => {
    expect(fileNameIssue("logo.png")).toBeUndefined();
    expect(fileNameIssue("Été 2026 (final).pdf")).toBeUndefined();
    expect(fileNameIssue("a".repeat(255))).toBeUndefined();
    expect(fileNameIssue("")).toContain("must not be empty");
    expect(fileNameIssue("a".repeat(256))).toContain("at most 255");
    for (const name of ["img\\logo.png", "a\nb", "a\u0000b"])
      expect(fileNameIssue(name), JSON.stringify(name)).toContain(
        "must not contain",
      );
    // A name may be a path: folders are segments of the name.
    expect(fileNameIssue("img/logo.png")).toBeUndefined();
    expect(fileNameIssue("brands/acme/pack shot.png")).toBeUndefined();
    expect(fileNameSegments("img/logo.png")).toEqual(["img", "logo.png"]);
    for (const name of [
      "/logo.png",
      "img/",
      "img//logo.png",
      "../logo.png",
      "img/./logo.png",
      "..",
    ])
      expect(fileNameIssue(name), JSON.stringify(name)).toContain(
        "segments separated by",
      );
    expect(FileNameSchema.safeParse("logo.png").success).toBe(true);
    expect(FileNameSchema.safeParse("img/logo.png").success).toBe(true);
    expect(FileNameSchema.safeParse("img//logo.png").success).toBe(false);
  });

  it("lists every referenced file with the path it came from", async () => {
    const p = await program(survey);
    const french = parseTranslationFile(
      {
        format: "osl-translations/0",
        locale: "fr",
        translations: {
          welcome: {
            content: '![Logo](${file("logo-fichier.png")}) Bienvenue.',
          },
          opinion: {
            prompt:
              '![${brand.label}](${file("boite-${brand.value}.png")}) Avis sur ${brand.label} ?',
          },
        },
      },
      "fr.translations.json",
    );
    expect(french.errors).toEqual([]);
    expect(errors(p)).toEqual([]);
    expect(referencedFiles(p, [french.file!])).toEqual({
      findings: [],
      files: [
        { name: "logo.png", path: "program[2].content" },
        { name: "terms.pdf", path: "program[2].content" },
        { name: "segments.csv", path: "program[3].from" },
        { name: "design.csv", path: "program[4].designFile" },
        { name: "intro.mp4", path: "program[5].expression" },
        { name: "pack-acme.png", path: "program[6].body[0].prompt" },
        { name: "pack-zenith.png", path: "program[6].body[0].prompt" },
        {
          name: "logo-fr.png",
          path: 'program[2].translations["fr"]["content"]',
        },
        {
          name: "terms.pdf",
          path: 'program[2].translations["fr"]["content"]',
        },
        {
          name: "pack-acme-fr.png",
          path: 'program[6].body[0].translations["fr"]["prompt"]',
        },
        {
          name: "pack-zenith-fr.png",
          path: 'program[6].body[0].translations["fr"]["prompt"]',
        },
        {
          name: "boite-acme.png",
          path: 'translations["fr"]["opinion"]["prompt"]',
          translationFile: "fr.translations.json",
        },
        {
          name: "boite-zenith.png",
          path: 'translations["fr"]["opinion"]["prompt"]',
          translationFile: "fr.translations.json",
        },
        {
          name: "logo-fichier.png",
          path: 'translations["fr"]["welcome"]["content"]',
          translationFile: "fr.translations.json",
        },
      ],
    });
    // A locale may show its own file: file() slots are not compared.
    expect(errors(p, [french.file!])).toEqual([]);
  });

  it("keeps table.from and cross.designFile as file names and round-trips them", async () => {
    const p = await program(survey);
    expect(p[3]).toMatchObject({ kind: "table", from: "segments.csv" });
    expect(p[4]).toMatchObject({ kind: "cross", designFile: "design.csv" });
    const hcl = serializeProgramToHcl(p);
    expect(hcl).toContain('from = file("segments.csv")');
    expect(hcl).toContain('designFile = file("design.csv")');
    expect(hcl).toContain('${file("pack-${brand.value}.png")}');
    expect(await program(hcl)).toEqual(p);
  });

  it.each([
    [
      "from = segmentsFile",
      /from must be a file reference such as `file\("design.csv"\)`; found `segmentsFile`/,
    ],
    ['from = "segments.csv"', /from must be a file reference/],
    ['from = file("a.csv", "b.csv")', /takes exactly one string literal/],
    ["from = file(region.value)", /takes exactly one string literal/],
    ['from = file("seg-${region.value}.csv")', /the file name must be fixed/],
    ['from = file("data//segments.csv")', /segments separated by `\/`/],
    ['from = file("")', /must not be empty/],
  ])("rejects table %s", async (attribute, message) => {
    const result = await compileHcl(`table "t" {\n  ${attribute}\n}`);
    expect(result.error).toMatch(message);
  });

  it("enumerates iterator slots over every finite static source", async () => {
    const p = await program(`manyOf "pick" {
  prompt = "Pick"
  choices = [{ value = 1, label = "One" }, { value = 2, label = "Two" }]
}
matrix "grid" {
  prompt = "Rate"
  rows = [{ value = "r1", label = "Row one" }]
  cols = [{ value = 1, label = "Low" }, { value = 2, label = "High" }]
  answer = { kind = "pickOne" }
}
forEach "literal" {
  over = [{ value = "x", label = "Ex" }, { value = "y", label = "Why" }]
  as = "item"
  present "a" { content = "![\${item.label}](\${file("\${item.value}-\${item.label}.png")})" }
  forEach "picked" {
    over = pick.selected
    as = "choice"
    present "b" { content = "\${file("\${item.value}_\${choice.value}.png")}" }
  }
}
forEach "rows" {
  over = grid.rows
  as = "row"
  present "c" { content = "\${file("row-\${row.value}.png")}" }
}
`);
    const { files, findings } = referencedFiles(p);
    expect(findings).toEqual([]);
    expect(files.map((f) => f.name)).toEqual([
      "x-Ex.png",
      "y-Why.png",
      "x_1.png",
      "x_2.png",
      "y_1.png",
      "y_2.png",
      "row-r1.png",
    ]);
    expect(errors(p)).toEqual([]);
  });

  it("reports arguments that cannot be enumerated, at the field that holds them", async () => {
    const p = await program(`receive "region" {
  type = "text"
  from = { kind = "queryString", key = "region" }
}
scalar "age" {
  scalar = "number"
  prompt = "Age \${file()} \${file("a.png", "b.png")} \${file(region.value)} \${file("map-\${region.value}.png")} \${file("img//a.png")} \${file("ok.png")}"
}
compute "list" {
  type = "array"
  expression = region.value == "x" ? [1, 2] : [3]
}
forEach "dynamic" {
  over = [for n in list.value : { value = n, label = "N" }]
  as = "entry"
  present "shown" { content = "\${file("n-\${entry.value}.png")} \${file("n-\${entry.other}.png")} \${file("n-\${upper(entry.label)}.png")}" }
}
compute "clip" {
  type = "string"
  expression = file(region.value) + file("fixed.mp4")
}
`);
    const result = referencedFiles(p);
    expect(result.files).toEqual([
      { name: "ok.png", path: "program[1].prompt" },
      { name: "fixed.mp4", path: "program[4].expression" },
    ]);
    const literal =
      "the argument of file() must be a string literal, so that every file name is known before the survey runs; an answer, a received value or a computation cannot name a file";
    const slot = (source: string) =>
      `file("…"): \`\${${source}}\` cannot be enumerated. A slot in a file name must be \`<iterator>.value\` or \`<iterator>.label\` of an enclosing forEach over a finite static list, so that every file name is known before the survey runs`;
    expect(result.findings.map((f) => [f.path, f.level, f.reason])).toEqual([
      [
        "program[1].prompt",
        "low",
        'file() takes exactly one argument, a string literal such as file("logo.png"); found 0',
      ],
      [
        "program[1].prompt",
        "low",
        'file() takes exactly one argument, a string literal such as file("logo.png"); found 2',
      ],
      ["program[1].prompt", "low", literal],
      ["program[1].prompt", "low", slot("region.value")],
      [
        "program[1].prompt",
        "low",
        'file("img//a.png"): a file name is segments separated by `/`: it must not start or end with `/`, and no segment may be empty, `.` or `..`',
      ],
      [
        "program[3].body[0].content",
        "low",
        expect.stringMatching(
          /^file\("…"\): `\$\{entry\.value\}` cannot be enumerated because forEach "dynamic" does not iterate a finite static list \(.+\)$/,
        ),
      ],
      ["program[3].body[0].content", "low", slot("entry.other")],
      ["program[3].body[0].content", "low", slot("upper(entry.label)")],
      ["program[4].expression", "low", literal],
    ]);
    // The verifier reports the same findings as errors.
    const reported = errors(p);
    for (const finding of result.findings)
      expect(
        reported.find((entry) => entry.path === finding.path)?.reasons,
      ).toContain(finding.reason);
  });

  it("does not treat a comprehension variable as a loop iterator", async () => {
    const p = await program(`forEach "loop" {
  over = [{ value = "x", label = "Ex" }]
  as = "item"
  compute "names" {
    type = "array"
    expression = [for item in [1, 2] : file("f-\${item.value}.png")]
  }
}
`);
    expect(referencedFiles(p).files).toEqual([]);
    expect(referencedFiles(p).findings).toHaveLength(1);
  });

  it("reads translations of content only, and checks their file names", async () => {
    const p = await program(`metadata {
  name = "Study"
  locale = "en"
  locales = ["de"]
  translations = { de = { name = "\${file("not-content.png")}" } }
}
scalar "age" {
  scalar = "number"
  prompt = "![Chart](\${file("chart.png")}) Age? \${session.device_type}"
  translations = { de = { prompt = "![Diagramm](\${file(age.value)}) Alter? \${session.device_type}" } }
}
`);
    expect(referencedFiles(p)).toEqual({
      files: [{ name: "chart.png", path: "program[1].prompt" }],
      findings: [
        {
          path: 'program[1].translations["de"]["prompt"]',
          level: "low",
          reason: expect.stringContaining("must be a string literal"),
        },
      ],
    });
  });

  it("still requires the other references of a translation to match", async () => {
    const p = await program(`metadata {
  name = "Study"
  locale = "en"
  locales = ["de"]
  translations = { de = { name = "Studie" } }
}
scalar "age" {
  scalar = "number"
  prompt = "![Chart](\${file("chart.png")}) Age? \${session.device_type}"
  translations = { de = { prompt = "![Diagramm](\${file("chart-de.png")}) Alter?" } }
}
`);
    expect(errors(p)).toEqual([
      {
        path: 'program[1].translations["de"]["prompt"]',
        reasons: [
          'de translation of "prompt" must keep the same references as the source text of scalar "age": expected ${session.device_type}; found none',
        ],
      },
    ]);
  });
});

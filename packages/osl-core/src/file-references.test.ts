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
}
choiceList "brands" {
  choices = [{ value = "acme", label = "Acme" }, { value = "zenith", label = "Zenith" }]
}
display "welcome" {
  content = "![Our logo](\${file("logo.png").url}) Welcome. [Terms](\${file("terms.pdf").url})"
}
table "segments" {
  from = file("segments.csv")
}
textHighlight "packs" {
  prompt = "Mark the packs you like."
  text = "[![Pack A](\${file("pack-a.png").url})](#packA) or [the plain one](#plain)"
  markers = [{ value = "like", label = "Like" }]
}
var "clip" {
  type = "text"
  expression = file("intro.mp4").url
}
forEach "eachBrand" {
  over = brands.choices
  text "opinion" {
    prompt = "![\${eachBrand.item.label}](\${file("pack-\${eachBrand.item.value}.png").url}) What do you think of \${eachBrand.item.label}?"
  }
}
`;

describe("file(name)", () => {
  it("is a standard function that returns a file read through .url, .text or .json", () => {
    const spec = Expressions.STANDARD_FUNCTIONS.find((f) => f.name === "file");
    expect(spec).toMatchObject({
      signature: "file(name: string) -> file",
      resultType: {
        type: "object",
        fields: { url: "string", text: "string", json: "any" },
      },
    });
  });

  it("reads a file through a member; a bare file() outside an element that takes a file is a finding", async () => {
    const p = await program(`table "regions" {
  from = file("regions.csv")
}
display "terms" {
  content = "\${file("terms.txt").text} [Download](\${file("terms.pdf").url}) ![Logo](\${file("logo.png")})"
}
var "settings" {
  expression = file("settings.json").json
}
var "clip" {
  type = "text"
  expression = upper(file("intro.mp4"))
}
var "wrong" {
  type = "text"
  expression = file("intro.mp4").href
}
`);
    const bare = (name: string) =>
      `file("${name}") is a file; read it through a member: file("${name}").url for a URL, .text for its contents as text or .json for its contents as values. A bare file(…) is written only as table.from`;
    expect(referencedFiles(p).findings).toEqual([
      { path: "program[1].content", level: "low", reason: bare("logo.png") },
      {
        path: "program[3].expression",
        level: "low",
        reason: bare("intro.mp4"),
      },
    ]);
    expect(errors(p)).toEqual([
      { path: "program[1].content", reasons: [bare("logo.png")] },
      { path: "program[3].expression", reasons: [bare("intro.mp4")] },
      {
        path: "program[4].expression",
        reasons: ['expression object does not expose member "href"'],
      },
    ]);
    // Every name is still listed, bare or not.
    expect(referencedFiles(p).files.map((f) => f.name)).toEqual([
      "regions.csv",
      "terms.txt",
      "terms.pdf",
      "logo.png",
      "settings.json",
      "intro.mp4",
      "intro.mp4",
    ]);
  });

  it("reads a sign in a file name as the character it is", async () => {
    const p = await program(`display "rates" {
  content = "[Rates](\${file("rates-\${"$"}{usd}.pdf").url})"
}
forEach "eachBand" {
  over = [{ value = "low", label = "Low" }, { value = "high", label = "High" }]
  display "band" {
    content = "![Band](\${file("5\${"$"}\${eachBand.item.value}.png").url})"
  }
}
`);
    expect(referencedFiles(p).findings).toEqual([]);
    expect(referencedFiles(p).files.map((f) => f.name)).toEqual([
      "rates-${usd}.pdf",
      "5$low.png",
      "5$high.png",
    ]);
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
            content: '![Logo](${file("logo-fichier.png").url}) Bienvenue.',
          },
          opinion: {
            prompt:
              '![${eachBrand.item.label}](${file("boite-${eachBrand.item.value}.png").url}) Avis sur ${eachBrand.item.label} ?',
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
        { name: "pack-a.png", path: "program[4].text" },
        { name: "intro.mp4", path: "program[5].expression" },
        { name: "pack-acme.png", path: "program[6].body[0].prompt" },
        { name: "pack-zenith.png", path: "program[6].body[0].prompt" },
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

  it("keeps table.from as a file name and round-trips it", async () => {
    const p = await program(survey);
    expect(p[3]).toMatchObject({ kind: "table", from: "segments.csv" });
    const hcl = serializeProgramToHcl(p);
    expect(hcl).toContain('from = file("segments.csv")');
    expect(hcl).toContain('${file("pack-${eachBrand.item.value}.png").url}');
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

  it("enumerates loop item slots over every finite static source", async () => {
    const p = await program(`checkbox "pick" {
  prompt = "Pick"
  choices = [{ value = 1, label = "One" }, { value = 2, label = "Two" }]
}
radioGrid "grid" {
  prompt = "Rate"
  rows = [{ value = "r1", label = "Row one" }]
  columns = [{ value = 1, label = "Low" }, { value = 2, label = "High" }]
}
forEach "literal" {
  over = [{ value = "x", label = "Ex" }, { value = "y", label = "Why" }]
  display "a" { content = "![\${literal.item.label}](\${file("\${literal.item.value}-\${literal.item.label}.png").url})" }
  forEach "picked" {
    over = pick.selected
    display "b" { content = "\${file("\${literal.item.value}_\${picked.item.value}.png").url}" }
  }
}
forEach "rows" {
  over = grid.rows
  display "c" { content = "\${file("row-\${rows.item.value}.png").url}" }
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
    const p = await program(`param "region" {
  type = "text"
}
number "age" {
  prompt = "Age \${file().url} \${file("a.png", "b.png").url} \${file(region.value).url} \${file("map-\${region.value}.png").url} \${file("img//a.png").url} \${file("ok.png").url}"
}
var "list" {
  expression = region.value == "x" ? [1, 2] : [3]
}
forEach "dynamic" {
  over = [for n in list.value : { value = n, label = "N" }]
  display "shown" { content = "\${file("n-\${dynamic.item.value}.png").url} \${file("n-\${dynamic.item.other}.png").url} \${file("n-\${upper(dynamic.item.label)}.png").url}" }
}
var "clip" {
  type = "text"
  expression = file(region.value).url + file("fixed.mp4").url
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
      `file("…"): \`\${${source}}\` cannot be enumerated. A slot in a file name must be \`<loop>.item.value\` or \`<loop>.item.label\` of an enclosing forEach over a finite static list, so that every file name is known before the survey runs`;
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
          /^file\("…"\): `\$\{dynamic\.item\.value\}` cannot be enumerated because forEach "dynamic" does not iterate a finite static list \(.+\)$/,
        ),
      ],
      ["program[3].body[0].content", "low", slot("dynamic.item.other")],
      ["program[3].body[0].content", "low", slot("upper(dynamic.item.label)")],
      ["program[4].expression", "low", literal],
    ]);
    // The verifier reports the same findings as errors.
    const reported = errors(p);
    for (const finding of result.findings)
      expect(
        reported.find((entry) => entry.path === finding.path)?.reasons,
      ).toContain(finding.reason);
  });

  it("does not treat a comprehension variable as a loop handle", async () => {
    const p = await program(`forEach "loop" {
  over = [{ value = "x", label = "Ex" }]
  var "names" {
    expression = [for loop in [1, 2] : file("f-\${loop.item.value}.png").url]
  }
}
`);
    expect(referencedFiles(p).files).toEqual([]);
    expect(referencedFiles(p).findings).toHaveLength(1);
  });

  const german = (translations: Record<string, Record<string, string>>) =>
    parseTranslationFile(
      { format: "osl-translations/0", locale: "de", translations },
      "de.translations.json",
    ).file!;
  const study = `metadata {
  name = "Study"
  locale = "en"
}
number "age" {
  prompt = "![Chart](\${file("chart.png").url}) Age? \${session.device.type}"
}
`;

  it("reads translations of content only, and checks their file names", async () => {
    const p = await program(study);
    expect(
      referencedFiles(p, [
        german({
          "@metadata": { name: '${file("not-content.png").url}' },
          age: {
            prompt:
              "![Diagramm](${file(age.value).url}) Alter? ${session.device.type}",
          },
        }),
      ]),
    ).toEqual({
      files: [{ name: "chart.png", path: "program[1].prompt" }],
      findings: [
        {
          path: 'translations["de"]["age"]["prompt"]',
          level: "low",
          reason: expect.stringContaining("must be a string literal"),
        },
      ],
    });
  });

  it("still requires the other references of a translation to match", async () => {
    const p = await program(study);
    expect(
      errors(p, [
        german({
          "@metadata": { name: "Studie" },
          age: { prompt: '![Diagramm](${file("chart-de.png").url}) Alter?' },
        }),
      ]),
    ).toEqual([
      {
        path: 'translations["de"]["age"]["prompt"]',
        reasons: [
          'de translation of "prompt" in translation file de.translations.json must keep the same references as the source text of number "age": expected ${session.device.type}; found none',
        ],
      },
    ]);
  });
});

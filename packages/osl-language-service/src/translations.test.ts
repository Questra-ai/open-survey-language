import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import { parseTranslationFile } from "@questra-ai/osl-core/portable";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);
const source = `metadata {
  name = "Study"
  locale = "en"
  locales = ["fr"]
  translations = {
    fr = { name = "Étude" }
  }
}
terminationReason "out" {
  label = "Screened out"
  translations = {
    fr = { label = "Exclu" }
  }
}
present "note" {
  content = "![Logo](\${file("logo.png")}) Hello \${session.device_type}"
  translations = {
    fr = {
      content = "![Logo](\${file("logo-fr.png")}) Bonjour \${session.device_type}"
    }
  }
}
`;
describe("translations authoring", () => {
  it("accepts a fully translated definition and documents the attributes", async () => {
    expect((await service.diagnostics(source)).diagnostics).toEqual([]);
    const metadata = service.completions("metadata {\n\n}", 11);
    expect(metadata.map((c) => c.label)).toEqual(
      expect.arrayContaining(["locale", "locales", "translations"]),
    );
    expect(metadata.find((c) => c.label === "locales")?.detail).toContain(
      "Target locales",
    );
    expect(
      service.hover(source, source.indexOf("translations") + 3)?.markdown,
    ).toContain("**metadata.translations**");
    expect(
      service.hover(source, source.indexOf("locales") + 3)?.markdown,
    ).toContain("**metadata.locales**");
    // Plain display text is documented as translatable and is not an expression site.
    expect(
      service.hover(source, source.indexOf("name =") + 1)?.markdown,
    ).toContain("plain display text (translatable, not piped)");
    expect(
      service.completions(source, source.indexOf('"Study"') + 2),
    ).not.toContainEqual(expect.objectContaining({ label: "session" }));
    // Translated text is content: references inside it complete like a prompt.
    const slot = source.lastIndexOf("session.device") + "session.".length;
    expect(service.completions(source, slot).map((c) => c.label)).toContain(
      "device_type",
    );
  });

  it("locates missing, orphaned and mismatched translations exactly", async () => {
    const at = async (text: string) =>
      (await service.diagnostics(text)).diagnostics.map((d) => [
        d.severity,
        d.code,
        text.slice(d.start, d.end),
        d.message.split(":")[0],
      ]);
    expect(await at(source.replace('fr = { label = "Exclu" }', ""))).toEqual([
      [
        "warning",
        "medium",
        "{\n    \n  }",
        'missing fr translation for 1 of 1 human-readable field of terminationReason "out"',
      ],
    ]);
    expect(
      await at(source.replace('label = "Exclu"', 'title = "Exclu"')),
    ).toEqual([
      [
        "warning",
        "medium",
        '{ title = "Exclu" }',
        'missing fr translation for 1 of 1 human-readable field of terminationReason "out"',
      ],
      ["warning", "medium", '"Exclu"', "orphaned fr translation"],
    ]);
    expect(
      await at(source.replace("Bonjour", "Bonjour ${session.os}")),
    ).toEqual([
      [
        "error",
        "low",
        '"![Logo](${file("logo-fr.png")}) Bonjour ${session.os} ${session.device_type}"',
        'fr translation of "content" must keep the same references as the source text of present "note"',
      ],
    ]);
    expect(await at(source.replace('["fr"]', '["fr", "fr"]'))).toEqual([
      [
        "error",
        "schema",
        'locales = ["fr", "fr"]',
        'target locale "fr" is listed more than once',
      ],
    ]);
  });

  it("checks translation files passed to diagnostics", async () => {
    const bare = source.replace(/  translations = \{[\s\S]*?\n  \}\n/g, "");
    expect(
      (await service.diagnostics(bare)).diagnostics.map((d) => d.code),
    ).toEqual(["medium", "medium", "medium"]);
    const { file } = parseTranslationFile(
      {
        format: "osl-translations/0",
        locale: "fr",
        translations: {
          "@metadata": { name: "Étude" },
          out: { label: "Exclu" },
          note: {
            content:
              '![Logo](${file("logo-fr.png")}) Bonjour ${session.device_type}',
          },
        },
      },
      "fr.translations.json",
    );
    expect(
      (await service.diagnostics(bare, { translations: [file!] })).diagnostics,
    ).toEqual([]);
  });

  it("reports HTML and unenumerable file() arguments in content at the field", async () => {
    const at = async (text: string) =>
      (await service.diagnostics(text)).diagnostics.map((d) => [
        d.severity,
        d.code,
        text.slice(d.start, d.end),
        d.message.split("\n").map((reason) => reason.split(/[;,]/)[0]),
      ]);
    expect(
      await at(
        source.replace(
          "Hello ${session.device_type}",
          "<b>Hello</b> ${session.device_type} ${file(session.os)}",
        ),
      ),
    ).toEqual([
      [
        "error",
        "low",
        '"![Logo](${file("logo.png")}) <b>Hello</b> ${session.device_type} ${file(session.os)}"',
        [
          "HTML tag <b> is not allowed in content",
          "the argument of file() must be a string literal",
        ],
      ],
    ]);
    const call = source.indexOf("file(") + 2;
    expect(service.hover(source, call)?.markdown).toContain(
      "file(name: string) -> string",
    );
    const slot = source.indexOf("${file") + 2;
    expect(service.completions(source, slot).map((c) => c.label)).toContain(
      "file",
    );
  });
});

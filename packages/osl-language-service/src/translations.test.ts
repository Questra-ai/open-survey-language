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
image "logo" {
  source = "https://example.com/logo.png"
  mimeType = "image/png"
  alt = "Logo"
  translations = {
    fr = { alt = "Logotype" }
  }
}
present "note" {
  content = "<img src=\\"\${logo.source}\\" alt=\\"\${logo.alt}\\"> Hello"
  translations = {
    fr = {
      content = "<img src=\\"\${logo.source}\\" alt=\\"\${logo.alt}\\"> Bonjour"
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
      service.hover(source, source.indexOf("alt =") + 1)?.markdown,
    ).toContain("plain display text (translatable, not piped)");
    expect(
      service.completions(source, source.indexOf('"Logo"') + 2),
    ).not.toContainEqual(expect.objectContaining({ label: "session" }));
    // Translated text is content: references inside it complete like a prompt.
    const slot = source.lastIndexOf("logo.alt") + "logo.".length;
    expect(service.completions(source, slot).map((c) => c.label)).toContain(
      "alt",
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
    expect(await at(source.replace('fr = { alt = "Logotype" }', ""))).toEqual([
      [
        "warning",
        "medium",
        "{\n    \n  }",
        'missing fr translation for 1 of 1 human-readable field of image "logo"',
      ],
    ]);
    expect(
      await at(source.replace('alt = "Logotype"', 'title = "Logotype"')),
    ).toEqual([
      [
        "warning",
        "medium",
        '{ title = "Logotype" }',
        'missing fr translation for 1 of 1 human-readable field of image "logo"',
      ],
      ["warning", "medium", '"Logotype"', "orphaned fr translation"],
    ]);
    expect(
      await at(source.replace("> Bonjour", "> Bonjour ${logo.width}")),
    ).toEqual([
      [
        "error",
        "low",
        '"<img src=\\"${logo.source}\\" alt=\\"${logo.alt}\\"> Bonjour ${logo.width}"',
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
          logo: { alt: "Logotype" },
          note: {
            content: '<img src="${logo.source}" alt="${logo.alt}"> Bonjour',
          },
        },
      },
      "fr.translations.json",
    );
    expect(
      (await service.diagnostics(bare, { translations: [file!] })).diagnostics,
    ).toEqual([]);
  });
});

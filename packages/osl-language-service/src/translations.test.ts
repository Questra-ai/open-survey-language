import { describe, expect, it } from "vitest";
import { parse } from "@cdktf/hcl2json";
import {
  parseTranslationFile,
  type TranslationFile,
} from "@questra-ai/osl-core/portable";
import { createLanguageService } from "./index.ts";
const service = createLanguageService(parse);
const source = `metadata {
  name = "Study"
  locale = "en"
}
outcome "out" {
  disposition = "screenOut"
  label = "Screened out"
  message = "Thank you for your time."
}
display "thanks" {
  content = "Thank you."
}
display "note" {
  content = "![Logo](\${file("logo.png").url}) Hello \${session.device.type}"
}
`;
const french = (
  translations: Record<string, Record<string, string>>,
): TranslationFile => {
  const { file, errors } = parseTranslationFile(
    { format: "osl-translations/0", locale: "fr", translations },
    "fr.translations.json",
  );
  expect(errors).toEqual([]);
  return file!;
};
const complete = {
  "@metadata": { name: "Étude" },
  out: { message: "Merci de votre temps." },
  thanks: { content: "Merci." },
  note: {
    content:
      '![Logo](${file("logo-fr.png").url}) Bonjour ${session.device.type}',
  },
};
describe("translations authoring", () => {
  it("accepts a fully translated definition and documents display text", async () => {
    expect((await service.diagnostics(source)).diagnostics).toEqual([]);
    expect(
      (await service.diagnostics(source, { translations: [french(complete)] }))
        .diagnostics,
    ).toEqual([]);
    // Plain display text is documented as translatable and is not an expression site.
    expect(
      service.hover(source, source.indexOf("name =") + 1)?.markdown,
    ).toContain("plain display text (translatable, not piped)");
    expect(
      service.completions(source, source.indexOf('"Study"') + 2),
    ).not.toContainEqual(expect.objectContaining({ label: "session" }));
  });

  it("locates a missing translation at its element and names the file for file problems", async () => {
    const at = async (file: TranslationFile) =>
      (
        await service.diagnostics(source, { translations: [file] })
      ).diagnostics.map((d) => [
        d.severity,
        d.code,
        source.slice(d.start, d.end),
        d.message.split(":")[0],
      ]);
    const { thanks: _thanks, ...withoutThanks } = complete;
    expect(await at(french(withoutThanks))).toEqual([
      [
        "warning",
        "medium",
        "thanks",
        'missing fr translation for 1 of 1 human-readable field of display "thanks"',
      ],
    ]);
    const mismatched = await at(
      french({
        ...complete,
        note: {
          content:
            '![Logo](${file("logo-fr.png").url}) Bonjour ${session.device.os} ${session.device.type}',
        },
      }),
    );
    expect(mismatched.map(([severity, code]) => [severity, code])).toEqual([
      ["error", "low"],
    ]);
    expect(mismatched[0]![3]).toBe(
      'fr translation of "content" in translation file fr.translations.json must keep the same references as the source text of display "note"',
    );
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
          "Hello ${session.device.type}",
          "<b>Hello</b> ${session.device.type} ${file(session.device.os).url}",
        ),
      ),
    ).toEqual([
      [
        "error",
        "low",
        '"![Logo](${file("logo.png").url}) <b>Hello</b> ${session.device.type} ${file(session.device.os).url}"',
        [
          "HTML tag <b> is not allowed in content",
          "the argument of file() must be a string literal",
        ],
      ],
    ]);
    const call = source.indexOf("file(") + 2;
    expect(service.hover(source, call)?.markdown).toContain(
      "file(name: string) -> file",
    );
    const slot = source.indexOf("${file") + 2;
    expect(service.completions(source, slot).map((c) => c.label)).toContain(
      "file",
    );
  });
});

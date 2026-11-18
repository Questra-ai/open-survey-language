import { describe, expect, it } from "vitest";
import {
  ProgramSchema,
  compileHcl,
  contentMarkupIssues,
  parseTranslationFile,
  verifyProgram,
} from "../index.ts";

const ok = (content: string) =>
  expect(contentMarkupIssues(content), content).toEqual([]);
const bad = (content: string, ...fragments: string[]) => {
  const issues = contentMarkupIssues(content);
  expect(issues, content).toHaveLength(fragments.length);
  fragments.forEach((fragment, i) =>
    expect(issues[i], content).toContain(fragment),
  );
};

describe("content markup", () => {
  it("accepts Markdown, the three allowed tags, slots and directives", () => {
    ok("What is your age?");
    ok(
      "**Bold**, *emphasis*, `code`, [link](https://example.com)\n\n- one\n- two",
    );
    ok(
      '![Logo](${file("logo.png")}) and <https://example.com> or <me@example.com>',
    );
    ok("An <u>underlined</u> word<br>next line<br/>and <br /> again");
    ok('<span style="color: #c00">red</span>');
    ok(
      "<span style='COLOR: red; background-color: rgb(255, 240, 0);'>x</span>",
    );
    ok('<SPAN STYLE="color:red"><U>both</U></SPAN>');
    ok("Is 3 < 5 and 7 > 2? a<b, x <- y, <3, < p >");
    ok('Slots are skipped: ${Q1.value < 3 ? "<b>" : "</b>"} ${upper("<p>")}');
    ok("%{ if Q1.value < 3 }low%{ else }high%{ endif }");
    ok("Escaped \\<p> stays text");
    ok("Inline `<div>` and ``a ` <p>`` code");
    ok("```html\n<p>fenced</p>\n```\nafter");
    ok("~~~\n<script>x</script>\n~~~");
  });

  it("rejects every other tag, with the Markdown to write instead", () => {
    bad(
      "<p>Thanks</p>",
      "HTML tag <p> is not allowed in content; separate paragraphs with a blank line",
    );
    bad(
      "<strong>x</strong> <em>y</em>",
      "<strong> is not allowed in content; write **bold**",
      "<em> is not allowed in content; write *emphasis*",
    );
    bad(
      '<img src="${file("a.png")}" alt="A">',
      'HTML tag <img> is not allowed in content; write ![alternative text](${file("name")})',
    );
    bad(
      '<a href="https://example.com">x</a>',
      "<a> is not allowed in content; write [text](url)",
    );
    bad("<script>alert(1)</script>", "HTML tag <script> is not allowed");
    bad("<video controls></video>", "HTML tag <video> is not allowed");
    bad("<div\n class='x'>y</div>", "HTML tag <div> is not allowed");
    bad(
      "<custom-element>x</custom-element>",
      "HTML tag <custom-element> is not allowed",
    );
    bad(
      "<!-- note -->",
      "HTML comments, declarations and processing instructions are not allowed",
    );
    bad(
      "<?php x ?>",
      "HTML comments, declarations and processing instructions",
    );
    bad(
      "<!DOCTYPE html>",
      "HTML comments, declarations and processing instructions",
    );
    bad("`code` then <p>", "HTML tag <p> is not allowed");
    bad("an unclosed ``` run <b>x</b>", "HTML tag <b> is not allowed");
  });

  it("rejects attributes and style properties outside the allowed set", () => {
    bad('<u class="x">y</u>', "<u> takes no attributes");
    bad('<br class="x">', "<br> takes no attributes");
    bad("</br>", "<br> has no closing tag");
    bad("<span>x</span>", "<span> must carry exactly one `style` attribute");
    bad(
      '<span class="x">y</span>',
      "attribute `class` is not allowed on <span>",
    );
    bad(
      '<span style="color: red" onclick="x()">y</span>',
      "attribute `onclick` is not allowed on <span>",
    );
    bad(
      '<span style="color: red" style="color: blue">y</span>',
      "exactly one `style` attribute",
    );
    bad("<span style=color:red>y</span>", "must be a quoted value");
    bad(
      '<span style="">y</span>',
      "must declare `color` or `background-color`",
    );
    bad(
      '<span style="font-size: 20px">y</span>',
      "style property `font-size` is not allowed in content",
    );
    bad(
      '<span style="color: red; position: fixed; top: 0">y</span>',
      "style property `position`",
      "style property `top`",
    );
    bad(
      '<span style="color: red !important">y</span>',
      "needs a plain colour value",
    );
    bad(
      '<span style="background-color: url(https://example.com/x.png)">y</span>',
      "needs a plain colour value",
    );
    bad('<span style="color">y</span>', "needs a plain colour value");
    bad(
      '<span style="color: ${brand.value}">y</span>',
      "`${…}` is not allowed inside a tag",
    );
  });

  it("requires the allowed tags to be closed and nested", () => {
    bad("An <u>open tag", "<u> is never closed");
    bad("A stray </u> tag", "</u> has no matching <u>");
    bad(
      '<u><span style="color: red">x</u></span>',
      "</u> closes before <span> does",
      "</span> has no matching <span>",
    );
    bad("<u/>", "<u> must wrap text");
    bad('<span style="color: red"/>', "<span> must wrap text");
  });

  it("is a verifier error on every content field, inline translation and translation file", async () => {
    const compiled = await compileHcl(`metadata {
  name = "<b>Plain text is not content</b>"
  locale = "en"
  locales = ["fr"]
  translations = { fr = { name = "Étude" } }
}
oneOf "pick" {
  prompt = "<p>Pick one</p>"
  instructions = "Choose <u>one</u>."
  choices = [
    { value = 1, label = "<em>One</em>", groupLabel = "<strong>Group</strong>", group = "g" },
    { value = 2, label = "Two", group = "g" }
  ]
  translations = {
    fr = {
      prompt = "<div>Choisissez</div>"
      instructions = "Choisissez-en <u>un</u>."
      "choices.1.label" = "Un"
      "choices.1.groupLabel" = "Groupe"
      "choices.2.label" = "Deux"
    }
  }
}
`);
    expect(compiled.error).toBeUndefined();
    const program = ProgramSchema.parse(compiled.program);
    const file = parseTranslationFile(
      {
        format: "osl-translations/0",
        locale: "fr",
        translations: {
          pick: { instructions: "<i>Un</i> seul.", "choices.2.label": "Deux" },
        },
      },
      "fr.translations.json",
    ).file!;
    const found = verifyProgram(program, { translations: [file] })
      .triage.filter((entry) => entry.level === "low")
      .map((entry) => [entry.path, entry.reasons.map((r) => r.split(";")[0])]);
    expect(found).toEqual([
      [
        "program[1].choices.choices[0].groupLabel",
        ["HTML tag <strong> is not allowed in content"],
      ],
      [
        "program[1].choices.choices[0].label",
        ["HTML tag <em> is not allowed in content"],
      ],
      ["program[1].prompt", ["HTML tag <p> is not allowed in content"]],
      [
        'program[1].translations["fr"]["prompt"]',
        ["HTML tag <div> is not allowed in content"],
      ],
      [
        'translations["fr"]["pick"]["instructions"]',
        [
          'fr translation of "instructions" in translation file fr.translations.json: HTML tag <i> is not allowed in content',
        ],
      ],
    ]);
  });
});

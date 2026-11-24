import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@questra-ai/osl-language-service";
import {
  ProgramSchema,
  compileHcl,
  createTranslationIndex,
  resolveEnding,
  serializeProgramToHcl,
  translatableFields,
} from "@questra-ai/osl-core";

const service = createLanguageService(parse);
const cases = JSON.parse(
  await readFile("fixtures/outcome-endings.json", "utf8"),
);
const source = await readFile(cases.source, "utf8");

/** Each diagnostic as `[code, severity, the source text it spans]`. */
async function diagnostics(text) {
  return (await service.diagnostics(text)).diagnostics.map((d) => [
    d.code,
    d.severity,
    text.slice(d.start, d.end),
  ]);
}

/** The exit a case names: an element, or the inline terminate of a choice. */
function exitOf(program, { exit, choice }) {
  const element = program.find((r) => r.name === exit);
  if (choice === undefined) return element;
  return element.choices.choices.find((c) => c.value === choice).terminate;
}

test("declared built-in outcomes verify and round-trip without their disposition", async () => {
  const result = await service.diagnostics(source);
  assert.deepEqual(result.diagnostics, []);
  const written = serializeProgramToHcl(result.program);
  assert.match(written, /outcome "screenOut" \{\n {2}label/);
  assert.match(written, /outcome "overQuota" \{\n {2}message/);
  assert.equal(written.match(/disposition = /g).length, 2);
  const again = await compileHcl(written);
  assert.equal(again.error, undefined);
  assert.deepEqual(ProgramSchema.parse(again.program), result.program);
});

test("each exit ends with its own message, else its outcome's, else none", async () => {
  const { program } = await service.diagnostics(source);
  for (const entry of cases.endings)
    assert.deepEqual(
      resolveEnding(program, exitOf(program, entry)) ?? null,
      entry.ending,
      JSON.stringify([entry.exit, entry.choice]),
    );
});

test("a declared built-in outcome's message is translated like any other", async () => {
  const { program } = await service.diagnostics(source);
  assert(
    translatableFields(program).some(
      (f) => f.element === "screenOut" && f.field === "message",
    ),
  );
  const french = createTranslationIndex(program, [
    {
      name: "fr.translations.json",
      locale: "fr",
      translations: {
        screenOut: {
          message:
            "Merci de votre temps. Cette enquête ne vous correspond pas.",
        },
      },
    },
  ]).localize("fr");
  assert.deepEqual(resolveEnding(french, exitOf(french, { exit: "noAge" })), {
    outcome: "screenOut",
    disposition: "screenOut",
    message: "Merci de votre temps. Cette enquête ne vous correspond pas.",
  });
});

test("a built-in outcome with another disposition, declared twice or named by a quota is reported", async () => {
  for (const [from, to, expected] of [
    [
      'outcome "screenOut" {\n',
      'outcome "screenOut" {\n  disposition = "complete"\n',
      [["low", "error", '"complete"']],
    ],
    [
      'outcome "underage" {',
      'outcome "screenOut" {\n  message = "Thank you."\n}\noutcome "underage" {',
      [["low", "error", "screenOut"]],
    ],
    [
      "outcome = overQuota",
      "outcome = screenOut",
      [["low", "error", "screenOut"]],
    ],
  ]) {
    const changed = source.replace(from, to);
    assert.notEqual(changed, source, from);
    assert.deepEqual(await diagnostics(changed), expected, to);
  }
});

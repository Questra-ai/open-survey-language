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

/** The diagnostics of the fixture with `from` replaced by `to`. */
async function changed(from, to) {
  const text = source.replace(from, to);
  assert.notEqual(text, source, from);
  return (await service.diagnostics(text)).diagnostics;
}

/**
 * The exit a case names: an element, the inline terminate of a choice, or
 * finishing the survey without a terminate.
 */
function exitOf(program, { exit, choice, finish }) {
  if (finish) return { outcome: "complete" };
  const element = program.find((r) => r.name === exit);
  if (choice === undefined) return element;
  return element.choices.choices.find((c) => c.value === choice).terminate;
}

/**
 * Where an exit's closing message can come from, in precedence order: its
 * own message, its declared outcome's, and the default for the outcome's
 * disposition. The host's wording is used when none has one.
 */
function sources(program, exit) {
  const own = exit.kind === "quota" ? undefined : exit.message;
  const name = exit.outcome ?? "screenOut";
  const declared = program.find((r) => r.kind === "outcome" && r.name === name);
  const disposition = declared?.disposition ?? name;
  const defaults = program.find((r) => r.kind === "metadata").defaultOutcomes;
  return {
    exit: own,
    outcome: declared?.message,
    defaultOutcomes: defaults?.[disposition]?.message,
  };
}

test("defaultOutcomes verify and round-trip", async () => {
  const result = await service.diagnostics(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.program[0].defaultOutcomes, {
    screenOut: {
      label: "Screened out",
      message:
        "Thank you for your time. This survey is not a match for you today.",
    },
    complete: { message: "Thank you for completing the survey!" },
  });
  const written = serializeProgramToHcl(result.program);
  assert.match(written, /\n {2}defaultOutcomes = \{\n/);
  const again = await compileHcl(written);
  assert.equal(again.error, undefined);
  assert.deepEqual(ProgramSchema.parse(again.program), result.program);
});

test("a defaultOutcomes label keeps a literal $${ and %%{ through a round trip", async () => {
  const text = source.replace(
    'label   = "Screened out"',
    () => 'label   = "Screened out $${code} %%{tag}"',
  );
  const result = await service.diagnostics(text);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(
    result.program[0].defaultOutcomes.screenOut.label,
    "Screened out ${code} %{tag}",
  );
  const again = await compileHcl(serializeProgramToHcl(result.program));
  assert.equal(again.error, undefined);
  assert.deepEqual(ProgramSchema.parse(again.program), result.program);
});

test("each exit closes with its own message, else its declared outcome's, else the default for its disposition, else the host's", async () => {
  const { program } = await service.diagnostics(source);
  assert.deepEqual(cases.precedence, [
    "exit",
    "outcome",
    "defaultOutcomes",
    "host",
  ]);
  const covered = new Set();
  for (const entry of cases.endings) {
    const where = JSON.stringify([entry.exit, entry.choice, entry.finish]);
    const exit = exitOf(program, entry);
    const ending = resolveEnding(program, exit) ?? null;
    assert.deepEqual(ending, entry.ending, where);
    if (ending === null) continue;
    // The case names the first place in the precedence that has a message.
    const found = sources(program, exit);
    const from =
      cases.precedence.find((step) => found[step] !== undefined) ?? "host";
    assert.equal(from, entry.from, where);
    assert.equal(ending.message, found[from], where);
    covered.add(from);
  }
  assert.deepEqual([...covered].sort(), [...cases.precedence].sort());
});

test("a defaultOutcomes message is translated like metadata.name; its label is not", async () => {
  const { program } = await service.diagnostics(source);
  const metadataFields = translatableFields(program)
    .filter((f) => f.element === "@metadata")
    .map((f) => [f.field, f.templated]);
  assert.deepEqual(metadataFields, [
    ["name", false],
    ["defaultOutcomes.screenOut.message", true],
    ["defaultOutcomes.complete.message", true],
  ]);
  const index = createTranslationIndex(program, [
    {
      name: "fr.translations.json",
      locale: "fr",
      translations: {
        "@metadata": {
          "defaultOutcomes.screenOut.message":
            "Merci de votre temps. Cette enquête ne vous correspond pas.",
        },
      },
    },
  ]);
  const french = index.localize("fr");
  for (const entry of [{ exit: "noAge" }, { exit: "consent", choice: 2 }])
    assert.equal(
      resolveEnding(french, exitOf(french, entry)).message,
      "Merci de votre temps. Cette enquête ne vous correspond pas.",
      entry.exit,
    );
  assert.equal(
    french[0].defaultOutcomes.screenOut.label,
    "Screened out",
    "the label is not translated",
  );
});

test("defaultOutcomes takes only the built-in outcomes, each with a label and a message", async () => {
  const unknown = await changed("    complete = {", "    qualityFail = {");
  assert.deepEqual(
    unknown.map((d) => [d.code, d.severity, d.message]),
    [
      [
        "schema",
        "error",
        'defaultOutcomes has no "qualityFail": its keys are the built-in outcomes "screenOut", "complete" and "overQuota". To word another way the survey ends, declare an `outcome` with its own `message`',
      ],
    ],
  );
  const field = await changed(
    'complete = { message = "',
    'complete = { prompt = "',
  );
  assert.deepEqual(
    field.map((d) => [d.code, d.severity]),
    [["schema", "error"]],
  );
  const piped = await changed(
    'label   = "Screened out"',
    'label   = "Screened out at ${age.value}"',
  );
  assert.deepEqual(
    piped.map((d) => [d.code, d.severity]),
    [["parse", "error"]],
  );
  assert.match(
    piped[0].message,
    /defaultOutcomes\.screenOut\.label is plain text/,
  );
});

test("an outcome named after a built-in one is an error that points to metadata.defaultOutcomes", async () => {
  const text = source.replace(
    'outcome "underage" {',
    'outcome "screenOut" {\n  message = "Thank you."\n}\noutcome "underage" {',
  );
  const found = (await service.diagnostics(text)).diagnostics;
  assert.deepEqual(
    found.map((d) => [d.code, d.severity, text.slice(d.start, d.end)]),
    [["low", "error", "screenOut"]],
  );
  assert.match(
    found[0].message,
    /^outcome "screenOut" is built in: .* Give its wording in `metadata` as `defaultOutcomes = \{ screenOut = \{ message = "…" \} \}`/,
  );
});

test("a declared outcome over quota with no message closes with the overQuota default", async () => {
  const text = source
    .replace(
      '    complete = { message = "Thank you for completing the survey!" }',
      '    complete = { message = "Thank you for completing the survey!" }\n    overQuota = { message = "Thank you. We already have enough responses." }',
    )
    .replace(
      '  message     = "Thank you. We have heard from enough people of your age."\n',
      "",
    );
  const { program, diagnostics: found } = await service.diagnostics(text);
  assert.deepEqual(found, []);
  for (const exit of ["ageBands", "regions"])
    assert.equal(
      resolveEnding(program, exitOf(program, { exit })).message,
      "Thank you. We already have enough responses.",
      exit,
    );
});

test("a reference to a built-in name names the built-in, even beside an outcome wrongly declared with that name", async () => {
  const text = source.replace(
    'outcome "underage" {',
    'outcome "overQuota" {\n  disposition = "screenOut"\n}\noutcome "underage" {',
  );
  const { program, diagnostics: found } = await service.diagnostics(text);
  assert.deepEqual(
    found.map((d) => [d.code, d.severity, text.slice(d.start, d.end)]),
    [["low", "error", "overQuota"]],
  );
  assert.match(found[0].message, /^outcome "overQuota" is built in: /);
  assert.deepEqual(
    resolveEnding(program, exitOf(program, { exit: "regions" })),
    { outcome: "overQuota", disposition: "overQuota" },
  );
});

test("a quota names the built-in overQuota or a declared outcome over quota, and nothing else", async () => {
  assert.deepEqual(
    await diagnostics(
      source.replace("outcome = overQuota", "outcome = screenOut"),
    ),
    [["low", "error", "screenOut"]],
  );
});

test("mark requires an outcome reference and keeps the next screen reachable", async () => {
  const declared = 'outcome "coreDone" { disposition = "complete" }';
  const before = 'number "age" { prompt = "Age?" }';
  const after = 'display "extra" { content = "Optional questions" }';
  const survey = (fields) =>
    [declared, before, `mark "core" {\n${fields}\n}`, after].join("\n");
  const source = survey("outcome = coreDone\nwhen = age.value >= 18");
  const result = await service.diagnostics(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.program[2], {
    kind: "mark",
    name: "core",
    outcome: "coreDone",
    when: "age.value >= 18",
  });
  assert.deepEqual(
    (await service.diagnostics(serializeProgramToHcl(result.program))).program,
    result.program,
  );
  for (const [fields, message] of [
    ["", /expected string/],
    ['outcome = "complete"', /without quotes/],
    ["outcome = age", /is not an outcome/],
    ["outcome = complete\nwhen = 3", /true or false/],
    ['outcome = complete\nmessage = "Bye"', /message/],
  ]) {
    const { diagnostics } = await service.diagnostics(survey(fields));
    assert(
      diagnostics.some(
        (d) => d.severity === "error" && message.test(d.message),
      ),
      fields,
    );
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@questra-ai/osl-language-service";
import {
  ProgramSchema,
  compileHcl,
  serializeProgramToHcl,
} from "@questra-ai/osl-core";

const service = createLanguageService(parse);
const source = await readFile("fixtures/literal-text.osl", "utf8");

/** Each diagnostic as `[code, severity, the source text it spans]`. */
async function diagnostics(text) {
  return (await service.diagnostics(text)).diagnostics.map((d) => [
    d.code,
    d.severity,
    text.slice(d.start, d.end),
  ]);
}

test("escapes, fixed patterns, literal values and compared conditions verify and round-trip", async () => {
  const result = await service.diagnostics(source);
  assert.deepEqual(result.diagnostics, []);
  const again = await compileHcl(serializeProgramToHcl(result.program));
  assert.equal(again.error, undefined);
  assert.deepEqual(ProgramSchema.parse(again.program), result.program);
});

test("a slot in a pattern, an expression as a value, a slot for an escape and text where true or false belongs are reported", async () => {
  const choices =
    '[{ value = email.value, label = "Basic" }, { value = "pro", label = "Pro" }]';
  for (const [from, to, expected] of [
    [
      'pattern = "\\\\$[A-Z]{2}[0-9]{4}"',
      'pattern = "[A-Z]{2}${email.value}"',
      [["parse", "error", "${"]],
    ],
    [
      'value = "$${basic}"',
      "value = email.value",
      [["parse", "error", choices]],
    ],
    [
      "Type it as $${name}",
      "Type it as ${name}",
      [
        [
          "low",
          "error",
          '"Your email address? Type it as ${name}@$${domain}, 100%%{sure}."',
        ],
      ],
    ],
    [
      'email.answered && regex("@", email.value) != null',
      'email.answered && regex("@", email.value)',
      [["low", "error", 'email.answered && regex("@", email.value)']],
    ],
    [
      'w if w != "com"',
      'w if regex("com", w)',
      [
        [
          "low",
          "error",
          '"You wrote ${email.answered ? email.value : ""}; ${length([for w in regexall("[a-z]+", email.value) : w if regex("com", w)])} words."',
        ],
      ],
    ],
  ]) {
    const changed = source.replace(from, to);
    assert.notEqual(changed, source, from);
    assert.deepEqual(await diagnostics(changed), expected, to);
  }
});

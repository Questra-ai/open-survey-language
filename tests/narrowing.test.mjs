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
const cases = JSON.parse(await readFile("fixtures/narrowing.json", "utf8"));
const source = await readFile(cases.source, "utf8");

/** Each diagnostic as `{ code, severity, span, line, message }`. */
async function diagnostics(text) {
  return (await service.diagnostics(text)).diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    span: text.slice(d.start, d.end),
    line: d.range.start.line + 1,
    message: d.message,
  }));
}

/** The names a message quotes, other than the attribute `when`. */
function named(message) {
  return new Set(
    [...message.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)]
      .map((m) => m[1])
      .filter((name) => name !== "when"),
  );
}

/**
 * Whether a diagnostic is the one an expected entry describes: its code,
 * severity, span and line, and a message that names its subject and exactly
 * the routing the verdict rests on.
 */
function matches(actual, expected, lines) {
  return (
    actual.code === expected.code &&
    actual.severity === expected.severity &&
    actual.span === expected.span &&
    (!lines || expected.line === undefined || actual.line === expected.line) &&
    sameSet(named(actual.message), [expected.subject, ...expected.routing])
  );
}

function sameSet(set, names) {
  return set.size === new Set(names).size && names.every((n) => set.has(n));
}

/** Each expected entry matches its own diagnostic, and nothing else is reported. */
function assertExactly(actual, expected, lines = true) {
  assert.equal(actual.length, expected.length, JSON.stringify(actual));
  const unused = [...actual];
  for (const entry of expected) {
    const index = unused.findIndex((d) => matches(d, entry, lines));
    assert(
      index !== -1,
      `expected ${JSON.stringify(entry)} in ${JSON.stringify(unused)}`,
    );
    unused.splice(index, 1);
  }
}

test("conditions the routing decides are warnings at the condition, naming the routing", async () => {
  assertExactly(await diagnostics(source), cases.diagnostics);
});

test("the fixture round-trips through the serializer", async () => {
  const result = await service.diagnostics(source);
  const again = await compileHcl(serializeProgramToHcl(result.program));
  assert.equal(again.error, undefined);
  assert.deepEqual(ProgramSchema.parse(again.program), result.program);
});

for (const variant of cases.variants)
  test(`variant: ${variant.name}`, async () => {
    assert(source.includes(variant.from), variant.from);
    const changed = source.replace(variant.from, variant.to);
    // The edit moves lines, so only codes, severities and spans are compared.
    assertExactly(await diagnostics(changed), variant.diagnostics, false);
  });

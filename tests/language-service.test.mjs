import test from "node:test";
import assert from "node:assert/strict";
import {
  completions,
  hover,
  symbols,
  createLanguageService,
} from "@qsl/language-service";
const labels = (source) =>
  completions(source, source.length).map((c) => c.label);
test("completion works during incomplete typing and replaces the prefix", () => {
  assert.deepEqual(labels("man"), ["manyOf"]);
  assert.equal(completions("man", 3)[0].start, 0);
  assert(labels('manyOf "Q1" {\n  mi').includes("min"));
  assert(!labels('oneOf "Q1" {\n  ').includes("min"));
  assert(!labels('manyOf "Q1" {\n prompt="Pick"\n ').includes("prompt"));
});
test("context-sensitive choice and boolean completions", () => {
  assert.deepEqual(labels('manyOf "Q1" {\n optional = t'), ["true"]);
  assert(labels('manyOf "Q1" {\n choices = [{ ').includes("value"));
  assert(!labels('manyOf "Q1" {\n choices = [{ value=1, ').includes("value"));
  assert.deepEqual(labels('manyOf "Q1" {\n choices = ['), []);
});
test("no suggestions in comments or strings", () => {
  assert.deepEqual(labels("# one"), []);
  assert.deepEqual(labels('oneOf "Q1" {\n prompt = "man'), []);
  assert.deepEqual(labels("/* many"), []);
});
test("hover describes answer shape and fields; symbols use stable identities", () => {
  const source = 'manyOf "Q2" {\n min = 1\n}';
  assert.match(hover(source, 2).markdown, /array/);
  assert.match(
    hover(source, source.indexOf("min")).markdown,
    /nonnegative integer/,
  );
  assert.equal(
    source.slice(hover(source, 2).start, hover(source, 2).end),
    "manyOf",
  );
  assert.equal(symbols(source)[0].name, "Q2");
});
test("portable service accepts a parser adapter without loading Node or editor APIs", async () => {
  const { createLanguageService: portable } =
    await import("../packages/qsl-language-service/dist/browser.js");
  let invoked = false;
  const service = portable(async (filename, source) => {
    assert.equal(filename, "survey.hcl");
    assert.equal(source, 'metadata { name = "Demo" }');
    invoked = true;
    return { metadata: [{ name: "Demo" }] };
  });
  const result = await service.diagnostics('metadata { name = "Demo" }');
  assert(invoked);
  assert.equal(result.definition.profile, "qsl-authoring");
  assert.equal(result.definition.resources[0].locale, "en-US");
  assert.equal(typeof createLanguageService, "function");
});

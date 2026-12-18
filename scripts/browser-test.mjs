import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { serve } from "./serve.mjs";
import { createLanguageService } from "@questra-ai/osl-language-service";
import { parse } from "@cdktf/hcl2json";
const server = await serve(0);
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/monaco/`);
  await page
    .waitForFunction(() => window.oslDemo?.ready)
    .catch(async (error) => {
      throw new Error(
        `${error}\n${await page.locator("#status").textContent()}\n${errors.join("\n")}`,
      );
    });
  const golden = JSON.parse(
    await readFile("fixtures/editor-golden.json", "utf8"),
  );
  const result = await page.evaluate(async (g) => {
    const { model, adapter, monaco } = window.oslDemo;
    if (
      JSON.stringify(
        monaco.languages.getLanguages().find((l) => l.id === "osl").extensions,
      ) !== JSON.stringify([".osl"])
    )
      throw new Error("Unexpected OSL extensions");
    for (const [extension, expected] of [
      ["osl", "osl"],
      ["txt", "plaintext"],
    ]) {
      const associated = monaco.editor.createModel(
        "",
        undefined,
        monaco.Uri.parse(`file:///association.${extension}`),
      );
      try {
        if (associated.getLanguageId() !== expected)
          throw new Error(`Unexpected language association for .${extension}`);
      } finally {
        associated.dispose();
      }
    }
    const c = adapter.service.completions(
      g.completion.source,
      g.completion.offset,
    );
    const h = adapter.service.hover(g.hover.source, g.hover.offset);
    model.setValue(g.diagnostic.source);
    await adapter.check(model);
    const ds = monaco.editor.getModelMarkers({ resource: model.uri });
    const analysis = await adapter.service.diagnostics(g.diagnostic.source);
    return { c, h, ds, diagnostics: analysis.diagnostics };
  }, golden);
  assert.deepEqual(
    result.c.map((c) => c.label),
    golden.completion.labels,
  );
  assert.equal(result.c[0].start, golden.completion.start);
  assert(result.h.markdown.includes(golden.hover.contains));
  assert.equal(result.ds[0].code, golden.diagnostic.code);
  assert.deepEqual(
    result.diagnostics,
    (await createLanguageService(parse).diagnostics(golden.diagnostic.source))
      .diagnostics,
  );
  for (const name of ["all-resources", "research", "grids"]) {
    const source = await readFile(`examples/${name}.osl`, "utf8");
    const actual = await page.evaluate(async (text) => {
      const { model, adapter } = window.oslDemo;
      model.setValue(text);
      await adapter.check(model);
      return (await adapter.service.diagnostics(text)).diagnostics;
    }, source);
    assert.deepEqual(
      actual,
      (await createLanguageService(parse).diagnostics(source)).diagnostics,
      name,
    );
    assert(!actual.some((d) => d.severity === "error"), name);
  }
  // Syntax colouring: the Monarch grammar classifies the lexical categories
  // a theme colours, including inside interpolations and block comments.
  const tokens = await page.evaluate(() => {
    const { monaco } = window.oslDemo;
    const source = [
      'radio "color" { # trailing',
      '  prompt = "Pick ${intro.value} \\"now\\""',
      "  required = true",
      "  min = 2 /* block",
      "  still */ max = 3",
      "  validation {",
      "    when = length([for r in rows : r if r.on]) == 0",
      "  }",
      "}",
    ].join("\n");
    const lines = source.split("\n");
    return monaco.editor.tokenize(source, "osl").map((line, index) =>
      line.map((token, at) => ({
        text: lines[index].slice(token.offset, line[at + 1]?.offset),
        type: token.type.replace(/\.osl$/, ""),
      })),
    );
  });
  const typeOf = (line, text) =>
    tokens[line].find((token) => token.text === text)?.type;
  assert.equal(typeOf(0, "radio"), "keyword");
  assert.equal(typeOf(0, "# trailing"), "comment");
  assert.equal(typeOf(0, "{"), "delimiter.curly");
  assert.equal(typeOf(1, "prompt"), "attribute.name");
  assert.equal(typeOf(1, '"Pick '), "string");
  assert.equal(typeOf(1, "${"), "delimiter.bracket");
  assert.equal(typeOf(1, "intro"), "identifier");
  assert.equal(typeOf(1, '\\"'), "string.escape");
  assert.equal(typeOf(2, "true"), "constant");
  assert.equal(typeOf(3, "2"), "number");
  assert.equal(typeOf(3, "/* block"), "comment");
  assert(
    tokens[4][0].type === "comment" && typeOf(4, "max") === "attribute.name",
  );
  assert.equal(typeOf(5, "validation"), "type");
  assert.equal(typeOf(6, "length"), "function");
  assert.equal(typeOf(6, "for"), "keyword.control");
  assert.equal(typeOf(6, "in"), "keyword.control");
  assert.equal(typeOf(6, "if"), "keyword.control");
  assert.equal(typeOf(6, "rows"), "identifier");
  const dynamic = JSON.parse(
    await readFile("fixtures/dynamic-golden.json", "utf8"),
  );
  const dynamicResult = await page.evaluate(async (g) => {
    const { model, adapter, monaco } = window.oslDemo;
    model.setValue(g.source);
    await adapter.check(model);
    const completion = adapter.service.completions(g.source, g.memberOffset);
    model.setValue(g.invalid);
    await adapter.check(model);
    const analysis = (await adapter.service.diagnostics(g.invalid)).diagnostics;
    return {
      completion,
      analysis,
      markers: monaco.editor.getModelMarkers({ resource: model.uri }),
    };
  }, dynamic);
  assert(
    dynamicResult.completion.some(
      (item) =>
        item.label === "value" && item.detail.includes(dynamic.expectedType),
    ),
  );
  assert.deepEqual(
    dynamicResult.analysis,
    (await createLanguageService(parse).diagnostics(dynamic.invalid))
      .diagnostics,
  );
  assert(
    dynamicResult.markers.some((m) =>
      m.message.includes("expression produces"),
    ),
  );
  for (const file of (await readdir("fixtures/resource-output-goldens")).filter(
    (file) => file.endsWith(".json"),
  )) {
    const g = JSON.parse(
      await readFile(`fixtures/resource-output-goldens/${file}`, "utf8"),
    );
    const result = await page.evaluate(async (g) => {
      const { model, adapter, monaco } = window.oslDemo;
      model.setValue(g.source);
      await adapter.check(model);
      const valid = monaco.editor.getModelMarkers({ resource: model.uri });
      const completion = adapter.service.completions(g.source, g.memberOffset);
      const hover = adapter.service.hover(g.source, g.hoverOffset);
      const definition = adapter.service.definition(
        g.source,
        g.referenceOffset,
      );
      model.setValue(g.invalid);
      await adapter.check(model);
      return {
        valid,
        completion,
        hover,
        definition,
        diagnostics: (await adapter.service.diagnostics(g.invalid)).diagnostics,
      };
    }, g);
    assert.deepEqual(result.valid, []);
    assert(
      result.completion.some(
        (c) => c.label === g.member && c.detail.includes(g.expectedType),
      ),
    );
    for (const forbidden of g.forbidden ?? [])
      assert(!result.completion.some((c) => c.label === forbidden));
    assert(result.hover.markdown.includes(g.expectedType));
    assert(result.definition);
    assert.deepEqual(
      result.diagnostics,
      (await createLanguageService(parse).diagnostics(g.invalid)).diagnostics,
    );
    assert(result.diagnostics.some((d) => d.message.includes(g.errorText)));
  }
  const quotas = await readFile("fixtures/quota-targets.osl", "utf8");
  const edits = await page.evaluate(async (source) => {
    const { model, adapter } = window.oslDemo;
    model.setValue(source);
    await adapter.check(model);
    return adapter.service.quotaRename(
      source,
      source.indexOf("combined.limit"),
      "weeklyTotal",
    )?.spans;
  }, quotas);
  assert.deepEqual(
    edits?.map((e) => quotas.slice(e.start, e.end)),
    ["combined", "combined"],
  );
  const recording = await readFile("examples/recording.osl", "utf8");
  await page.evaluate(async (source) => {
    window.oslDemo.model.setValue(source);
    await window.oslDemo.adapter.check(window.oslDemo.model);
  }, recording);
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.startsWith("Valid"),
  );
  await page.evaluate(() => {
    const { model, editor } = window.oslDemo;
    model.setValue("pi");
    editor.setPosition({ lineNumber: 1, column: 3 });
    editor.focus();
    editor.trigger("test", "editor.action.triggerSuggest", {});
  });
  await page.locator(".suggest-widget.visible").waitFor();
  assert(
    (await page.locator(".suggest-widget.visible").textContent()).includes(
      "pick",
    ),
  );
  await page.keyboard.press("Enter");
  await page.waitForFunction(() =>
    window.oslDemo.model.getValue().startsWith('pick "'),
  );
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const { editor } = window.oslDemo;
    editor.setPosition({ lineNumber: 1, column: 3 });
    editor.trigger("test", "editor.action.showHover", {});
  });
  await page
    .locator(".monaco-hover")
    .filter({ hasText: "least fill" })
    .first()
    .waitFor();
  await page.evaluate(
    async (source) => {
      const { model, adapter, editor } = window.oslDemo;
      model.setValue(source);
      await adapter.check(model);
      editor.setPosition({ lineNumber: 2, column: 3 });
      editor.trigger("test", "editor.action.showHover", {});
    },
    await readFile("examples/research.osl", "utf8"),
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await mkdir("artifacts", { recursive: true });
  await page.screenshot({ path: "artifacts/monaco-smoke.png", fullPage: true });
  assert.deepEqual(errors, []);
  await writeFile(
    "artifacts/browser-verification.json",
    JSON.stringify(
      {
        passed: true,
        checks: [
          "actual Monaco loads",
          "browser Go/WASM parses HCL",
          "shared completion/hover golden",
          "Node/browser diagnostic equality",
          "invalid edit publishes marker",
          "repair clears markers",
          "registered completion widget inserts snippet",
          "registered hover widget shows the pick contract",
        ],
        browser: await browser.version(),
      },
      null,
      2,
    ),
  );
  console.log("Monaco browser integration passed.");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}

#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@qsl/language-service";
import { positionAt } from "@qsl/core/portable";
const args = process.argv.slice(2),
  json = args.includes("--json");
const files = args.filter((a) => a !== "--json");
if (
  !files.length ||
  files.some((f) => f.startsWith("-") || !f.endsWith(".qsl"))
) {
  console.error("Usage: qsl-verify [--json] file.qsl [...]");
  process.exitCode = 2;
} else {
  const service = createLanguageService(parse),
    reports = [];
  for (const file of files) {
    try {
      const source = await readFile(file, "utf8");
      const result = await service.diagnostics(source);
      const valid =
        !!result.executable &&
        !result.diagnostics.some((d) => d.severity === "error");
      reports.push({
        file,
        valid,
        diagnostics: result.diagnostics,
        validation: result.executable?.validation,
      });
      if (!valid) process.exitCode = 1;
      if (!json) {
        for (const d of result.diagnostics) {
          const p = positionAt(source, d.start);
          console.log(
            `${file}:${p.line + 1}:${p.character + 1}: ${d.code}: ${d.message}`,
          );
        }
        if (valid) console.log(`${file}: valid`);
      }
    } catch (error) {
      reports.push({ file, error: String(error) });
      process.exitCode = 2;
      if (!json) console.error(`${file}: ${error}`);
    }
  }
  if (json) console.log(JSON.stringify(reports, null, 2));
}

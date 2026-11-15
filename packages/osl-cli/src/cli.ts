#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@questra-ai/osl-language-service";
import {
  createTextIndex,
  mergeTranslations,
  parseTranslationFile,
  translationReport,
  TRANSLATION_FILE_EXTENSION,
  type TranslationFile,
} from "@questra-ai/osl-core/portable";
import { serializeProgramToHcl } from "@questra-ai/osl-core";

const USAGE =
  "Usage: osl-verify [--json] [--translations file.translations.json]... [--print program|hcl] file.osl [...]";
const args = process.argv.slice(2);
let json = false;
let print: "program" | "hcl" | undefined;
let usage = false;
const files: string[] = [];
const translationPaths: string[] = [];
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!;
  if (arg === "--json") json = true;
  else if (arg === "--translations") {
    const value = args[(i += 1)];
    if (!value || !value.endsWith(TRANSLATION_FILE_EXTENSION)) usage = true;
    else translationPaths.push(value);
  } else if (arg === "--print") {
    const value = args[(i += 1)];
    if (value === "program" || value === "hcl") print = value;
    else usage = true;
  } else if (arg.startsWith("-") || !arg.endsWith(".osl")) usage = true;
  else files.push(arg);
}
// Printing is defined for exactly one definition.
if (!files.length || (print && files.length !== 1)) usage = true;

if (usage) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  const translations: TranslationFile[] = [];
  for (const file of translationPaths) {
    try {
      const parsed = parseTranslationFile(
        await readFile(file, "utf8"),
        path.basename(file),
      );
      if (parsed.file) translations.push(parsed.file);
      else {
        for (const error of parsed.errors) console.error(error);
        process.exitCode = 2;
      }
    } catch (error) {
      console.error(`${file}: ${error}`);
      process.exitCode = 2;
    }
  }
  if (process.exitCode !== 2) {
    const service = createLanguageService(parse),
      reports = [];
    for (const file of files) {
      try {
        const source = await readFile(file, "utf8");
        const result = await service.diagnostics(source, { translations });
        const valid =
          !!result.program &&
          !result.diagnostics.some((d) => d.severity === "error");
        const report = result.program
          ? translationReport(result.program, translations)
          : undefined;
        reports.push({
          file,
          valid,
          diagnostics: result.diagnostics,
          // Present only when the definition involves translations.
          ...(report &&
          (report.targetLocales.length || Object.keys(report.locales).length)
            ? { translations: report }
            : {}),
        });
        if (!valid) process.exitCode = 1;
        if (print) {
          // Print the definition with the given translation files merged
          // inline, as the normalized program or as canonical HCL. Diagnostics
          // go to stderr so stdout stays machine-readable.
          for (const d of result.diagnostics) {
            const p = createTextIndex(source).positionAt(d.start);
            console.error(
              `${file}:${p.line + 1}:${p.character + 1}: ${d.code}: ${d.message}`,
            );
          }
          if (result.program) {
            const merged = mergeTranslations(result.program, translations);
            process.stdout.write(
              print === "hcl"
                ? serializeProgramToHcl(merged)
                : `${JSON.stringify(merged, null, 2)}\n`,
            );
          }
        } else if (!json) {
          for (const d of result.diagnostics) {
            const p = createTextIndex(source).positionAt(d.start);
            console.log(
              `${file}:${p.line + 1}:${p.character + 1}: ${d.code}: ${d.message}`,
            );
          }
          if (report)
            for (const locale of report.targetLocales) {
              const state = report.locales[locale]!;
              console.log(
                `${file}: ${locale}: ${state.translated}/${state.total} translated, ${state.missing.length} missing, ${state.orphaned.length} orphaned, ${state.mismatched.length} mismatched`,
              );
            }
          if (valid) console.log(`${file}: valid`);
        }
      } catch (error) {
        reports.push({ file, error: String(error) });
        process.exitCode = 2;
        if (!json || print) console.error(`${file}: ${error}`);
      }
    }
    if (json && !print) console.log(JSON.stringify(reports, null, 2));
  }
}

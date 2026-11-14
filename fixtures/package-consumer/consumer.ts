// Type-level and runtime proof of the root package surface, written the way a
// Node ESM TypeScript consumer of the pinned git dependency would write it.
import { readFile } from "node:fs/promises";
import {
  ProgramSchema,
  compileHcl,
  parseHcl,
  createTranslationIndex,
  parseTranslationFile,
  serializeProgramToHcl,
  sourceRangeForProgramPath,
  verifyProgram,
  type Annotations,
  type LocalizedText,
  type Program,
  type Range,
  type TranslationFile,
  type TranslationReport,
  type Resource,
  type VerifierResult,
} from "open-survey-language/core";
import { createLanguageService } from "open-survey-language/language-service";

export async function compileAndVerify(file: string) {
  const source = await readFile(file, "utf8");
  const compiled = await compileHcl(source);
  if (!compiled.program) throw new Error(compiled.error);
  const program: Program = ProgramSchema.parse(compiled.program);
  const kinds: Resource["kind"][] = program.map((resource) => resource.kind);
  const verified: VerifierResult = verifyProgram(program);
  const ranges: (Range | undefined)[] = verified.triage.map((finding) =>
    sourceRangeForProgramPath(source, finding.path),
  );
  const { diagnostics } =
    await createLanguageService(parseHcl).diagnostics(source);
  const positions = diagnostics.map((diagnostic) => ({
    code: diagnostic.code,
    severity: diagnostic.severity,
    line: diagnostic.range.start.line,
    character: diagnostic.range.start.character,
    start: diagnostic.start,
    end: diagnostic.end,
    message: diagnostic.message,
  }));
  const again = await compileHcl(serializeProgramToHcl(program));
  return { program, kinds, verified, ranges, positions, again };
}

export function localize(
  program: Program,
  translationJson: string,
  locale: string,
) {
  const parsed = parseTranslationFile(translationJson, "consumer");
  const files: TranslationFile[] = parsed.file ? [parsed.file] : [];
  const index = createTranslationIndex(program, files);
  const report: TranslationReport = index.report();
  const missing = report.locales[locale]?.missing ?? [];
  const texts: (LocalizedText | undefined)[] = index.fields.map((field) =>
    index.resolve(field.element, field.field, locale),
  );
  const annotations: (Annotations | undefined)[] = program.map(
    (resource) => resource.annotations,
  );
  const verified = verifyProgram(program, { translations: files });
  return {
    errors: parsed.errors,
    missing,
    texts,
    annotations,
    verified,
    localized: index.localize(locale),
  };
}

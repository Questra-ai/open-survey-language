// Type-level and runtime proof of the root package surface, written the way a
// Node ESM TypeScript consumer of the pinned git dependency would write it.
import { readFile } from "node:fs/promises";
import {
  ProgramSchema,
  compileHcl,
  parseHcl,
  serializeProgramToHcl,
  sourceRangeForProgramPath,
  verifyProgram,
  type Program,
  type Range,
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

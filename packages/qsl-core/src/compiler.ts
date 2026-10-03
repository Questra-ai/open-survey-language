import { scan, offsetAt, type Block, type Span } from "./source";
import { readMatrix } from "./matrix";
import { readMethod } from "./methods";
import {
  schemas,
  isKind,
  type Choice,
  type Program,
  type Question,
} from "./schema";
export * from "./schema";
export * from "./source";
export * from "./authoring";
export * from "./executable";
export interface Diagnostic extends Span {
  code: string;
  message: string;
  severity: "error" | "warning";
}
export interface Analysis {
  blocks: Block[];
  diagnostics: Diagnostic[];
  program?: Program;
}
export type HclParser = (filename: string, source: string) => Promise<unknown>;
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const value = (v: unknown): v is Choice["value"] =>
  typeof v === "string" ||
  typeof v === "boolean" ||
  (typeof v === "number" && Number.isFinite(v));

/** Parser injection keeps editor logic independent of Node, WASM loading and editor APIs. */
export async function analyze(
  source: string,
  parser: HclParser,
): Promise<Analysis> {
  const blocks = scan(source);
  const diagnostics: Diagnostic[] = [];
  const issue = (span: Span, code: string, message: string) =>
    diagnostics.push({ ...span, code, message, severity: "error" });
  let raw: unknown;
  try {
    raw = await parser("survey.hcl", source);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const location = /survey\.hcl:(\d+),(\d+)(?:-(\d+))?/.exec(message);
    const start = location
      ? Math.min(
          source.length,
          offsetAt(source, Number(location[1]) - 1, Number(location[2]) - 1),
        )
      : 0;
    issue(
      { start, end: Math.min(source.length, start + 1) },
      "hcl-syntax",
      message,
    );
    return { blocks, diagnostics };
  }
  if (!object(raw)) {
    issue(
      { start: 0, end: 0 },
      "hcl-tree",
      "Expected a document of HCL resource blocks.",
    );
    return { blocks, diagnostics };
  }
  // Only blocks are allowed at the document root. Reject unscanned attributes or declarations.
  const outside = [...blocks].sort((a, b) => a.start - b.start);
  let cursor = 0;
  const { tokenize } = await import("./source");
  for (const block of [
    ...outside,
    { start: source.length, end: source.length },
  ]) {
    const stray = tokenize(source.slice(cursor, block.start)).find(
      (t) => t.kind !== "comment",
    );
    if (stray)
      issue(
        { start: cursor + stray.start, end: cursor + stray.end },
        "root-construct",
        "Only resource blocks are supported at the document root.",
      );
    cursor = block.end;
  }
  const program: Program = [];
  const seen = new Set<string>();
  const counters = new Map<string, number>();
  let metadataCount = 0;
  for (const block of blocks) {
    const at = (field: string) =>
      block.attributes.find((a) => a.key === field)?.keySpan ?? block.kindSpan;
    if (!isKind(block.kind)) {
      issue(
        block.kindSpan,
        "unsupported-kind",
        `Resource "${block.kind}" is outside this compiler's static profile. Connected declarations require analyzeExecutable; other resource kinds remain unsupported.`,
      );
      continue;
    }
    const schema = schemas[block.kind];
    if (block.kind === "metadata" && block.name !== undefined)
      issue(
        block.nameSpan!,
        "unexpected-label",
        "metadata is anonymous; put the survey title in name.",
      );
    if (block.kind !== "metadata") {
      if (!block.name || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(block.name))
        issue(
          block.nameSpan ?? block.kindSpan,
          "invalid-id",
          "Use a quoted resource ID: letter first, then letters, digits or underscores (max 64).",
        );
      if (block.name && seen.has(block.name))
        issue(
          block.nameSpan!,
          "duplicate-id",
          `Resource ID "${block.name}" is already declared.`,
        );
      if (block.name) seen.add(block.name);
    } else if (++metadataCount > 1)
      issue(
        block.kindSpan,
        "duplicate-metadata",
        "Use one metadata block per survey.",
      );
    const key = `${block.kind}:${block.name ?? ""}`;
    const index = counters.get(key) ?? 0;
    counters.set(key, index + 1);
    const group = raw[block.kind];
    const bodies =
      block.name !== undefined && object(group) ? group[block.name] : group;
    const body: unknown = Array.isArray(bodies) ? bodies[index] : undefined;
    if (!object(body)) {
      issue(
        block.kindSpan,
        "resource-shape",
        "Could not resolve this resource body.",
      );
      continue;
    }
    for (const field of Object.keys(body))
      if (!Object.hasOwn(schema.fields, field))
        issue(
          at(field),
          "unsupported-field",
          `"${field}" is not supported on ${block.kind} in the executable demo profile.`,
        );
    for (const [field, spec] of Object.entries(schema.fields))
      if (spec.required && body[field] === undefined)
        issue(
          block.kindSpan,
          "required-field",
          `${block.kind} requires ${field}.`,
        );
    for (const field of [
      "name",
      "locale",
      "prompt",
      "instructions",
      "section",
      "page",
    ]) {
      const v = body[field];
      if (v !== undefined && (typeof v !== "string" || !v.trim()))
        issue(
          at(field),
          "string-type",
          `${field} must be a nonempty literal string.`,
        );
      if (typeof v === "string" && /\$\{|%\{/.test(v))
        issue(
          at(field),
          "unsupported-template",
          "This static compiler requires literal text. Use analyzeExecutable for supported scalar prompt piping.",
        );
    }
    if (block.kind === "metadata") {
      if (typeof body.name === "string")
        program.push({
          kind: "metadata",
          name: body.name,
          locale: typeof body.locale === "string" ? body.locale : "en-US",
        });
      continue;
    }
    if (body.optional !== undefined && typeof body.optional !== "boolean")
      issue(at("optional"), "boolean-type", "optional must be true or false.");
    const tags = body.tags;
    if (
      tags !== undefined &&
      (!Array.isArray(tags) ||
        tags.length > 16 ||
        tags.some(
          (t) =>
            typeof t !== "string" ||
            !t.trim() ||
            t.length > 128 ||
            /\$\{|%\{/.test(t),
        ))
    )
      issue(
        at("tags"),
        "tags-type",
        "tags is a teaching-only array of at most 16 nonempty literal strings (max 128 characters each).",
      );
    const presentation =
      Array.isArray(tags) && tags.every((t) => typeof t === "string")
        ? { tags: tags as string[] }
        : {};
    if (block.kind === "matrix") {
      if (block.name && typeof body.prompt === "string") {
        const matrix = readMatrix(
          body,
          {
            name: block.name,
            prompt: body.prompt,
            ...(typeof body.instructions === "string"
              ? { instructions: body.instructions }
              : {}),
            ...(body.optional === true ? { optional: true } : {}),
            ...(typeof body.section === "string"
              ? { section: body.section }
              : {}),
            ...(typeof body.page === "string" ? { page: body.page } : {}),
            ...presentation,
          },
          (field, code, message) => issue(at(field), code, message),
        );
        if (matrix) program.push(matrix);
      }
      continue;
    }
    if (block.kind === "maxdiffPick" || block.kind === "conjointPick") {
      if (block.name && typeof body.prompt === "string") {
        const method = readMethod(
          block.kind,
          body,
          {
            ...presentation,
            name: block.name,
            prompt: body.prompt,
            ...(typeof body.instructions === "string"
              ? { instructions: body.instructions }
              : {}),
            ...(body.optional === true ? { optional: true } : {}),
            ...(typeof body.section === "string"
              ? { section: body.section }
              : {}),
            ...(typeof body.page === "string" ? { page: body.page } : {}),
          },
          (field, code, message) => issue(at(field), code, message),
        );
        if (method) program.push(method);
      }
      continue;
    }
    const choices: Choice[] = [];
    let rawChoices: unknown = body.choices;
    if (object(rawChoices)) {
      if (
        rawChoices.kind !== "static" ||
        Object.keys(rawChoices).some((k) => !["kind", "choices"].includes(k))
      )
        issue(
          at("choices"),
          "unsupported-choice-source",
          "This compiler supports static choices only. Use analyzeExecutable for checked fromSelections support.",
        );
      rawChoices = rawChoices.choices;
    }
    if (!Array.isArray(rawChoices) || !rawChoices.length)
      issue(
        at("choices"),
        "choices-type",
        "choices must contain at least one { value, label } object.",
      );
    else {
      const codes = new Set<string>();
      for (const entry of rawChoices) {
        if (
          !object(entry) ||
          !value(entry.value) ||
          typeof entry.label !== "string" ||
          !entry.label.trim()
        ) {
          issue(
            at("choices"),
            "choice-type",
            "Each choice needs a string/number/boolean value and nonempty string label.",
          );
          continue;
        }
        if (
          Object.keys(entry).some(
            (k) => !["value", "label", "exclusive"].includes(k),
          )
        )
          issue(
            at("choices"),
            "unsupported-choice-field",
            "Supported choice fields: value, label, exclusive.",
          );
        if (
          entry.exclusive !== undefined &&
          typeof entry.exclusive !== "boolean"
        )
          issue(
            at("choices"),
            "exclusive-type",
            "exclusive must be true or false.",
          );
        if (
          /\$\{|%\{/.test(entry.label) ||
          (typeof entry.value === "string" && /\$\{|%\{/.test(entry.value))
        )
          issue(
            at("choices"),
            "unsupported-template",
            "Choice values and labels must be literals in this lesson.",
          );
        const code = JSON.stringify(entry.value);
        if (codes.has(code))
          issue(
            at("choices"),
            "duplicate-choice",
            `Choice value ${code} is duplicated.`,
          );
        codes.add(code);
        choices.push({
          value: entry.value,
          label: entry.label,
          ...(entry.exclusive === true ? { exclusive: true } : {}),
        });
      }
    }
    if (block.kind === "manyOf") {
      for (const field of ["min", "max"]) {
        const v = body[field];
        if (
          v !== undefined &&
          (typeof v !== "number" ||
            !Number.isInteger(v) ||
            v < (field === "min" ? 0 : 1))
        )
          issue(
            at(field),
            "count-type",
            `${field} must be a ${field === "min" ? "nonnegative" : "positive"} integer.`,
          );
      }
      const min = typeof body.min === "number" ? body.min : 0;
      const max = typeof body.max === "number" ? body.max : choices.length;
      if (min > max)
        issue(at("min"), "selection-bounds", "min cannot exceed max.");
      if (max > choices.length)
        issue(
          at("max"),
          "selection-bounds",
          "max cannot exceed the number of choices.",
        );
      const regularCount = choices.filter((c) => !c.exclusive).length;
      if (
        min > Math.max(regularCount, choices.some((c) => c.exclusive) ? 1 : 0)
      )
        issue(
          at("min"),
          "unreachable-min",
          "min cannot be reached with these exclusive choices.",
        );
    }
    if (block.name && typeof body.prompt === "string") {
      const question: Question = {
        ...presentation,
        kind: block.kind,
        name: block.name,
        prompt: body.prompt,
        choices: { kind: "static", choices },
      };
      for (const field of ["instructions", "section", "page"] as const)
        if (typeof body[field] === "string") question[field] = body[field];
      if (body.optional === true) question.optional = true;
      if (question.kind === "manyOf") {
        if (typeof body.min === "number") question.min = body.min;
        if (typeof body.max === "number") question.max = body.max;
      }
      program.push(question);
    }
  }
  const itemLabels = new Map<string, string>();
  for (const task of program)
    if (task.kind === "maxdiffPick")
      for (const item of task.items) {
        const key = JSON.stringify(item.value);
        if (itemLabels.has(key) && itemLabels.get(key) !== item.label) {
          const block = blocks.find((b) => b.name === task.name)!;
          issue(
            block.attributes.find((a) => a.key === "items")?.keySpan ??
              block.kindSpan,
            "inconsistent-item",
            `Item ${key} must keep the same label across fixed MaxDiff tasks.`,
          );
        }
        itemLabels.set(key, item.label);
      }
  if (!blocks.length && !diagnostics.length)
    issue(
      { start: 0, end: 0 },
      "empty-survey",
      "Add a metadata or question block to begin.",
    );
  return {
    blocks,
    diagnostics,
    ...(diagnostics.length === 0 ? { program } : {}),
  };
}

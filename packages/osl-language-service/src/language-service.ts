import { quotaReferences } from "./quota-references.ts";
import type {
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Hover,
  Location,
  Position,
  Range,
} from "@questra-ai/osl-core/contracts";
import type { LanguageServiceContract } from "@questra-ai/osl-core/source";
import {
  containsPosition,
  createTextIndex,
  rangeFromPosition,
  wordAtPosition,
} from "@questra-ai/osl-core/source";
import {
  compileHcl,
  dynamicFieldInventory,
  formatValueType,
  inferExpressionType,
  memberAvailableOn,
  type ValueType,
  resolveScopedName,
  sourceRangeForProgramPath,
  ProgramSchema,
  QUOTA_PERIODS,
  quotaLimitVisible,
  RESOURCE_KINDS,
  scanProgramBlocksFlat,
  scanProgramSource,
  scanQuotaCells,
  verifyProgram,
  type Program,
  type ScannedSourceBlock,
  OSL_ANNOTATION_KEYS,
  isDefinedAnnotationKey,
  type OslAnnotationKey,
  BUILT_IN_OUTCOME_NAMES,
  BUILT_IN_OUTCOME_ROLES,
  isBuiltInOutcomeName,
} from "@questra-ai/osl-core/portable";
import {
  resourceKindExposesMember,
  resourceMembers,
  FILE_MEMBERS,
  SESSION_GROUPS,
  SESSION_MEMBER_SPECS,
  SESSION_ROOT,
  STANDARD_FUNCTIONS,
  sessionFieldsUnder,
} from "@questra-ai/osl-core/expressions";
import { authoringContext } from "./authoring-context.ts";
import { hclAttributesForKind } from "./hcl-attributes.ts";
import { structuralDiagnostics } from "./structural-diagnostics.ts";
import {
  annotationKeyAt,
  annotationKeyName,
  oslAnnotationKeyMarkdown,
} from "./annotation-keys.ts";

export { structuralDiagnostics } from "./structural-diagnostics.ts";
export { scanProgramBlocksFlat } from "@questra-ai/osl-core/portable";

export type OslDocument = {
  uri?: string;
  text: string;
  scan: ScannedSourceBlock[];
  program?: Program;
  diagnostics: Diagnostic[];
};

/**
 * Authoring notes for shared fields that are plain data rather than dynamic
 * expression, content or reference sites.
 */
const FIELD_NOTES: Readonly<Record<string, string>> = {
  period:
    "Count independently per calendar day, ISO week, month, quarter or year in the fieldwork time zone. Omit for the whole study.",
  limit:
    "A fixed count or a share of a planned integer target, e.g. `limit = { percent = 8, of = recruitment.combined.limit }`. Round to nearest, halves up. The reference supplies no eligibility rules.",
  pattern:
    'A regular expression the whole answer must match, in the subset every engine reads the same way: literals (escape `\\ ^ $ . | ? * + ( ) [ ] { }`), `.` and bracket classes such as `[0-9]`, the anchors `^` and `$`, groups `( … )` and `(?: … )`, alternation `|`, and the quantifiers `*`, `+`, `?` and `{n,m}`. Shorthand classes such as `\\d`, lookaround, backreferences, named groups and lazy quantifiers are errors. In HCL a backslash is written twice: `pattern = "[0-9]+\\\\.[0-9]{2}"`.',
  progressBar:
    'Whether the survey shows a progress bar, on `metadata`: `true`, `false`, or `{ position = "top" | "bottom", showPercentage = true | false }`. Omitted defers to the host\'s default.',
  allowBack:
    "Whether respondents may return to earlier pages (`true` or `false`), on `metadata`, `group` and `page`. The nearest setting wins (`page`, then innermost `group`, then `metadata`, else the host's default). Crossing a screen with `allowBack = false` prevents returning to or across it; when a respondent goes back and changes an answer, elements skipped on the new path have their earlier answers cleared.",
  defaultOutcomes:
    'The wording of the built-in outcomes, on `metadata`: `defaultOutcomes = { screenOut = { label = "Screened out", message = "Thank you for your time." } }`. Its keys are `screenOut`, `complete` and `overQuota`, and nothing else. Each takes an optional `label`, plain text for reporting that is never piped or translated, and an optional `message`, content that can pipe values and is translated. An exit closes with its own `message`, else the message of the declared outcome it ends with, else the default `message` for that outcome\'s disposition here, else the host\'s wording.',
  annotations:
    'Opaque key-value annotations: presentation a host may ignore, for example `annotations = { "osl/widget" = "dropdown", "acme/theme" = "dark" }`. Keys are namespaced (`namespace/name`); a key without one is a warning. The `osl/` namespace is reserved for the keys the specification defines (`osl/widget`, `osl/multiline`, `osl/mask`), and any other key in it is an error. Values are JSON-compatible literals (string, number, boolean, null, list, object); they are not expressions, not interpolated and not translated, so nothing a respondent reads belongs in one. An annotation never changes what OSL defines.',
};

/** Source spans of every `annotations` value: opaque data, not code. */
function opaqueValueSpans(text: string): Array<{ start: number; end: number }> {
  return scanProgramBlocksFlat(text).flatMap((block) =>
    block.attributes
      .filter((attr) => attr.key === "annotations")
      .map((attr) => ({
        start: attr.valueOffset ?? attr.offset,
        end: attr.endOffset,
      })),
  );
}

function inOpaqueValue(text: string, offset: number): boolean {
  return opaqueValueSpans(text).some(
    (span) => offset >= span.start && offset <= span.end,
  );
}

/** Resource kind keywords for syntax highlighting and validation. */
export const OSL_RESOURCE_KINDS = RESOURCE_KINDS.map((spec) => spec.kind);

export async function parseOslDocument(
  text: string,
  metadata: { uri?: string } = {},
  parser: import("@questra-ai/osl-core/portable").HclParser,
  options: {
    /** Translation files checked together with the definition. */
    translations?: ReadonlyArray<
      import("@questra-ai/osl-core/portable").TranslationFile
    >;
  } = {},
): Promise<OslDocument> {
  const scan = scanProgramSource(text);
  const diagnostics: Diagnostic[] = [...structuralDiagnostics(text)];

  const compile = await compileHcl(text, parser);
  if (compile.error !== undefined) {
    diagnostics.push({
      range: rangeForParseError(compile.error, text, scan),
      severity: "error",
      source: "osl-hcl",
      code: "parse",
      message: compile.error,
    });
    return {
      text,
      scan,
      diagnostics,
      ...(metadata.uri ? { uri: metadata.uri } : {}),
    };
  }

  const parsed = ProgramSchema.safeParse(compile.program);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      diagnostics.push({
        range: rangeForSchemaPath(issue.path, scan, text),
        severity: "error",
        source: "osl-hcl",
        code: "schema",
        message: schemaMessage(issue, compile.program),
      });
    }
    return {
      text,
      scan,
      diagnostics,
      ...(metadata.uri ? { uri: metadata.uri } : {}),
    };
  }

  const verifier = verifyProgram(parsed.data, {
    undeclaredIdentifierLevel: "low",
    ...(options.translations ? { translations: options.translations } : {}),
  });
  for (const finding of verifier.triage) {
    diagnostics.push({
      range: rangeForProgramPath(finding.path, scan, text),
      severity: finding.level === "low" ? "error" : "warning",
      source: "osl-verify",
      code: finding.code ?? finding.level,
      message: finding.reasons.join("\n"),
    });
  }

  return {
    text,
    scan,
    program: parsed.data,
    diagnostics,
    ...(metadata.uri ? { uri: metadata.uri } : {}),
  };
}

/** Fast, synchronous parse for editor intellisense (completion, hover, go-to-def). */
export function scanOslDocument(text: string): OslDocument {
  return {
    text,
    scan: scanProgramSource(text),
    diagnostics: [],
  };
}

/**
 * One symbol per element. An element nested in a `page`, `group` or
 * `forEach` is a child of its container, after the container's fields.
 */
export function documentSymbolsOsl(document: OslDocument): DocumentSymbol[] {
  const blocks = scanProgramBlocksFlat(document.text);
  const contains = (outer: ScannedSourceBlock, inner: ScannedSourceBlock) =>
    outer !== inner &&
    outer.offset < inner.offset &&
    outer.endOffset >= inner.endOffset;
  const parentOf = (block: ScannedSourceBlock) =>
    blocks
      .filter((candidate) => contains(candidate, block))
      .sort((a, b) => b.offset - a.offset)[0];
  const symbol = (block: ScannedSourceBlock): DocumentSymbol => ({
    name: block.label ? `${block.kind} "${block.label}"` : block.kind,
    detail: resourceDescription(block.kind),
    kind: "object",
    range: block.range,
    selectionRange: block.labelRange ?? block.kindRange,
    children: [
      ...block.attributes.map((attr) => ({
        name: attr.key,
        kind: "field" as const,
        range: attr.range,
        selectionRange: attr.keyRange,
      })),
      ...blocks.filter((child) => parentOf(child) === block).map(symbol),
    ],
  });
  return blocks.filter((block) => !parentOf(block)).map(symbol);
}

export function completeOsl(
  document: OslDocument,
  position: Position,
): CompletionItem[] {
  const index = createTextIndex(document.text);
  const offset = index.offsetAt(position);
  const blocks = scanProgramBlocksFlat(document.text);
  const block = blockAtOffset(blocks, offset);
  const line = index.lineText(position.line);
  const beforeCursor = line.slice(0, position.character);

  if (!block) {
    return resourceKindCompletions();
  }

  if (block.kind === "quota") {
    const cell = blockAtOffset(scanQuotaCells(document.text, block), offset);
    if (!cell && /^\s*period\s*=\s*"?\w*$/.test(beforeCursor)) {
      const start = offset - beforeCursor.match(/"?\w*$/)![0].length;
      const end =
        offset + document.text.slice(offset).match(/^\w*"?/)![0].length;
      return QUOTA_PERIODS.map((label) => ({
        label,
        kind: "value",
        insertText: JSON.stringify(label),
        replacementRange: index.range(start, end),
      }));
    }
    if (cell) {
      const attr = attributeAtOffset(cell, offset);
      const prefix =
        attr?.key === "limit"
          ? document.text.slice(attr.valueOffset, offset)
          : "";
      if (/^\s*\{[^}]*$/.test(prefix)) {
        const ref = /\bof\s*=\s*([\w.]*)$/.exec(prefix);
        if (ref) {
          const typed = ref[1]!;
          const start = typed.lastIndexOf(".") + 1;
          const context = authoringContext(document, offset);
          return blocks
            .filter(
              (q) =>
                q.kind === "quota" &&
                q.label &&
                quotaLimitVisible(context.index, context.scope, q.label),
            )
            .flatMap((q) =>
              scanQuotaCells(document.text, q)
                .filter((c) => c.offset !== cell.offset)
                .map((c) => q.label + "." + c.label + ".limit")
                .filter((name) => name.startsWith(typed))
                .map((name) => ({
                  label: name.slice(start),
                  kind: "property" as const,
                  detail: "integer",
                  replacementRange: index.range(
                    offset - typed.length + start,
                    offset +
                      document.text.slice(offset).match(/^[\w.]*/)![0].length,
                  ),
                })),
            );
        }
        return ["percent", "of"]
          .filter((key) => !new RegExp("\\b" + key + "\\s*=").test(prefix))
          .map((label) => ({
            label,
            kind: "field",
            insertText: label + " = ",
          }));
      }
      if (!beforeCursor.includes("="))
        return ["when", "limit"]
          .filter((key) => !cell.attributes.some((a) => a.key === key))
          .map((label) => ({
            label,
            kind: "field",
            insertText: label + " = ",
          }));
    }
  }
  // Annotation values are opaque literals: no expression or field completion,
  // only the keys the specification defines at a key of the outermost object.
  const opaque = attributeAtOffset(block, offset);
  if (
    opaque?.key === "annotations" &&
    offset > opaque.offset + opaque.key.length
  )
    return oslAnnotationKeyCompletions(document.text, opaque, offset);

  // The keys of `metadata.defaultOutcomes` and of each of its entries.
  const defaults = defaultOutcomesKeyAt(document.text, block, offset);
  if (defaults)
    return defaultOutcomesCompletions(document.text, defaults, offset);

  // The keys of `metadata.progressBar = { … }`.
  const progressBar = progressBarKeyAt(document.text, block, offset);
  if (progressBar)
    return progressBarCompletions(document.text, progressBar, offset);

  // A field that names an outcome offers the declared and built-in outcomes.
  if (outcomeReferenceAt(document.text, block, offset))
    return outcomeCompletions(document.text, block.kind === "quota");

  const attr = attributeAtOffset(block, offset);
  if (
    attr &&
    dynamicAttributeKeys(block.kind).has(attr.key) &&
    offset >= (attr.valueOffset ?? attr.offset)
  ) {
    return expressionCompletions(document, offset, beforeCursor);
  }

  if (
    /^\s*[A-Za-z_][A-Za-z0-9_]*$/.test(beforeCursor) ||
    /^\s*$/.test(beforeCursor)
  ) {
    const existing = new Set(block.attributes.map((a) => a.key));
    return fieldCompletions(block.kind).filter(
      (item) => !existing.has(item.label),
    );
  }

  if (beforeCursor.includes("=")) {
    return expressionCompletions(document, offset, beforeCursor);
  }

  return [];
}

export function hoverOsl(
  document: OslDocument,
  position: Position,
): Hover | undefined {
  const index = createTextIndex(document.text);
  const offset = index.offsetAt(position);
  const block = blockAtOffset(scanProgramBlocksFlat(document.text), offset);
  const word = wordAtPosition(document.text, position);
  if (!word) return undefined;

  if (block && containsPosition(block.kindRange, position)) {
    return {
      range: block.kindRange,
      contents: {
        kind: "markdown",
        value: resourceHoverMarkdown(block.kind),
      },
    };
  }

  if (
    block?.kind === "quota" &&
    ["limit", "percent", "of"].includes(word.word) &&
    document.text[index.offsetAt(word.range.start) - 1] !== "." &&
    blockAtOffset(
      scanQuotaCells(document.text, block),
      offset,
    )?.attributes.some(
      (a) => a.key === "limit" && a.offset <= offset && offset <= a.endOffset,
    )
  )
    return {
      range: word.range,
      contents: { kind: "markdown", value: FIELD_NOTES.limit! },
    };
  const field = block?.attributes.find((attr) =>
    containsPosition(attr.keyRange, position),
  );
  if (field && block && FIELD_NOTES[field.key])
    return {
      range: field.keyRange,
      contents: {
        kind: "markdown",
        value: `**${block.kind}.${field.key}**\n\n${FIELD_NOTES[field.key]}`,
      },
    };
  if (inOpaqueValue(document.text, offset)) {
    const annotations = block && attributeAtOffset(block, offset);
    const token =
      annotations?.key === "annotations"
        ? annotationKeyAt(
            document.text,
            annotations.valueOffset ?? annotations.offset,
            annotations.endOffset,
            offset,
          )
        : undefined;
    const key = token && annotationKeyName(token.key);
    return token && key && isDefinedAnnotationKey(key)
      ? {
          range: index.range(token.start, token.end),
          contents: { kind: "markdown", value: oslAnnotationKeyMarkdown(key) },
        }
      : undefined;
  }
  if (field && block) {
    const spec = RESOURCE_KINDS.find((spec) => spec.kind === block.kind);
    const contracts = spec
      ? dynamicFieldInventory(
          spec.schema,
          new Set(RESOURCE_KINDS.map((spec) => spec.schema)),
        ).filter((site) => site.path.split(/[.\[]/)[0] === field.key)
      : [];
    if (contracts.length)
      return {
        range: field.keyRange,
        contents: {
          kind: "markdown",
          value: `**${block.kind}.${field.key}**\n\n${contracts.map((site) => `- ${site.path}: ${site.contract.kind === "expression" ? `expression → ${site.contract.expected === "resourceValue" ? "this resource’s value type" : formatValueType(site.contract.expected)} (${site.contract.scope} scope)` : site.contract.kind === "content" ? "templated content (resource scope)" : site.contract.kind === "highlight" ? "highlight passage: templated content whose [phrase](#key) links are the units (resource scope)" : site.contract.kind === "text" ? "plain display text (translatable, not piped)" : site.contract.reason}`).join("\n")}`,
        },
      };
  }
  const sessionField = sessionFieldHover(
    document.text.slice(0, index.offsetAt(word.range.start)),
    word.word,
  );
  if (sessionField)
    return {
      range: word.range,
      contents: { kind: "markdown", value: sessionField },
    };

  if (word.word === SESSION_ROOT) {
    return {
      range: word.range,
      contents: {
        kind: "markdown",
        value: SESSION_ROOT_MARKDOWN,
      },
    };
  }

  const fileMember = /\bfile\(\s*"(?:[^"\\]|\\.)*"\s*\)\s*\.$/.test(
    document.text.slice(0, index.offsetAt(word.range.start)),
  )
    ? FILE_MEMBERS[word.word]
    : undefined;
  if (fileMember !== undefined)
    return {
      range: word.range,
      contents: {
        kind: "markdown",
        value: `**file(…).${word.word}**\n\n${fileMember}`,
      },
    };

  const beforeWord = document.text.slice(0, index.offsetAt(word.range.start));
  const chain =
    /([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*|\[\d+\])*)\.$/.exec(
      beforeWord,
    )?.[1];
  if (chain) {
    const context = authoringContext(document, offset);
    if (context.env && (chain.includes(".") || chain.includes("["))) {
      const type = inferExpressionType(`${chain}.${word.word}`, context.env);
      if (type !== "any")
        return {
          range: word.range,
          contents: {
            kind: "markdown",
            value: `**${chain}.${word.word}** → ${formatValueType(type)}`,
          },
        };
    }
  }
  const receiver = /([A-Za-z_][A-Za-z0-9_]*)\.$/.exec(beforeWord)?.[1];
  if (receiver) {
    const context = authoringContext(document, offset);
    const resolved = resolveScopedName(context.scope, receiver);
    const declaration = context.visible.find((b) => b.label === resolved);
    const quota = resolved ? context.index.resources.get(resolved) : undefined;
    if (
      quota?.kind === "quota" &&
      quota.cells?.some((cell) => cell.name === word.word)
    )
      return {
        range: word.range,
        contents: {
          kind: "markdown",
          value: `**${receiver}.${word.word}**${context.env ? ` → ${formatValueType(context.env.resolve(quota.name, word.word))}` : ""}\n\nQuota cell. \`.limit\` is the planned integer target. \`.full\` is true once the cell has reached its \`limit\`.`,
        },
      };
    const custom = quota;
    if (
      custom?.kind === "custom" &&
      Object.hasOwn(custom.outputs ?? {}, word.word)
    )
      return {
        range: word.range,
        contents: {
          kind: "markdown",
          value: `**${receiver}.${word.word}**${context.env ? ` → ${formatValueType(context.env.resolve(custom.name, word.word))}` : ""}\n\nOutput declared by custom \`${custom.name}\`; null until it is answered.`,
        },
      };
    const member = declaration
      ? resourceMembers(
          declaration.kind as import("@questra-ai/osl-core/portable").Resource["kind"],
        ).find((m) => m.name === word.word)
      : undefined;
    if (
      declaration &&
      member &&
      resourceKindExposesMember(
        declaration.kind as import("@questra-ai/osl-core/portable").Resource["kind"],
        member.name,
      ) !== false
    )
      return {
        range: word.range,
        contents: {
          kind: "markdown",
          value: `**${receiver}.${member.name}**${context.env ? ` → ${formatValueType(context.env.resolve(receiver, member.name))}` : ""}\n\n${member.description}\n\nExample: \`${member.example}\``,
        },
      };
  }
  const defaults =
    block &&
    defaultOutcomesKeyAt(
      document.text,
      block,
      index.offsetAt(word.range.start),
    );
  if (defaults?.key && defaults.key.name === word.word) {
    const value = defaultOutcomesKeyMarkdown(defaults.path, word.word);
    if (value)
      return {
        range: word.range,
        contents: { kind: "markdown", value },
      };
  }
  const progressBar =
    block &&
    progressBarKeyAt(document.text, block, index.offsetAt(word.range.start));
  if (progressBar?.key && progressBar.key.name === word.word) {
    const value = progressBarKeyMarkdown(word.word);
    if (value)
      return {
        range: word.range,
        contents: { kind: "markdown", value },
      };
  }
  if (
    block &&
    isBuiltInOutcomeName(word.word) &&
    outcomeReferenceAt(document.text, block, index.offsetAt(word.range.start))
  )
    return {
      range: word.range,
      contents: {
        kind: "markdown",
        value: builtInOutcomeMarkdown(word.word),
      },
    };
  const fn = STANDARD_FUNCTIONS.find((f) => f.name === word.word);
  if (fn)
    return {
      range: word.range,
      contents: {
        kind: "markdown",
        value: `**${fn.signature}**\n\n${fn.description}`,
      },
    };
  const context = authoringContext(document, offset);
  const declaration = declarationForWord(
    context.visible,
    resolveScopedName(context.scope, word.word) ?? word.word,
  );
  if (declaration) {
    return {
      range: word.range,
      contents: {
        kind: "markdown",
        value: declarationHoverMarkdown(declaration),
      },
    };
  }

  return undefined;
}

export function definitionOsl(
  document: OslDocument,
  position: Position,
): Location | undefined {
  const word = wordAtPosition(document.text, position);
  if (!word) return undefined;
  const index = createTextIndex(document.text);
  const offset = index.offsetAt(position);
  if (inOpaqueValue(document.text, offset)) return undefined;
  const context = authoringContext(document, offset);
  const quota = quotaReferences(document.text, offset);
  if (quota) {
    const declaration = quota.spans[0]!;
    return {
      ...(document.uri ? { uri: document.uri } : {}),
      range: index.range(declaration.start, declaration.end),
    };
  }
  const declaration = declarationForWord(
    context.visible,
    resolveScopedName(context.scope, word.word) ?? word.word,
  );
  if (!declaration?.labelRange) return undefined;
  return {
    ...(document.uri ? { uri: document.uri } : {}),
    range: declaration.labelRange,
  };
}

export function referencesOsl(
  document: OslDocument,
  position: Position,
): Location[] {
  const word = wordAtPosition(document.text, position);
  if (!word) return [];
  const offset = createTextIndex(document.text).offsetAt(position);
  const opaqueSpans = opaqueValueSpans(document.text);
  if (opaqueSpans.some((span) => offset >= span.start && offset <= span.end))
    return [];
  const quota = quotaReferences(document.text, offset);
  if (quota) {
    const index = createTextIndex(document.text);
    return quota.spans.map((span) => ({
      ...(document.uri ? { uri: document.uri } : {}),
      range: index.range(span.start, span.end),
    }));
  }
  const origin = authoringContext(
    document,
    createTextIndex(document.text).offsetAt(position),
  );
  const target = resolveScopedName(origin.scope, word.word);
  if (!target) return [];

  const escaped = word.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matcher = new RegExp(`\\b${escaped}\\b`, "g");
  const index = createTextIndex(document.text);
  const locations: Location[] = [];
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(document.text)) !== null) {
    const at = match.index;
    if (opaqueSpans.some((span) => at >= span.start && at <= span.end))
      continue;
    const candidate = authoringContext(document, match.index);
    if (resolveScopedName(candidate.scope, match[0]) !== target) continue;
    locations.push({
      ...(document.uri ? { uri: document.uri } : {}),
      range: index.range(match.index, match.index + match[0].length),
    });
  }
  return locations;
}

function firstUsefulRange(text: string, scan: ScannedSourceBlock[]): Range {
  if (scan[0]) return scan[0].range;
  return rangeFromPosition(createTextIndex(text).positionAt(0));
}

function rangeForParseError(
  error: string,
  text: string,
  scan: ScannedSourceBlock[],
): Range {
  const match = error.match(/survey\.osl:(\d+),(\d+)-(\d+)/);
  if (!match) return firstUsefulRange(text, scan);

  const line = Number(match[1]) - 1;
  const startCharacter = Number(match[2]) - 1;
  const endCharacter = Math.max(startCharacter + 1, Number(match[3]) - 1);

  if (!Number.isFinite(line) || !Number.isFinite(startCharacter)) {
    return firstUsefulRange(text, scan);
  }

  const trimmedText = text.trim();
  const leadingTrimOffset = text.length - text.trimStart().length;
  const trimmedIndex = createTextIndex(trimmedText);
  const index = createTextIndex(text);
  const trimmedLineText = trimmedIndex.lineText(line);
  const clampedStart = Math.max(
    0,
    Math.min(startCharacter, trimmedLineText.length),
  );
  const clampedEnd = Math.max(
    clampedStart + 1,
    Math.min(endCharacter, trimmedLineText.length),
  );
  const start = index.positionAt(
    leadingTrimOffset +
      trimmedIndex.offsetAt({ line, character: clampedStart }),
  );
  const end = index.positionAt(
    leadingTrimOffset + trimmedIndex.offsetAt({ line, character: clampedEnd }),
  );

  return {
    start,
    end,
  };
}

function rangeForSchemaPath(
  path: ReadonlyArray<string | number | symbol>,
  scan: ScannedSourceBlock[],
  text: string,
): Range {
  const programIndex = typeof path[0] === "number" ? path[0] : undefined;
  const field = typeof path[1] === "string" ? path[1] : undefined;
  if (programIndex === undefined) return firstUsefulRange(text, scan);
  if (path.includes("cells")) {
    const suffix = path
      .map((step) =>
        typeof step === "number" ? "[" + step + "]" : "." + String(step),
      )
      .join("");
    const precise = sourceRangeForProgramPath(text, "program" + suffix);
    if (precise) return precise;
  }
  return (
    rangeForBlockField(scan[programIndex], field) ??
    firstUsefulRange(text, scan)
  );
}

function rangeForProgramPath(
  path: string,
  scan: ScannedSourceBlock[],
  text: string,
): Range {
  const precise = sourceRangeForProgramPath(text, path);
  if (precise) return precise;
  const match = path.match(/^program\[(\d+)\](?:\.([A-Za-z_][A-Za-z0-9_]*))?/);
  if (!match) return firstUsefulRange(text, scan);
  const block = scan[Number(match[1])];
  return rangeForBlockField(block, match[2]) ?? firstUsefulRange(text, scan);
}

function rangeForBlockField(
  block: ScannedSourceBlock | undefined,
  field: string | undefined,
): Range | undefined {
  if (!block) return undefined;
  if (!field) return block.labelRange ?? block.kindRange;
  if (field === "kind") return block.kindRange;
  if (field === "name")
    return block.labelRange ?? attrRange(block, "name") ?? block.range;
  return attrRange(block, field) ?? block.range;
}

function attrRange(block: ScannedSourceBlock, key: string): Range | undefined {
  return block.attributes.find((attr) => attr.key === key)?.range;
}

function blockAtOffset(
  blocks: ReadonlyArray<ScannedSourceBlock>,
  offset: number,
): ScannedSourceBlock | undefined {
  const matches = blocks.filter(
    (block) => offset >= block.offset && offset <= block.endOffset,
  );
  if (matches.length === 0) return undefined;
  return matches.reduce((innermost, block) => {
    const blockSpan = block.endOffset - block.offset;
    const innerSpan = innermost.endOffset - innermost.offset;
    return blockSpan < innerSpan ? block : innermost;
  });
}

function attributeAtOffset(block: ScannedSourceBlock, offset: number) {
  return block.attributes.find(
    (attr) => offset >= attr.offset && offset <= attr.endOffset,
  );
}

/** The keys the specification defines, offered at a key of an annotations object. */
function oslAnnotationKeyCompletions(
  text: string,
  attr: ScannedSourceBlock["attributes"][number],
  offset: number,
): CompletionItem[] {
  const token = annotationKeyAt(
    text,
    attr.valueOffset ?? attr.offset,
    attr.endOffset,
    offset,
  );
  if (!token) return [];
  const typed = annotationKeyName(text.slice(token.start, offset));
  const index = createTextIndex(text);
  return Object.keys(OSL_ANNOTATION_KEYS)
    .filter((key) => key.startsWith(typed))
    .map((key) => ({
      label: JSON.stringify(key),
      kind: "property" as const,
      detail: OSL_ANNOTATION_KEYS[key as OslAnnotationKey].value,
      documentation: {
        kind: "markdown" as const,
        value: oslAnnotationKeyMarkdown(key as OslAnnotationKey),
      },
      insertText: `${JSON.stringify(key)} = `,
      replacementRange: index.range(token.start, token.end),
    }));
}

function resourceKindCompletions(): CompletionItem[] {
  return RESOURCE_KINDS.map((kind) => ({
    label: kind.kind,
    kind: "snippet",
    detail:
      kind.authoring === "named"
        ? `${kind.kind} "<Name>" { ... }`
        : `${kind.kind} { ... }`,
    documentation: {
      kind: "markdown",
      value: resourceHoverMarkdown(kind.kind),
    },
    insertText:
      kind.authoring === "named"
        ? `${kind.kind} "\${1:Name}" {\n  \${0}\n}`
        : `${kind.kind} {\n  \${0}\n}`,
  }));
}

function fieldCompletions(kind: string): CompletionItem[] {
  return [...hclAttributesForKind(kind)].map((field) => ({
    label: field,
    kind: "field",
    insertText: `${field} = `,
    ...(FIELD_NOTES[field]
      ? {
          documentation: {
            kind: "markdown" as const,
            value: FIELD_NOTES[field],
          },
        }
      : {}),
  }));
}

function expressionCompletions(
  document: OslDocument,
  offset: number,
  beforeCursor: string,
): CompletionItem[] {
  const context = authoringContext(document, offset);
  const sessionPrefix =
    /\bsession\.(?:([A-Za-z_][A-Za-z0-9_]*)\.)?([A-Za-z_][A-Za-z0-9_]*)?$/.exec(
      beforeCursor.trim(),
    );
  if (sessionPrefix) {
    const group = sessionPrefix[1];
    const typed = sessionPrefix[2] ?? "";
    return sessionFieldsUnder(group)
      .filter((name) => name.startsWith(typed))
      .map((name) => {
        const path = group === undefined ? name : `${group}.${name}`;
        const spec = SESSION_MEMBER_SPECS.find((spec) => spec.name === path);
        return {
          label: name,
          kind: "property" as const,
          detail: spec ? spec.signature : `session.${path}`,
          documentation: {
            kind: "markdown" as const,
            value: spec ? spec.description : (SESSION_GROUPS[name] ?? ""),
          },
          insertText: name,
        };
      });
  }
  if (
    /\bfile\(\s*"(?:[^"\\]|\\.)*"\s*\)\s*\.([A-Za-z_][A-Za-z0-9_]*)?$/.test(
      beforeCursor.trim(),
    )
  ) {
    const typed =
      /\.([A-Za-z_][A-Za-z0-9_]*)?$/.exec(beforeCursor.trim())?.[1] ?? "";
    return Object.entries(FILE_MEMBERS)
      .filter(([name]) => name.startsWith(typed))
      .map(([name, description]) => ({
        label: name,
        kind: "property" as const,
        detail: `file(…).${name}`,
        documentation: { kind: "markdown" as const, value: description },
        insertText: name,
      }));
  }

  const chainPrefix =
    /([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*|\[\d+\])*)\.([A-Za-z_][A-Za-z0-9_]*)?$/.exec(
      beforeCursor.trim(),
    );
  if (
    chainPrefix &&
    context.env &&
    (chainPrefix[1]!.includes(".") || chainPrefix[1]!.includes("["))
  ) {
    const fields = typeFields(
      inferExpressionType(chainPrefix[1]!, context.env),
    );
    return [...fields]
      .filter(([name]) => name.startsWith(chainPrefix[2] ?? ""))
      .map(([name, type]) => ({
        label: name,
        kind: "property" as const,
        detail: formatValueType(type),
        insertText: name,
      }));
  }
  const memberPrefix =
    /([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)?$/.exec(
      beforeCursor.trim(),
    );
  if (memberPrefix) {
    let lifted: CompletionItem[] = [];
    const declaration = context.visible.find(
      (b) => b.label === resolveScopedName(context.scope, memberPrefix[1]!),
    );
    // A loop's `item` and `index` are the current pass, only inside its body.
    if (
      declaration?.kind === "forEach" &&
      !context.scope.loops.has(declaration.label!)
    )
      return [];
    // Quota cells are read by name: `<quota>.<cell>.full`.
    const declared = declaration?.label
      ? context.index.resources.get(declaration.label)
      : undefined;
    if (declared?.kind === "quota")
      lifted = (declared.cells ?? []).map((cell) => ({
        label: cell.name,
        kind: "property" as const,
        detail: context.env
          ? formatValueType(context.env.resolve(declared.name, cell.name))
          : "quota cell",
        insertText: cell.name,
      }));
    // A custom element's declared outputs are read by name.
    if (declared?.kind === "custom")
      lifted = Object.keys(declared.outputs ?? {}).map((output) => ({
        label: output,
        kind: "property" as const,
        detail: context.env
          ? formatValueType(context.env.resolve(declared.name, output))
          : "custom output",
        insertText: output,
      }));
    if (declaration)
      return [
        ...lifted,
        ...resourceMembers(
          declaration.kind as import("@questra-ai/osl-core/portable").Resource["kind"],
        )
          .filter(
            (m) =>
              resourceKindExposesMember(
                declaration.kind as import("@questra-ai/osl-core/portable").Resource["kind"],
                m.name,
              ) !== false &&
              // Conditional members are known once the document compiles.
              (!context.env ||
                declared?.kind !== declaration.kind ||
                typeof memberAvailableOn(
                  RESOURCE_KINDS.find((spec) => spec.kind === declared.kind),
                  declared,
                  m.name,
                ) !== "object"),
          )
          .map((m) => ({
            label: m.name,
            kind: "property" as const,
            detail: context.env
              ? `${formatValueType(context.env.resolve(memberPrefix[1]!, m.name))} — ${m.description}`
              : m.description,
            insertText: m.kind === "method" ? `${m.name}(\${0})` : m.name,
          })),
      ];
  }
  const declarations = context.visible
    .filter((block) => block.label)
    .map((block) => ({
      label: block.label!,
      kind: "variable" as const,
      detail: `${block.kind} resource`,
      documentation: {
        kind: "markdown" as const,
        value: declarationHoverMarkdown(block),
      },
    }));

  const sessionRoot: CompletionItem = {
    label: SESSION_ROOT,
    kind: "variable",
    detail: "session",
    documentation: { kind: "markdown", value: SESSION_ROOT_MARKDOWN },
    insertText: `${SESSION_ROOT}.`,
  };

  const functions = STANDARD_FUNCTIONS.map((fn) => ({
    label: fn.name,
    kind: "function" as const,
    detail: fn.signature,
    documentation: { kind: "markdown" as const, value: fn.description },
    insertText: `${fn.name}(\${0})`,
  }));

  return [...declarations, sessionRoot, ...functions];
}

const SESSION_ROOT_MARKDOWN = `**session** — what an expression can read about the respondent's session: ${SESSION_MEMBER_SPECS.map((spec) => `\`session.${spec.name}\``).join(", ")}.`;

/** Hover text for a field of `session`, given the text before the word. */
function sessionFieldHover(before: string, word: string): string | undefined {
  const match = /\bsession\.(?:([A-Za-z_][A-Za-z0-9_]*)\.)?$/.exec(before);
  if (!match) return undefined;
  const group = match[1];
  if (!sessionFieldsUnder(group).includes(word)) return undefined;
  const path = group === undefined ? word : `${group}.${word}`;
  const spec = SESSION_MEMBER_SPECS.find((spec) => spec.name === path);
  if (spec) return `**${spec.signature}**\n\n${spec.description}`;
  return `**session.${path}**\n\n${SESSION_GROUPS[word] ?? ""}`;
}

function declarationForWord(
  blocks: ReadonlyArray<ScannedSourceBlock>,
  word: string,
): ScannedSourceBlock | undefined {
  return blocks.find((block) => block.label === word);
}

function resourceDescription(kind: string): string | undefined {
  return RESOURCE_KINDS.find((spec) => spec.kind === kind)?.description;
}

function resourceHoverMarkdown(kind: string): string {
  const spec = RESOURCE_KINDS.find((candidate) => candidate.kind === kind);
  if (!spec) return `**${kind}**`;
  const exposes = resourceMembers(spec.kind)
    .filter((m) => m.appliesToKind?.(spec.kind) === true)
    .map((m) => `.${m.name}`);
  return [
    `**${spec.kind}**`,
    "",
    spec.description,
    "",
    `Authoring: \`${spec.authoring === "named" ? `${spec.kind} "<Name>"` : spec.kind}\``,
    exposes.length > 0
      ? `Exposes: ${exposes.map((name) => `\`${name}\``).join(", ")}`
      : "Exposes: none",
  ].join("\n");
}

function declarationHoverMarkdown(block: ScannedSourceBlock): string {
  const spec = RESOURCE_KINDS.find(
    (candidate) => candidate.kind === block.kind,
  );
  const exposes = spec
    ? resourceMembers(spec.kind)
        .filter((m) => m.appliesToKind?.(spec.kind) === true)
        .map((m) => `\`${block.label}.${m.name}\``)
    : [];
  return [
    `**${block.label ?? block.kind}**`,
    "",
    ...(block.kind === "outcome" &&
    block.label !== undefined &&
    isBuiltInOutcomeName(block.label)
      ? [
          `\`${block.label}\` is a built-in outcome, and is never declared. Give its wording in \`metadata\`: \`defaultOutcomes = { ${block.label} = { message = "…" } }\`. To count these exits separately, give this outcome another name.`,
          "",
        ]
      : []),
    spec?.description ?? `${block.kind} resource`,
    "",
    exposes.length > 0
      ? `References: ${exposes.join(", ")}`
      : "This resource does not expose runtime members.",
  ].join("\n");
}

/**
 * Whether `offset` is in a value that names an outcome: `terminate.outcome`,
 * `quota.outcome`, or the `outcome` of a choice's or column's inline
 * `terminate = { outcome = … }`.
 */
function outcomeReferenceAt(
  text: string,
  block: ScannedSourceBlock,
  offset: number,
): boolean {
  const attr = attributeAtOffset(block, offset);
  if (!attr) return false;
  const start = attr.valueOffset ?? attr.offset + attr.key.length;
  if (offset < start) return false;
  const before = text.slice(start, offset);
  if (attr.key === "outcome")
    return (
      (block.kind === "mark" ||
        block.kind === "terminate" ||
        block.kind === "quota") &&
      /^\s*=?\s*[A-Za-z0-9_]*$/.test(before)
    );
  return /\bterminate\s*=\s*\{[^{}]*\boutcome\s*=\s*[A-Za-z0-9_]*$/.test(
    before,
  );
}

/** The outcomes the source declares, by name, with their disposition. */
function declaredOutcomes(text: string): Map<string, string | undefined> {
  const outcomes = new Map<string, string | undefined>();
  for (const block of scanProgramBlocksFlat(text)) {
    if (block.kind !== "outcome" || !block.label) continue;
    const written = block.attributes.find((a) => a.key === "disposition");
    const disposition = written
      ? /"([A-Za-z]+)"/.exec(
          text.slice(written.valueOffset ?? written.offset, written.endOffset),
        )?.[1]
      : undefined;
    outcomes.set(block.label, disposition);
  }
  return outcomes;
}

/**
 * The outcomes a reference can name: every declared outcome, then the
 * built-in ones. A quota names only outcomes whose disposition is
 * `overQuota`.
 */
function outcomeCompletions(text: string, quota: boolean): CompletionItem[] {
  const blocks = scanProgramBlocksFlat(text);
  const fits = (disposition: string | undefined) =>
    !quota || disposition === "overQuota";
  return [
    ...[...declaredOutcomes(text)]
      .filter(
        ([name, disposition]) =>
          !isBuiltInOutcomeName(name) && fits(disposition),
      )
      .map(([name, disposition]) => {
        const block = blocks.find(
          (b) => b.kind === "outcome" && b.label === name,
        )!;
        return {
          label: name,
          kind: "variable" as const,
          detail: `outcome${disposition ? ` (${disposition})` : ""}`,
          documentation: {
            kind: "markdown" as const,
            value: declarationHoverMarkdown(block),
          },
        };
      }),
    ...BUILT_IN_OUTCOME_NAMES.filter((name) => fits(name)).map((name) => ({
      label: name,
      kind: "variable" as const,
      detail: `built-in outcome (${name})`,
      documentation: {
        kind: "markdown" as const,
        value: builtInOutcomeMarkdown(name),
      },
    })),
  ];
}

/** Hover text for a built-in outcome where an exit names it. */
function builtInOutcomeMarkdown(
  name: (typeof BUILT_IN_OUTCOME_NAMES)[number],
): string {
  return [
    `**${name}** — built-in outcome`,
    "",
    `Disposition \`${name}\`. ${BUILT_IN_OUTCOME_ROLES[name]}`,
    "",
    `Its wording is in \`metadata\`: \`defaultOutcomes = { ${name} = { label = "…", message = "…" } }\`. An exit closes with its own \`message\`, else that default message, else the host's wording; a declared outcome whose disposition is \`${name}\` and that has no message of its own closes with that default message too.`,
  ].join("\n");
}

/** Where `offset` is in `metadata.defaultOutcomes`, at a key of its object or of an entry. */
type DefaultOutcomesKey = {
  /** The keys enclosing the object the cursor is in: `[]` or `[outcome]`. */
  path: string[];
  /** The key under the cursor, or what has been typed of it. */
  key?: { name: string; start: number; end: number };
};

/**
 * The position of `offset` in the `defaultOutcomes = { … }` value of a
 * `metadata` block: in the outermost object or in one entry's object, and
 * the key under the cursor when it is at a key. Undefined anywhere else,
 * strings and lists included.
 */
function defaultOutcomesKeyAt(
  text: string,
  block: ScannedSourceBlock,
  offset: number,
): DefaultOutcomesKey | undefined {
  if (block.kind !== "metadata") return undefined;
  const attr = attributeAtOffset(block, offset);
  if (attr?.key !== "defaultOutcomes" || attr.valueOffset === undefined)
    return undefined;
  const end = attr.endOffset;
  const frames: Array<{ key?: string; expectKey: boolean }> = [];
  const keyEnd = (from: number) => {
    let j = from;
    while (j < end && /[A-Za-z0-9_]/.test(text[j]!)) j += 1;
    return j;
  };
  let i = attr.valueOffset;
  while (i < end && i < offset) {
    const c = text[i]!;
    const top = frames.at(-1);
    if (c === "#" || (c === "/" && text[i + 1] === "/")) {
      const newline = text.indexOf("\n", i);
      i = newline < 0 ? end : newline;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < end && text[j] !== '"' && text[j] !== "\n")
        j += text[j] === "\\" ? 2 : 1;
      if (offset <= j) return undefined;
      i = j + 1;
      continue;
    }
    if (top?.expectKey && /[A-Za-z_]/.test(c)) {
      const tokenEnd = keyEnd(i);
      if (offset <= tokenEnd)
        return {
          path: frames.slice(0, -1).map((frame) => frame.key ?? ""),
          key: { name: text.slice(i, tokenEnd), start: i, end: tokenEnd },
        };
      top.key = text.slice(i, tokenEnd);
      top.expectKey = false;
      i = tokenEnd;
      continue;
    }
    if (c === "{") frames.push({ expectKey: true });
    else if (c === "}") {
      frames.pop();
      if (frames.length === 0) return undefined;
    } else if (c === "[" || c === "(") return undefined;
    else if (top && (c === "," || c === "\n")) top.expectKey = true;
    i += 1;
  }
  const top = frames.at(-1);
  if (!top || frames.length > 2) return undefined;
  const path = frames.slice(0, -1).map((frame) => frame.key ?? "");
  if (i < end && /[A-Za-z_]/.test(text[i]!) && top.expectKey) {
    const tokenEnd = keyEnd(i);
    return {
      path,
      key: { name: text.slice(i, tokenEnd), start: i, end: tokenEnd },
    };
  }
  return top.expectKey
    ? { path, key: { name: "", start: offset, end: offset } }
    : undefined;
}

/** The fields of one `defaultOutcomes` entry, with what each is. */
const DEFAULT_OUTCOME_FIELDS = {
  label:
    "A name for reporting the outcome: plain text, shown as written, never piped and not translated.",
  message:
    "The closing text the respondent reads when an exit ends with this outcome and neither the exit nor a declared outcome it ends with has a message of its own. It is content: it can pipe values, and it is translated (`defaultOutcomes.<outcome>.message` under `@metadata`).",
} as const;

/**
 * The keys a `defaultOutcomes` position takes: the built-in outcomes at the
 * top, and `label` and `message` in an entry.
 */
function defaultOutcomesCompletions(
  text: string,
  at: DefaultOutcomesKey,
  offset: number,
): CompletionItem[] {
  const index = createTextIndex(text);
  const typed = at.key ? text.slice(at.key.start, offset) : "";
  const range = at.key ? index.range(at.key.start, at.key.end) : undefined;
  const item = (label: string, detail: string, value: string) => ({
    label,
    kind: "property" as const,
    detail,
    documentation: { kind: "markdown" as const, value },
    insertText: `${label} = `,
    ...(range ? { replacementRange: range } : {}),
  });
  if (at.path.length === 0)
    return BUILT_IN_OUTCOME_NAMES.filter((name) => name.startsWith(typed)).map(
      (name) =>
        item(name, "built-in outcome", defaultOutcomesKeyMarkdown([], name)!),
    );
  if (!isBuiltInOutcomeName(at.path[0]!)) return [];
  return Object.entries(DEFAULT_OUTCOME_FIELDS)
    .filter(([name]) => name.startsWith(typed))
    .map(([name]) =>
      item(
        name,
        name === "label" ? "plain text" : "content",
        defaultOutcomesKeyMarkdown(at.path, name)!,
      ),
    );
}

/** Hover text for a key of `metadata.defaultOutcomes` or of one of its entries. */
function defaultOutcomesKeyMarkdown(
  path: readonly string[],
  key: string,
): string | undefined {
  if (path.length === 0)
    return isBuiltInOutcomeName(key)
      ? [
          `**defaultOutcomes.${key}** — built-in outcome`,
          "",
          `Disposition \`${key}\`. ${BUILT_IN_OUTCOME_ROLES[key]}`,
          "",
          `Its optional \`label\` and \`message\` are the survey's wording for it. The message also closes a declared outcome whose disposition is \`${key}\` and that has no message of its own; an exit's own \`message\` comes first.`,
        ].join("\n")
      : undefined;
  const field =
    DEFAULT_OUTCOME_FIELDS[key as keyof typeof DEFAULT_OUTCOME_FIELDS];
  return path.length === 1 && isBuiltInOutcomeName(path[0]!) && field
    ? `**defaultOutcomes.${path[0]}.${key}**\n\n${field}`
    : undefined;
}

/** The fields of `metadata.progressBar = { … }`, with what each is. */
const PROGRESS_BAR_FIELDS = {
  position:
    'Where the progress bar sits on the page: `"top"` or `"bottom"`. Omitted defers to the host\'s default.',
  showPercentage:
    "Whether to display a percentage beside the bar (`true` or `false`). Omitted defers to the host's default.",
} as const;

/** Where `offset` is at a key inside `metadata.progressBar = { … }`. */
function progressBarKeyAt(
  text: string,
  block: ScannedSourceBlock,
  offset: number,
): { key?: { name: string; start: number; end: number } } | undefined {
  if (block.kind !== "metadata") return undefined;
  const attr = attributeAtOffset(block, offset);
  if (attr?.key !== "progressBar" || attr.valueOffset === undefined)
    return undefined;
  const end = attr.endOffset;
  let depth = 0;
  let expectKey = false;
  const keyEnd = (from: number) => {
    let j = from;
    while (j < end && /[A-Za-z0-9_]/.test(text[j]!)) j += 1;
    return j;
  };
  let i = attr.valueOffset;
  while (i < end && i < offset) {
    const c = text[i]!;
    if (c === "#" || (c === "/" && text[i + 1] === "/")) {
      const newline = text.indexOf("\n", i);
      i = newline < 0 ? end : newline;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < end && text[j] !== '"' && text[j] !== "\n")
        j += text[j] === "\\" ? 2 : 1;
      if (offset <= j) return undefined;
      i = j + 1;
      continue;
    }
    if (depth === 1 && expectKey && /[A-Za-z_]/.test(c)) {
      const tokenEnd = keyEnd(i);
      if (offset <= tokenEnd)
        return {
          key: { name: text.slice(i, tokenEnd), start: i, end: tokenEnd },
        };
      expectKey = false;
      i = tokenEnd;
      continue;
    }
    if (c === "{") {
      depth += 1;
      expectKey = depth === 1;
    } else if (c === "}") {
      depth -= 1;
      if (depth <= 0) return undefined;
    } else if (c === "[" || c === "(") return undefined;
    else if (depth === 1 && (c === "," || c === "\n")) expectKey = true;
    i += 1;
  }
  if (depth !== 1) return undefined;
  if (i < end && /[A-Za-z_]/.test(text[i]!) && expectKey) {
    const tokenEnd = keyEnd(i);
    return { key: { name: text.slice(i, tokenEnd), start: i, end: tokenEnd } };
  }
  return expectKey
    ? { key: { name: "", start: offset, end: offset } }
    : undefined;
}

function progressBarCompletions(
  text: string,
  at: { key?: { name: string; start: number; end: number } },
  offset: number,
): CompletionItem[] {
  const index = createTextIndex(text);
  const typed = at.key ? text.slice(at.key.start, offset) : "";
  const range = at.key ? index.range(at.key.start, at.key.end) : undefined;
  return Object.entries(PROGRESS_BAR_FIELDS)
    .filter(([name]) => name.startsWith(typed))
    .map(([name]) => ({
      label: name,
      kind: "property" as const,
      detail: name === "position" ? '"top" | "bottom"' : "boolean",
      documentation: {
        kind: "markdown" as const,
        value: progressBarKeyMarkdown(name)!,
      },
      insertText: `${name} = `,
      ...(range ? { replacementRange: range } : {}),
    }));
}

function progressBarKeyMarkdown(key: string): string | undefined {
  const field = PROGRESS_BAR_FIELDS[key as keyof typeof PROGRESS_BAR_FIELDS];
  return field ? `**progressBar.${key}**\n\n${field}` : undefined;
}

function typeFields(type: ValueType): Map<string, ValueType> {
  if (typeof type !== "object") return new Map();
  if (type.type === "object") return new Map(Object.entries(type.fields));
  if (type.type === "array") return new Map([["length", "integer"]]);
  if (type.type === "union")
    return new Map(type.options.flatMap((option) => [...typeFields(option)]));
  return new Map();
}

function dynamicAttributeKeys(kind: string): ReadonlySet<string> {
  const spec = RESOURCE_KINDS.find((spec) => spec.kind === kind);
  return new Set(
    spec
      ? dynamicFieldInventory(
          spec.schema,
          new Set(RESOURCE_KINDS.map((spec) => spec.schema)),
        )
          .filter((site) => site.contract.kind !== "text")
          .map((site) => site.path.split(/[.\[]/)[0]!)
          .filter(Boolean)
      : [],
  );
}

export type {
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Hover,
  LanguageServiceContract,
  Location,
  Position,
  Range,
};

/**
 * A schema issue's message, naming what it finds missing when the compiled value at its path is
 * missing (left out, or written as a value the compiler could not read): the attribute, and the
 * element and nested block it belongs to, as in
 * `cell "north" of quota "regions" has no usable limit: expected number`. Any other issue keeps its message.
 */
function schemaMessage(
  issue: { path: PropertyKey[]; message: string },
  program: unknown,
): string {
  const attribute = issue.path.at(-1);
  if (typeof attribute !== "string") return issue.message;
  const owners: string[] = [];
  let value: unknown = program;
  let key: PropertyKey | undefined;
  for (const step of issue.path.slice(0, -1)) {
    if (value === null || typeof value !== "object") return issue.message;
    value = (value as Record<PropertyKey, unknown>)[step];
    if (typeof step === "string") key = step;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const { kind, name } = value as { kind?: unknown; name?: unknown };
      if (typeof name !== "string") continue;
      const label =
        typeof kind === "string"
          ? kind
          : typeof key === "string"
            ? key.replace(/s$/, "")
            : undefined;
      if (label !== undefined) owners.unshift(`${label} "${name}"`);
    }
  }
  if (
    value === null ||
    typeof value !== "object" ||
    (value as Record<string, unknown>)[attribute] !== undefined
  )
    return issue.message;
  const expected = issue.message
    .replace(/^Invalid (input|option): /, "")
    .replace(/, received undefined$/, "");
  return `${owners.length > 0 ? owners.join(" of ") : "The program"} has no usable ${attribute}: ${expected}`;
}

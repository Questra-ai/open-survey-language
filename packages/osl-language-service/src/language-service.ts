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
  resourceReferenceName,
  resourceReferenceSource,
  RESOURCE_ID_MEMBER,
  dynamicFieldInventory,
  formatValueType,
  inferExpressionType,
  memberAvailableOn,
  type ValueType,
  resolveScopedName,
  sourceRangeForProgramPath,
  ProgramSchema,
  RESOURCE_KINDS,
  scanProgramBlocksFlat,
  scanProgramSource,
  verifyProgram,
  type Program,
  type ScannedSourceBlock,
  OSL_ANNOTATION_KEYS,
  isDefinedAnnotationKey,
  type OslAnnotationKey,
} from "@questra-ai/osl-core/portable";
import {
  EXPRESSION_MEMBERS,
  resourceKindExposesMember,
  resourceMembers,
  FILE_MEMBERS,
  SESSION_GROUPS,
  SESSION_MEMBER_SPECS,
  SESSION_ROOT,
  STANDARD_FUNCTIONS,
  sessionFieldsUnder,
} from "@questra-ai/osl-core/expressions";
import { expressionReferenceOffsets } from "./expression-reference-offsets.ts";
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
  pattern:
    'A regular expression the whole answer must match, in the subset every engine reads the same way: literals (escape `\\ ^ $ . | ? * + ( ) [ ] { }`), `.` and bracket classes such as `[0-9]`, the anchors `^` and `$`, groups `( … )` and `(?: … )`, alternation `|`, and the quantifiers `*`, `+`, `?` and `{n,m}`. Shorthand classes such as `\\d`, lookaround, backreferences, named groups and lazy quantifiers are errors. In HCL a backslash is written twice: `pattern = "[0-9]+\\\\.[0-9]{2}"`.',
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
        message: issue.message,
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
      code: finding.level,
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

export function documentSymbolsOsl(document: OslDocument): DocumentSymbol[] {
  return document.scan.map((block) => ({
    name: block.label ? `${block.kind} "${block.label}"` : block.kind,
    detail: resourceDescription(block.kind),
    kind: "object",
    range: block.range,
    selectionRange: block.labelRange ?? block.kindRange,
    children: block.attributes.map((attr) => ({
      name: attr.key,
      kind: "field",
      range: attr.range,
      selectionRange: attr.keyRange,
    })),
  }));
}

function referenceSite(document: OslDocument, offset: number) {
  const blocks = scanProgramBlocksFlat(document.text);
  const block = blockAtOffset(blocks, offset);
  if (!block) return undefined;
  const spec = RESOURCE_KINDS.find((spec) => spec.kind === block.kind);
  if (!spec) return undefined;
  const contracts = dynamicFieldInventory(
    spec.schema,
    new Set(RESOURCE_KINDS.map((spec) => spec.schema)),
  );
  const attr = attributeAtOffset(block, offset);
  const linePrefix =
    document.text
      .slice(block.openBraceOffset + 1, offset)
      .split("\n")
      .at(-1) ?? "";
  const key = attr?.key ?? /^\s*(\w+)\s*=/.exec(linePrefix)?.[1];
  const site = contracts.find(
    (site) => site.path === key && site.contract.kind === "reference",
  );
  if (!site || site.contract.kind !== "reference") return undefined;
  const contract = site.contract;
  const raw = attr
    ? document.text
        .slice(attr.valueOffset ?? attr.offset, attr.endOffset)
        .replace(/(?:\s*(?:#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/))*\s*$/, "")
        .trim()
    : "";
  const name = resourceReferenceName(raw);
  const native = name ? raw : undefined;
  const top = blocks.filter(
    (candidate) =>
      !blocks.some(
        (parent) =>
          parent !== candidate &&
          parent.offset < candidate.offset &&
          parent.endOffset >= candidate.endOffset,
      ),
  );
  const targets = top.filter(
    (candidate) => candidate.kind === contract.targetKind,
  );
  const matches = top.filter((candidate) => candidate.label === name);
  const target =
    matches.length === 1 && targets.includes(matches[0]!)
      ? matches[0]
      : undefined;
  const valueOffset = attr?.valueOffset ?? attr?.offset;
  const atValue =
    native !== undefined &&
    valueOffset !== undefined &&
    offset >= valueOffset &&
    offset < valueOffset + native.length;
  return { block, attr, contract, native, raw, target, targets, atValue };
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

  // Annotation values are opaque literals: no expression or field completion,
  // only the keys the specification defines at a key of the outermost object.
  const opaque = attributeAtOffset(block, offset);
  if (
    opaque?.key === "annotations" &&
    offset > opaque.offset + opaque.key.length
  )
    return oslAnnotationKeyCompletions(document.text, opaque, offset);

  const reference = referenceSite(document, offset);
  if (
    reference &&
    (!reference.attr ||
      offset >= (reference.attr.valueOffset ?? reference.attr.offset))
  ) {
    const identityPrefix = /([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z0-9_]*)$/.exec(
      beforeCursor,
    );
    if (identityPrefix) {
      const target = reference.targets.filter(
        (target) => target.label === identityPrefix[1],
      );
      if (
        target.length !== 1 ||
        !RESOURCE_ID_MEMBER.startsWith(identityPrefix[2]!)
      )
        return [];
      const start =
        (reference.attr?.valueOffset ?? offset) + identityPrefix[1]!.length + 1;
      return [
        {
          label: RESOURCE_ID_MEMBER,
          kind: "property",
          insertText: RESOURCE_ID_MEMBER,
          detail: `${reference.contract.targetKind} reference identity`,
          replacementRange: index.range(
            start,
            (reference.attr?.valueOffset ?? offset) + reference.raw.length,
          ),
        },
      ];
    }
    const prefix = /([A-Za-z][A-Za-z0-9_]*)?$/.exec(beforeCursor)?.[1] ?? "";
    return reference.targets
      .filter(
        (target) =>
          target.label?.startsWith(prefix) && target !== reference.block,
      )
      .map((target) => ({
        label: resourceReferenceSource(target.label!),
        kind: "variable" as const,
        insertText: resourceReferenceSource(target.label!),
        detail: `${reference.contract.targetKind} reference via .${RESOURCE_ID_MEMBER}`,
        ...(reference.attr?.valueOffset !== undefined
          ? {
              replacementRange: index.range(
                reference.attr.valueOffset,
                reference.attr.valueOffset + reference.raw.length,
              ),
            }
          : {}),
      }));
  }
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
          value: `**${block.kind}.${field.key}**\n\n${contracts.map((site) => `- ${site.path}: ${site.contract.kind === "expression" ? `expression → ${site.contract.expected === "resourceValue" ? "this resource’s value type" : formatValueType(site.contract.expected)} (${site.contract.scope} scope)` : site.contract.kind === "content" ? "templated content (resource scope)" : site.contract.kind === "highlight" ? "highlight passage: templated content whose [phrase](#key) links are the units (resource scope)" : site.contract.kind === "reference" ? `${site.contract.targetKind} reference (${site.contract.relation})` : site.contract.kind === "text" ? "plain display text (translatable, not piped)" : site.contract.reason}`).join("\n")}`,
        },
      };
  }
  const reference = referenceSite(document, offset);
  if (
    reference &&
    reference.attr &&
    offset >= (reference.attr.valueOffset ?? reference.attr.offset)
  )
    return reference.atValue && reference.target
      ? {
          range: word.range,
          contents: {
            kind: "markdown",
            value: `**${resourceReferenceSource(reference.target.label!)}** — ${reference.contract.targetKind} reference (${reference.contract.relation})`,
          },
        }
      : undefined;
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
    if (
      context.env &&
      (chain.includes(".") || context.scope.iterators.has(chain))
    ) {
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
          value: `**${receiver}.${word.word}**${context.env ? ` → ${formatValueType(context.env.resolve(quota.name, word.word))}` : ""}\n\nQuota cell. \`.full\` is true once the cell has reached its \`limit\`.`,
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
  if (
    declaration &&
    (declaration.kind !== "page" ||
      (declaration.labelRange &&
        containsPosition(declaration.labelRange, position)) ||
      pageExpressionRanges(document, word.word).some((range) =>
        containsPosition(range, position),
      ))
  ) {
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
  if (
    inOpaqueValue(
      document.text,
      createTextIndex(document.text).offsetAt(position),
    )
  )
    return undefined;

  const reference = referenceSite(
    document,
    createTextIndex(document.text).offsetAt(position),
  );
  if (reference)
    return reference.atValue && reference.target?.labelRange
      ? {
          ...(document.uri ? { uri: document.uri } : {}),
          range: reference.target.labelRange,
        }
      : undefined;
  const identityName = pageIdentityNameAt(document, position);
  if (identityName) {
    const target = scanProgramBlocksFlat(document.text).find(
      (block) => block.kind === "page" && block.label === identityName,
    );
    if (target?.labelRange)
      return {
        ...(document.uri ? { uri: document.uri } : {}),
        range: target.labelRange,
      };
  }
  const context = authoringContext(
    document,
    createTextIndex(document.text).offsetAt(position),
  );
  const declaration = declarationForWord(
    context.visible,
    resolveScopedName(context.scope, word.word) ?? word.word,
  );
  if (
    !declaration?.labelRange ||
    (declaration.kind === "page" &&
      !pageExpressionRanges(document, word.word).some((range) =>
        containsPosition(range, position),
      ))
  )
    return undefined;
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
  const reference = referenceSite(document, offset);
  const blocks = scanProgramBlocksFlat(document.text);
  const declaration = blocks.find(
    (block) =>
      block.kind === "page" &&
      block.labelRange &&
      containsPosition(block.labelRange, position),
  );
  const expressionName = pageIdentityNameAt(document, position) ?? word.word;
  const expressionPage =
    pageIdentityNameAt(document, position) !== undefined ||
    pageExpressionRanges(document, expressionName).some((range) =>
      containsPosition(range, position),
    )
      ? blocks.find(
          (block) => block.kind === "page" && block.label === expressionName,
        )
      : undefined;
  if (reference || declaration || expressionPage) {
    const target =
      (reference?.atValue ? reference.target : undefined) ??
      declaration ??
      expressionPage;
    if (!target?.labelRange) return [];
    const ranges = [target.labelRange];
    for (const block of blocks)
      for (const attr of block.attributes) {
        const site = referenceSite(document, attr.valueOffset ?? attr.offset);
        if (site?.target?.offset === target.offset && site.attr?.valueRange)
          ranges.push({
            start: site.attr.valueRange.start,
            end: createTextIndex(document.text).positionAt(
              (site.attr.valueOffset ?? site.attr.offset) + site.native!.length,
            ),
          });
      }
    ranges.push(...pageExpressionRanges(document, target.label!));
    return ranges.map((range) => ({
      ...(document.uri ? { uri: document.uri } : {}),
      range,
    }));
  }
  const origin = authoringContext(
    document,
    createTextIndex(document.text).offsetAt(position),
  );
  const target = resolveScopedName(origin.scope, word.word);
  if (
    !target ||
    origin.visible.some(
      (block) => block.label === target && block.kind === "page",
    )
  )
    return [];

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

function pageIdentityNameAt(
  document: OslDocument,
  position: Position,
): string | undefined {
  const word = wordAtPosition(document.text, position);
  if (word?.word !== RESOURCE_ID_MEMBER) return undefined;
  const index = createTextIndex(document.text);
  const start = index.offsetAt(word.range.start);
  const receiver = /([A-Za-z][A-Za-z0-9_]*)\.$/.exec(
    document.text.slice(0, start),
  );
  if (!receiver) return undefined;
  const rootPosition = index.positionAt(start - receiver[0].length);
  return pageExpressionRanges(document, receiver[1]!).some((range) =>
    containsPosition(range, rootPosition),
  )
    ? receiver[1]
    : undefined;
}

function pageExpressionRanges(document: OslDocument, name: string): Range[] {
  const index = createTextIndex(document.text);
  const ranges: Range[] = [];
  for (const block of scanProgramBlocksFlat(document.text))
    for (const attr of block.attributes) {
      if (!dynamicAttributeKeys(block.kind).has(attr.key)) continue;
      const start = attr.valueOffset ?? attr.offset;
      if (referenceSite(document, start)) continue;
      for (const relative of expressionReferenceOffsets(
        document.text.slice(start, attr.endOffset),
        name,
      )) {
        const offset = start + relative;
        const context = authoringContext(document, offset);
        if (context.scope.iterators.has(name)) continue;
        const matches = context.visible.filter(
          (candidate) => candidate.label === name,
        );
        if (matches.length === 1 && matches[0]?.kind === "page")
          ranges.push(index.range(offset, offset + name.length));
      }
    }
  return ranges;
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
    (chainPrefix[1]!.includes(".") ||
      context.scope.iterators.has(chainPrefix[1]!))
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
    if (declaration?.kind === "forEach") {
      const resource = context.index.resources.get(declaration.label!);
      if (resource?.kind === "forEach") {
        const flatten = (
          body: import("@questra-ai/osl-core/portable").Resource[],
        ): import("@questra-ai/osl-core/portable").Resource[] =>
          body.flatMap((r) =>
            r.kind === "group" ? [r, ...flatten(r.body)] : [r],
          );
        lifted = flatten(resource.body).map((child) => ({
          label: child.name,
          kind: "property" as const,
          detail: context.env
            ? formatValueType(
                context.env.resolve(declaration.label!, child.name),
              )
            : "per-iteration resource array",
          insertText: child.name,
        }));
      }
    }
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

  return [
    ...declarations,
    ...[...context.scope.iterators.keys()]
      .filter((name) => !declarations.some((d) => d.label === name))
      .map((name) => ({
        label: name,
        kind: "variable" as const,
        detail: context.env
          ? formatValueType(context.env.resolve(name))
          : "loop iterator",
        insertText: name,
      })),
    sessionRoot,
    ...functions,
  ];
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
    spec?.description ?? `${block.kind} resource`,
    "",
    exposes.length > 0
      ? `References: ${exposes.join(", ")}`
      : "This resource does not expose runtime members.",
  ].join("\n");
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

import type {
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Hover,
  Location,
  Position,
  Range,
} from "@qsl/core/contracts";
import type { LanguageServiceContract } from "@qsl/core/source";
import {
  containsPosition,
  createTextIndex,
  rangeFromPosition,
  wordAtPosition,
} from "@qsl/core/source";
import {
  compileHcl,
  dynamicFieldInventory,
  formatValueType,
  inferExpressionType,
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
} from "@qsl/core/portable";
import {
  EXPRESSION_MEMBERS,
  resourceKindExposesMember,
  resourceMembers,
  SESSION_MEMBER_SPECS,
  SESSION_ROOT,
  STANDARD_FUNCTIONS,
} from "@qsl/core/expressions";
import { authoringContext } from "./authoring-context.ts";
import { hclAttributesForKind } from "./hcl-attributes.ts";
import { structuralDiagnostics } from "./structural-diagnostics.ts";

export { structuralDiagnostics } from "./structural-diagnostics.ts";
export { scanProgramBlocksFlat } from "@qsl/core/portable";

export type QuestraDocument = {
  uri?: string;
  text: string;
  scan: ScannedSourceBlock[];
  program?: Program;
  diagnostics: Diagnostic[];
};

/** Resource kind keywords for syntax highlighting and validation. */
export const QUESTRA_RESOURCE_KINDS = RESOURCE_KINDS.map((spec) => spec.kind);

export async function parseQuestraDocument(
  text: string,
  metadata: { uri?: string } = {},
  parser: import("@qsl/core/portable").HclParser,
): Promise<QuestraDocument> {
  const scan = scanProgramSource(text);
  const diagnostics: Diagnostic[] = [...structuralDiagnostics(text)];

  const compile = await compileHcl(text, parser);
  if (compile.error !== undefined) {
    diagnostics.push({
      range: rangeForParseError(compile.error, text, scan),
      severity: "error",
      source: "questra-hcl",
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
        source: "questra-hcl",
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
  });
  for (const finding of verifier.triage) {
    diagnostics.push({
      range: rangeForProgramPath(finding.path, scan, text),
      severity: finding.level === "low" ? "error" : "warning",
      source: "questra-verify",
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
export function scanQuestraDocument(text: string): QuestraDocument {
  return {
    text,
    scan: scanProgramSource(text),
    diagnostics: [],
  };
}

export function documentSymbolsQuestra(
  document: QuestraDocument,
): DocumentSymbol[] {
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

export function completeQuestra(
  document: QuestraDocument,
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

export function hoverQuestra(
  document: QuestraDocument,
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
          value: `**${block.kind}.${field.key}**\n\n${contracts.map((site) => `- ${site.path}: ${site.contract.kind === "expression" ? `expression → ${site.contract.expected === "resourceValue" ? "this resource’s value type" : formatValueType(site.contract.expected)} (${site.contract.scope} scope)` : site.contract.kind === "content" ? "templated content (resource scope)" : site.contract.reason}`).join("\n")}`,
        },
      };
  }
  const sessionMember = sessionMemberAtPosition(document.text, position);
  if (sessionMember) {
    return {
      range: sessionMember.range,
      contents: {
        kind: "markdown",
        value: `**${sessionMember.spec.signature}**\n\n${sessionMember.spec.description}`,
      },
    };
  }

  if (word.word === SESSION_ROOT) {
    return {
      range: word.range,
      contents: {
        kind: "markdown",
        value:
          "**session** — runtime context fixed at session init. Access fields like `session.device_type` and `session.survey_started_at`.",
      },
    };
  }

  const beforeWord = document.text.slice(0, index.offsetAt(word.range.start));
  const chain = /([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\.$/.exec(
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
    const member = declaration
      ? resourceMembers(
          declaration.kind as import("@qsl/core/portable").Resource["kind"],
        ).find((m) => m.name === word.word)
      : undefined;
    if (
      declaration &&
      member &&
      resourceKindExposesMember(
        declaration.kind as import("@qsl/core/portable").Resource["kind"],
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

export function definitionQuestra(
  document: QuestraDocument,
  position: Position,
): Location | undefined {
  const word = wordAtPosition(document.text, position);
  if (!word) return undefined;

  const context = authoringContext(
    document,
    createTextIndex(document.text).offsetAt(position),
  );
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

export function referencesQuestra(
  document: QuestraDocument,
  position: Position,
): Location[] {
  const word = wordAtPosition(document.text, position);
  if (!word) return [];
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
  const match = error.match(/survey\.qsl:(\d+),(\d+)-(\d+)/);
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
  }));
}

function expressionCompletions(
  document: QuestraDocument,
  offset: number,
  beforeCursor: string,
): CompletionItem[] {
  const context = authoringContext(document, offset);
  const sessionPrefix = /session\.([A-Za-z_][A-Za-z0-9_]*)?$/.exec(
    beforeCursor.trim(),
  );
  if (sessionPrefix) {
    const typed = sessionPrefix[1] ?? "";
    return SESSION_MEMBER_SPECS.filter((spec) =>
      spec.name.startsWith(typed),
    ).map((spec) => ({
      label: spec.name,
      kind: "property" as const,
      detail: spec.signature,
      documentation: { kind: "markdown" as const, value: spec.description },
      insertText: spec.name,
    }));
  }

  const chainPrefix =
    /([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\.([A-Za-z_][A-Za-z0-9_]*)?$/.exec(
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
          body: import("@qsl/core/portable").Resource[],
        ): import("@qsl/core/portable").Resource[] =>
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
    if (declaration)
      return [
        ...lifted,
        ...resourceMembers(
          declaration.kind as import("@qsl/core/portable").Resource["kind"],
        )
          .filter(
            (m) =>
              resourceKindExposesMember(
                declaration.kind as import("@qsl/core/portable").Resource["kind"],
                m.name,
              ) !== false,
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
    detail: "session -> SessionContext",
    documentation: {
      kind: "markdown",
      value:
        "Runtime session context fixed at init. Access fields with dot notation, e.g. `session.device_type`.",
    },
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

function sessionMemberAtPosition(
  text: string,
  position: Position,
): { spec: (typeof SESSION_MEMBER_SPECS)[number]; range: Range } | undefined {
  const index = createTextIndex(text);
  const line = index.lineText(position.line);
  const before = line.slice(0, position.character);
  const match = /session\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(before);
  if (!match) return undefined;
  const member = match[1]!;
  const spec = SESSION_MEMBER_SPECS.find(
    (candidate) => candidate.name === member,
  );
  if (!spec) return undefined;
  const start = position.character - member.length;
  return {
    spec,
    range: {
      start: { line: position.line, character: start },
      end: position,
    },
  };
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

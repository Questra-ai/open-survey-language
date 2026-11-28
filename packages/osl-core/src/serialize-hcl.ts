import { templateEscapeLength } from "./shared/content.ts";
import { dynamicFieldInventory } from "./shared/dynamic-fields.ts";
import { fileCallSource } from "./shared/file-name.ts";
import { hclExpressionSource } from "./shared/hcl-expression.ts";
import { RESOURCE_KINDS, getResourceKind } from "./resources/index.ts";
import type { Program, Resource } from "./types.ts";

const EXPRESSION_KEYS = new Set([
  "default",
  "expression",
  "orderFrom",
  "over",
  "when",
]);

const IDENTIFIER_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function serializeProgramToHcl(program: Program): string {
  return `${program.map((resource) => serializeResource(resource, 0)).join("\n\n")}\n`;
}

function serializeResource(resource: Resource, depth: number): string {
  const encode = getResourceKind(resource.kind)?.toHcl;
  if (encode)
    return encode(resource, {
      attribute: (name, value) =>
        serializeResourceAttribute(resource.kind, name, value, depth + 1),
      expression: (name, source) =>
        `${indent(depth + 1)}${name} = ${hclExpressionSource(source)}`,
      literalBlock: (kind, name, fields) =>
        serializeBlockParts(kind, name, depth + 1, [
          Object.entries(fields)
            .map(
              ([key, value]) =>
                `${indent(depth + 2)}${key} = ${serializeOpaque(value, depth + 2)}`,
            )
            .join("\n"),
        ]),
      block: (parts) =>
        serializeBlockParts(
          resource.kind,
          "name" in resource ? resource.name : undefined,
          depth,
          parts,
        ),
    });
  switch (resource.kind) {
    case "metadata":
      return serializeBlock("metadata", undefined, resource, depth, ["kind"]);
    case "quota":
      return serializeQuota(resource, depth);
    case "page":
    case "group":
    case "forEach":
      return serializeNestedBody(resource, depth);
    default:
      return serializeBlock(resource.kind, resource.name, resource, depth, [
        "kind",
        "name",
      ]);
  }
}

function serializeQuota(
  resource: Extract<Resource, { kind: "quota" }>,
  depth: number,
): string {
  const body = serializeAttributes(resource, depth + 1, [
    "kind",
    "name",
    "outcome",
    "cells",
  ]);
  const outcome =
    resource.outcome === undefined
      ? ""
      : `${indent(depth + 1)}outcome = ${resource.outcome}`;
  const cellBlocks = resource.cells.map((cell) =>
    serializeBlock("cell", cell.name, cell, depth + 1, ["name"]),
  );
  return serializeBlockParts("quota", resource.name, depth, [
    [body, outcome].filter(Boolean).join("\n"),
    ...cellBlocks,
  ]);
}

function serializeNestedBody(
  resource: Extract<Resource, { kind: "page" | "group" | "forEach" }>,
  depth: number,
): string {
  const body = serializeAttributes(resource, depth + 1, [
    "kind",
    "name",
    "body",
  ]);
  const children = resource.body.map((child) =>
    serializeResource(child, depth + 1),
  );
  return serializeBlockParts(resource.kind, resource.name, depth, [
    body,
    ...children,
  ]);
}

function serializeBlock(
  kind: string,
  label: string | undefined,
  value: Record<string, unknown>,
  depth: number,
  omit: ReadonlyArray<string>,
): string {
  return serializeBlockParts(kind, label, depth, [
    serializeAttributes(value, depth + 1, omit, kind),
  ]);
}

function serializeBlockParts(
  kind: string,
  label: string | undefined,
  depth: number,
  parts: ReadonlyArray<string>,
): string {
  const pad = indent(depth);
  const header =
    label === undefined ? `${kind} {` : `${kind} ${quoteLiteral(label)} {`;
  const body = parts.filter((part) => part.trim().length > 0).join("\n\n");
  return body.length > 0
    ? `${pad}${header}\n${body}\n${pad}}`
    : `${pad}${header}\n${pad}}`;
}

function serializeAttributes(
  value: Record<string, unknown>,
  depth: number,
  omit: ReadonlyArray<string> = [],
  parentKey?: string,
): string {
  const omitted = new Set(omit);
  return Object.entries(value)
    .filter(([, attr]) => attr !== undefined)
    .filter(([key]) => !omitted.has(key))
    .map(([key, attr]) =>
      typeof value.kind === "string"
        ? serializeResourceAttribute(value.kind, key, attr, depth, parentKey)
        : serializeAttribute(key, attr, depth, parentKey),
    )
    .join("\n");
}

function serializeResourceAttribute(
  kind: string,
  key: string,
  value: unknown,
  depth: number,
  parentKey?: string,
): string {
  if (key === "annotations")
    return `${indent(depth)}annotations = ${serializeOpaque(value, depth)}`;
  if (kind === "mark" && key === "outcome")
    return `${indent(depth)}outcome = ${value}`;
  // A file is named through the `file("…")` call; the IR keeps the bare name.
  if (typeof value === "string" && kind === "table" && key === "from")
    return `${indent(depth)}${key} = ${fileCallSource(value)}`;
  if (kind === "metadata" && key === "defaultOutcomes" && isRecord(value))
    return `${indent(depth)}${key} = ${serializeDefaultOutcomes(value, depth)}`;
  const spec = getResourceKind(kind);
  const site =
    spec &&
    dynamicFieldInventory(
      spec.schema,
      new Set(RESOURCE_KINDS.map((spec) => spec.schema)),
    ).find((site) => site.path === key);
  if (site?.contract.kind === "expression" && typeof value === "string")
    return `${indent(depth)}${formatKey(key)} = ${hclExpressionSource(value)}`;
  // Plain text and a pattern are literal: a template sequence in them is
  // written escaped.
  if (
    typeof value === "string" &&
    (site?.contract.kind === "text" ||
      (kind === "outcome" && key === "label") ||
      key === "pattern")
  )
    return `${indent(depth)}${formatKey(key)} = ${quoteOpaque(value)}`;
  return serializeAttribute(key, value, depth, parentKey);
}

/**
 * `metadata.defaultOutcomes`: in each entry `label` is plain text, written
 * escaped like `outcome.label`, and `message` is content.
 */
function serializeDefaultOutcomes(
  value: Record<string, unknown>,
  depth: number,
): string {
  const entries = Object.entries(value).filter(
    ([, entry]) => entry !== undefined,
  );
  if (entries.length === 0) return "{}";
  const lines = entries.map(([name, entry]) => {
    if (!isRecord(entry))
      return `${indent(depth + 1)}${formatKey(name)} = ${serializeValue(entry, depth + 1)}`;
    const fields = Object.entries(entry)
      .filter(([, field]) => field !== undefined)
      .map(
        ([field, text]) =>
          `${indent(depth + 2)}${formatKey(field)} = ${
            field === "label" && typeof text === "string"
              ? quoteOpaque(text)
              : serializeValue(text, depth + 2)
          }`,
      );
    return fields.length === 0
      ? `${indent(depth + 1)}${formatKey(name)} = {}`
      : `${indent(depth + 1)}${formatKey(name)} = {\n${fields.join("\n")}\n${indent(depth + 1)}}`;
  });
  return `{\n${lines.join("\n")}\n${indent(depth)}}`;
}

function serializeAttribute(
  key: string,
  value: unknown,
  depth: number,
  parentKey?: string,
): string {
  return `${indent(depth)}${formatKey(key)} = ${serializeValue(
    value,
    depth,
    expressionKey(key, parentKey),
  )}`;
}

function serializeValue(value: unknown, depth: number, key?: string): string {
  if (typeof value === "string") {
    return key && EXPRESSION_KEYS.has(key)
      ? hclExpressionSource(value)
      : quote(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value === null) return "null";
  if (Array.isArray(value)) return serializeArray(value, depth, key);
  if (isRecord(value)) return serializeObject(value, depth, key);
  return quote(String(value));
}

function serializeArray(
  values: ReadonlyArray<unknown>,
  depth: number,
  key?: string,
): string {
  if (values.length === 0) return "[]";
  const lines = values.map(
    (item) => `${indent(depth + 1)}${serializeValue(item, depth + 1, key)},`,
  );
  return `[\n${lines.join("\n")}\n${indent(depth)}]`;
}

function serializeObject(
  value: Record<string, unknown>,
  depth: number,
  parentKey?: string,
): string {
  const entries = Object.entries(value).filter(
    ([, attr]) => attr !== undefined,
  );
  if (entries.length === 0) return "{}";
  const lines = entries.map(([key, attr]) => {
    // A choice's inline terminate with neither field is written `true`.
    if (key === "terminate" && isRecord(attr) && Object.keys(attr).length === 0)
      return `${indent(depth + 1)}terminate = true`;
    const childKey =
      parentKey === "autoSet" && (key === "when" || key === "value")
        ? "expression"
        : parentKey === "bindings"
          ? "expression"
          : parentKey === "terminate" && key === "outcome"
            ? "expression"
            : expressionKey(key, parentKey);
    return `${indent(depth + 1)}${formatKey(key)} = ${serializeValue(
      attr,
      depth + 1,
      childKey,
    )}`;
  });
  return `{\n${lines.join("\n")}\n${indent(depth)}}`;
}

/**
 * Opaque annotation data: every string is a literal, whatever its key is
 * called, so HCL template sequences are escaped and no key is treated as an
 * expression. Keys are always quoted.
 */
function serializeOpaque(value: unknown, depth: number): string {
  if (typeof value === "string") return quoteOpaque(value);
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return `[\n${value
      .map((item) => `${indent(depth + 1)}${serializeOpaque(item, depth + 1)},`)
      .join("\n")}\n${indent(depth)}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, item]) => item !== undefined,
  );
  if (entries.length === 0) return "{}";
  return `{\n${entries
    .map(
      ([key, item]) =>
        `${indent(depth + 1)}${quoteOpaque(key)} = ${serializeOpaque(item, depth + 1)}`,
    )
    .join("\n")}\n${indent(depth)}}`;
}

/** A quoted literal: HCL template sequences in the text are escaped. */
function quoteOpaque(value: string): string {
  let out = '"';
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i]!;
    const code = char.charCodeAt(0);
    if ((char === "$" || char === "%") && value[i + 1] === "{")
      out += char + char;
    else if (char === '"' || char === "\\") out += `\\${char}`;
    else if (char === "\n") out += "\\n";
    else if (char === "\r") out += "\\r";
    else if (char === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x2028 || code === 0x2029)
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += char;
  }
  return `${out}"`;
}

function expressionKey(key: string, parentKey?: string): string {
  if (EXPRESSION_KEYS.has(key)) return "expression";
  if (parentKey === "set") return "expression";
  if (parentKey === "local" && key === "value") return "expression";
  if (parentKey === "call" && key === "args") return "expression";
  if (parentKey === "answer" && key === "target") return "expression";
  // A custom element's props are expressions, whatever they are called.
  if (parentKey === "props") return "expression";
  return key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function quote(value: string): string {
  return `"${serializeQuotedTemplate(value)}"`;
}

function quoteLiteral(value: string): string {
  return JSON.stringify(value);
}

/**
 * A template's text between quotes. Slots, directives and the escapes `$${`
 * and `%%{`, which write a literal `${` and `%{`, are written as they are. A
 * directive is what a conditional slot compiles to: `${c ? a : ""}` is held
 * as `%{if c}${a}%{endif}`, and a literal `%{` is held as its escape.
 */
function serializeQuotedTemplate(value: string): string {
  let out = "";
  let text = "";

  for (let i = 0; i < value.length; i += 1) {
    const escape = templateEscapeLength(value, i);
    if (escape > 0) {
      out += escapeQuotedTemplateText(text) + value.slice(i, i + escape);
      text = "";
      i += escape - 1;
      continue;
    }
    if ((value[i] !== "$" && value[i] !== "%") || value[i + 1] !== "{") {
      text += value[i];
      continue;
    }

    const slotEnd = findTemplateSlotEnd(value, i);
    out += escapeQuotedTemplateText(text);
    text = "";

    if (slotEnd === undefined) {
      out += value[i] === "$" ? "$${" : "%%{";
      i += 1;
      continue;
    }

    out += value.slice(i, slotEnd + 1);
    i = slotEnd;
  }
  out += escapeQuotedTemplateText(text);

  return out;
}

function findTemplateSlotEnd(
  value: string,
  slotStart: number,
): number | undefined {
  let depth = 1;
  let quoteChar: '"' | "'" | undefined;

  for (let i = slotStart + 2; i < value.length; i += 1) {
    const char = value[i];
    if (quoteChar) {
      if (char === "\\") {
        i += 1;
      } else if (char === quoteChar) {
        quoteChar = undefined;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quoteChar = char;
      continue;
    }

    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }

  return undefined;
}

function escapeQuotedTemplateText(value: string): string {
  return JSON.stringify(value).slice(1, -1).replace(/%\{/g, "%%{");
}

function formatKey(key: string): string {
  return IDENTIFIER_KEY_RE.test(key) ? key : quoteLiteral(key);
}

function indent(depth: number): string {
  return "  ".repeat(depth);
}

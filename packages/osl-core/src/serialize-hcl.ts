import { resourceReferenceSource } from "./shared/resource-reference.ts";
import { dynamicFieldInventory } from "./shared/dynamic-fields.ts";
import { fileCallSource } from "./shared/file-name.ts";
import { RESOURCE_KINDS, getResourceKind } from "./resources/index.ts";
import type { Program, Resource } from "./types.ts";
import type { FunctionBodyItem } from "./resources/function-statements.ts";
import type { FunctionValueType } from "./shared/function-value-type.ts";

const EXPRESSION_KEYS = new Set([
  "default",
  "expression",
  "filter",
  "orderFrom",
  "over",
  "profiles",
  "showIf",
  "when",
  "return",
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
      expression: (name, source) => `${indent(depth + 1)}${name} = ${source}`,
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
    case "forEach":
      return serializeNestedBody(resource, depth);
    case "group":
      return serializeNestedBody(resource, depth);
    case "function":
      return serializeFunction(resource, depth);
    default:
      return serializeBlock(resource.kind, resource.name, resource, depth, [
        "kind",
        "name",
      ]);
  }
}

function serializeFunction(
  resource: Extract<Resource, { kind: "function" }>,
  depth: number,
): string {
  const params = resource.body.filter((item) => item.kind === "param");
  const rest = resource.body.filter((item) => item.kind !== "param");
  const parts = [
    ...(["annotations", "translations"] as const).flatMap((key) =>
      resource[key] !== undefined
        ? [
            serializeResourceAttribute(
              "function",
              key,
              resource[key],
              depth + 1,
            ),
          ]
        : [],
    ),
    ...params.map((item) => serializeFunctionBodyItem(item, depth + 1)),
    `${indent(depth + 1)}returns = ${serializeFunctionValueType(resource.returns, depth + 1)}`,
    ...rest.map((item) => serializeFunctionBodyItem(item, depth + 1)),
  ];
  return serializeBlockParts("function", resource.name, depth, parts);
}

function serializeFunctionValueType(
  type: FunctionValueType,
  depth: number,
): string {
  if (typeof type === "string") return quote(type);
  return serializeObject(
    { type: "array", items: type.items },
    depth,
    "functionValueType",
  );
}

function serializeFunctionBodyItem(
  item: FunctionBodyItem,
  depth: number,
): string {
  switch (item.kind) {
    case "param": {
      const body: Record<string, unknown> = { type: item.type };
      if (item.variadic) body.variadic = true;
      return serializeFunctionValueBlock("param", item.name, body, depth);
    }
    case "local": {
      const body: Record<string, unknown> = {};
      if (item.type !== undefined) body.type = item.type;
      if (item.value !== undefined) body.value = item.value;
      return serializeFunctionValueBlock("local", item.name, body, depth);
    }
    case "set": {
      const body: Record<string, unknown> = {};
      for (const a of item.assignments) body[a.name] = a.value;
      return serializeBlockParts("set", undefined, depth, [
        serializeAttributes(body, depth + 1, [], "set"),
      ]);
    }
    case "return":
      if (item.value === undefined) {
        return `${indent(depth)}return = null`;
      }
      return `${indent(depth)}return = ${serializeValue(item.value, depth, "return")}`;
    case "break":
      return serializeBlockParts("break", undefined, depth, []);
    case "continue":
      return serializeBlockParts("continue", undefined, depth, []);
    case "call": {
      const body: Record<string, unknown> = { args: item.args };
      return serializeBlockParts("call", item.name, depth, [
        serializeAttributes(body, depth + 1, [], "call"),
      ]);
    }
    case "if":
    case "elseif": {
      const whenLine = `${indent(depth + 1)}when = ${serializeValue(item.when, depth + 1, "when")}`;
      const nested = item.body.map((child) =>
        serializeFunctionBodyItem(child, depth + 1),
      );
      return serializeBlockParts(item.kind, undefined, depth, [
        whenLine,
        ...nested,
      ]);
    }
    case "else": {
      const nested = item.body.map((child) =>
        serializeFunctionBodyItem(child, depth + 1),
      );
      return serializeBlockParts("else", undefined, depth, nested);
    }
    case "for": {
      const header = [
        `${indent(depth + 1)}over = ${serializeValue(item.over, depth + 1, "over")}`,
        `${indent(depth + 1)}as   = ${quote(item.as)}`,
      ];
      if (item.index !== undefined) {
        header.push(`${indent(depth + 1)}index = ${quote(item.index)}`);
      }
      const nested = item.body.map((child) =>
        serializeFunctionBodyItem(child, depth + 1),
      );
      return serializeBlockParts("for", undefined, depth, [
        ...header,
        ...nested,
      ]);
    }
    case "while": {
      const whenLine = `${indent(depth + 1)}when = ${serializeValue(item.when, depth + 1, "when")}`;
      const nested = item.body.map((child) =>
        serializeFunctionBodyItem(child, depth + 1),
      );
      return serializeBlockParts("while", undefined, depth, [
        whenLine,
        ...nested,
      ]);
    }
    case "try": {
      const tryBody = item.body.map((child) =>
        serializeFunctionBodyItem(child, depth + 1),
      );
      const tryBlock = serializeBlockParts("try", undefined, depth, tryBody);
      const catchParts: string[] = [];
      if (item.catch.as !== undefined) {
        catchParts.push(`${indent(depth + 1)}as = ${quote(item.catch.as)}`);
      }
      catchParts.push(
        ...item.catch.body.map((child) =>
          serializeFunctionBodyItem(child, depth + 1),
        ),
      );
      const catchBlock = serializeBlockParts(
        "catch",
        undefined,
        depth,
        catchParts,
      );
      return `${tryBlock}\n${catchBlock}`;
    }
    case "raise": {
      return serializeBlockParts("raise", undefined, depth, [
        `${indent(depth + 1)}message = ${serializeValue(item.message, depth + 1, "return")}`,
      ]);
    }
    case "function": {
      const params = item.body.filter((s) => s.kind === "param");
      const rest = item.body.filter((s) => s.kind !== "param");
      const parts = [
        ...params.map((s) => serializeFunctionBodyItem(s, depth + 1)),
        `${indent(depth + 1)}returns = ${serializeFunctionValueType(item.returns, depth + 1)}`,
        ...rest.map((s) => serializeFunctionBodyItem(s, depth + 1)),
      ];
      return serializeBlockParts("function", item.name, depth, parts);
    }
    default: {
      const _e: never = item;
      return String(_e);
    }
  }
}

function serializeFunctionValueBlock(
  kind: string,
  label: string,
  body: Record<string, unknown>,
  depth: number,
): string {
  const lines: string[] = [];
  for (const [key, attr] of Object.entries(body)) {
    if (attr === undefined) continue;
    if (key === "type") {
      lines.push(
        `${indent(depth + 1)}type = ${serializeFunctionValueType(attr as FunctionValueType, depth + 1)}`,
      );
      continue;
    }
    lines.push(serializeAttribute(key, attr, depth + 1, kind));
  }
  return serializeBlockParts(kind, label, depth, lines);
}

function serializeQuota(
  resource: Extract<Resource, { kind: "quota" }>,
  depth: number,
): string {
  const body = serializeAttributes(resource, depth + 1, [
    "kind",
    "name",
    "buckets",
  ]);
  const bucketBlocks = resource.buckets.map((bucket) =>
    serializeBlock("bucket", bucket.name, bucket, depth + 1, ["name"]),
  );
  return serializeBlockParts("quota", resource.name, depth, [
    body,
    ...bucketBlocks,
  ]);
}

function serializeNestedBody(
  resource: Extract<Resource, { kind: "forEach" | "group" }>,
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
  if (key === "translations")
    return `${indent(depth)}translations = ${serializeTranslations(value, depth)}`;
  // A file is named through the `file("…")` call; the IR keeps the bare name.
  if (
    typeof value === "string" &&
    ((kind === "table" && key === "from") ||
      (kind === "cross" && key === "designFile"))
  )
    return `${indent(depth)}${key} = ${fileCallSource(value)}`;
  const spec = getResourceKind(kind);
  const site =
    spec &&
    dynamicFieldInventory(
      spec.schema,
      new Set(RESOURCE_KINDS.map((spec) => spec.schema)),
    ).find((site) => site.path === key);
  if (site?.contract.kind === "expression" && typeof value === "string")
    return `${indent(depth)}${formatKey(key)} = ${value}`;
  if (site?.contract.kind === "reference") {
    const ref = site.schema.parse(value) as { name: string };
    return `${indent(depth)}${formatKey(key)} = ${resourceReferenceSource(ref.name)}`;
  }
  return serializeAttribute(key, value, depth, parentKey);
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
    return key && EXPRESSION_KEYS.has(key) ? value : quote(value);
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
  const itemKey = key === "balanceOn" ? "expression" : undefined;
  const lines = values.map(
    (item) =>
      `${indent(depth + 1)}${serializeValue(item, depth + 1, itemKey ?? key)},`,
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
    const childKey =
      parentKey === "autoSet" && (key === "when" || key === "value")
        ? "expression"
        : parentKey === "validation" && key === "value"
          ? "expression"
          : parentKey === "bindings"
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

/** Locale → field key → templated text. Keys are quoted; text is content. */
function serializeTranslations(value: unknown, depth: number): string {
  const locales = Object.entries(
    value as Record<string, Record<string, string>>,
  );
  if (locales.length === 0) return "{}";
  return `{\n${locales
    .map(([locale, fields]) => {
      const entries = Object.entries(fields);
      const body = entries.length
        ? `{\n${entries
            .map(
              ([field, text]) =>
                `${indent(depth + 2)}${quoteLiteral(field)} = ${quote(text)}`,
            )
            .join("\n")}\n${indent(depth + 1)}}`
        : "{}";
      return `${indent(depth + 1)}${quoteLiteral(locale)} = ${body}`;
    })
    .join("\n")}\n${indent(depth)}}`;
}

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
  if (parentKey === "maxdiffPick" && key === "items") return "expression";
  if (parentKey === "answer" && key === "target") return "expression";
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

function serializeQuotedTemplate(value: string): string {
  let out = "";
  let cursor = 0;

  while (cursor < value.length) {
    const slotStart = value.indexOf("${", cursor);
    if (slotStart === -1) {
      out += escapeQuotedTemplateText(value.slice(cursor));
      break;
    }

    const slotEnd = findTemplateSlotEnd(value, slotStart);
    out += escapeQuotedTemplateText(value.slice(cursor, slotStart));

    if (slotEnd === undefined) {
      out += "$${";
      cursor = slotStart + 2;
      continue;
    }

    out += value.slice(slotStart, slotEnd + 1);
    cursor = slotEnd + 1;
  }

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

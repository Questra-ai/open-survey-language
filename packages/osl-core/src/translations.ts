/**
 * Translations: which fields are human-readable, how inline translations and
 * translation files combine, and what is missing or orphaned per locale.
 *
 * Pure and portable: no file access and no expression evaluation. A host
 * resolves text at render time with `createTranslationIndex(...).resolve(...)`
 * or `localizeProgram(...)`.
 */
import { z } from "zod";
import { parseExpression } from "./expressions/parse.ts";
import { serialize } from "./expressions/serialize.ts";
import {
  RESOURCE_KINDS,
  type Finding,
  type Program,
  type Resource,
} from "./resources/index.ts";
import { extractContentTemplateSlots } from "./shared/content.ts";
import { FILE_FUNCTION } from "./shared/file-name.ts";
import { visitDynamicFields } from "./shared/dynamic-fields.ts";
import {
  LocaleTagSchema,
  flattenTranslationEntries,
  type Translations,
} from "./shared/translations.ts";

/** Element key of the anonymous `metadata` block in translation files. */
export const METADATA_ELEMENT = "@metadata";
/**
 * Major version of the translation file format. The format tag carries the major
 * version only: there is no minor version, and a reader accepts every file of a
 * major version it supports, ignoring members it does not recognise.
 */
export const TRANSLATION_FILE_MAJOR = 0;
/** Required `format` value of a translation file: the tag and the major version. */
export const TRANSLATION_FILE_FORMAT = `osl-translations/${TRANSLATION_FILE_MAJOR}`;
const TRANSLATION_FILE_FORMAT_PATTERN = /^osl-translations\/(0|[1-9][0-9]*)$/;
/** Required file name suffix of a translation file. */
export const TRANSLATION_FILE_EXTENSION = ".translations.json";

/** One human-readable field of one element, in source-locale text. */
export type TranslatableField = {
  /** Resource name, or `@metadata` for the anonymous metadata block. */
  element: string;
  kind: Resource["kind"];
  /** Field key, for example `prompt` or `choices.weekly.label`. */
  field: string;
  /** Source-locale text as authored. */
  text: string;
  /** True for content with `${...}` piping; false for plain display text. */
  templated: boolean;
  /** Program path of the owning resource, for example `program[2].body[0]`. */
  resourcePath: string;
  /** Program path of the field, for example `program[2].prompt`. */
  path: string;
};

/** A parsed translation file: one target locale, keyed by element and field. */
export type TranslationFile = {
  /** Display name used in diagnostics, typically the file name. */
  name?: string;
  locale: string;
  /** Source locale the text was translated from, when the file states it. */
  source?: string;
  /** Element key → field key → translated text. */
  translations: Record<string, Record<string, string>>;
};

/** @public */
export const TranslationFileSchema = z
  .object({
    format: z.literal(TRANSLATION_FILE_FORMAT),
    locale: LocaleTagSchema,
    source: z.string().min(1).optional(),
    translations: z.record(z.string().min(1), z.unknown()),
  })
  // Members this version of the tooling does not recognise are ignored.
  .loose();

/** Parse and normalize a translation file from JSON text or a parsed value. */
export function parseTranslationFile(
  input: string | unknown,
  name?: string,
): { file?: TranslationFile; errors: string[] } {
  const label = name ? `${name}: ` : "";
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch (e) {
      return {
        errors: [
          `${label}translation file is not valid JSON: ${e instanceof Error ? e.message : String(e)}`,
        ],
      };
    }
  }
  // A well-formed tag of another major version is unsupported, not malformed.
  const format = isRecord(raw) ? raw.format : undefined;
  const major =
    typeof format === "string"
      ? TRANSLATION_FILE_FORMAT_PATTERN.exec(format)?.[1]
      : undefined;
  if (major !== undefined && major !== String(TRANSLATION_FILE_MAJOR))
    return {
      errors: [
        `${label}format: unsupported translation file version ${major}; this tool reads "${TRANSLATION_FILE_FORMAT}"`,
      ],
    };
  const parsed = TranslationFileSchema.safeParse(raw);
  if (!parsed.success)
    return {
      errors: parsed.error.issues.map(
        (issue) =>
          `${label}${issue.path.length ? `${issue.path.join(".")}: ` : ""}${issue.message}`,
      ),
    };
  const errors: string[] = [];
  const translations: TranslationFile["translations"] = {};
  for (const element of Object.keys(parsed.data.translations).sort()) {
    try {
      translations[element] = flattenTranslationEntries(
        parsed.data.translations[element],
        `translations.${element}`,
        (value, where) => {
          if (typeof value !== "string")
            throw new Error(`${where} must be a string`);
          return value;
        },
      );
    } catch (e) {
      errors.push(`${label}${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (errors.length) return { errors };
  return {
    file: {
      ...(name !== undefined ? { name } : {}),
      locale: parsed.data.locale,
      ...(parsed.data.source !== undefined
        ? { source: parsed.data.source }
        : {}),
      translations,
    },
    errors,
  };
}

/** Serialize a translation file in its canonical JSON form. */
export function serializeTranslationFile(file: TranslationFile): string {
  const sorted = (record: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  return `${JSON.stringify(
    {
      format: TRANSLATION_FILE_FORMAT,
      locale: file.locale,
      ...(file.source !== undefined ? { source: file.source } : {}),
      translations: Object.fromEntries(
        Object.keys(file.translations)
          .sort()
          .map((element) => [element, sorted(file.translations[element]!)]),
      ),
    },
    null,
    2,
  )}\n`;
}

const BOUNDARIES = new Set(RESOURCE_KINDS.map((kind) => kind.schema));

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const SEGMENT = /([A-Za-z_][A-Za-z0-9_]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/g;

/**
 * Field key for a normalized field path. List items are addressed by identity
 * rather than position: a choice by its `value`, a named item by its `name`.
 * The `choices` wrapper of a literal choice source is not part of the key, so
 * the key matches what the author wrote (`choices.weekly.label`).
 */
function fieldKey(resource: Resource, sitePath: string): string {
  const key: string[] = [];
  let current: unknown = resource;
  for (const match of sitePath.matchAll(SEGMENT)) {
    if (match[1] !== undefined) {
      const wrapper =
        match[1] === "choices" &&
        current !== resource &&
        isRecord(current) &&
        current.kind === "static";
      if (!wrapper) key.push(match[1]);
      current = isRecord(current) ? current[match[1]] : undefined;
    } else if (match[2] !== undefined) {
      const item = Array.isArray(current)
        ? current[Number(match[2])]
        : undefined;
      if (
        isRecord(item) &&
        ["string", "number", "boolean"].includes(typeof item.value)
      )
        key.push(String(item.value));
      else if (isRecord(item) && typeof item.name === "string")
        key.push(item.name);
      else key.push(match[2]);
      current = item;
    } else {
      const name = JSON.parse(match[3]!) as string;
      key.push(name);
      current = isRecord(current) ? current[name] : undefined;
    }
  }
  return key.join(".");
}

function elementKey(resource: Resource): string {
  return resource.kind === "metadata" ? METADATA_ELEMENT : resource.name;
}

type Visit = (resource: Resource, resourcePath: string) => void;
function visitResources(program: Program, visit: Visit, base = "program") {
  program.forEach((resource, i) => {
    const path = `${base}[${i}]`;
    visit(resource, path);
    if (resource.kind === "forEach" || resource.kind === "group")
      visitResources(resource.body, visit, `${path}.body`);
  });
}

/**
 * Every human-readable field of the program, derived from the schemas: each
 * non-empty content field (templated text) and plain display-text field.
 */
export function translatableFields(program: Program): TranslatableField[] {
  const fields: TranslatableField[] = [];
  visitResources(program, (resource, resourcePath) => {
    const spec = RESOURCE_KINDS.find((kind) => kind.kind === resource.kind);
    if (!spec) return;
    visitDynamicFields(
      spec.schema,
      resource,
      (site, value) => {
        const kind = site.contract.kind;
        if (kind !== "content" && kind !== "text") return;
        if (typeof value !== "string" || value.length === 0) return;
        if (/^translations\b/.test(site.path)) return;
        fields.push({
          element: elementKey(resource),
          kind: resource.kind,
          field: fieldKey(resource, site.path),
          text: value,
          templated: kind === "content",
          resourcePath,
          path: `${resourcePath}.${site.path}`,
        });
      },
      BOUNDARIES,
    );
  });
  return fields;
}

/** Where a resolved string came from. */
export type TranslationOrigin = "inline" | "file" | "source";

export type LocalizedText = {
  /** The text to show. */
  text: string;
  /** The locale requested. */
  requested: string;
  /** The locale the text is actually in. */
  locale: string;
  origin: TranslationOrigin;
  /** Translation file name when `origin` is `file` and the file had a name. */
  file?: string;
  /** True when `locale` differs from `requested`: a parent locale or source. */
  fallback: boolean;
};

export type TranslationIssueOrigin = {
  origin: "inline" | "file";
  file?: string;
};

export type MissingTranslation = {
  element: string;
  kind: Resource["kind"];
  field: string;
  /** Source text awaiting translation. */
  text: string;
  path: string;
};

export type OrphanedTranslation = TranslationIssueOrigin & {
  element: string;
  field: string;
  /** No such element, or the element has no such human-readable field. */
  reason: "unknownElement" | "unknownField";
};

export type MismatchedTranslation = TranslationIssueOrigin & {
  element: string;
  field: string;
  /** Canonical `${...}` references of the source text. */
  expected: string[];
  /** Canonical `${...}` references of the translated text. */
  actual: string[];
};

export type LocaleTranslationReport = {
  locale: string;
  /** Listed in `metadata.locales`. */
  declared: boolean;
  /** Human-readable fields in the program. */
  total: number;
  /** Fields with a translation in this locale or one of its parents. */
  translated: number;
  /** Of `translated`, fields served by a parent locale (`fr` for `fr-CA`). */
  inherited: number;
  missing: MissingTranslation[];
  orphaned: OrphanedTranslation[];
  mismatched: MismatchedTranslation[];
  /** Nothing missing and nothing mismatched. Orphans do not block this. */
  complete: boolean;
};

export type TranslationReport = {
  sourceLocale: string;
  targetLocales: string[];
  /** Number of human-readable fields in the program. */
  fields: number;
  /** One entry per declared target locale and per locale with entries. */
  locales: Record<string, LocaleTranslationReport>;
  /** Locales with translations that `metadata.locales` does not account for. */
  undeclaredLocales: string[];
  /** Every declared target locale is complete. */
  complete: boolean;
};

type Entry = { text: string } & TranslationIssueOrigin;

export type TranslationIndex = {
  sourceLocale: string;
  targetLocales: string[];
  fields: TranslatableField[];
  /** Localized text of one field, or undefined when no such field exists. */
  resolve(
    element: string,
    field: string,
    locale: string,
  ): LocalizedText | undefined;
  /** Missing, orphaned and mismatched translations, per locale. */
  report(): TranslationReport;
  /** A copy of the program with every field in `locale` (or its fallback). */
  localize(locale: string): Program;
  /** A copy of the program carrying all applicable translations inline. */
  merge(): Program;
  /** Verifier findings for the program and the given files. */
  findings(): Finding[];
};

/** `fr-CA` → [`fr-CA`, `fr`]: a locale followed by its parents. */
export function localeFallbackChain(locale: string): string[] {
  const parts = locale.split("-");
  return parts.map((_, i) => parts.slice(0, parts.length - i).join("-"));
}

/** Canonical `${...}` references of templated text, sorted and de-duplicated. */
export function templateReferences(
  text: string,
  include: (slot: string) => boolean = () => true,
): string[] {
  const references = extractContentTemplateSlots(text)
    .filter(include)
    .map((slot) => {
      const parsed = parseExpression(slot);
      return parsed.ok
        ? serialize(parsed.node)
        : slot.replace(/\s+/g, " ").trim();
    });
  return [...new Set(references)].sort();
}

/** A slot that is exactly a `file("…")` call: it names a file, not a value. */
function isFileSlot(slot: string): boolean {
  const parsed = parseExpression(slot);
  return (
    parsed.ok &&
    parsed.node.t === "call" &&
    parsed.node.callee.t === "ident" &&
    parsed.node.callee.name === FILE_FUNCTION
  );
}

/**
 * The references a translation must share with its source text: every
 * `${...}` slot except `file("…")` slots, so a locale can show its own file.
 */
function comparableReferences(text: string): string[] {
  return templateReferences(text, (slot) => !isFileSlot(slot));
}

function sourceReferences(field: TranslatableField): string[] {
  return field.templated ? comparableReferences(field.text) : [];
}

/** A translated text, inline or from a translation file. */
export type TranslatedText = TranslationIssueOrigin & {
  locale: string;
  element: string;
  field: string;
  text: string;
  /**
   * Where the text is: a program path for inline text, and
   * `translations["<locale>"]["<element>"]["<field>"]` for a file entry.
   */
  path: string;
  /** The field this text translates, when the entry addresses one. */
  translates?: TranslatableField;
};

/** Every translated text of the program and the given translation files. */
export function translatedTexts(
  program: Program,
  files: ReadonlyArray<TranslationFile> = [],
): TranslatedText[] {
  const known = new Map<string, TranslatableField>();
  for (const field of translatableFields(program)) {
    const key = `${field.element}\u0000${field.field}`;
    if (!known.has(key)) known.set(key, field);
  }
  const out: TranslatedText[] = [];
  const translates = (element: string, field: string) => {
    const found = known.get(`${element}\u0000${field}`);
    return found ? { translates: found } : {};
  };
  visitResources(program, (resource, path) => {
    const element = elementKey(resource);
    for (const [locale, translated] of Object.entries(
      (resource.translations ?? {}) as Translations,
    ))
      for (const [field, text] of Object.entries(translated))
        out.push({
          locale,
          element,
          field,
          text,
          origin: "inline",
          path: `${path}.translations[${JSON.stringify(locale)}][${JSON.stringify(field)}]`,
          ...translates(element, field),
        });
  });
  for (const file of files)
    for (const [element, translated] of Object.entries(file.translations))
      for (const [field, text] of Object.entries(translated))
        out.push({
          locale: file.locale,
          element,
          field,
          text,
          origin: "file",
          ...(file.name !== undefined ? { file: file.name } : {}),
          path: `translations[${JSON.stringify(file.locale)}][${JSON.stringify(element)}][${JSON.stringify(field)}]`,
          ...translates(element, field),
        });
  return out;
}

function setAtPath(root: unknown, path: string, value: string): void {
  const segments = [...path.matchAll(SEGMENT)].map((match) =>
    match[1] !== undefined
      ? match[1]
      : match[2] !== undefined
        ? Number(match[2])
        : (JSON.parse(match[3]!) as string),
  );
  let current = root as Record<string | number, unknown>;
  for (const segment of segments.slice(0, -1))
    current = current[segment] as Record<string | number, unknown>;
  current[segments.at(-1)!] = value;
}

/** Combine a program's inline translations with translation files. */
export function createTranslationIndex(
  program: Program,
  files: ReadonlyArray<TranslationFile> = [],
): TranslationIndex {
  const metadata = program.find((resource) => resource.kind === "metadata");
  const sourceLocale = metadata?.locale ?? "en-US";
  const targetLocales = [...(metadata?.locales ?? [])];
  const fields = translatableFields(program);

  const byElement = new Map<string, Map<string, TranslatableField>>();
  const ambiguous: TranslatableField[] = [];
  const resources = new Map<string, { resource: Resource; path: string }>();
  visitResources(program, (resource, path) => {
    const key = elementKey(resource);
    if (!resources.has(key)) resources.set(key, { resource, path });
    if (!byElement.has(key)) byElement.set(key, new Map());
  });
  for (const field of fields) {
    const known = byElement.get(field.element)!;
    if (known.has(field.field)) ambiguous.push(field);
    else known.set(field.field, field);
  }

  // locale → element → field → entry. Files are applied after inline entries
  // and in the order given, so a file overrides inline text and a later file
  // overrides an earlier one.
  const entries = new Map<string, Map<string, Map<string, Entry>>>();
  const put = (
    locale: string,
    element: string,
    field: string,
    entry: Entry,
  ) => {
    if (entry.text.length === 0) return;
    let elements = entries.get(locale);
    if (!elements) entries.set(locale, (elements = new Map()));
    let known = elements.get(element);
    if (!known) elements.set(element, (known = new Map()));
    known.set(field, entry);
  };
  visitResources(program, (resource) => {
    for (const [locale, translated] of Object.entries(
      (resource.translations ?? {}) as Translations,
    ))
      for (const [field, text] of Object.entries(translated))
        put(locale, elementKey(resource), field, { text, origin: "inline" });
  });
  for (const file of files)
    for (const [element, translated] of Object.entries(file.translations))
      for (const [field, text] of Object.entries(translated))
        put(file.locale, element, field, {
          text,
          origin: "file",
          ...(file.name !== undefined ? { file: file.name } : {}),
        });

  const lookup = (element: string, field: string, locale: string) => {
    for (const candidate of localeFallbackChain(locale)) {
      const entry = entries.get(candidate)?.get(element)?.get(field);
      if (entry) return { entry, locale: candidate };
    }
    return undefined;
  };

  const resolve: TranslationIndex["resolve"] = (element, key, locale) => {
    const field = byElement.get(element)?.get(key);
    if (!field) return undefined;
    const found =
      locale === sourceLocale ? undefined : lookup(element, key, locale);
    if (found)
      return {
        text: found.entry.text,
        requested: locale,
        locale: found.locale,
        origin: found.entry.origin,
        ...(found.entry.file !== undefined ? { file: found.entry.file } : {}),
        fallback: found.locale !== locale,
      };
    return {
      text: field.text,
      requested: locale,
      locale: sourceLocale,
      origin: "source",
      fallback: locale !== sourceLocale,
    };
  };

  const report: TranslationIndex["report"] = () => {
    const parents = new Set(
      targetLocales.flatMap((locale) => localeFallbackChain(locale).slice(1)),
    );
    const reported = [
      ...new Set([
        ...targetLocales,
        ...[...entries.keys()].filter((locale) => locale !== sourceLocale),
      ]),
    ];
    const locales: TranslationReport["locales"] = {};
    for (const locale of reported) {
      const declared = targetLocales.includes(locale);
      const missing: MissingTranslation[] = [];
      let translated = 0;
      let inherited = 0;
      for (const field of fields) {
        if (ambiguous.includes(field)) continue;
        const found = lookup(field.element, field.field, locale);
        if (found) {
          translated += 1;
          if (found.locale !== locale) inherited += 1;
        } else if (declared)
          missing.push({
            element: field.element,
            kind: field.kind,
            field: field.field,
            text: field.text,
            path: field.path,
          });
      }
      const orphaned: OrphanedTranslation[] = [];
      const mismatched: MismatchedTranslation[] = [];
      for (const [element, known] of entries.get(locale) ?? [])
        for (const [key, entry] of known) {
          const origin: TranslationIssueOrigin = {
            origin: entry.origin,
            ...(entry.file !== undefined ? { file: entry.file } : {}),
          };
          const field = byElement.get(element)?.get(key);
          if (!field) {
            orphaned.push({
              element,
              field: key,
              reason: byElement.has(element)
                ? "unknownField"
                : "unknownElement",
              ...origin,
            });
            continue;
          }
          const expected = sourceReferences(field);
          const actual = comparableReferences(entry.text);
          if (expected.join("\u0000") !== actual.join("\u0000"))
            mismatched.push({
              element,
              field: key,
              expected,
              actual,
              ...origin,
            });
        }
      locales[locale] = {
        locale,
        declared,
        total: fields.length,
        translated,
        inherited,
        missing,
        orphaned,
        mismatched,
        complete: missing.length === 0 && mismatched.length === 0,
      };
    }
    return {
      sourceLocale,
      targetLocales,
      fields: fields.length,
      locales,
      undeclaredLocales: reported.filter(
        (locale) => !targetLocales.includes(locale) && !parents.has(locale),
      ),
      complete: targetLocales.every((locale) => locales[locale]!.complete),
    };
  };

  const localize: TranslationIndex["localize"] = (locale) => {
    const copy = structuredClone(program);
    for (const field of fields) {
      if (ambiguous.includes(field)) continue;
      const resolved = resolve(field.element, field.field, locale);
      if (resolved && resolved.origin !== "source")
        setAtPath({ program: copy }, field.path, resolved.text);
    }
    return copy;
  };

  const merge: TranslationIndex["merge"] = () => {
    const copy = structuredClone(program);
    visitResources(copy, (resource) => {
      const element = elementKey(resource);
      const merged: Translations = {};
      for (const locale of [...entries.keys()].sort()) {
        const known = entries.get(locale)!.get(element);
        if (!known) continue;
        const kept = [...known]
          .filter(([key]) => byElement.get(element)?.has(key))
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        if (kept.length)
          merged[locale] = Object.fromEntries(
            kept.map(([key, entry]) => [key, entry.text]),
          );
      }
      if (Object.keys(merged).length) resource.translations = merged;
      else delete resource.translations;
    });
    return copy;
  };

  const findings: TranslationIndex["findings"] = () => {
    const out: Finding[] = [];
    const described = (element: string) => {
      const found = resources.get(element)?.resource;
      return !found
        ? `element "${element}"`
        : found.kind === "metadata"
          ? "metadata"
          : `${found.kind} "${found.name}"`;
    };
    // Inline entries are located in the definition; file entries are not part
    // of it, so they are reported against the translation file by name.
    const located = (
      issue: TranslationIssueOrigin,
      locale: string,
      element: string,
      field?: string,
    ) => {
      const resource = resources.get(element);
      if (issue.origin === "inline" && resource)
        return `${resource.path}.translations[${JSON.stringify(locale)}]${field === undefined ? "" : `[${JSON.stringify(field)}]`}`;
      return `translations[${JSON.stringify(locale)}][${JSON.stringify(element)}]${field === undefined ? "" : `[${JSON.stringify(field)}]`}`;
    };
    const from = (issue: TranslationIssueOrigin) =>
      issue.origin === "file"
        ? ` in translation file${issue.file ? ` ${issue.file}` : ""}`
        : "";

    const summary = report();
    const active =
      targetLocales.length > 0 || Object.keys(summary.locales).length > 0;
    for (const field of active ? ambiguous : [])
      out.push({
        path: field.resourcePath,
        level: "low",
        reason: `translation key "${field.field}" addresses more than one field of ${described(field.element)}; give the list items distinct values`,
      });

    for (const locale of Object.keys(summary.locales)) {
      const result = summary.locales[locale]!;
      const missingByElement = new Map<string, MissingTranslation[]>();
      for (const missing of result.missing) {
        const list = missingByElement.get(missing.element) ?? [];
        list.push(missing);
        missingByElement.set(missing.element, list);
      }
      for (const [element, missing] of missingByElement) {
        const resource = resources.get(element)!;
        const inline = (resource.resource.translations ?? {}) as Translations;
        const total = byElement.get(element)!.size;
        const names = missing.map((entry) => entry.field);
        out.push({
          path:
            inline[locale] !== undefined
              ? `${resource.path}.translations[${JSON.stringify(locale)}]`
              : resource.resource.translations !== undefined
                ? `${resource.path}.translations`
                : resource.path,
          level: "medium",
          reason: `missing ${locale} translation for ${names.length} of ${total} human-readable field${total === 1 ? "" : "s"} of ${described(element)}: ${names.slice(0, 6).join(", ")}${names.length > 6 ? ", …" : ""}`,
        });
      }
      for (const orphan of result.orphaned)
        out.push({
          path: located(orphan, locale, orphan.element, orphan.field),
          level: "medium",
          reason:
            orphan.reason === "unknownElement"
              ? `orphaned ${locale} translation${from(orphan)}: there is no element "${orphan.element}"`
              : `orphaned ${locale} translation${from(orphan)}: "${orphan.field}" is not a human-readable field of ${described(orphan.element)}. Translatable fields: ${[...byElement.get(orphan.element)!.keys()].join(", ") || "none"}`,
        });
      for (const mismatch of result.mismatched) {
        const list = (references: string[]) =>
          references.length
            ? references.map((reference) => `\${${reference}}`).join(", ")
            : "none";
        out.push({
          path: located(mismatch, locale, mismatch.element, mismatch.field),
          level: "low",
          reason: `${locale} translation of "${mismatch.field}"${from(mismatch)} must keep the same references as the source text of ${described(mismatch.element)}: expected ${list(mismatch.expected)}; found ${list(mismatch.actual)}`,
        });
      }
    }

    // Locale-level findings: one per resource (inline) or per file.
    const undeclared = new Set(summary.undeclaredLocales);
    visitResources(program, (resource, path) => {
      for (const locale of Object.keys(resource.translations ?? {})) {
        const at = `${path}.translations[${JSON.stringify(locale)}]`;
        if (locale === sourceLocale)
          out.push({
            path: at,
            level: "medium",
            reason: `"${locale}" is the source locale (metadata.locale); edit the field itself instead of translating it`,
          });
        else if (undeclared.has(locale))
          out.push({
            path: at,
            level: "medium",
            reason: `translations are given for locale "${locale}" but metadata.locales does not list it`,
          });
      }
    });
    files.forEach((file) => {
      const label = file.name ? ` ${file.name}` : "";
      const at = `translations[${JSON.stringify(file.locale)}]`;
      if (file.locale === sourceLocale)
        out.push({
          path: at,
          level: "medium",
          reason: `translation file${label} targets "${file.locale}", which is the source locale (metadata.locale)`,
        });
      else if (undeclared.has(file.locale))
        out.push({
          path: at,
          level: "medium",
          reason: `translation file${label} targets locale "${file.locale}" but metadata.locales does not list it`,
        });
      if (file.source !== undefined && file.source !== sourceLocale)
        out.push({
          path: at,
          level: "medium",
          reason: `translation file${label} was translated from "${file.source}" but the source locale (metadata.locale) is "${sourceLocale}"`,
        });
    });
    return out;
  };

  return {
    sourceLocale,
    targetLocales,
    fields,
    resolve,
    report,
    localize,
    merge,
    findings,
  };
}

/** Localized text of one element field, with fallback information. */
export function localizedText(
  program: Program,
  element: string,
  field: string,
  locale: string,
  files: ReadonlyArray<TranslationFile> = [],
): LocalizedText | undefined {
  return createTranslationIndex(program, files).resolve(element, field, locale);
}

/** Missing, orphaned and mismatched translations per locale. */
export function translationReport(
  program: Program,
  files: ReadonlyArray<TranslationFile> = [],
): TranslationReport {
  return createTranslationIndex(program, files).report();
}

/** A copy of the program with every human-readable field in `locale`. */
export function localizeProgram(
  program: Program,
  locale: string,
  files: ReadonlyArray<TranslationFile> = [],
): Program {
  return createTranslationIndex(program, files).localize(locale);
}

/** A copy of the program carrying the files' translations inline. */
export function mergeTranslations(
  program: Program,
  files: ReadonlyArray<TranslationFile>,
): Program {
  return createTranslationIndex(program, files).merge();
}

/** Build a translation file for one locale from the program's translations. */
export function extractTranslationFile(
  program: Program,
  locale: string,
  files: ReadonlyArray<TranslationFile> = [],
): TranslationFile {
  const index = createTranslationIndex(program, files);
  const translations: TranslationFile["translations"] = {};
  for (const field of index.fields) {
    const resolved = index.resolve(field.element, field.field, locale);
    if (!resolved || resolved.origin === "source" || resolved.fallback)
      continue;
    (translations[field.element] ??= {})[field.field] = resolved.text;
  }
  return { locale, source: index.sourceLocale, translations };
}

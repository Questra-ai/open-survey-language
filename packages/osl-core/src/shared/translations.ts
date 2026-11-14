import { z } from "zod";
import { ContentSchema } from "./content.ts";
import { dynamicField } from "./dynamic-fields.ts";

/**
 * A locale tag in BCP 47 shape (`en`, `fr-CA`, `zh-Hant-TW`). Tags are compared
 * exactly as written; OSL does not canonicalize case.
 * @public
 */
export const LocaleTagSchema = z
  .string()
  .regex(
    /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/,
    "locale must be a BCP 47 language tag such as en, fr-CA or zh-Hant",
  );
/** @public */
export type LocaleTag = z.infer<typeof LocaleTagSchema>;

/**
 * Plain human-readable text: shown to people and therefore translatable, but
 * without `${...}` piping. Content fields use `ContentSchema` instead.
 */
export const DisplayTextSchema = dynamicField(z.string(), { kind: "text" });

/**
 * Inline translations of one resource: target locale, then field key, then
 * translated text. A field key addresses one human-readable field of the
 * resource (`prompt`, `choices.weekly.label`); see `translatableFields`.
 * Translated text is content: it keeps the `${...}` references of its source.
 * @public
 */
export const TranslationsSchema = z.record(
  LocaleTagSchema,
  z.record(z.string().min(1), ContentSchema),
);
/** @public */
export type Translations = z.infer<typeof TranslationsSchema>;

/** Schema field shared by every resource kind. */
export const TRANSLATION_FIELDS = {
  translations: TranslationsSchema.optional(),
};

/**
 * Flatten authored translation entries to field keys. Nested objects join
 * their keys with `.`, so `choices = { weekly = { label = "…" } }` and
 * `"choices.weekly.label" = "…"` are the same entry.
 */
export function flattenTranslationEntries(
  raw: unknown,
  where: string,
  readText: (value: unknown, where: string) => string,
): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (value: unknown, prefix: string): void => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const entries = Object.entries(value as Record<string, unknown>);
      if (entries.length === 0 && prefix)
        throw new Error(`${where}: "${prefix}" has no translated text`);
      for (const [key, child] of entries) {
        if (key.length === 0)
          throw new Error(`${where}: field keys must not be empty`);
        visit(child, prefix ? `${prefix}.${key}` : key);
      }
      return;
    }
    if (!prefix)
      throw new Error(`${where} must be an object of field keys to text`);
    if (Object.hasOwn(out, prefix))
      throw new Error(`${where}: field key "${prefix}" is given twice`);
    out[prefix] = readText(value, `${where}: "${prefix}"`);
  };
  visit(raw, "");
  // Field keys are emitted in code-unit order so compiled output is stable.
  return Object.fromEntries(
    Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/** HCL → IR mapping for the `translations` attribute of any resource. */
export function readTranslations(
  raw: unknown,
  readContent: (value: unknown) => string | undefined,
): Translations {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    throw new Error(
      'translations must be an object of locales to translated fields, for example translations = { fr = { prompt = "Bonjour" } }',
    );
  const out: Translations = {};
  for (const locale of Object.keys(raw).sort()) {
    if (!LocaleTagSchema.safeParse(locale).success)
      throw new Error(
        `translations locale ${JSON.stringify(locale)} is not a locale tag such as fr or fr-CA`,
      );
    out[locale] = flattenTranslationEntries(
      (raw as Record<string, unknown>)[locale],
      `translations ${locale}`,
      (value, where) => {
        if (typeof value !== "string")
          throw new Error(`${where} must be a quoted string`);
        return readContent(value) ?? "";
      },
    );
  }
  return out;
}

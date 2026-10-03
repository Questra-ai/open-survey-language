/**
 * Survey identifiers are researcher-facing. Must be stable across edits.
 *
 * Rules: starts with a letter (any case), followed by any letters, digits,
 * or underscores. No hyphens, dots, or other separators — these break
 * JS-style expression parsing (`Q1.value`, `S2-r3` would lex as subtraction).
 *
 * Underscores ARE allowed because the source platforms researchers actually
 * use (Decipher, Forsta/Confirmit, Qualtrics, SPSS, Alchemer) all accept
 * them and it's idiomatic for survey naming (`Q1_NEW`, `D71NEW_RC`,
 * `Q92_ITEM_NUM`). Forcing camelCase canonicalization in the IR would
 * silently rename researcher-authored question codes — bad ergonomics, bad
 * roundtrips, bad diffs against shipped scripts. Keep the source name.
 *
 * Examples that PASS:  Q1, S2a, Q1_NEW, D71NEW_RC, ageRange, MainQuestionnaire
 * Examples that FAIL:  product-cell, _hidden, 1Q, Q.1
 */
import { z } from "zod";

export const IdentifierSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^[A-Za-z][A-Za-z0-9_]*$/,
    "must be a valid identifier (start with a letter; letters/digits/underscores after; no hyphens/dots/spaces)",
  );
export type Identifier = z.infer<typeof IdentifierSchema>;

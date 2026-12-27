/**
 * A highlight passage — the `text` of a `textHighlight`. It is content
 * (Markdown with `${…}` slots) in which every unit a respondent can mark is
 * written as a Markdown link whose target is `#key`:
 *
 *   "[Our new cleaner](#cleaner) removes [tough stains](#stains) in one wipe."
 *
 * Text outside a unit is shown but cannot be marked. A link to a page (a
 * target that is not `#…`) and an image are ordinary content. A unit may
 * hold an image: `[![Pack shot](${file("pack.png").url})](#pack)`. Square
 * brackets are only a link when a parenthesised target follows, so real
 * brackets need no escaping.
 *
 * The field is its own kind, not generic content: the same syntax is a
 * hyperlink in ordinary Markdown, so a consumer must read the units out
 * rather than pass the markup on.
 */
import { z } from "zod";
import { findContentTemplateSlotEnd, templateEscapeLength } from "./content.ts";
import { dynamicField } from "./dynamic-fields.ts";
import { IdentifierSchema } from "./identifier.ts";

export const HighlightTextSchema = dynamicField(z.string(), {
  kind: "highlight",
  scope: "resource",
});
export type HighlightText = z.infer<typeof HighlightTextSchema>;

/** One unit of a passage: its key, the text inside the brackets and where it is. */
export type HighlightUnit = {
  key: string;
  label: string;
  /** Offset of `[`. */
  start: number;
  /** Offset just past `)`. */
  end: number;
};

export type HighlightUnits = {
  units: HighlightUnit[];
  /** Units written wrongly: a key that is not an identifier, a unit inside another. */
  issues: string[];
};

const KEY = /^#([\s\S]*)$/;

/** The units of a passage, in written order, and what is wrong with how they are written. */
export function highlightUnits(text: string): HighlightUnits {
  const units: HighlightUnit[] = [];
  const issues: string[] = [];
  scan(text, 0, text.length, units, issues, false);
  return { units, issues };
}

/** Unit keys of a passage, sorted and de-duplicated. */
export function highlightUnitKeys(text: string): string[] {
  return [
    ...new Set(highlightUnits(text).units.map((unit) => unit.key)),
  ].sort();
}

function scan(
  text: string,
  from: number,
  to: number,
  units: HighlightUnit[],
  issues: string[],
  inUnit: boolean,
): void {
  let i = from;
  while (i < to) {
    const skipped = skip(text, i, to);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    if (text[i] !== "[") {
      i += 1;
      continue;
    }
    const close = matching(text, i, to, "[", "]");
    if (close === undefined || text[close + 1] !== "(") {
      i += 1;
      continue;
    }
    const end = matching(text, close + 1, to, "(", ")");
    if (end === undefined) {
      i += 1;
      continue;
    }
    const image = i > 0 && text[i - 1] === "!";
    const target = KEY.exec(text.slice(close + 2, end));
    if (image || !target) {
      // An image or an ordinary link: its brackets may still hold a unit.
      scan(text, i + 1, close, units, issues, inUnit);
      i = end + 1;
      continue;
    }
    const key = target[1]!;
    const label = text.slice(i + 1, close);
    if (!IdentifierSchema.safeParse(key).success)
      issues.push(
        `unit "${label}" has the target "#${key}"; a unit's key is a name of letters, digits and underscores that starts with a letter, such as [${label}](#unit1)`,
      );
    else if (inUnit)
      issues.push(
        `unit "${key}" is inside another unit; units cannot be nested`,
      );
    else units.push({ key, label, start: i, end: end + 1 });
    scan(text, i + 1, close, units, issues, true);
    i = end + 1;
  }
}

/** Past an escape, a `${…}` slot or a code span at `i`; `i` when there is none. */
function skip(text: string, i: number, to: number): number {
  const c = text[i];
  if (c === "\\") return Math.min(i + 2, to);
  const escape = templateEscapeLength(text, i);
  if (escape > 0) return Math.min(i + escape, to);
  if (c === "$" && text[i + 1] === "{") {
    const end = findContentTemplateSlotEnd(text, i);
    return end === undefined ? to : end + 1;
  }
  if (c === "`") {
    let run = 0;
    while (text[i + run] === "`") run += 1;
    const fence = "`".repeat(run);
    const end = text.indexOf(fence, i + run);
    return end === -1 || end >= to ? i + run : end + run;
  }
  return i;
}

/** Offset of the bracket that closes the one at `open`, or undefined. */
function matching(
  text: string,
  open: number,
  to: number,
  left: string,
  right: string,
): number | undefined {
  let depth = 0;
  let i = open;
  while (i < to) {
    const skipped = skip(text, i, to);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    const c = text[i];
    if (c === left) depth += 1;
    else if (c === right) {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return undefined;
}

import {
  arrayType,
  elementType,
  unionType,
  type ValueType,
} from "./value-types.ts";
/**
 * Expression function registry — answers "what helpers can I call inside
 * an expression?"
 *
 * One flat list. Numeric / collection helpers (`min`, `length`, …) sit
 * alongside collection-shape helpers (`shuffle`, `flatten`); both kinds
 * are first-class builtins for the verifier, and the language service.
 * (Cross-respondent balanced sampling is not a
 * function — it lives on the `sample` resource via
 * `strategy = { algorithm = "leastFill", ... }`.)
 *
 * Survey session context (`session.device_type`, `session.user_agent`, …) lives
 * on the `session` binding; see `./globals.ts`.
 *
 * To add a function: append a new entry. The verifier's builtin set is
 * built from this registry; nothing else is hardcoded.
 */

export type ExpressionFunctionSpec = {
  resultType?: ValueType | ((args: readonly ValueType[]) => ValueType);
  name: string;
  /** Calling shape, written informally — e.g. `min(...n) -> number`. */
  signature: string;
  description: string;
};

export const STANDARD_FUNCTIONS: ReadonlyArray<ExpressionFunctionSpec> = [
  {
    name: "min",
    resultType: "number",
    signature: "min(items: number[] | ...number) -> number",
    description:
      "Smallest of the supplied numbers (array or rest args). Use `min(q.entryTrace)` for the lowest length sample on an open-end entry trace.",
  },
  {
    name: "max",
    resultType: "number",
    signature: "max(items: number[] | ...number) -> number",
    description:
      "Largest of the supplied numbers (array or rest args). Use `max(q.entryTrace)` for the peak character length on an open-end entry trace.",
  },
  {
    name: "abs",
    resultType: "number",
    signature: "abs(n: number) -> number",
    description: "Absolute value.",
  },
  {
    name: "sum",
    resultType: "number",
    signature: "sum(items: number[] | ...number) -> number",
    description: "Sum of the supplied numbers (array or rest args).",
  },
  {
    name: "length",
    resultType: "number",
    signature: "length(items: any[]) -> number",
    description:
      "Number of items in an array. On a manyOf / orderOf binding `length(q)` is the count of selected choices.",
  },
  {
    name: "contains",
    resultType: "boolean",
    signature: "contains(items: T[], value: T) -> boolean",
    description:
      'Whether `items` contains `value`. On manyOf / orderOf bindings this is the canonical "did the respondent pick this choice" predicate; on oneOf the normalizer collapses it to `<binding> == <value>`. For multi-value membership write an OR chain (`contains(q, 1) || contains(q, 2) || …`) — there is no `anyContains` sugar.',
  },
  {
    name: "except",
    resultType: (args) => args[0] ?? "any",
    signature: "except(items: T[], exclude: T | T[]) -> T[]",
    description:
      'Set difference. Returns `items` with every value in `exclude` removed. `exclude` is either a single value or an array of values. Works on raw value arrays (`except(q1, [9, 10])`) and on Choice arrays (`except(q.selected, 8)` filters by `.value`). Use to strip sentinel codes before counting — e.g. `length(except(q1New, [9, 10]))` counts only the real selections, ignoring "Other" (9) and "None of these" (10).',
  },
  {
    name: "top",
    resultType: (args) => args[0] ?? "any",
    signature: "top(items: T[], n: number) -> T[]",
    description:
      "First `n` items of an already-ranked list (no re-sorting). On `orderOf` bindings, `top(q, n)` is the first `n` ranked selections. On any array, returns a slice of the first `n` elements.",
  },
  {
    name: "recode",
    resultType: arrayType("any"),
    signature: "recode(items: T[], mapping: { [from]: to }) -> T[]",
    description:
      'Map each item through a lookup table, returning a new array of the same length. `mapping` is an object literal whose keys are source values and values are the replacements (`recode(q1, { 7: 10, 8: 11 })`). Items not present in the mapping pass through unchanged. Use this for source-to-display value remapping in `orderFrom` / `expression` fields where the prose declares an explicit recode (e.g. "code 7 in q1New maps to choice 10 here, code 8 maps to 11"); replaces JS-arrow `.map(v => v == 7 ? 10 : v == 8 ? 11 : v)` chains.',
  },
  {
    name: "shuffle",
    resultType: (args) => args[0] ?? "any",
    signature: "shuffle(items: T[]) -> T[]",
    description: "Randomized permutation of `items` (per-respondent).",
  },
  {
    name: "flatten",
    resultType: (args) => elementType(args[0] ?? "any"),
    signature: "flatten(items: T[][]) -> T[]",
    description:
      'Collapse a length-N array of length-M arrays into a single length-(N*M) array, preserving order. Canonical use is to flatten a single-round `sample` / `cross` assignment (where `<name>.assigned` is `T[][]` of shape `[1][pickN]`) into a flat `T[]` for storage in a `compute` — e.g. `compute "q0A" { type = "array", expression = flatten(productCells.assigned) }`. For multi-round selections, prefer wrapping the per-screen ask in a `forEach` over `<name>.assigned` so the per-iteration `T[]` is the loop binding directly.',
  },
  {
    name: "concat",
    resultType: arrayType("any"),
    signature: "concat(a: T[], b: T[] | T) -> T[]",
    description:
      "Concatenate arrays (or append a single value). Prefer `append` / `extend` in `function` bodies for clearer intent.",
  },
  {
    name: "append",
    resultType: arrayType("any"),
    signature: "append(arr: T[], item: T) -> T[]",
    description:
      "Return a new array with `item` appended. Preferred accumulate form in `function` bodies: `set { codes = append(codes, x) }`.",
  },
  {
    name: "extend",
    resultType: arrayType("any"),
    signature: "extend(arr: T[], items: T[]) -> T[]",
    description:
      "Return a new array with all elements of `items` appended. Prefer over `concat` when both arguments are arrays.",
  },
  {
    name: "lower",
    resultType: "string",
    signature: "lower(s: string) -> string",
    description:
      'Lowercase a string. Use inside template substitutions when the prose explicitly asks for an "ALL LOWERCASE" pipe (e.g. `${lower(product.label)}`) so a Title-Case-stored label renders in the requested case without forking the source list. Pure display transform; does not mutate the underlying binding.',
  },
  {
    name: "upper",
    resultType: "string",
    signature: "upper(s: string) -> string",
    description:
      'Uppercase a string. Mirror of `lower` — apply when the prose specifies "ALL CAPS" / "ALL UPPERCASE" for a piped value.',
  },
  {
    name: "regex",
    resultType: unionType("string", "null"),
    signature: "regex(pattern: string, string: string) -> string | null",
    description:
      "First substring matched by `pattern` anywhere in `string`, or `null` if none. Host regex (JS `RegExp`); prefer over free `import re`. For a boolean test use `length(regexall(pattern, s)) > 0` or `regex(pattern, s) != null`. Start-anchored checks (Python `re.match`) put `^` in the pattern.",
  },
  {
    name: "regexall",
    resultType: arrayType("string"),
    signature: "regexall(pattern: string, string: string) -> string[]",
    description:
      "All non-overlapping full-match substrings of `pattern` in `string` (empty array if none). Canonical boolean match test: `length(regexall(pattern, s)) > 0`. Alternative to `import re` / `re.search` / `re.findall`.",
  },
  {
    name: "replace",
    resultType: "string",
    signature:
      "replace(string: string, pattern: string, replacement: string) -> string",
    description:
      "Replace all matches of regex `pattern` in `string` with `replacement` (JS `$1`-style group refs allowed). Host alternative to `re.sub`.",
  },
  {
    name: "now",
    resultType: "number",
    signature: "now() -> number",
    description:
      "Current Unix epoch seconds at expression evaluation time. Use with `session.survey_started_at` for elapsed-time checks, e.g. `now() - session.survey_started_at < 180`.",
  },
  {
    name: "year",
    resultType: "number",
    signature: "year(at?: number) -> number",
    description:
      "Calendar year (four digits). With no argument, the year at evaluation time. With an optional `at` Unix-epoch-seconds timestamp (from `now()`), the year of that instant — e.g. birth-year QC: `abs(year() - e11.value - s2a.value) > 1`.",
  },
  {
    name: "month",
    resultType: "number",
    signature: "month(at?: number) -> number",
    description:
      "Calendar month (1–12). With no argument, the month at evaluation time. With an optional `at` Unix-epoch-seconds timestamp (from `now()`), the month of that instant.",
  },
  {
    name: "day",
    resultType: "number",
    signature: "day(at?: number) -> number",
    description:
      "Day of month (1–31). With no argument, the day at evaluation time. With an optional `at` Unix-epoch-seconds timestamp (from `now()`), the day of that instant.",
  },
  {
    name: "file",
    resultType: "string",
    signature: "file(name: string) -> string",
    description:
      'A file the host stores for this survey, by name. In content it renders as a URL the host supplies — `![Logo](${file("logo.png")})` embeds the file at that place, whatever its type; on `table.from` and `cross.designFile` the host reads the file. The argument is a string literal, so every file name is known before the survey runs. It may hold `${…}` slots only for `<iterator>.value` / `<iterator>.label` of an enclosing `forEach` over a finite static list (`file("pack-${brand.value}.png")`). A name is 1 to 255 characters with no `\\` or control character; it may be a path of `/`-separated segments (`file("images/logo.png")`), none of them empty, `.` or `..`.',
  },
  {
    name: "lookup",
    signature:
      "lookup(table, matchColumn: string, matchValue: any, returnColumn: string) -> scalar | null",
    description:
      'First matching cell on a `table` resource. Finds the first row where `matchColumn == matchValue` and returns `returnColumn`. Use for Excel-style punches: `lookup(brandSegments, "BrandCode", qp3.value, "Luxury")`.',
  },
  {
    name: "lookupRow",
    signature:
      "lookupRow(table, matchColumn: string, matchValue: any) -> object | null",
    description:
      'First matching row on a `table` as `{ column: value, … }`. Member access works: `lookupRow(brandSegments, "BrandCode", qp3.value).Luxury`.',
  },
  {
    name: "lookupRows",
    resultType: arrayType("any"),
    signature:
      "lookupRows(table, matchColumn: string, matchValue: any) -> object[]",
    description:
      "All matching rows on a `table` (sheet order). Prefer over `lookup` / `lookupRow` when keys may collide or the ask is multi-select.",
  },
  {
    name: "column",
    resultType: arrayType("any"),
    signature: "column(table, columnName: string) -> any[]",
    description:
      "Entire column of a `table` as an array (sheet order). Useful for membership checks and choice-list feeds.",
  },
  {
    name: "rows",
    resultType: arrayType("any"),
    signature: "rows(table) -> object[]",
    description:
      "Entire `table` as an array of row objects `{ column: value, … }` in sheet order.",
  },
];

/**
 * Combined view consumed by the verifier's identifier scope check. The
 * verifier treats every name here as in-scope and skips the
 * undeclared-identifier finding.
 *
 * Held as an alias of `STANDARD_FUNCTIONS` so existing call sites that
 * iterate "all expression functions" keep working without touching every
 * import. New code should prefer `STANDARD_FUNCTIONS` directly.
 */
export const ALL_EXPRESSION_FUNCTIONS: ReadonlyArray<ExpressionFunctionSpec> =
  STANDARD_FUNCTIONS;

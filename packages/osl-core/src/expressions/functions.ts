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
 * One flat list. Each entry states its calling shape, its result type, how
 * many arguments it takes and which arguments must be literal keywords or
 * patterns; the verifier, the type checker, the language service and the
 * generated expression reference all read it.
 *
 * The values a survey reads about the respondent's session
 * (`session.device.type`, `session.locale`, …) live on the `session`
 * binding; see `./globals.ts`.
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
  /** Fewest and most arguments a call takes; no `max` means any number. */
  arity: { min: number; max?: number };
  /**
   * Arguments that must be one of a few literal keywords, by position:
   * `formatList(items, "and")`. A keyword is part of the language, not
   * wording, so it is never translated.
   */
  keywords?: Readonly<Record<number, readonly string[]>>;
  /**
   * Arguments that are regular expressions, by position. A literal pattern
   * must stay inside the portable subset that `pattern` fields use.
   */
  patterns?: readonly number[];
  /**
   * Argument types the verifier checks, by position (see `ArgumentType`).
   * A position named neither here nor by `otherArguments` is not checked.
   */
  arguments?: Readonly<Record<number, ArgumentType>>;
  /** The type of every argument `arguments` does not name. */
  otherArguments?: ArgumentType;
};

/**
 * The type of one argument of a function, as the verifier checks it: `"list"`
 * is a list; `"list or number"` is a list or one number; `{ itemOf: n }` is
 * one item of the list at position `n`.
 */
export type ArgumentType = "list" | "list or number" | { itemOf: number };

/** The value `file("name")` produces: read through one of its members. */
export const FILE_VALUE_TYPE: ValueType = {
  type: "object",
  fields: { url: "string", text: "string", json: "any" },
};

/** The members a file value is read through, with what each gives. */
export const FILE_MEMBERS: Readonly<Record<string, string>> = {
  url: "A URL the host supplies for the file, possibly signed. For images, video, audio and links in content, and for passing a file to a component.",
  text: "The file's contents as text, for piping a passage kept in a file.",
  json: "The file's contents parsed into values: lists, records, text, numbers, booleans and null.",
};

/** Whether a value is a list (an unanswered list may also be null). */
function isListType(type: ValueType): boolean {
  if (typeof type !== "object") return false;
  if (type.type === "array") return true;
  if (type.type === "union") {
    const options = type.options.filter((option) => option !== "null");
    return options.length > 0 && options.every(isListType);
  }
  return false;
}

const DATE_UNITS = ["years", "months", "days"] as const;
const CONJUNCTIONS = ["and", "or"] as const;

const DATE_TEXT =
  "A date is ISO 8601 text, the form a `date` answer and `today()` hold (`2024-05-31`); a part finer than a day is ignored, and a missing month or day counts as the first.";

/** The type of a list taken from `items`: `items` when it is a list. */
const listFrom = (items: ValueType | undefined): ValueType =>
  items !== undefined && isListType(items)
    ? items
    : arrayType(elementType(items ?? "any"));

/** The type of one row of a table read whole whose columns are declared; unknown otherwise. */
const tableRow = (table: ValueType | undefined): ValueType =>
  typeof table === "object" &&
  table.type === "object" &&
  table.element === "table" &&
  table.row !== undefined
    ? table.row
    : "any";

export const STANDARD_FUNCTIONS: ReadonlyArray<ExpressionFunctionSpec> = [
  {
    name: "min",
    resultType: "number",
    signature: "min(items: number[] | ...number) -> number",
    description:
      "The smallest of the numbers given, as one list or as separate arguments: `min([4, 2, 9])` and `min(4, 2, 9)` are 2. Each argument is a list or a number: text, true or false, a choice or another value of a known type that is neither is an error.",
    arity: { min: 1 },
    otherArguments: "list or number",
  },
  {
    name: "max",
    resultType: "number",
    signature: "max(items: number[] | ...number) -> number",
    description:
      "The largest of the numbers given, as one list or as separate arguments: `max([4, 2, 9])` and `max(4, 2, 9)` are 9. Each argument is a list or a number: text, true or false, a choice or another value of a known type that is neither is an error.",
    arity: { min: 1 },
    otherArguments: "list or number",
  },
  {
    name: "abs",
    resultType: "number",
    signature: "abs(n: number) -> number",
    description: "Absolute value.",
    arity: { min: 1, max: 1 },
  },
  {
    name: "sum",
    resultType: "number",
    signature: "sum(items: number[] | ...number) -> number",
    description:
      "The sum of the numbers given, as one list or as separate arguments: `sum([4, 2, 9])` and `sum(4, 2, 9)` are 15. Each argument is a list or a number: text, true or false, a choice or another value of a known type that is neither is an error.",
    arity: { min: 1 },
    otherArguments: "list or number",
  },
  {
    name: "round",
    resultType: "number",
    signature: "round(n: number, places?: number) -> number",
    description:
      "`n` rounded to `places` decimal places, or to a whole number when `places` is left out. A half rounds away from zero: `round(2.5)` is 3, `round(-2.5)` is -3 and `round(3.14159, 2)` is 3.14. `places` is a whole number, 0 or more. For a calculated number piped into text: `${round(share.value * 100)}%`.",
    arity: { min: 1, max: 2 },
  },
  {
    name: "length",
    resultType: "number",
    signature: "length(items: any[]) -> number",
    description:
      "Number of items in the list `items`: `length([4, 7, 9])` is 3, and `length(Q1.value)` is the number of items in the list `Q1.value`. An element is never an argument: its answer is `Q1.value`. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error. The matches of a pattern in text are counted with `length(regexall(pattern, text))`.",
    arity: { min: 1, max: 1 },
    arguments: { 0: "list" },
  },
  {
    name: "contains",
    resultType: "boolean",
    signature: "contains(items: T[], value: T) -> boolean",
    description:
      'Whether the list `items` holds `value`, one item: `contains([6, 98], Q1.value)` is true when `Q1.value` is 6 or 98, and `contains(Q2.value, 3)` is true when the list `Q2.value` holds 3. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error. `value` is one item: a list there is an error, unless `items` is a list of lists. An element is never an argument: its answer is `Q2.value`. To test several values at once, use `containsAny` or `containsAll`. Whether text holds a piece of text is `regex("@", email.value) != null`.',
    arity: { min: 2, max: 2 },
    arguments: { 0: "list", 1: { itemOf: 0 } },
  },
  {
    name: "containsAny",
    resultType: "boolean",
    signature: "containsAny(list: T[], values: T[]) -> boolean",
    description:
      "Whether the list `list` holds at least one item of the list `values`: `containsAny([1, 4], [1, 2, 3])` is true. False when `values` is empty. Both arguments are lists: a number, text, true or false, a choice or another value of a known type that is not a list is an error; whether one value is in a list is `contains(values, value)`. Whether text holds a piece of text is tested with `regex`.",
    arity: { min: 2, max: 2 },
    arguments: { 0: "list", 1: "list" },
  },
  {
    name: "containsAll",
    resultType: "boolean",
    signature: "containsAll(list: T[], values: T[]) -> boolean",
    description:
      "Whether the list `list` holds every item of the list `values`: `containsAll([1, 2, 5], [1, 2])` is true. True when `values` is empty. Both arguments are lists: a number, text, true or false, a choice or another value of a known type that is not a list is an error. Whether text holds a piece of text is tested with `regex`.",
    arity: { min: 2, max: 2 },
    arguments: { 0: "list", 1: "list" },
  },
  {
    name: "except",
    resultType: (args) => listFrom(args[0]),
    signature: "except(items: T[], exclude: T | T[]) -> T[]",
    description:
      "The list `items` without every item equal to `exclude`, which is one value or a list of values: `except([1, 9, 10], [9, 10])` is `[1]` and `except([1, 9], 9)` is `[1]`. On a list of choices, each choice's `value` is compared: `except(Q1.selected, 8)`. `length(except(Q1.value, [9, 10]))` counts the items other than 9 and 10. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.",
    arity: { min: 2, max: 2 },
    arguments: { 0: "list" },
  },
  {
    name: "top",
    resultType: (args) => listFrom(args[0]),
    signature: "top(items: T[], n: number) -> T[]",
    description:
      "The first `n` items of the list `items`, in the order the list holds them (no sorting): `top([5, 2, 8], 2)` is `[5, 2]`. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.",
    arity: { min: 2, max: 2 },
    arguments: { 0: "list" },
  },
  {
    name: "recode",
    resultType: arrayType("any"),
    signature: "recode(items: T[], mapping: { [from]: to }) -> T[]",
    description:
      "Each item of the list `items` mapped through a table of replacements, returning a list of the same length. `mapping` is an object whose keys are the values to replace and whose values are their replacements: `recode([7, 8, 9], { 7: 10, 8: 11 })` is `[10, 11, 9]`. Items not in the mapping pass through unchanged. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.",
    arity: { min: 2, max: 2 },
    arguments: { 0: "list" },
  },
  {
    name: "shuffle",
    resultType: (args) => listFrom(args[0]),
    signature: "shuffle(items: T[]) -> T[]",
    description:
      'The items of the list `items` in a random order that is stable per respondent: a given `shuffle` gives the same respondent the same order for the whole of their session, so going back a page does not reshuffle, and the order recorded is the order shown. `order = "shuffle"` on a question follows the same rule. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.',
    arity: { min: 1, max: 1 },
    arguments: { 0: "list" },
  },

  {
    name: "concat",
    resultType: (args) =>
      arrayType(
        unionType(
          ...args.map((arg) => (isListType(arg) ? elementType(arg) : arg)),
        ),
      ),
    signature: "concat(a: T[] | T, b: T[] | T, ...more: T[] | T) -> T[]",
    description:
      'One list made of the arguments, in order. Each argument is a list, whose items are added, or one item, which is added as it is: `concat([1, 2], 3, [4])` is `[1, 2, 3, 4]`. The result keeps the type of its items, so `concat(brands.choices, [{ value = 99, label = "None of these" }])` is still a list of choices and can be a question\'s `choices`. `concat` is the only function that joins lists.',
    arity: { min: 2 },
  },
  {
    name: "formatList",
    resultType: "string",
    signature: 'formatList(items: any[], conjunction: "and" | "or") -> string',
    description:
      'The items of the list `items` as text a respondent reads, joined by the standard rules of the language the respondent is taking the survey in (`session.locale`): `formatList(["Acme", "Bolt", "Cask"], "and")` reads "Acme, Bolt and Cask" in English and "Acme, Bolt et Cask" in French. The second argument is the keyword `"and"` or `"or"`, not wording: the host writes the conjunction in the respondent\'s language, so a `${…}` slot that uses `formatList` holds no translatable text and stays the same in every translation. For choices, list their labels: `formatList([for c in Q1.selected : c.label], "and")`. An empty list gives empty text; one item gives that item. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.',
    arity: { min: 2, max: 2 },
    arguments: { 0: "list" },
    keywords: { 1: CONJUNCTIONS },
  },
  {
    name: "join",
    resultType: "string",
    signature: "join(items: any[], separator: string) -> string",
    description:
      'The items of the list `items` written as text and joined with `separator`, mechanically: `join([1, 3, 7], "|")` gives `1|3|7`, a code to pass elsewhere. For a list a respondent reads, use `formatList`, which writes it in the respondent\'s language. `items` is a list: a number, text, true or false, a choice or another value of a known type that is not a list is an error.',
    arity: { min: 2, max: 2 },
    arguments: { 0: "list" },
  },
  {
    name: "lower",
    resultType: "string",
    signature: "lower(s: string) -> string",
    description:
      "`s` in lowercase, for showing a stored label in lowercase where a question asks for it (`${lower(product.label)}`). It changes only what is shown, not the value it reads.",
    arity: { min: 1, max: 1 },
  },
  {
    name: "upper",
    resultType: "string",
    signature: "upper(s: string) -> string",
    description:
      "`s` in uppercase, for showing a stored label in capitals (`${upper(product.label)}`). It changes only what is shown, not the value it reads.",
    arity: { min: 1, max: 1 },
  },
  {
    name: "trim",
    resultType: "string",
    signature: "trim(text: string) -> string",
    description:
      '`text` without the white space (spaces, tabs and line breaks) at either end: `trim(city.value) == ""` is true for an answer of only spaces.',
    arity: { min: 1, max: 1 },
  },
  {
    name: "regex",
    resultType: unionType("string", "null"),
    signature: "regex(pattern: string, string: string) -> string | null",
    description:
      'The first part of `string` that `pattern` matches, searching from the start, or `null` when nothing matches. `pattern` is written in the portable pattern subset that a `pattern` field uses; a literal pattern outside it is a `low` finding. Unlike a `pattern` field, it may match anywhere in `string`: put `^` and `$` in the pattern to match the whole of it. `regex("[0-9]{5}", address.value) != null` tests for five digits in a row, and `regex("@", email.value) != null` tests whether text holds a piece of text, which `contains` does not: it takes a list. It returns one match, never a list: to count matches, such as the words of an answer, write `length(regexall("[^ \\t\\n\\r]+", story.value))`, where `\\t`, `\\n` and `\\r` are the HCL escapes for a tab, a line break and a carriage return, so a word ends at any of them as well as at a space; `length(regex(…))` is an error. Its result is text or null, not true or false: as a condition, compare it with `null`, as above; `!regex(…)`, or `regex(…)` as an operand of `&&` or `||`, the test of a conditional or a `when`, is an error, since `!`, `&&`, `||` and every condition take only true or false.',
    arity: { min: 2, max: 2 },
    patterns: [0],
  },
  {
    name: "regexall",
    resultType: arrayType("string"),
    signature: "regexall(pattern: string, string: string) -> string[]",
    description:
      'Every part of `string` that `pattern` matches, in order and without overlapping, or an empty list. `pattern` is written in the portable pattern subset of a `pattern` field; a literal pattern outside it is a `low` finding. `length(regexall("[0-9]", code.value))` counts the digits.',
    arity: { min: 2, max: 2 },
    patterns: [0],
  },
  {
    name: "replace",
    resultType: "string",
    signature:
      "replace(string: string, pattern: string, replacement: string) -> string",
    description:
      '`string` with every part that `pattern` matches, in order and without overlapping, replaced by `replacement`, which is inserted exactly as written. `pattern` is written in the portable pattern subset of a `pattern` field; a literal pattern outside it is a `low` finding. `replace(phone.value, "[^0-9]", "")` keeps only the digits.',
    arity: { min: 3, max: 3 },
    patterns: [1],
  },

  {
    name: "today",
    resultType: "string",
    signature: "today() -> string",
    description:
      "The current date, as ISO 8601 text at day precision (`2024-05-31`), the form a `date` answer at day precision holds. The host decides the time zone. Dates compare directly (`visited.value <= today()`), and `max = today()` on a `date` rules out the future.",
    arity: { min: 0, max: 0 },
  },
  {
    name: "dateDiff",
    resultType: "integer",
    signature:
      'dateDiff(a: string, b: string, unit: "years" | "months" | "days") -> integer',
    description: `The number of whole \`unit\`s from date \`a\` to date \`b\`, negative when \`b\` is earlier: \`dateDiff(born.value, today(), "years")\` is an age, and \`dateDiff(lastVisit.value, today(), "months") < 6\` means within the last six months. \`unit\` is the keyword \`"years"\`, \`"months"\` or \`"days"\`. ${DATE_TEXT}`,
    arity: { min: 3, max: 3 },
    keywords: { 2: DATE_UNITS },
  },
  {
    name: "year",
    resultType: "integer",
    signature: "year(date?: string) -> integer",
    description: `The year of \`date\` (four digits), or of \`today()\` when \`date\` is left out: \`year(born.value)\`. ${DATE_TEXT}`,
    arity: { min: 0, max: 1 },
  },
  {
    name: "month",
    resultType: "integer",
    signature: "month(date?: string) -> integer",
    description: `The month of \`date\` (1 to 12), or of \`today()\` when \`date\` is left out. ${DATE_TEXT}`,
    arity: { min: 0, max: 1 },
  },
  {
    name: "day",
    resultType: "integer",
    signature: "day(date?: string) -> integer",
    description: `The day of the month of \`date\` (1 to 31), or of \`today()\` when \`date\` is left out. ${DATE_TEXT}`,
    arity: { min: 0, max: 1 },
  },
  {
    name: "file",
    resultType: FILE_VALUE_TYPE,
    signature: "file(name: string) -> file",
    description:
      'A file the host stores for this survey, by name. The file is read through a member: `.url`, a URL the host supplies, possibly signed (`![Logo](${file("logo.png").url})` embeds the file at that place, whatever its type); `.text`, its contents as text; or `.json`, its contents parsed into values. A host sets a size limit for reading contents and may refuse a read. A bare `file("name")` is written only as the `from` of a `table`; anywhere else it is a `low` finding. The argument is a string literal, so every file name is known before the survey runs. It may hold `${…}` slots only for `<iterator>.value` / `<iterator>.label` of an enclosing `forEach` over a finite static list (`file("pack-${brand.value}.png").url`). A name is 1 to 255 characters with no `\\` or control character; it may be a path of `/`-separated segments (`file("images/logo.png")`), none of them empty, `.` or `..`.',
    arity: { min: 1, max: 1 },
  },
  {
    name: "lookup",
    signature:
      "lookup(table, matchColumn: string, matchValue: any, returnColumn: string) -> scalar | null",
    description:
      'One cell of a `table`: in the first row whose `matchColumn` equals `matchValue`, the value of `returnColumn`, or `null` when no row matches. `lookup(brandSegments, "code", brand.value, "segment")`. Column names are quoted text, checked against the table\'s `columns` when it declares them. This is how a large file, such as a file of respondents, is read: by key.',
    arity: { min: 4, max: 4 },
  },
  {
    name: "lookupRow",
    resultType: (args) => {
      const row = tableRow(args[0]);
      return row === "any" ? "any" : unionType(row, "null");
    },
    signature:
      "lookupRow(table, matchColumn: string, matchValue: any) -> object | null",
    description:
      'The first row of a `table` whose `matchColumn` equals `matchValue`, as `{ column: value, … }`, or `null`. Read a cell as a member: `lookupRow(customers, "id", customerId.value).segment`.',
    arity: { min: 3, max: 3 },
  },
  {
    name: "lookupRows",
    resultType: (args) => arrayType(tableRow(args[0])),
    signature:
      "lookupRows(table, matchColumn: string, matchValue: any) -> object[]",
    description:
      "Every row of a `table` whose `matchColumn` equals `matchValue`, in the table's order. Use it instead of `lookup` or `lookupRow` when more than one row may match.",
    arity: { min: 3, max: 3 },
  },
  {
    name: "column",
    resultType: arrayType("any"),
    signature: "column(table, columnName: string) -> any[]",
    description:
      "Every value of one column of a `table`, in the table's order. For small reference tables: a host may refuse it on a large file, which is read by key with `lookup`.",
    arity: { min: 2, max: 2 },
  },
  {
    name: "rows",
    resultType: (args) => arrayType(tableRow(args[0])),
    signature: "rows(table) -> object[]",
    description:
      "Every row of a `table` as `{ column: value, … }`, in the table's order. For small reference tables: a host may refuse it on a large file, which is read by key with `lookup`.",
    arity: { min: 1, max: 1 },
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

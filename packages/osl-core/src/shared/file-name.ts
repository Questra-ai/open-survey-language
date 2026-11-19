/**
 * File names — how a survey refers to a file the host stores for it.
 *
 * OSL never holds a file's bytes and says nothing about where they live. A
 * survey names a file with the global function `file("name")`; the host maps
 * the name to stored bytes. In content the call renders as a URL the host
 * supplies; on `table.from` and `cross.designFile` the host reads the bytes.
 *
 * A name is 1 to 255 characters and contains no `\` and no control
 * character. It may be a path: segments separated by `/`, each of them
 * non-empty and neither `.` nor `..`, so `images/logo.png` names the file
 * `logo.png` in the folder `images`. A name never starts or ends with `/`.
 */
import { z } from "zod";
import { parseExpression } from "../expressions/parse.ts";

/** Name of the global function that refers to a stored file. */
export const FILE_FUNCTION = "file";

export const FILE_NAME_MAX_LENGTH = 255;

const EMPTY = "a file name must not be empty";
const TOO_LONG = `a file name is at most ${FILE_NAME_MAX_LENGTH} characters`;
const FORBIDDEN = "a file name must not contain `\\` or a control character";
const BAD_SEGMENT =
  "a file name is segments separated by `/`: it must not start or end with `/`, and no segment may be empty, `.` or `..`";

/** The separator of a name's segments: `images/logo.png`. */
export const FILE_NAME_SEPARATOR = "/";

/** A whole name without `\` or a control character (U+0000–001F, U+007F–009F). */
const FILE_NAME_CHARACTERS = /^[^\\\u0000-\u001f\u007f-\u009f]*$/;

/** Whether every `/`-separated segment of `name` is non-empty and neither `.` nor `..`. */
function segmentsValid(name: string): boolean {
  return name
    .split(FILE_NAME_SEPARATOR)
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

/** The segments of a valid name: `["images", "logo.png"]` for `images/logo.png`. */
export function fileNameSegments(name: string): string[] {
  return name.split(FILE_NAME_SEPARATOR);
}

/** A valid file name, as written inside `file("…")`. */
export const FileNameSchema = z
  .string()
  .min(1, EMPTY)
  .max(FILE_NAME_MAX_LENGTH, TOO_LONG)
  .regex(FILE_NAME_CHARACTERS, FORBIDDEN)
  .refine(segmentsValid, BAD_SEGMENT);
export type FileName = z.infer<typeof FileNameSchema>;

/** Why `name` is not a valid file name, or `undefined` when it is valid. */
export function fileNameIssue(name: string): string | undefined {
  if (name.length === 0) return EMPTY;
  if (name.length > FILE_NAME_MAX_LENGTH)
    return `${TOO_LONG} (found ${name.length})`;
  if (!FILE_NAME_CHARACTERS.test(name)) return FORBIDDEN;
  if (!segmentsValid(name)) return BAD_SEGMENT;
  return undefined;
}

/** Expression source of the call that names `name`: `file("name")`. */
export function fileCallSource(name: string): string {
  return `${FILE_FUNCTION}(${JSON.stringify(name)})`;
}

/**
 * Read an attribute that must be exactly `file("name")` with a fixed name
 * (`table.from`, `cross.designFile`) and return the name. `source` is the
 * attribute's expression source. Throws a message that names `attribute`.
 */
export function readFileCall(source: unknown, attribute: string): string {
  const expected = `${attribute} must be a file reference such as \`${FILE_FUNCTION}("design.csv")\``;
  if (typeof source !== "string" || source.length === 0)
    throw new Error(expected);
  const parsed = parseExpression(source);
  if (
    !parsed.ok ||
    parsed.node.t !== "call" ||
    parsed.node.callee.t !== "ident" ||
    parsed.node.callee.name !== FILE_FUNCTION
  )
    throw new Error(`${expected}; found \`${source}\``);
  const [argument, ...rest] = parsed.node.args;
  if (
    argument === undefined ||
    rest.length > 0 ||
    argument.t !== "lit" ||
    typeof argument.v !== "string"
  )
    throw new Error(
      `${attribute}: ${FILE_FUNCTION}() takes exactly one string literal`,
    );
  if (argument.v.includes("${") || argument.v.includes("%{"))
    throw new Error(
      `${attribute}: the file name must be fixed; \`\${…}\` is not allowed here because the host reads this file when it prepares the survey`,
    );
  const issue = fileNameIssue(argument.v);
  if (issue) throw new Error(`${attribute}: ${issue}`);
  return argument.v;
}

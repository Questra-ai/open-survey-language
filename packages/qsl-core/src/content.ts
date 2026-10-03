import type { AnswerBinding } from "./authoring-types";
import type { Span } from "./source";

export type ContentPart =
  string | { name: string; member: "value" | "answered" | "selected.label" };
export function parseContent(text: string): ContentPart[] {
  if (text.length > 16384)
    throw new Error("Content must fit within 16384 characters.");
  if (/%\{|\$\$\{/.test(text))
    throw new Error(
      "Template directives and escaped interpolation markers are outside this profile.",
    );
  const parts: ContentPart[] = [];
  let cursor = 0;
  for (;;) {
    const start = text.indexOf("${", cursor);
    if (start < 0) {
      parts.push(text.slice(cursor));
      break;
    }
    parts.push(text.slice(cursor, start));
    const end = text.indexOf("}", start + 2);
    if (end < 0) throw new Error("Unclosed content reference.");
    const slot = text.slice(start + 2, end).trim();
    const match =
      /^([A-Za-z][A-Za-z0-9_]*)\.(value|answered|selected\.label)$/.exec(slot);
    if (!match)
      throw new Error(
        "Content slots support only earlier X.value, X.answered or oneOf X.selected.label.",
      );
    parts.push({
      name: match[1]!,
      member: match[2] as Exclude<ContentPart, string>["member"],
    });
    if (parts.length > 129)
      throw new Error("At most 64 content slots are supported.");
    cursor = end + 1;
  }
  return parts;
}
export function checkContent(
  text: string,
  span: Span,
  before: number,
  bindings: AnswerBinding[],
  declarations: Map<string, Span>,
  issue: (span: Span, code: string, message: string) => void,
) {
  let parts: ContentPart[];
  try {
    parts = parseContent(text);
  } catch (e) {
    issue(span, "content-expression", (e as Error).message);
    return;
  }
  for (const part of parts) {
    if (typeof part === "string") continue;
    const declaration = declarations.get(part.name),
      binding = bindings.find((b) => b.name === part.name);
    if (!declaration)
      issue(
        span,
        "unknown-reference",
        `Unknown content reference ${part.name}.`,
      );
    else if (declaration.start >= before)
      issue(
        span,
        "forward-reference",
        `${part.name} must precede this content; forward/self references are unsupported.`,
      );
    else if (!binding)
      issue(
        span,
        "reference-kind",
        "Content references require earlier oneOf or manyOf bindings.",
      );
    else if (part.member !== "answered" && binding.shape === "array")
      issue(
        span,
        "content-type",
        "An array is not text. This profile pipes scalar .value or oneOf .selected.label; array formatting is unsupported.",
      );
  }
}

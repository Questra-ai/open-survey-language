/**
 * Signs beside slots in template text.
 *
 * `$${` and `%%{` write a literal `${` and `%{`. A dollar sign directly
 * before a slot, or a per cent sign directly before a directive, would read
 * as one of those escapes and take the slot with it. It is written as a slot
 * of its own instead: `${"$"}${price.value}`, `5${"%"}%{endif}`. Whoever puts
 * pieces of a template together uses the functions here, so that a sign stays
 * a sign, a slot a slot and an escape literal text.
 */

/** Signs as a slot of their own. */
export function signSlot(signs: string): string {
  return `\${"${signs}"}`;
}

const SIGN_SLOT = /\$\{\s*"([$%]+)"\s*\}/y;

/** The signs in the slot at `at` and its length, when it holds only signs. */
export function signSlotAt(
  text: string,
  at: number,
): { signs: string; length: number } | undefined {
  SIGN_SLOT.lastIndex = at;
  const slot = SIGN_SLOT.exec(text);
  return slot ? { signs: slot[1]!, length: slot[0].length } : undefined;
}

/**
 * `text`, which comes directly before a `${` or a `%{`, as the text that can
 * stand there and the signs at its end that cannot. A dollar sign before
 * those signs goes with them, since it would run into their own slot.
 */
export function splitSigns(
  text: string,
  opener: "$" | "%",
): { text: string; signs: string } {
  // Read back from the end: a pattern would try every start in a long run.
  let start = text.length;
  while (text[start - 1] === opener) start -= 1;
  if (opener === "%" && start < text.length)
    for (let i = start - 1; text[i] === "$" || text[i] === "%"; i -= 1)
      if (text[i] === "$") start = i;
  return { text: text.slice(0, start), signs: text.slice(start) };
}

/** `text` as it is written directly before a `${` or a `%{`. */
function beforeOpener(text: string, opener: "$" | "%"): string {
  const split = splitSigns(text, opener);
  return split.signs ? split.text + signSlot(split.signs) : text;
}

/**
 * Pieces of template text, each complete in itself, as one template that
 * means what they mean side by side. Where two of them would make a sequence
 * neither holds, a sign before a slot or directive gets its own slot, and one
 * before a `{` is escaped.
 */
export function joinTemplate(pieces: readonly string[]): string {
  let out = "";
  for (const piece of pieces) {
    const opener = piece[0];
    if ((opener === "$" || opener === "%") && piece[1] === "{")
      out = beforeOpener(out, opener);
    else if (opener === "{" && (out.endsWith("$") || out.endsWith("%")))
      out += out.at(-1);
    out += piece;
  }
  return out;
}

/**
 * Text of an expression's template literal as template text: a `${` in it is
 * literal, and so is a `%{` that opens no directive.
 */
export function escapeTemplateText(text: string): string {
  return text.replace(/\$\{|%\{/g, (opener, at: number) =>
    opener === "%{" && directiveKeyword(text, at) ? opener : opener[0] + opener,
  );
}

const DIRECTIVE = /%\{~?\s*(if|else|endif|for|endfor)\b/y;

/**
 * The keyword of the directive (`%{if …}`, `%{else}`, `%{endif}`, `%{for …}`,
 * `%{endfor}`) that `text` has at `at`. A `%{` with any other word after it
 * is not HCL, so in an expression's template it can only be text.
 */
export function directiveKeyword(text: string, at: number): string | undefined {
  DIRECTIVE.lastIndex = at;
  return DIRECTIVE.exec(text)?.[1];
}

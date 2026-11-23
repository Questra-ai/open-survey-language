/**
 * Content markup — what a content field may hold besides text and slots.
 *
 * Content is CommonMark. Raw HTML is not part of it, with three exceptions
 * that Markdown cannot express:
 *
 *   - `<u>…</u>`                      underline
 *   - `<br>`                          line break
 *   - `<span style="…">…</span>`      where `style` holds only `color` and
 *                                     `background-color` declarations
 *
 * Any other tag, attribute or style property is an error, so content carries
 * meaning and discrete formatting but never layout or script. Producing HTML
 * from content is the host's job; this module only checks what was authored.
 *
 * `${…}` slots and `%{…}` directives are skipped, as is text inside fenced
 * code blocks and code spans. Indented code blocks are not recognized: a tag
 * in one is still reported.
 */
import { findContentTemplateSlotEnd, templateEscapeLength } from "./content.ts";

/** Stands in for a masked `${…}` slot or `%{…}` directive. */
const SLOT = "";
/** Stands in for masked code. */
const CODE = "";

const AUTOLINK =
  /^<(?:[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)>/;
const CLOSING_TAG = /^<\/([A-Za-z][A-Za-z0-9-]*)\s*>/;
const ATTRIBUTE = String.raw`\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:[^\s"'=<>\x60]+|'[^']*'|"[^"]*"))?`;
const OPEN_TAG = new RegExp(
  String.raw`^<([A-Za-z][A-Za-z0-9-]*)((?:${ATTRIBUTE})*)\s*(\/?)>`,
);
const ATTRIBUTE_PARTS =
  /\s+([A-Za-z_:][A-Za-z0-9_.:-]*)(?:\s*=\s*([^\s"'=<>`]+|'[^']*'|"[^"]*"))?/g;
const STYLE_PROPERTIES = new Set(["color", "background-color"]);
const STYLE_VALUE = /^[#A-Za-z0-9(),.%/\s-]+$/;

const ALLOWED =
  'the only HTML allowed in content is <u>…</u>, <br> and <span style="…"> with `color` and `background-color`';

const MARKDOWN_HINTS: Record<string, string> = {
  p: "separate paragraphs with a blank line",
  div: "separate paragraphs with a blank line",
  strong: "write **bold**",
  b: "write **bold**",
  em: "write *emphasis*",
  i: "write *emphasis*",
  a: "write [text](url)",
  img: 'write ![alternative text](${file("name").url})',
  video: 'embed the file with ![alternative text](${file("name").url})',
  audio: 'embed the file with ![alternative text](${file("name").url})',
  source: 'embed the file with ![alternative text](${file("name").url})',
  ul: "write a Markdown list (`- item`)",
  ol: "write a Markdown list (`1. item`)",
  li: "write a Markdown list (`- item`)",
  h1: "write a Markdown heading (`# Heading`)",
  h2: "write a Markdown heading (`## Heading`)",
  h3: "write a Markdown heading (`### Heading`)",
  h4: "write a Markdown heading (`#### Heading`)",
  h5: "write a Markdown heading (`##### Heading`)",
  h6: "write a Markdown heading (`###### Heading`)",
  code: "write a code span with backticks",
  pre: "write a fenced code block",
  blockquote: "start the lines with `>`",
  hr: "write `---` on its own line",
};

/** Index just past the `}` closing a `%{` directive at `start`, or undefined. */
function directiveEnd(src: string, start: number): number | undefined {
  // A directive nests braces and strings exactly as a `${` slot does.
  const end = findContentTemplateSlotEnd(`$${src.slice(start + 1)}`, 0);
  return end === undefined ? undefined : start + end;
}

/** Replace slots, directives and code with placeholders of the same length. */
function mask(src: string): string {
  const out = src.split("");
  const fill = (from: number, to: number, char: string) => {
    for (let i = from; i <= to && i < out.length; i += 1)
      if (out[i] !== "\n") out[i] = char;
  };
  for (let i = 0; i < src.length; i += 1) {
    // An escaped `$${` or `%%{` is literal text, checked as text.
    const escape = templateEscapeLength(src, i);
    if (escape > 0) {
      i += escape - 1;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two !== "${" && two !== "%{") continue;
    const end =
      two === "${" ? findContentTemplateSlotEnd(src, i) : directiveEnd(src, i);
    if (end === undefined) continue;
    fill(i, end, SLOT);
    i = end;
  }
  const masked = out.join("");

  // Fenced code blocks: an opening run of three or more backticks or tildes,
  // closed by a run of the same character at least as long.
  let offset = 0;
  let fence: { char: string; length: number } | undefined;
  for (const line of masked.split("\n")) {
    const run = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      fill(offset, offset + line.length - 1, CODE);
      if (
        run &&
        run[1]![0] === fence.char &&
        run[1]!.length >= fence.length &&
        line.slice(run[0].length).trim() === ""
      )
        fence = undefined;
    } else if (run) {
      fence = { char: run[1]![0]!, length: run[1]!.length };
      fill(offset, offset + line.length - 1, CODE);
    }
    offset += line.length + 1;
  }

  // Code spans: a backtick run closed by the next run of the same length.
  for (let i = 0; i < out.length; i += 1) {
    if (out[i] === "\\") {
      i += 1;
      continue;
    }
    if (out[i] !== "`") continue;
    let open = i;
    while (out[open] === "`") open += 1;
    const length = open - i;
    let close = open;
    let found = -1;
    while (close < out.length) {
      if (out[close] !== "`") {
        close += 1;
        continue;
      }
      let runEnd = close;
      while (out[runEnd] === "`") runEnd += 1;
      if (runEnd - close === length) {
        found = close;
        break;
      }
      close = runEnd;
    }
    if (found === -1) {
      i = open - 1;
      continue;
    }
    fill(open, found - 1, CODE);
    i = found + length - 1;
  }
  return out.join("");
}

function describeTag(name: string): string {
  const hint = MARKDOWN_HINTS[name];
  return `HTML tag <${name}> is not allowed in content${hint ? `; ${hint}` : ""}. Content is Markdown: ${ALLOWED}`;
}

function spanIssues(attributes: string): string[] {
  const found = [...attributes.matchAll(ATTRIBUTE_PARTS)];
  const issues: string[] = [];
  for (const [, name] of found)
    if (name!.toLowerCase() !== "style")
      issues.push(`attribute \`${name}\` is not allowed on <span>; ${ALLOWED}`);
  const styles = found.filter(([, name]) => name!.toLowerCase() === "style");
  if (styles.length !== 1) {
    if (issues.length === 0 || styles.length > 1)
      issues.push(
        `<span> must carry exactly one \`style\` attribute; ${ALLOWED}`,
      );
    return issues;
  }
  const raw = styles[0]![2];
  if (raw === undefined || !/^["']/.test(raw)) {
    issues.push('the `style` of a <span> must be a quoted value (style="…")');
    return issues;
  }
  const value = raw.slice(1, -1);
  if (value.includes(SLOT)) {
    issues.push(
      "the `style` of a <span> must be fixed text; `${…}` is not allowed inside a tag",
    );
    return issues;
  }
  const declarations = value
    .split(";")
    .map((declaration) => declaration.trim())
    .filter((declaration) => declaration.length > 0);
  if (declarations.length === 0)
    issues.push(
      "the `style` of a <span> must declare `color` or `background-color`",
    );
  for (const declaration of declarations) {
    const colon = declaration.indexOf(":");
    const property = (colon === -1 ? declaration : declaration.slice(0, colon))
      .trim()
      .toLowerCase();
    const propertyValue =
      colon === -1 ? "" : declaration.slice(colon + 1).trim();
    if (!STYLE_PROPERTIES.has(property))
      issues.push(
        `style property \`${property}\` is not allowed in content; a <span> style holds only \`color\` and \`background-color\``,
      );
    else if (!STYLE_VALUE.test(propertyValue))
      issues.push(
        `style \`${property}\` needs a plain colour value such as \`#c00\`, \`red\` or \`rgb(200, 0, 0)\`; found \`${propertyValue}\``,
      );
  }
  return issues;
}

/**
 * Problems with the markup of one content string, as messages. Empty when the
 * content is valid: Markdown plus `<u>`, `<br>` and the restricted `<span>`.
 */
export function contentMarkupIssues(content: string): string[] {
  if (typeof content !== "string" || !content.includes("<")) return [];
  const text = mask(content);
  const issues: string[] = [];
  const open: string[] = [];
  const report = (issue: string) => {
    if (!issues.includes(issue)) issues.push(issue);
  };
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\\") {
      i += 1;
      continue;
    }
    if (text[i] !== "<") continue;
    const rest = text.slice(i);
    const autolink = AUTOLINK.exec(rest);
    if (autolink) {
      i += autolink[0].length - 1;
      continue;
    }
    if (/^<(?:!--|\?|![A-Za-z]|!\[CDATA\[)/.test(rest)) {
      report(
        `HTML comments, declarations and processing instructions are not allowed in content. Content is Markdown: ${ALLOWED}`,
      );
      continue;
    }
    const closing = CLOSING_TAG.exec(rest);
    if (closing) {
      const name = closing[1]!.toLowerCase();
      if (name === "br") report("<br> has no closing tag; write <br>");
      else if (name !== "u" && name !== "span") report(describeTag(name));
      else if (open.at(-1) === name) open.pop();
      else if (open.includes(name)) {
        report(
          `</${name}> closes before <${open.at(-1)}> does; close tags in the reverse of the order they were opened`,
        );
        open.splice(open.lastIndexOf(name));
      } else report(`</${name}> has no matching <${name}>`);
      i += closing[0].length - 1;
      continue;
    }
    const tag = OPEN_TAG.exec(rest);
    if (!tag) continue; // Not a tag: Markdown renders the `<` as text.
    const name = tag[1]!.toLowerCase();
    const attributes = tag[2] ?? "";
    const selfClosing = tag[3] === "/";
    if (name === "br") {
      if (attributes.trim().length > 0)
        report(`<br> takes no attributes; ${ALLOWED}`);
    } else if (name === "u") {
      if (attributes.trim().length > 0)
        report(`<u> takes no attributes; ${ALLOWED}`);
      if (selfClosing) report("<u> must wrap text: <u>…</u>");
      else open.push(name);
    } else if (name === "span") {
      for (const issue of spanIssues(attributes)) report(issue);
      if (selfClosing)
        report('<span> must wrap text: <span style="…">…</span>');
      else open.push(name);
    } else report(describeTag(name));
    i += tag[0].length - 1;
  }
  for (const name of new Set(open)) report(`<${name}> is never closed`);
  return issues;
}

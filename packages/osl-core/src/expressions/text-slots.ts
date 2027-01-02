/**
 * The expressions written inside quoted text. The parser keeps the text of a
 * string within an expression as written, so `"Store ${s.city}"` in the body
 * of a `for` is one literal. A check that reads names must also read what the
 * text's slots and conditions read, in the scope the text is written in.
 */
import {
  findContentTemplateSlotEnd,
  templateEscapeLength,
} from "../shared/content.ts";
import { mapChildren, parseExpression, type Node } from "./parse.ts";

/**
 * `node` with each string that holds `${…}` or `%{if …}` as a template of the
 * expressions in it: a slot is its expression, and `%{if c}a%{else}b%{endif}`
 * the conditional it stands for, so a guard covers what its branch reads. Text
 * that cannot be read this way stays the literal it was.
 */
export function withTextSlots(node: Node): Node {
  if (node.t === "lit" && typeof node.v === "string" && /[$%]\{/.test(node.v))
    return textTemplate(node.v) ?? node;
  return mapChildren(node, withTextSlots);
}

/** Authored text as one template, or undefined where it cannot be read as one. */
export function readTextTemplate(text: string): Node | undefined {
  return textTemplate(text);
}

type Directive = { kind: "if"; test: Node } | { kind: "else" | "endif" };

/** The slot or directive body from `start` (`${` or `%{`), and where it ends. */
function bodyAt(
  text: string,
  start: number,
): { body: string; end: number } | undefined {
  const end = findContentTemplateSlotEnd("$" + text.slice(start + 1), 0);
  if (end === undefined) return undefined;
  const body = text.slice(start + 2, start + end);
  return {
    body: body.replace(/^~/, "").replace(/~$/, "").trim(),
    end: start + end + 1,
  };
}

function expression(source: string): Node | undefined {
  const parsed = parseExpression(source, { preserveComputedKeys: true });
  return parsed.ok ? withTextSlots(parsed.node) : undefined;
}

function directive(body: string): Directive | undefined {
  if (body === "else" || body === "endif") return { kind: body };
  const condition = /^if\s+([\s\S]+)$/.exec(body)?.[1];
  const test = condition === undefined ? undefined : expression(condition);
  return test && { kind: "if", test };
}

function textTemplate(text: string): Node | undefined {
  let at = 0;
  let readable = true;

  /** Text up to the directive that closes it, or to the end. */
  const read = (): { node: Node; closed?: "else" | "endif" } => {
    const quasis = [""];
    const exprs: Node[] = [];
    const add = (node: Node): void => {
      exprs.push(node);
      quasis.push("");
    };
    while (at < text.length && readable) {
      const escape = templateEscapeLength(text, at);
      const two = text.slice(at, at + 2);
      if (escape > 0 || (two !== "${" && two !== "%{")) {
        const length = escape || 1;
        quasis[quasis.length - 1] += text.slice(at, at + length);
        at += length;
        continue;
      }
      const found = bodyAt(text, at);
      const slot = found && two === "${" ? expression(found.body) : undefined;
      const mark = found && two === "%{" ? directive(found.body) : undefined;
      if (!found || (!slot && !mark)) {
        readable = false;
        break;
      }
      at = found.end;
      if (slot) add(slot);
      else if (mark?.kind === "if") {
        const yes = read();
        const no = yes.closed === "else" ? read() : undefined;
        if ((no ?? yes).closed !== "endif") readable = false;
        add({
          t: "cond",
          test: mark.test,
          cons: yes.node,
          alt: no?.node ?? { t: "lit", v: "" },
        });
      } else if (mark)
        return { node: { t: "tpl", quasis, exprs }, closed: mark.kind };
    }
    return { node: { t: "tpl", quasis, exprs } };
  };

  const { node, closed } = read();
  return readable && closed === undefined && at === text.length
    ? node
    : undefined;
}

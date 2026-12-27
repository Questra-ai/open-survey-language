import { hasNestedBody } from "./resources/nested-body.ts";
/**
 * File references — every file name a program refers to.
 *
 * A survey names a file with `file("name")`; the host stores the bytes. In
 * content and expressions the file is read through a member (`.url`, `.text`
 * or `.json`); a bare call is written only as `table.from`, and anywhere
 * else is a finding. So that a host can check, before the survey runs, that
 * every file exists, each name must be known statically. The argument of
 * `file()` is therefore a string literal. It may hold `${…}` slots, but only
 * ones the compiler can enumerate: `<loop>.item.value` or `<loop>.item.label`
 * of an enclosing `forEach` whose `over` expands to a finite static list (see `./loop-source-expansion.ts`). Anything else — an
 * answer, a received value, a computation — is an error.
 *
 * Pure and portable: no file access and no expression evaluation.
 */
import {
  expandLoopSource,
  type LoopExpansionRegistry,
  type LoopSlot,
} from "./loop-source-expansion.ts";
import { parseExpression, type Node } from "./expressions/parse.ts";
import {
  RESOURCE_KINDS,
  type Finding,
  type Program,
  type Resource,
} from "./resources/index.ts";
import {
  extractContentTemplateSlots,
  findContentTemplateSlotEnd,
  templateEscapeLength,
} from "./shared/content.ts";
import { visitDynamicFields } from "./shared/dynamic-fields.ts";
import {
  FILE_FUNCTION,
  fileCallSource,
  fileNameIssue,
} from "./shared/file-name.ts";
import { translatedTexts, type TranslationFile } from "./translations.ts";

/** One place where a program refers to a file by name. */
export type ReferencedFile = {
  /** The file name, as written (or enumerated) inside `file("…")`. */
  name: string;
  /**
   * Where the reference is. A program path such as `program[3].prompt` or
   * `program[5].from`; for a translation file entry,
   * `translations["<locale>"]["<element>"]["<field>"]`.
   */
  path: string;
  /** Name of the translation file the reference comes from, when it has one. */
  translationFile?: string;
};

export type ReferencedFiles = {
  /** Every (name, path) pair, in program order, without duplicates. */
  files: ReferencedFile[];
  /** `file()` calls whose argument is malformed or cannot be enumerated. */
  findings: Finding[];
};

function isFileCall(node: Extract<Node, { t: "call" }>): boolean {
  return node.callee.t === "ident" && node.callee.name === FILE_FUNCTION;
}

/** Why a `file(…)` call that is not read through a member is a finding. */
function bareFileReason(call: Extract<Node, { t: "call" }>): string {
  const argument = call.args[0];
  const shown =
    call.args.length === 1 &&
    argument?.t === "lit" &&
    typeof argument.v === "string"
      ? fileCallSource(argument.v)
      : `${FILE_FUNCTION}(…)`;
  return `${shown} is a file; read it through a member: ${shown}.url for a URL, .text for its contents as text or .json for its contents as values. A bare ${FILE_FUNCTION}(…) is written only as table.from`;
}

/** Most file names one `file()` call may enumerate to. */
export const MAX_ENUMERATED_FILE_NAMES = 10_000;

const BOUNDARIES = new Set(RESOURCE_KINDS.map((kind) => kind.schema));

/** An enclosing `forEach`, innermost last. */
type Loop = {
  name: string;
  /** The loop's finite static items, or why it has none. */
  slots: LoopSlot[] | string;
};

type Part = { literal: string } | { slot: string };

/** A slot that holds a sign on its own: `${"$"}`. */
const SIGN_SLOT = /^\s*"([$%]+)"\s*$/;

/**
 * Split a string literal into its text and its `${…}` slots. An escape is the
 * text it writes, and so is a sign in a slot of its own.
 */
function templateParts(text: string): Part[] {
  const parts: Part[] = [];
  let literal = "";
  for (let i = 0; i < text.length; i += 1) {
    const escape = templateEscapeLength(text, i);
    if (escape > 0) {
      literal += text.slice(i + 1, i + escape);
      i += escape - 1;
      continue;
    }
    if (text[i] === "$" && text[i + 1] === "{") {
      const end = findContentTemplateSlotEnd(text, i);
      const signs = end && SIGN_SLOT.exec(text.slice(i + 2, end))?.[1];
      if (end !== undefined && signs) {
        literal += signs;
        i = end;
        continue;
      }
      if (end !== undefined) {
        if (literal) parts.push({ literal });
        literal = "";
        parts.push({ slot: text.slice(i + 2, end) });
        i = end;
        continue;
      }
    }
    literal += text[i];
  }
  if (literal) parts.push({ literal });
  return parts;
}

function registryOf(program: Program): LoopExpansionRegistry {
  const registry = {
    choiceLists: new Map(),
    choiceInputs: new Map(),
    choiceVars: new Map(),
    grids: new Map(),
    picks: new Map(),
    varResources: new Map(),
  } satisfies LoopExpansionRegistry;
  const visit = (resources: ReadonlyArray<Resource>): void => {
    for (const resource of resources) {
      if (resource.kind === "choiceList")
        registry.choiceLists.set(resource.name, resource);
      else if (
        resource.kind === "radio" ||
        resource.kind === "checkbox" ||
        resource.kind === "rank"
      )
        registry.choiceInputs.set(resource.name, resource);
      else if (
        resource.kind === "radioGrid" ||
        resource.kind === "checkboxGrid" ||
        resource.kind === "numberGrid" ||
        resource.kind === "textGrid"
      )
        registry.grids.set(resource.name, resource);
      else if (resource.kind === "pick")
        registry.picks.set(resource.name, resource);
      else if (resource.kind === "var") {
        registry.varResources.set(resource.name, resource);
        if (resource.choices !== undefined)
          registry.choiceVars.set(resource.name, {
            ...resource,
            choices: resource.choices,
          });
      } else if (hasNestedBody(resource)) visit(resource.body);
    }
  };
  visit(program);
  return registry;
}

function loopOf(
  resource: Extract<Resource, { kind: "forEach" }>,
  registry: LoopExpansionRegistry,
): Loop {
  const loop = { name: resource.name };
  let expansion: ReturnType<typeof expandLoopSource>;
  try {
    expansion = expandLoopSource(resource.over, resource.name, registry);
  } catch (error) {
    return {
      ...loop,
      slots: error instanceof Error ? error.message : String(error),
    };
  }
  if (expansion.kind === "finite-slots")
    return { ...loop, slots: expansion.slots };
  return {
    ...loop,
    slots:
      expansion.kind === "picked"
        ? expansion.of === "tasks"
          ? `it iterates the tasks of the version pick "${expansion.pickName}" gives, which come from its design and are known only once the respondent is given a version`
          : `it iterates the items pick "${expansion.pickName}" gives, which are known only once the respondent is given them`
        : expansion.reason,
  };
}

/**
 * Every file name a program references — in content fields, in expressions,
 * in the given translation files, and on
 * `table.from` — each with the path it came from, plus
 * a finding for every `file()` argument that cannot be enumerated.
 *
 * A host resolves `files` to stored bytes; a non-empty `findings` means the
 * list is incomplete. `verifyProgram` reports the same findings.
 */
export function referencedFiles(
  program: Program,
  translations: ReadonlyArray<TranslationFile> = [],
): ReferencedFiles {
  const files: ReferencedFile[] = [];
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const registry = registryOf(program);
  const loopsByResource = new Map<string, ReadonlyArray<Loop>>();

  const add = (name: string, path: string, translationFile?: string) => {
    const key = `${path}\u0000${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    files.push({
      name,
      path,
      ...(translationFile !== undefined ? { translationFile } : {}),
    });
  };
  const report = (path: string, reason: string) => {
    if (!findings.some((f) => f.path === path && f.reason === reason))
      findings.push({ path, level: "low", reason });
  };

  /** The names one `file(…)` call denotes; reports why when there are none. */
  const namesOf = (
    call: Extract<Node, { t: "call" }>,
    path: string,
    loops: ReadonlyArray<Loop>,
    shadowed: ReadonlySet<string>,
  ): string[] => {
    const argument = call.args[0];
    if (call.args.length !== 1 || argument === undefined) {
      report(
        path,
        `${FILE_FUNCTION}() takes exactly one argument, a string literal such as ${FILE_FUNCTION}("logo.png"); found ${call.args.length}`,
      );
      return [];
    }
    let parts: Part[];
    if (argument.t === "lit" && typeof argument.v === "string")
      parts = templateParts(argument.v);
    else {
      report(
        path,
        `the argument of ${FILE_FUNCTION}() must be a string literal, so that every file name is known before the survey runs; an answer, a received value or a computation cannot name a file`,
      );
      return [];
    }

    // Each slot must be `<loop>.item.value` or `<loop>.item.label` of an
    // enclosing forEach with a finite static source.
    const used: Loop[] = [];
    const resolved: Array<
      { literal: string } | { loop: Loop; member: "value" | "label" }
    > = [];
    let enumerable = true;
    for (const part of parts) {
      if ("literal" in part) {
        resolved.push(part);
        continue;
      }
      const parsed = parseExpression(part.slot);
      const node = parsed.ok ? parsed.node : undefined;
      const handle =
        node?.t === "member" &&
        !node.computed &&
        (node.prop === "value" || node.prop === "label") &&
        node.obj.t === "member" &&
        !node.obj.computed &&
        node.obj.prop === "item" &&
        node.obj.obj.t === "ident" &&
        !shadowed.has(node.obj.obj.name)
          ? node.obj.obj.name
          : undefined;
      const loop =
        handle === undefined
          ? undefined
          : [...loops].reverse().find((l) => l.name === handle);
      if (!loop || node?.t !== "member") {
        report(
          path,
          `${FILE_FUNCTION}("…"): \`\${${part.slot.trim()}}\` cannot be enumerated. A slot in a file name must be \`<loop>.item.value\` or \`<loop>.item.label\` of an enclosing forEach over a finite static list, so that every file name is known before the survey runs`,
        );
        enumerable = false;
        continue;
      }
      if (typeof loop.slots === "string") {
        report(
          path,
          `${FILE_FUNCTION}("…"): \`\${${part.slot.trim()}}\` cannot be enumerated because forEach "${loop.name}" does not iterate a finite static list (${loop.slots})`,
        );
        enumerable = false;
        continue;
      }
      const member = node.prop as "value" | "label";
      if (
        member === "label" &&
        loop.slots.some((slot) => /[$%]\{/.test(slot.label))
      ) {
        report(
          path,
          `${FILE_FUNCTION}("…"): \`\${${part.slot.trim()}}\` cannot be enumerated because a label of forEach "${loop.name}" is itself templated; use \`${loop.name}.item.value\``,
        );
        enumerable = false;
        continue;
      }
      if (!used.includes(loop)) used.push(loop);
      resolved.push({ loop, member });
    }
    if (!enumerable) return [];

    const total = used.reduce(
      (count, loop) => count * (loop.slots as LoopSlot[]).length,
      1,
    );
    if (total > MAX_ENUMERATED_FILE_NAMES) {
      report(
        path,
        `${FILE_FUNCTION}("…") enumerates to ${total} file names; the limit is ${MAX_ENUMERATED_FILE_NAMES}`,
      );
      return [];
    }
    // One name per combination of passes. Slots of the same loop always
    // take the same pass.
    const names: string[] = [];
    const pick = (index: number, chosen: Map<Loop, LoopSlot>): void => {
      if (index < used.length) {
        const loop = used[index]!;
        for (const slot of loop.slots as LoopSlot[])
          pick(index + 1, new Map(chosen).set(loop, slot));
        return;
      }
      const name = resolved
        .map((part) =>
          "literal" in part
            ? part.literal
            : String(chosen.get(part.loop)![part.member]),
        )
        .join("");
      if (!names.includes(name)) names.push(name);
    };
    pick(0, new Map());
    const valid: string[] = [];
    for (const name of names) {
      const issue = fileNameIssue(name);
      if (issue)
        report(path, `${FILE_FUNCTION}(${JSON.stringify(name)}): ${issue}`);
      else valid.push(name);
    }
    return valid;
  };

  /** Find the `file(…)` calls of one expression. */
  const scan = (
    source: string,
    path: string,
    loops: ReadonlyArray<Loop>,
    translationFile?: string,
  ): void => {
    if (!source.includes(FILE_FUNCTION)) return;
    const parsed = parseExpression(source);
    if (!parsed.ok) return; // Reported by the expression checks.
    const walk = (
      node: Node,
      shadowed: ReadonlySet<string>,
      read = false,
    ): void => {
      const under = (...names: Array<string | null>) =>
        new Set([...shadowed, ...names.filter((n) => n !== null)]);
      switch (node.t) {
        case "call":
          if (isFileCall(node)) {
            if (!read) report(path, bareFileReason(node));
            for (const name of namesOf(node, path, loops, shadowed))
              add(name, path, translationFile);
            // A slot inside the name is not a call site of its own.
            if (node.args.length === 1 && node.args[0]!.t === "lit") return;
          } else walk(node.callee, shadowed);
          for (const argument of node.args) walk(argument, shadowed);
          return;
        case "member":
          // A file is read through a member; which members exist is checked
          // with the expression's types.
          walk(node.obj, shadowed, true);
          if (node.computedKey) walk(node.computedKey, shadowed);
          return;
        case "unary":
          return walk(node.arg, shadowed);
        case "bin":
          walk(node.left, shadowed);
          return walk(node.right, shadowed);
        case "log":
          for (const child of node.children) walk(child, shadowed);
          return;
        case "cond":
          walk(node.test, shadowed);
          walk(node.cons, shadowed);
          return walk(node.alt, shadowed);
        case "arr":
          for (const item of node.items) walk(item, shadowed);
          return;
        case "obj":
          for (const [, value] of node.entries) walk(value, shadowed);
          return;
        case "arrow":
          return walk(node.body, under(...node.params));
        case "listFor": {
          walk(node.source, shadowed);
          const inner = under(node.keyVar, node.valueVar);
          walk(node.body, inner);
          if (node.filter) walk(node.filter, inner);
          return;
        }
        case "objectFor": {
          walk(node.source, shadowed);
          const inner = under(node.keyVar, node.valueVar);
          walk(node.keyExpr, inner);
          walk(node.valueExpr, inner);
          if (node.filter) walk(node.filter, inner);
          return;
        }
        case "tpl":
          for (const expression of node.exprs) walk(expression, shadowed);
          return;
        default:
          return;
      }
    };
    walk(parsed.node, new Set());
  };

  const scanContent = (
    text: string,
    path: string,
    loops: ReadonlyArray<Loop>,
    translationFile?: string,
  ): void => {
    for (const slot of extractContentTemplateSlots(text))
      scan(slot, path, loops, translationFile);
  };

  const visit = (
    resources: ReadonlyArray<Resource>,
    base: string,
    loops: ReadonlyArray<Loop>,
  ): void => {
    resources.forEach((resource, i) => {
      const path = `${base}[${i}]`;
      loopsByResource.set(path, loops);
      if (resource.kind === "table" && resource.from !== undefined)
        addNamed(resource.from, `${path}.from`);
      const spec = RESOURCE_KINDS.find((kind) => kind.kind === resource.kind);
      if (spec)
        visitDynamicFields(
          spec.schema,
          resource,
          (site, value) => {
            if (typeof value !== "string") return;
            const at = site.path ? `${path}.${site.path}` : path;
            if (
              site.contract.kind === "content" ||
              site.contract.kind === "highlight"
            )
              scanContent(value, at, loops);
            else if (site.contract.kind === "expression")
              scan(value, at, loops);
          },
          BOUNDARIES,
        );
      if (resource.kind === "forEach")
        visit(resource.body, `${path}.body`, [
          ...loops,
          loopOf(resource, registry),
        ]);
      else if (hasNestedBody(resource))
        visit(resource.body, `${path}.body`, loops);
    });
  };
  const addNamed = (name: string, path: string) => {
    const issue = fileNameIssue(name);
    if (issue)
      report(path, `${FILE_FUNCTION}(${JSON.stringify(name)}): ${issue}`);
    else add(name, path);
  };
  visit(program, "program", []);

  // Translated content: a locale may show its own file. Plain display text is
  // never piped, so only translations of content fields are read.
  for (const entry of translatedTexts(program, translations)) {
    if (!entry.translates?.templated) continue;
    scanContent(
      entry.text,
      entry.path,
      loopsByResource.get(entry.translates.resourcePath) ?? [],
      entry.file,
    );
  }
  return { files, findings };
}

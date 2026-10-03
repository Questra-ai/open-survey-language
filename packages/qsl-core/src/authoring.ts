import { analyze, type HclParser, type Diagnostic } from "./compiler";
import { scan, tokenize, type Block, type Span } from "./source";
import type { Choice, ChoiceValue } from "./schema";
import { checkContent, parseContent } from "./content";
import {
  checkAuthoringExpression,
  readAuthoringLiteral,
  parseExpression,
  expressionReferences,
} from "./authoring-expression";
import {
  authoringSchemas,
  type AnswerBinding,
  type AuthoringAnalysis,
  type AuthoringResource,
  type SelectionSource,
  type Terminate,
  type TerminationReason,
} from "./authoring-types";
export * from "./authoring-types";
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const scalar = (v: unknown): v is ChoiceValue =>
  typeof v === "string" ||
  typeof v === "boolean" ||
  (typeof v === "number" && Number.isFinite(v));
const identifier = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(v);
const selection = (b: Block) => b.kind === "oneOf" || b.kind === "manyOf";
const termination = (b: Block) =>
  b.kind === "terminate" || b.kind === "terminationReason";
function choicesOf(raw: unknown): Choice[] {
  if (object(raw) && raw.kind === "static") raw = raw.choices;
  return Array.isArray(raw)
    ? raw.filter(
        (c): c is Choice =>
          object(c) && scalar(c.value) && typeof c.label === "string",
      )
    : [];
}
function collectBindings(
  blocks: Block[],
  body: (b: Block) => Record<string, unknown>,
) {
  const bindings: AnswerBinding[] = [],
    catalogs = new Map<string, Choice[]>();
  for (const b of blocks) {
    if (!selection(b) || !identifier(b.name)) continue;
    const raw = body(b),
      source = raw.choices;
    const choices =
      object(source) &&
      source.kind === "fromSelections" &&
      typeof source.sourceName === "string"
        ? (catalogs.get(source.sourceName) ?? [])
        : choicesOf(source);
    bindings.push({
      name: b.name,
      kind: b.kind as AnswerBinding["kind"],
      shape: b.kind === "manyOf" ? "array" : "scalar",
      values: choices.map((c) => c.value),
      nullable: raw.optional === true || raw.when !== undefined,
      start: b.start,
      end: b.end,
    });
    if (!catalogs.has(b.name)) catalogs.set(b.name, choices);
  }
  return { bindings, catalogs };
}
/** Cursor support is deliberately tolerant; semantic validation always uses the real HCL parser. */
export function authoringContext(source: string) {
  const blocks = scan(source);
  const { bindings } = collectBindings(blocks, (b) =>
    Object.fromEntries(
      b.attributes.map((a) => [
        a.key,
        a.key === "when"
          ? source.slice(a.valueSpan.start, a.valueSpan.end)
          : readAuthoringLiteral(
              source.slice(a.valueSpan.start, a.valueSpan.end),
            ),
      ]),
    ),
  );
  return { blocks, bindings };
}

/** Authoring-only compiler. Reuses static resource checks, never returns an executable Program. */
export async function analyzeAuthoring(
  source: string,
  parser: HclParser,
): Promise<AuthoringAnalysis> {
  const blocks = scan(source);
  let raw: unknown;
  try {
    raw = await parser("survey.hcl", source);
  } catch {
    const result = await analyze(source, parser);
    return { blocks: result.blocks, diagnostics: result.diagnostics };
  }
  if (!object(raw)) {
    const result = await analyze(source, async () => raw);
    return { blocks, diagnostics: result.diagnostics };
  }
  const projected = structuredClone(raw),
    bodies = new Map<Block, Record<string, unknown>>(),
    indices = new Map<string, number>();
  for (const b of blocks) {
    const key = `${b.kind}:${b.name ?? ""}`,
      i = indices.get(key) ?? 0;
    indices.set(key, i + 1);
    const group = raw[b.kind],
      list = b.name !== undefined && object(group) ? group[b.name] : group;
    bodies.set(b, Array.isArray(list) && object(list[i]) ? list[i] : {});
  }
  const diagnostics: Diagnostic[] = [];
  const issue = (span: Span, code: string, message: string) =>
    diagnostics.push({
      start: span.start,
      end: span.end,
      code,
      message,
      severity: "error",
    });
  const declarations = new Map<string, Span>();
  for (const b of blocks)
    if (b.name) {
      if (declarations.has(b.name))
        issue(
          b.nameSpan!,
          "duplicate-id",
          `Resource ID "${b.name}" is already declared.`,
        );
      else declarations.set(b.name, b);
    }
  const { bindings, catalogs } = collectBindings(blocks, (b) => bodies.get(b)!);
  const reasons = new Set(
    blocks.filter((b) => b.kind === "terminationReason").map((b) => b.name),
  );
  const extra = new Map<Block, AuthoringResource>(),
    sources = new Map<string, SelectionSource>(),
    predicates = new Map<string, string>();
  const content = new Map<string, Record<string, string>>();
  const originalChoices = new Map<string, Choice[]>();
  indices.clear();
  for (const b of blocks) {
    const body = bodies.get(b)!;
    const at = (field: string) =>
      b.attributes.find((a) => a.key === field)?.valueSpan ?? b.kindSpan;
    const key = `${b.kind}:${b.name ?? ""}`,
      i = indices.get(key) ?? 0;
    indices.set(key, i + 1);
    const group = projected[b.kind],
      list = b.name !== undefined && object(group) ? group[b.name] : group;
    const projection =
      Array.isArray(list) && object(list[i]) ? list[i] : undefined;
    if (selection(b)) {
      for (const field of ["prompt", "instructions"]) {
        const value = body[field];
        if (typeof value !== "string") continue;
        checkContent(value, at(field), b.start, bindings, declarations, issue);
        if (/\$\{|%\{/.test(value)) {
          const rawText = source.slice(at(field).start, at(field).end).trim();
          if (!rawText.startsWith('"'))
            issue(
              at(field),
              "content-expression",
              "Piped content must be a quoted HCL template string.",
            );
          const saved = content.get(b.name!) ?? {};
          saved[field] = value;
          content.set(b.name!, saved);
          if (projection) projection[field] = "Checked template";
        }
      }
      const list = Array.isArray(body.choices)
        ? body.choices
        : object(body.choices) && body.choices.kind === "static"
          ? body.choices.choices
          : undefined;
      if (Array.isArray(list)) {
        originalChoices.set(b.name!, choicesOf(body.choices));
        for (const choice of list) {
          if (!object(choice) || choice.terminate === undefined) continue;
          const term = choice.terminate;
          if (
            !object(term) ||
            Object.keys(term).some((k) => !["code", "message"].includes(k)) ||
            !identifier(term.code) ||
            !reasons.has(term.code)
          ) {
            issue(
              at("choices"),
              "termination-code",
              "Choice terminate requires an object with an explicit declared reason code and optional literal message.",
            );
          } else if (
            term.message !== undefined &&
            (typeof term.message !== "string" ||
              !term.message.trim() ||
              /\$\{|%\{/.test(term.message))
          ) {
            issue(
              at("choices"),
              "string-type",
              "Choice termination message must be nonempty literal text.",
            );
          }
        }
        if (projection) {
          const clean = list.map((c) => {
            if (!object(c)) return c;
            const { terminate, ...rest } = c;
            return rest;
          });
          projection.choices = object(body.choices)
            ? { ...body.choices, choices: clean }
            : clean;
        }
      }
    }
    if ((selection(b) || b.kind === "terminate") && body.when !== undefined) {
      const a = b.attributes.find((a) => a.key === "when")!;
      const text = source.slice(a.valueSpan.start, a.valueSpan.end);
      checkAuthoringExpression(
        text,
        a.valueSpan.start,
        b.start,
        bindings,
        declarations,
        issue,
      );
      predicates.set(b.name!, text.trim());
      if (projection) delete projection.when;
    }
    if (
      selection(b) &&
      object(body.choices) &&
      body.choices.kind === "fromSelections"
    ) {
      const choice = body.choices;
      if (
        Object.keys(choice).some(
          (k) => !["kind", "sourceName", "order"].includes(k),
        )
      )
        issue(
          at("choices"),
          "unsupported-choice-source",
          "This authoring profile supports fromSelections with sourceName and optional sourceOrder/docOrder only; filters, align and random order are excluded.",
        );
      if (!identifier(choice.sourceName))
        issue(
          at("choices"),
          "source-name",
          "sourceName must be a quoted literal resource ID.",
        );
      if (
        choice.order !== undefined &&
        (typeof choice.order !== "string" ||
          !["sourceOrder", "docOrder"].includes(choice.order))
      )
        issue(
          at("choices"),
          "source-order",
          "Use sourceOrder or docOrder; randomization is outside this authoring profile.",
        );
      const name =
          typeof choice.sourceName === "string" ? choice.sourceName : "",
        declaration = declarations.get(name),
        binding = bindings.find((x) => x.name === name);
      if (!declaration)
        issue(
          at("choices"),
          "unknown-reference",
          `Unknown choice source ${name}.`,
        );
      else if (declaration.start >= b.start)
        issue(
          at("choices"),
          "forward-reference",
          "fromSelections must reference an earlier manyOf; forward and self references are not allowed.",
        );
      else if (binding?.kind !== "manyOf")
        issue(
          at("choices"),
          "reference-kind",
          "fromSelections must reference an earlier manyOf in this profile.",
        );
      // The full inherited catalog bounds static types/counts. It is NEVER emitted as the respondent subset.
      if (projection)
        projection.choices = catalogs.get(name)?.length
          ? catalogs.get(name)!.map(({ terminate, ...choice }) => choice)
          : [{ value: "__invalid_source__", label: "Invalid source" }];
      sources.set(b.name!, {
        kind: "fromSelections",
        sourceName: name,
        ...(choice.order !== undefined
          ? { order: choice.order as SelectionSource["order"] }
          : {}),
      });
    }
    if (termination(b)) {
      if (!identifier(b.name))
        issue(
          b.nameSpan ?? b.kindSpan,
          "invalid-id",
          "Use a quoted resource ID: letter first, then letters/digits/underscores (max 64).",
        );
      const fields = authoringSchemas[b.kind]!.fields;
      for (const k of Object.keys(body))
        if (!Object.hasOwn(fields, k))
          issue(
            at(k),
            "unsupported-field",
            `"${k}" is outside the ${b.kind} authoring profile.`,
          );
      for (const [k, field] of Object.entries(fields))
        if (field.required && body[k] === undefined)
          issue(b.kindSpan, "required-field", `${b.kind} requires ${k}.`);
      for (const k of ["label", "message"])
        if (
          body[k] !== undefined &&
          (typeof body[k] !== "string" ||
            !body[k].trim() ||
            /\$\{|%\{/.test(body[k]))
        )
          issue(
            at(k),
            "string-type",
            `${k} must be nonempty literal text without interpolation.`,
          );
      if (b.kind === "terminationReason") {
        if (
          typeof body.disposition !== "string" ||
          !["complete", "screenOut", "overQuota"].includes(body.disposition)
        )
          issue(
            at("disposition"),
            "termination-disposition",
            "Declare disposition as complete, screenOut or overQuota.",
          );
        extra.set(b, {
          kind: "terminationReason",
          name: b.name!,
          disposition: body.disposition as TerminationReason["disposition"],
          ...(typeof body.label === "string" ? { label: body.label } : {}),
        });
      } else {
        if (!identifier(body.code) || !reasons.has(body.code))
          issue(
            at("code"),
            "termination-code",
            "code must name a declared terminationReason.",
          );
        extra.set(b, {
          kind: "terminate",
          name: b.name!,
          code: body.code as string,
          ...(predicates.has(b.name!)
            ? { when: predicates.get(b.name!)! }
            : {}),
          ...(typeof body.message === "string"
            ? { message: body.message }
            : {}),
        } satisfies Terminate);
      }
    }
  }
  // Even rejected forward references receive a precise cycle diagnostic when applicable.
  const graph = new Map<string, string[]>();
  for (const b of blocks) {
    if (!b.name) continue;
    const refs: string[] = [];
    const predicate = predicates.get(b.name);
    if (predicate)
      try {
        refs.push(...expressionReferences(parseExpression(predicate)));
      } catch {
        /* existing syntax diagnostic */
      }
    const carried = sources.get(b.name);
    if (carried) refs.push(carried.sourceName);
    for (const value of Object.values(content.get(b.name) ?? {}))
      try {
        refs.push(
          ...parseContent(value).flatMap((p) =>
            typeof p === "string" ? [] : [p.name],
          ),
        );
      } catch {
        /* existing content diagnostic */
      }
    graph.set(b.name, refs);
  }
  const done = new Set<string>(),
    active = new Set<string>();
  const visit = (name: string): void => {
    if (active.has(name)) {
      issue(
        declarations.get(name)!,
        "dependency-cycle",
        `Dependency cycle includes ${name}. This profile requires earlier declarations and does not reorder questions.`,
      );
      return;
    }
    if (done.has(name)) return;
    active.add(name);
    for (const ref of graph.get(name) ?? []) if (graph.has(ref)) visit(ref);
    active.delete(name);
    done.add(name);
  };
  for (const name of graph.keys()) visit(name);
  // Mask only declaration blocks, preserving UTF-16 offsets/newlines for legacy diagnostics.
  const chars = source.split("");
  for (const b of blocks.filter(termination))
    for (let i = b.start; i < b.end; i++)
      if (!/[\r\n]/.test(chars[i]!)) chars[i] = " ";
  const projectedSource = chars.join("");
  const onlyDeclarations =
    blocks.length > 0 &&
    tokenize(projectedSource).every((t) => t.kind === "comment");
  const base = onlyDeclarations
    ? { diagnostics: [], program: [] }
    : await analyze(projectedSource, async () => projected);
  diagnostics.push(...base.diagnostics);
  const unique = diagnostics.filter(
    (d, i) =>
      diagnostics.findIndex(
        (x) => x.code === d.code && x.start === d.start && x.end === d.end,
      ) === i,
  );
  if (unique.length || !base.program) return { blocks, diagnostics: unique };
  const resources: AuthoringResource[] = [];
  let n = 0;
  for (const b of blocks) {
    if (termination(b)) resources.push(extra.get(b)!);
    else {
      const r = base.program[n++]!;
      resources.push(
        r.kind === "oneOf" || r.kind === "manyOf"
          ? {
              ...r,
              ...(originalChoices.has(r.name)
                ? {
                    choices: {
                      kind: "static" as const,
                      choices: r.choices.choices.map((c, i) => ({
                        ...c,
                        ...(originalChoices.get(r.name)![i]?.terminate
                          ? {
                              terminate: originalChoices.get(r.name)![i]!
                                .terminate,
                            }
                          : {}),
                      })),
                    },
                  }
                : {}),
              ...content.get(r.name),
              ...(sources.has(r.name) ? { choices: sources.get(r.name)! } : {}),
              ...(predicates.has(r.name)
                ? { when: predicates.get(r.name)! }
                : {}),
            }
          : r,
      );
    }
  }
  return {
    blocks,
    diagnostics: [],
    definition: {
      profile: "qsl-authoring",
      resources,
      bindings: Object.fromEntries(
        bindings.map((b) => [
          b.name,
          { shape: b.shape, values: b.values, nullable: b.nullable },
        ]),
      ),
    },
  };
}

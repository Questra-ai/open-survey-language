/**
 * Cross-resource media checks.
 *
 * Media references go through the same expression-scope machinery as
 * every other identifier reference: authors write `${logo.source}`
 * inside content fields and (less commonly) inside `when` clauses, and
 * the standard `checkExpressionScope` / `checkPipeReferences` passes
 * validate that `logo` is declared and that `media` exposes `.source`.
 * That machinery already runs against every resource, so dangling
 * references are caught for free.
 *
 * What this module owns:
 *   - **`unused-media-declaration`** (medium): a `media` resource is
 *     declared but no expression in the program references it (catches
 *     typos in references; orphan declarations clutter the program and
 *     waste asset upload bandwidth). Includes `cross.designFile` and
 *     `table.from` as references (bare identifiers, not expression pipes).
 *   - **`non-canonical-mime`** (medium): media `mimeType` is outside
 *     the canonical taxonomy (adapter translation may degrade). Design-file
 *     MIME types used by `cross.designFile` and table MIME types used by
 *     `table.from` are exempt (see `CROSS_DESIGN_FILE_MIME_SET` /
 *     `TABLE_FILE_MIME_SET`).
 *   - **`pending-on-push`** (low, opt-in via `strictPending`): a
 *     `media` resource has `source.kind === 'pending'`. Off by default;
 *     the platform-services push step opts in to gate transports that
 *     require resolved bytes. Survey-relative `local` filenames (including
 *     reserved `catalog/{id}` paths) are durable and are **not** flagged.
 *   - **`cross-design-file`** checks: `cross.designFile` must name a
 *     resolved `file` asset with a design-like MIME (never `pending`).
 *     Local filenames are allowed (Program keeps relative paths).
 *   - **`table-from-file`** checks: `table.from` must name a `file` asset
 *     with a table MIME when mimeType is set (pending sources are allowed).
 *
 * Per-resource asset checks (`mimeType` required when source is
 * concrete) live in each asset kind's `verify` (image/video/audio/file)
 * and run during the per-resource walk.
 */
import type { AssetResource, Finding, Program } from "../resources/index.ts";
import { isAssetKind } from "../resources/index.ts";
import { CROSS_DESIGN_FILE_MIME_SET } from "../resources/cross.ts";
import { TABLE_FILE_MIME_SET } from "../resources/table.ts";
import { parseExpression, type Node } from "../expressions/index.ts";
import {
  CANONICAL_MIME_SET,
  type MediaSource,
} from "../shared/media-source.ts";

export type MediaCheckOptions = {
  /**
   * When true, emit a `low` finding per `media` resource whose source
   * is pending. Off by default — the platform-services push step opts
   * in. Adapter / agent / language-services callers leave this off so
   * pending media is a regular authoring state, not an error.
   */
  strictPending?: boolean;
};

/**
 * Run all cross-resource media checks against `program`. Findings are
 * appended to `findings`; visited node paths are added to `visited` so
 * the orchestrator counts media issues toward the triage queue.
 */
export function checkMediaReferences(
  program: Program,
  findings: Finding[],
  visited: Set<string>,
  opts: MediaCheckOptions = {},
): void {
  const declarations = collectDeclarations(program);
  const declaredNames = new Set<string>(declarations.keys());
  const designFileRefs = collectCrossDesignFileRefs(program);
  const tableFileRefs = collectTableFileRefs(program);
  // Skip the rest of the work when there are no media declarations —
  // the expression walk would find nothing actionable.
  const referenced =
    declaredNames.size > 0
      ? collectReferencedIdentifiers(program, declaredNames)
      : new Set<string>();
  for (const ref of designFileRefs.keys()) {
    if (declaredNames.has(ref)) referenced.add(ref);
  }
  for (const ref of tableFileRefs.keys()) {
    if (declaredNames.has(ref)) referenced.add(ref);
  }

  checkCrossDesignFiles(designFileRefs, declarations, findings, visited);
  checkTableFiles(tableFileRefs, declarations, findings, visited);

  for (const [name, decl] of declarations) {
    const kind = decl.resource.kind;
    if (!referenced.has(name)) {
      visited.add(decl.path);
      findings.push({
        path: decl.path,
        level: "medium",
        reason: `${kind} "${name}" is declared but no expression references it. Either render it from a content field via \`\${${name}.source}\` (e.g. \`<img src="\${${name}.source}" alt="\${${name}.alt}">\`) or remove the declaration.`,
      });
    }

    const designFileMime =
      designFileRefs.has(name) &&
      decl.resource.mimeType !== undefined &&
      CROSS_DESIGN_FILE_MIME_SET.has(decl.resource.mimeType);
    const tableFileMime =
      tableFileRefs.has(name) &&
      decl.resource.mimeType !== undefined &&
      TABLE_FILE_MIME_SET.has(decl.resource.mimeType);
    if (
      decl.resource.mimeType !== undefined &&
      !CANONICAL_MIME_SET.has(decl.resource.mimeType) &&
      !designFileMime &&
      !tableFileMime
    ) {
      visited.add(decl.path);
      findings.push({
        path: decl.path,
        level: "medium",
        reason: `${kind} "${name}" mimeType "${decl.resource.mimeType}" is outside the canonical taxonomy. Adapters may not translate it cleanly to every target platform.`,
      });
    }

    if (opts.strictPending) {
      if (decl.resource.source.kind === "pending") {
        visited.add(decl.path);
        const reasonNote =
          (decl.resource.source as Extract<MediaSource, { kind: "pending" }>)
            .reason ?? "no reason recorded";
        findings.push({
          path: decl.path,
          level: "low",
          reason: `${kind} "${name}" has a pending source (${reasonNote}) and the verifier is in strict-pending mode. The platform-services push step blocks on pending sources; provide a concrete source or fill the bytes before pushing.`,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type DeclarationEntry = {
  resource: AssetResource;
  path: string;
};

type DesignFileRef = {
  crossName: string;
  path: string;
};

type TableFileRef = {
  tableName: string;
  path: string;
};

function collectDeclarations(program: Program): Map<string, DeclarationEntry> {
  const out = new Map<string, DeclarationEntry>();
  program.forEach((r, i) => {
    if (!isAssetKind(r.kind)) return;
    const path = `program[${i}]`;
    if (!out.has(r.name)) {
      out.set(r.name, { resource: r as AssetResource, path });
    }
  });
  return out;
}

/** Map of file-asset name → `cross.designFile` reference sites. */
function collectCrossDesignFileRefs(
  program: Program,
): Map<string, DesignFileRef[]> {
  const out = new Map<string, DesignFileRef[]>();
  const walk = (resources: Program, pathPrefix: string): void => {
    resources.forEach((r, i) => {
      const path = `${pathPrefix}[${i}]`;
      if (r.kind === "cross" && r.designFile !== undefined) {
        const list = out.get(r.designFile) ?? [];
        list.push({ crossName: r.name, path: `${path}.designFile` });
        out.set(r.designFile, list);
      }
      if (r.kind === "forEach" || r.kind === "group") {
        walk(r.body as Program, `${path}.body`);
      }
    });
  };
  walk(program, "program");
  return out;
}

function checkCrossDesignFiles(
  designFileRefs: Map<string, DesignFileRef[]>,
  declarations: Map<string, DeclarationEntry>,
  findings: Finding[],
  visited: Set<string>,
): void {
  for (const [assetName, refs] of designFileRefs) {
    for (const ref of refs) {
      const decl = declarations.get(assetName);
      if (decl === undefined) {
        // Missing / wrong-kind already reported by `cross.verify`.
        continue;
      }
      if (decl.resource.kind !== "file") {
        visited.add(ref.path);
        findings.push({
          path: ref.path,
          level: "low",
          reason: `cross "${ref.crossName}" designFile "${assetName}" must reference a file asset (found kind "${decl.resource.kind}")`,
        });
        continue;
      }
      if (decl.resource.source.kind === "pending") {
        visited.add(ref.path);
        findings.push({
          path: ref.path,
          level: "low",
          reason: `cross "${ref.crossName}" designFile "${assetName}" must be a resolved file source (local / questra / url / data); pending is not allowed for import mode`,
        });
      }
      const mime = decl.resource.mimeType;
      if (mime === undefined || !CROSS_DESIGN_FILE_MIME_SET.has(mime)) {
        visited.add(ref.path);
        findings.push({
          path: ref.path,
          level: "medium",
          reason: `cross "${ref.crossName}" designFile "${assetName}" mimeType must be a design-file type (text/csv, text/tab-separated-values, or text/plain)${mime !== undefined ? `; found "${mime}"` : ""}`,
        });
      }
    }
  }
}

/** Map of file-asset name → `table.from` reference sites. */
function collectTableFileRefs(program: Program): Map<string, TableFileRef[]> {
  const out = new Map<string, TableFileRef[]>();
  const walk = (resources: Program, pathPrefix: string): void => {
    resources.forEach((r, i) => {
      const path = `${pathPrefix}[${i}]`;
      if (r.kind === "table" && r.from !== undefined) {
        const list = out.get(r.from) ?? [];
        list.push({ tableName: r.name, path: `${path}.from` });
        out.set(r.from, list);
      }
      if (r.kind === "forEach" || r.kind === "group") {
        walk(r.body as Program, `${path}.body`);
      }
    });
  };
  walk(program, "program");
  return out;
}

function checkTableFiles(
  tableFileRefs: Map<string, TableFileRef[]>,
  declarations: Map<string, DeclarationEntry>,
  findings: Finding[],
  visited: Set<string>,
): void {
  for (const [assetName, refs] of tableFileRefs) {
    for (const ref of refs) {
      const decl = declarations.get(assetName);
      if (decl === undefined) {
        // Missing / wrong-kind already reported by `table.verify`.
        continue;
      }
      if (decl.resource.kind !== "file") {
        visited.add(ref.path);
        findings.push({
          path: ref.path,
          level: "low",
          reason: `table "${ref.tableName}" from "${assetName}" must reference a file asset (found kind "${decl.resource.kind}")`,
        });
        continue;
      }
      const mime = decl.resource.mimeType;
      if (mime !== undefined && !TABLE_FILE_MIME_SET.has(mime)) {
        visited.add(ref.path);
        findings.push({
          path: ref.path,
          level: "medium",
          reason: `table "${ref.tableName}" from "${assetName}" mimeType should be a table type (text/csv, text/tab-separated-values, text/plain, or xlsx); found "${mime}"`,
        });
      }
    }
  }
}

/**
 * Collect every root identifier referenced anywhere in the program's
 * expressions. Walks every string-typed leaf in the IR and:
 *
 *   1. Extracts every `${...}` template slot and parses it as an
 *      expression. This covers content fields (`prompt`, `instructions`,
 *      `content`, choice `label`, ...) where references appear inside
 *      `${...}` slots.
 *   2. Tries to parse the whole string as an expression. Catches
 *      Expression-typed fields (`when`, `expression`, choice
 *      choice `when`, ...) which the IR stores as bare expression source
 *      with no `${...}` wrapper.
 *
 * Returns ONLY the subset of root identifiers that match `interestSet`
 * (the declared media names). Callers don't need a global identifier
 * inventory — they need to know which of THEIR names are referenced.
 *
 * Parse failures are silent: most prose strings (`"What is your age?"`)
 * fail to parse as expressions, and that's the expected outcome.
 */
function collectReferencedIdentifiers(
  program: Program,
  interestSet: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  walkProgramStrings(program, (value) => {
    for (const slot of extractTemplateSlots(value)) {
      collectFromExpression(slot, interestSet, out, /* slotContext */ true);
    }
    // Fall back to whole-string parse for Expression-typed fields
    // (`when`, `expression`, choice `when`, etc.). Skip strings
    // that are bare identifiers — those are virtually always a
    // resource's own `name` / `section` / `page` / `label` /
    // `goto.target` field, NOT an expression that references the name,
    // and the IR has plenty of those. Strings containing `.`, `(`,
    // operators, etc. are real expressions.
    if (looksLikeExpression(value)) {
      collectFromExpression(value, interestSet, out, /* slotContext */ false);
    }
  });
  return out;
}

const BARE_IDENTIFIER_RE = /^\s*[A-Za-z_][A-Za-z0-9_]*\s*$/;

function looksLikeExpression(s: string): boolean {
  if (s.length === 0) return false;
  return !BARE_IDENTIFIER_RE.test(s);
}

function collectFromExpression(
  source: string,
  interestSet: ReadonlySet<string>,
  acc: Set<string>,
  _slotContext: boolean,
): void {
  if (source.length === 0) return;
  const parsed = parseExpression(source);
  if (!parsed.ok) return;
  walkAstForRootIdentifiers(parsed.node, interestSet, acc);
}

/**
 * Depth-first AST walk that collects every identifier referenced
 * anywhere in the parsed expression. Used by the unused-media check
 * to discover whether a media name is referenced ANYWHERE in the
 * program.
 *
 * We only care about whether a name appears, not in what context — so
 * we walk every typed AST node and harvest its `t: 'ident'` leaves.
 */
function walkAstForRootIdentifiers(
  node: Node,
  interestSet: ReadonlySet<string>,
  acc: Set<string>,
): void {
  switch (node.t) {
    case "ident":
      if (interestSet.has(node.name)) acc.add(node.name);
      return;
    case "lit":
    case "unknown":
    case "arrow":
      // Leaf-ish nodes; arrow body is opaque (block-statement
      // placeholder) and never holds bare identifier refs we'd care
      // about for media-name discovery.
      if (node.t === "arrow") {
        walkAstForRootIdentifiers(node.body, interestSet, acc);
      }
      return;
    case "member":
      walkAstForRootIdentifiers(node.obj, interestSet, acc);
      return;
    case "call":
      walkAstForRootIdentifiers(node.callee, interestSet, acc);
      for (const arg of node.args)
        walkAstForRootIdentifiers(arg, interestSet, acc);
      return;
    case "unary":
      walkAstForRootIdentifiers(node.arg, interestSet, acc);
      return;
    case "bin":
      walkAstForRootIdentifiers(node.left, interestSet, acc);
      walkAstForRootIdentifiers(node.right, interestSet, acc);
      return;
    case "log":
      for (const child of node.children)
        walkAstForRootIdentifiers(child, interestSet, acc);
      return;
    case "cond":
      walkAstForRootIdentifiers(node.test, interestSet, acc);
      walkAstForRootIdentifiers(node.cons, interestSet, acc);
      walkAstForRootIdentifiers(node.alt, interestSet, acc);
      return;
    case "arr":
      for (const item of node.items)
        walkAstForRootIdentifiers(item, interestSet, acc);
      return;
    case "obj":
      for (const [, value] of node.entries) {
        walkAstForRootIdentifiers(value, interestSet, acc);
      }
      return;
    case "listFor":
      walkAstForRootIdentifiers(node.source, interestSet, acc);
      walkAstForRootIdentifiers(node.body, interestSet, acc);
      if (node.filter) walkAstForRootIdentifiers(node.filter, interestSet, acc);
      return;
    case "objectFor":
      walkAstForRootIdentifiers(node.source, interestSet, acc);
      walkAstForRootIdentifiers(node.keyExpr, interestSet, acc);
      walkAstForRootIdentifiers(node.valueExpr, interestSet, acc);
      if (node.filter) walkAstForRootIdentifiers(node.filter, interestSet, acc);
      return;
    case "tpl":
      for (const expr of node.exprs)
        walkAstForRootIdentifiers(expr, interestSet, acc);
      return;
  }
}

/**
 * Walk every string-typed field in the program (depth-first). The
 * visitor is called once per leaf string.
 */
function walkProgramStrings(
  value: unknown,
  visit: (value: string) => void,
): void {
  if (typeof value === "string") {
    visit(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walkProgramStrings(item, visit);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) walkProgramStrings(child, visit);
  }
}

/**
 * Extract the inner source of every top-level `${...}` template slot
 * in `src`. Brace-aware: a slot like `${{a:1}}` is parsed as one slot
 * containing the inner object literal.
 *
 * Mirrors the helper in `pipe.ts` — kept local to avoid an import
 * cycle through `verifier/pipe.ts`.
 */
function extractTemplateSlots(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    if (src[i] === "$" && src[i + 1] === "{") {
      i += 2;
      let depth = 1;
      const start = i;
      while (i < n && depth > 0) {
        const c = src[i]!;
        if (c === '"' || c === "'" || c === "`") {
          const quote = c;
          i += 1;
          while (i < n) {
            const ch = src[i]!;
            if (ch === "\\") {
              i += 2;
              continue;
            }
            if (ch === quote) {
              i += 1;
              break;
            }
            i += 1;
          }
          continue;
        }
        if (c === "{") depth += 1;
        else if (c === "}") depth -= 1;
        if (depth > 0) i += 1;
      }
      if (depth === 0) {
        out.push(src.slice(start, i));
        i += 1;
      }
      continue;
    }
    i += 1;
  }
  return out;
}

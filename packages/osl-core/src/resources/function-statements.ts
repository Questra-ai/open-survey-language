/**
 * Imperative statement IR for `function` bodies.
 *
 * HCL shapes (document order preserved via the function-body scanner):
 *   param "n" { type = …, variadic? }
 *   local "x" { type?, value? }
 *   set { x = expr, y = expr }
 *   if / elseif / else { when? …stmts; return = expr? }
 *   for { over = expr, as = "item", index?, … }
 *   while { when = expr, … }
 *   try { … } catch { as?, … }
 *   raise { message = expr }
 *   function "helper" { … }   (nested; max depth root→nested)
 *   break {} / continue {}
 *   call "name" { args = [expr, …] }
 *   return = expr   (attribute; stored as a return statement in the body list)
 */
import { z } from "zod";
import { ExpressionSchema, type Expression } from "../shared/expression.ts";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
import {
  FunctionValueTypeSchema,
  parseFunctionValueType,
  type FunctionValueType,
} from "../shared/function-value-type.ts";
import type { HclMapContext } from "./registry.ts";

export const FUNCTION_STMT_KINDS = [
  "param",
  "local",
  "set",
  "if",
  "elseif",
  "else",
  "for",
  "while",
  "try",
  "catch",
  "raise",
  "function",
  "break",
  "continue",
  "call",
] as const;

export type FunctionStmtKind = (typeof FUNCTION_STMT_KINDS)[number];

export function isFunctionStmtKind(kind: string): kind is FunctionStmtKind {
  return (FUNCTION_STMT_KINDS as readonly string[]).includes(kind);
}

// ---------------------------------------------------------------------------
// IR types
// ---------------------------------------------------------------------------

export type FunctionParam = {
  kind: "param";
  name: Identifier;
  type: FunctionValueType;
  variadic?: boolean;
};

export type FunctionLocal = {
  kind: "local";
  name: Identifier;
  type?: FunctionValueType;
  value?: Expression;
};

export type FunctionSet = {
  kind: "set";
  assignments: ReadonlyArray<{ name: Identifier; value: Expression }>;
};

export type FunctionReturn = {
  kind: "return";
  value?: Expression;
};

export type FunctionBreak = { kind: "break" };
export type FunctionContinue = { kind: "continue" };

export type FunctionCallStmt = {
  kind: "call";
  name: Identifier;
  args: Expression[];
};

export type FunctionIf = {
  kind: "if";
  when: Expression;
  body: FunctionBodyItem[];
};

export type FunctionElseIf = {
  kind: "elseif";
  when: Expression;
  body: FunctionBodyItem[];
};

export type FunctionElse = {
  kind: "else";
  body: FunctionBodyItem[];
};

export type FunctionFor = {
  kind: "for";
  over: Expression;
  as: Identifier;
  index?: Identifier;
  body: FunctionBodyItem[];
};

export type FunctionWhile = {
  kind: "while";
  when: Expression;
  body: FunctionBodyItem[];
};

export type FunctionCatchClause = {
  as?: Identifier;
  body: FunctionBodyItem[];
};

export type FunctionTry = {
  kind: "try";
  body: FunctionBodyItem[];
  catch: FunctionCatchClause;
};

export type FunctionRaise = {
  kind: "raise";
  message: Expression;
};

/** Nested helper callable (statement form; not a root resource). */
export type FunctionNested = {
  kind: "function";
  name: Identifier;
  returns: FunctionValueType;
  body: FunctionBodyItem[];
};

export type FunctionStatement =
  | FunctionParam
  | FunctionLocal
  | FunctionSet
  | FunctionReturn
  | FunctionBreak
  | FunctionContinue
  | FunctionCallStmt
  | FunctionIf
  | FunctionElseIf
  | FunctionElse
  | FunctionFor
  | FunctionWhile
  | FunctionTry
  | FunctionRaise
  | FunctionNested;

/** Ordered body entry — statements plus attribute-form `return =`. */
export type FunctionBodyItem = FunctionStatement;

/** Intermediate catch block before `pairTryCatch` folds it into `try`. */
type FunctionCatchMapped = {
  kind: "catch";
  as?: Identifier;
  body: FunctionBodyItem[];
};

type TryPending = {
  kind: "try_pending";
  body: FunctionBodyItem[];
};

type MappedBodyItem = FunctionBodyItem | FunctionCatchMapped;

const FunctionBodyItemSchema: z.ZodType<FunctionBodyItem> = z.lazy(
  () => FunctionStatementSchema,
);

export const FunctionStatementSchema: z.ZodType<FunctionStatement> = z.lazy(
  () =>
    z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("param"),
        name: IdentifierSchema,
        type: FunctionValueTypeSchema,
        variadic: z.boolean().optional(),
      }),
      z.object({
        kind: z.literal("local"),
        name: IdentifierSchema,
        type: FunctionValueTypeSchema.optional(),
        value: ExpressionSchema.optional(),
      }),
      z.object({
        kind: z.literal("set"),
        assignments: z.array(
          z.object({
            name: IdentifierSchema,
            value: ExpressionSchema,
          }),
        ),
      }),
      z.object({
        kind: z.literal("return"),
        value: ExpressionSchema.optional(),
      }),
      z.object({ kind: z.literal("break") }),
      z.object({ kind: z.literal("continue") }),
      z.object({
        kind: z.literal("call"),
        name: IdentifierSchema,
        args: z.array(ExpressionSchema),
      }),
      z.object({
        kind: z.literal("if"),
        when: ExpressionSchema,
        body: z.array(FunctionBodyItemSchema),
      }),
      z.object({
        kind: z.literal("elseif"),
        when: ExpressionSchema,
        body: z.array(FunctionBodyItemSchema),
      }),
      z.object({
        kind: z.literal("else"),
        body: z.array(FunctionBodyItemSchema),
      }),
      z.object({
        kind: z.literal("for"),
        over: ExpressionSchema,
        as: IdentifierSchema,
        index: IdentifierSchema.optional(),
        body: z.array(FunctionBodyItemSchema),
      }),
      z.object({
        kind: z.literal("while"),
        when: ExpressionSchema,
        body: z.array(FunctionBodyItemSchema),
      }),
      z.object({
        kind: z.literal("try"),
        body: z.array(FunctionBodyItemSchema),
        catch: z.object({
          as: IdentifierSchema.optional(),
          body: z.array(FunctionBodyItemSchema),
        }),
      }),
      z.object({
        kind: z.literal("raise"),
        message: ExpressionSchema,
      }),
      z.object({
        kind: z.literal("function"),
        name: IdentifierSchema,
        returns: FunctionValueTypeSchema,
        body: z.array(FunctionBodyItemSchema),
      }),
    ]),
);

// ---------------------------------------------------------------------------
// Scanned statement blocks (from parse-hcl)
// ---------------------------------------------------------------------------

export type ScannedFunctionStmt = {
  kind: FunctionStmtKind;
  label?: string;
  offset: number;
  /** Nested statement blocks (if/for/while/else/try/catch/function bodies). */
  children?: ScannedFunctionStmt[];
  /**
   * Source offsets of attribute-form `return =` in this block's body
   * (merged into document order with children). Raw values come from
   * the hcl2json body at assemble time.
   */
  returnOffsets?: ReadonlyArray<number>;
  /** Raw hcl2json body object for this block (filled at assemble). */
  body?: Record<string, unknown>;
};

export const FUNCTION_BODY_KEY: unique symbol = Symbol("function.body");

export type FunctionBodyCarrier = {
  [FUNCTION_BODY_KEY]?: FunctionBodyItem[];
};

/**
 * Map an ordered list of scanned statements (+ optional root returns) into IR.
 */
export function mapFunctionBodyItems(
  scanned: ReadonlyArray<ScannedFunctionStmt>,
  returnOffsets: ReadonlyArray<number>,
  returnRaw: unknown,
  ctx: HclMapContext,
  path: string,
): FunctionBodyItem[] {
  type Event =
    | { offset: number; tag: "stmt"; stmt: ScannedFunctionStmt }
    | { offset: number; tag: "return" };

  const events: Event[] = [
    ...scanned.map((stmt): Event => ({
      offset: stmt.offset,
      tag: "stmt",
      stmt,
    })),
    ...returnOffsets.map((offset): Event => ({ offset, tag: "return" })),
  ];
  events.sort((a, b) => a.offset - b.offset);

  const mapped: Array<MappedBodyItem | TryPending> = events.map((ev, i) => {
    if (ev.tag === "return") {
      return mapReturnAttr(returnRaw, ctx, `${path}[${i}]`);
    }
    return mapScannedStatement(ev.stmt, ctx, `${path}[${i}]`);
  });

  return pairTryCatch(mapped, path);
}

/**
 * Fold adjacent `try_pending` + `catch` into a single `try` IR node.
 * Orphan `catch` (or try without a following catch) is an error.
 */
export function pairTryCatch(
  items: ReadonlyArray<MappedBodyItem | TryPending>,
  path: string,
): FunctionBodyItem[] {
  const out: FunctionBodyItem[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (item.kind === "catch") {
      throw new Error(
        `${path}: catch without a preceding try (catch must immediately follow try)`,
      );
    }
    if (item.kind === "try_pending") {
      const next = items[i + 1];
      if (!next || next.kind !== "catch") {
        throw new Error(`${path}: try requires a following catch block`);
      }
      out.push({
        kind: "try",
        body: item.body,
        catch: {
          ...(next.as !== undefined ? { as: next.as } : {}),
          body: next.body,
        },
      });
      i += 1;
      continue;
    }
    out.push(item);
  }
  return out;
}

function mapReturnAttr(
  raw: unknown,
  ctx: HclMapContext,
  path: string,
): FunctionReturn {
  if (raw === undefined || raw === null) {
    return { kind: "return" };
  }
  const value = ctx.requireRuntimeExpression(raw, "return");
  return { kind: "return", value };
}

function mapScannedStatement(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): MappedBodyItem | TryPending {
  switch (stmt.kind) {
    case "param":
      return mapParam(stmt, ctx, path);
    case "local":
      return mapLocal(stmt, ctx, path);
    case "set":
      return mapSet(stmt, ctx, path);
    case "break":
      return { kind: "break" };
    case "continue":
      return { kind: "continue" };
    case "call":
      return mapCall(stmt, ctx, path);
    case "if":
    case "elseif":
      return mapConditional(
        stmt as ScannedFunctionStmt & { kind: "if" | "elseif" },
        ctx,
        path,
      );
    case "else":
      return {
        kind: "else",
        body: mapNestedBody(stmt, ctx, `${path}.body`),
      };
    case "for":
      return mapFor(stmt, ctx, path);
    case "while":
      return mapWhile(stmt, ctx, path);
    case "try":
      return {
        kind: "try_pending",
        body: mapNestedBody(stmt, ctx, `${path}.body`),
      };
    case "catch":
      return mapCatch(stmt, ctx, path);
    case "raise":
      return mapRaise(stmt, ctx, path);
    case "function":
      return mapNestedFunction(stmt, ctx, path);
    default: {
      const _exhaustive: never = stmt.kind;
      throw new Error(`unknown function statement kind: ${_exhaustive}`);
    }
  }
}

function mapNestedBody(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionBodyItem[] {
  return mapFunctionBodyItems(
    stmt.children ?? [],
    stmt.returnOffsets ?? [],
    stmt.body?.["return"],
    ctx,
    path,
  );
}

function mapParam(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionParam {
  if (!stmt.label) {
    throw new Error(`${path}: param requires a label (param "name" { … })`);
  }
  const body = stmt.body ?? {};
  const type = parseFunctionValueType(
    ctx.stripInterp(body["type"]),
    `${path}.type`,
    { allowVoid: false },
  );
  const variadicRaw = ctx.stripInterp(body["variadic"]);
  const variadic =
    variadicRaw === true || variadicRaw === "true" ? true : undefined;
  if (variadic && !(typeof type === "object" && type.type === "array")) {
    throw new Error(
      `${path}: variadic param type must be { type = "array", items = … }`,
    );
  }
  return {
    kind: "param",
    name: stmt.label,
    type,
    ...(variadic ? { variadic: true } : {}),
  };
}

function mapLocal(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionLocal {
  if (!stmt.label) {
    throw new Error(`${path}: local requires a label (local "name" { … })`);
  }
  const body = stmt.body ?? {};
  const type =
    body["type"] !== undefined
      ? parseFunctionValueType(ctx.stripInterp(body["type"]), `${path}.type`, {
          allowVoid: false,
        })
      : undefined;
  const value = ctx.unwrapRuntimeExpression(body["value"], "value");
  return {
    kind: "local",
    name: stmt.label,
    ...(type !== undefined ? { type } : {}),
    ...(value !== undefined ? { value } : {}),
  };
}

function mapSet(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionSet {
  const body = stmt.body ?? {};
  const assignments: Array<{ name: Identifier; value: Expression }> = [];
  for (const [key, raw] of Object.entries(body)) {
    if (key === "kind") continue;
    if (Array.isArray(raw) && raw.every((x) => ctx.isObject(x))) {
      throw new Error(
        `${path}: set { } may only contain assignment attributes (name = expr), not nested blocks`,
      );
    }
    const value = ctx.requireRuntimeExpression(raw, key);
    assignments.push({ name: key, value });
  }
  if (assignments.length === 0) {
    throw new Error(`${path}: set { } requires at least one assignment`);
  }
  return { kind: "set", assignments };
}

function mapCall(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionCallStmt {
  if (!stmt.label) {
    throw new Error(`${path}: call requires a label (call "name" { … })`);
  }
  const body = stmt.body ?? {};
  const argsRaw = body["args"];
  const args: Expression[] = [];
  if (argsRaw !== undefined) {
    if (!Array.isArray(argsRaw)) {
      throw new Error(`${path}.args must be an array of expressions`);
    }
    for (let i = 0; i < argsRaw.length; i++) {
      args.push(ctx.requireRuntimeExpression(argsRaw[i], `args[${i}]`));
    }
  }
  return { kind: "call", name: stmt.label, args };
}

function mapConditional(
  stmt: ScannedFunctionStmt & { kind: "if" | "elseif" },
  ctx: HclMapContext,
  path: string,
): FunctionIf | FunctionElseIf {
  const body = stmt.body ?? {};
  const when = ctx.requireRuntimeExpression(body["when"], "when");
  return {
    kind: stmt.kind,
    when,
    body: mapNestedBody(stmt, ctx, `${path}.body`),
  };
}

function mapFor(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionFor {
  const body = stmt.body ?? {};
  const over = ctx.requireRuntimeExpression(body["over"], "over");
  const asRaw = ctx.stripInterp(body["as"]);
  if (typeof asRaw !== "string" || asRaw.length === 0) {
    throw new Error(`${path}.as must be a non-empty identifier string`);
  }
  const indexRaw = ctx.stripInterp(body["index"]);
  const index =
    typeof indexRaw === "string" && indexRaw.length > 0 ? indexRaw : undefined;
  return {
    kind: "for",
    over,
    as: asRaw,
    ...(index !== undefined ? { index } : {}),
    body: mapNestedBody(stmt, ctx, `${path}.body`),
  };
}

function mapWhile(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionWhile {
  const body = stmt.body ?? {};
  const when = ctx.requireRuntimeExpression(body["when"], "when");
  return {
    kind: "while",
    when,
    body: mapNestedBody(stmt, ctx, `${path}.body`),
  };
}

function mapCatch(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionCatchMapped {
  const body = stmt.body ?? {};
  const asRaw = ctx.stripInterp(body["as"]);
  const as = typeof asRaw === "string" && asRaw.length > 0 ? asRaw : undefined;
  return {
    kind: "catch",
    ...(as !== undefined ? { as } : {}),
    body: mapNestedBody(stmt, ctx, `${path}.body`),
  };
}

function mapRaise(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionRaise {
  const body = stmt.body ?? {};
  const message = ctx.requireRuntimeExpression(body["message"], "message");
  return { kind: "raise", message };
}

function mapNestedFunction(
  stmt: ScannedFunctionStmt,
  ctx: HclMapContext,
  path: string,
): FunctionNested {
  if (!stmt.label) {
    throw new Error(
      `${path}: nested function requires a label (function "name" { … })`,
    );
  }
  const body = stmt.body ?? {};
  const returns = parseFunctionValueType(
    ctx.stripInterp(body["returns"]),
    `${path}.returns`,
    { allowVoid: true },
  );
  const mapped = mapNestedBody(stmt, ctx, `${path}.body`);
  validateParamLayout(mapped, stmt.label);
  return {
    kind: "function",
    name: stmt.label,
    returns,
    body: mapped,
  };
}

function validateParamLayout(
  body: ReadonlyArray<FunctionBodyItem>,
  label: string,
): void {
  let seenNonParam = false;
  let variadicIndex = -1;
  let paramCount = 0;
  for (const item of body) {
    if (item.kind === "param") {
      if (seenNonParam) {
        throw new Error(
          `function "${label}": param blocks must appear before other body statements`,
        );
      }
      if (variadicIndex !== -1) {
        throw new Error(
          `function "${label}": only the last param may be variadic`,
        );
      }
      if (item.variadic) variadicIndex = paramCount;
      paramCount += 1;
    } else {
      seenNonParam = true;
    }
  }
}

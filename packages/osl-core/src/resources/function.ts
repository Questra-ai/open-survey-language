import {
  TRANSLATION_FIELDS,
  type Translations,
} from "../shared/translations.ts";
import type { ValueType } from "../expressions/value-types.ts";
/**
 * `function` — named callable with typed params/returns and an imperative
 * HCL statement body. For logic that declarative resources cannot express;
 * excluded from generated language summaries (`agentVisible: false`).
 *
 * Value outcomes still belong on `compute`; use `function` for reusable
 * multi-step logic callable from expressions.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS, type Annotations } from "../shared/annotations.ts";
import { dynamicField } from "../shared/dynamic-fields.ts";
import { STANDARD_FUNCTIONS } from "../expressions/functions.ts";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
import {
  FunctionValueTypeSchema,
  formatFunctionValueType,
  functionValueTypeAssignable,
  parseFunctionValueType,
  type FunctionValueType,
} from "../shared/function-value-type.ts";
import type { ResourceKindSpec } from "./registry.ts";
import {
  FUNCTION_BODY_KEY,
  FunctionStatementSchema,
  type FunctionBodyCarrier,
  type FunctionBodyItem,
  type FunctionParam,
} from "./function-statements.ts";

const STANDARD_FUNCTION_NAMES = new Set(STANDARD_FUNCTIONS.map((f) => f.name));

export type FunctionResource = {
  kind: "function";
  name: Identifier;
  returns: FunctionValueType;
  body: FunctionBodyItem[];
  annotations?: Annotations;
  translations?: Translations;
};

export const FunctionResourceSchema: z.ZodType<FunctionResource> = dynamicField(
  z.object({
    kind: z.literal("function"),
    name: IdentifierSchema,
    returns: FunctionValueTypeSchema,
    body: z.array(FunctionStatementSchema),
    ...ANNOTATION_FIELDS,
    ...TRANSLATION_FIELDS,
  }),
  {
    kind: "specialized",
    hook: "resource.verify",
    reason:
      "Function statements require ordered local binding, control-flow and return-type verification.",
  },
);

export const functionKind: ResourceKindSpec<FunctionResource> = {
  kind: "function",
  schema: FunctionResourceSchema,
  description:
    "Named callable with typed params/returns and an imperative statement body. Use only for logic that declarative resources and expressions cannot express.",
  authoring: "named",
  agentVisible: false,
  exposes: { presented: false, value: false, answered: false },
  hclAttributes: { add: ["return"], omit: ["params"] },
  fromHcl(label, body, ctx) {
    if (!label) {
      throw new Error('function requires a label (function "Name" { … })');
    }
    if (body["when"] !== undefined) {
      throw new Error(
        `function "${label}" cannot declare root \`when\`; gate call sites instead`,
      );
    }
    const returns = parseFunctionValueType(
      ctx.stripInterp(body["returns"]),
      `function "${label}".returns`,
      { allowVoid: true },
    );

    const carrier = body as FunctionBodyCarrier;
    const mapped = carrier[FUNCTION_BODY_KEY];
    if (mapped === undefined) {
      throw new Error(
        `function "${label}" body was not assembled (internal parser error)`,
      );
    }

    validateParamLayout(mapped, label);
    return {
      kind: "function",
      name: label,
      returns,
      body: mapped,
    };
  },
  verify(resource, ctx) {
    // Register as a callable before checking the body so recursive calls work.
    ctx.scope.functions.set(resource.name, {
      name: resource.name,
      returns: resource.returns,
      params: collectParams(resource.body),
    });
    if (STANDARD_FUNCTION_NAMES.has(resource.name)) {
      ctx.emit({
        path: ctx.path,
        level: "medium",
        reason: `function "${resource.name}" collides with a built-in expression function of the same name`,
      });
    }
    // Also reserve the name so it doesn't collide with survey bindings.
    if (
      ctx.scope.declared.has(resource.name) &&
      ctx.scope.declared.get(resource.name) !== "function"
    ) {
      ctx.emit({
        path: ctx.path,
        level: "medium",
        reason: `function "${resource.name}" collides with a ${ctx.scope.declared.get(resource.name)} resource of the same name`,
      });
    }
    ctx.scope.declared.set(resource.name, "function");

    const localTypes = new Map<string, ValueType | undefined>();
    for (const param of collectParams(resource.body)) {
      localTypes.set(param.name, param.type);
    }

    verifyBody(
      resource.body,
      resource,
      ctx,
      localTypes,
      `${ctx.path}.body`,
      false,
    );

    if (resource.returns !== "void" && !bodyHasReturn(resource.body)) {
      ctx.emit({
        path: `${ctx.path}.returns`,
        level: "medium",
        reason: `function "${resource.name}" declares returns = ${formatFunctionValueType(resource.returns)} but has no return = … path`,
      });
    }
  },
};

export type FunctionCallableInfo = {
  name: Identifier;
  returns: FunctionValueType;
  params: FunctionParam[];
};

function collectParams(body: ReadonlyArray<FunctionBodyItem>): FunctionParam[] {
  const params: FunctionParam[] = [];
  for (const item of body) {
    if (item.kind === "param") params.push(item);
  }
  return params;
}

function validateParamLayout(
  body: ReadonlyArray<FunctionBodyItem>,
  label: string,
) {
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

function bodyHasReturn(body: ReadonlyArray<FunctionBodyItem>): boolean {
  for (const item of body) {
    if (item.kind === "return" && item.value !== undefined) return true;
    if (
      (item.kind === "if" ||
        item.kind === "elseif" ||
        item.kind === "else" ||
        item.kind === "for" ||
        item.kind === "while") &&
      bodyHasReturn(item.body)
    ) {
      return true;
    }
    if (item.kind === "try") {
      if (bodyHasReturn(item.body) || bodyHasReturn(item.catch.body)) {
        return true;
      }
    }
  }
  return false;
}

function verifyBody(
  body: ReadonlyArray<FunctionBodyItem>,
  resource: FunctionResource,
  ctx: Parameters<NonNullable<ResourceKindSpec<FunctionResource>["verify"]>>[1],
  localTypes: Map<string, ValueType | undefined>,
  path: string,
  inLoop: boolean,
  /** 0 = root function body; 1 = inside nested helper; >1 illegal. */
  nestDepth: number = 0,
): void {
  const checkType = (expr: string, path: string, expected: ValueType) =>
    ctx.checkExpressionType(
      expr,
      path,
      expected,
      new Map([...localTypes].map(([name, type]) => [name, type ?? "any"])),
    );
  const extras = new Set<string>(localTypes.keys());
  // Function name itself is callable from within.
  extras.add(resource.name);
  for (const [name] of ctx.scope.functions) {
    extras.add(name);
  }

  for (let i = 0; i < body.length; i++) {
    const item = body[i]!;
    const itemPath = `${path}[${i}]`;
    switch (item.kind) {
      case "param":
        // Already in localTypes from collectParams at root; nested params illegal.
        break;
      case "local": {
        if (localTypes.has(item.name) || ctx.scope.declared.has(item.name)) {
          if (localTypes.has(item.name)) {
            ctx.emit({
              path: itemPath,
              level: "medium",
              reason: `local "${item.name}" redeclares an existing binding in this function`,
            });
          }
        }
        if (item.value !== undefined) {
          ctx.checkExpressionScope(item.value, `${itemPath}.value`, extras);
          if (item.type) checkType(item.value, `${itemPath}.value`, item.type);
        }
        localTypes.set(
          item.name,
          item.type ??
            (item.value === undefined
              ? undefined
              : ctx.expressionType(
                  item.value,
                  new Map(
                    [...localTypes].map(([name, type]) => [
                      name,
                      type ?? "any",
                    ]),
                  ),
                )),
        );
        extras.add(item.name);
        break;
      }
      case "set": {
        for (const a of item.assignments) {
          if (!localTypes.has(a.name)) {
            ctx.emit({
              path: `${itemPath}.${a.name}`,
              level: "medium",
              reason: `set assigns unknown local "${a.name}" — declare it with local "…" first (survey resources cannot be assigned here)`,
            });
          } else if (
            ctx.scope.declared.has(a.name) &&
            !localTypes.has(a.name)
          ) {
            ctx.emit({
              path: `${itemPath}.${a.name}`,
              level: "medium",
              reason: `set cannot assign survey resource "${a.name}" — use compute for stored values`,
            });
          }
          ctx.checkExpressionScope(a.value, `${itemPath}.${a.name}`, extras);
          checkType(
            a.value,
            `${itemPath}.${a.name}`,
            localTypes.get(a.name) ?? "any",
          );
        }
        break;
      }
      case "return": {
        if (resource.returns === "void") {
          if (item.value !== undefined) {
            ctx.emit({
              path: itemPath,
              level: "medium",
              reason: `function "${resource.name}" returns void but return = provides a value`,
            });
          }
        } else if (item.value === undefined) {
          ctx.emit({
            path: itemPath,
            level: "medium",
            reason: `function "${resource.name}" returns ${formatFunctionValueType(resource.returns)} but return = has no value`,
          });
        } else {
          ctx.checkExpressionScope(item.value, `${itemPath}.value`, extras);
          checkType(item.value, `${itemPath}.value`, resource.returns);
        }
        break;
      }
      case "break":
      case "continue":
        if (!inLoop) {
          ctx.emit({
            path: itemPath,
            level: "medium",
            reason: `${item.kind} is only valid inside for / while`,
          });
        }
        break;
      case "call": {
        const signature = ctx.scope.functions.get(item.name);
        for (let ai = 0; ai < item.args.length; ai++) {
          ctx.checkExpressionScope(
            item.args[ai]!,
            `${itemPath}.args[${ai}]`,
            extras,
          );
          const param =
            signature?.params[ai] ??
            (signature?.params.at(-1)?.variadic
              ? signature.params.at(-1)
              : undefined);
          if (param)
            checkType(item.args[ai]!, `${itemPath}.args[${ai}]`, param.type);
        }
        break;
      }
      case "if":
      case "elseif": {
        ctx.checkExpressionScope(item.when, `${itemPath}.when`, extras);
        checkType(item.when, `${itemPath}.when`, "boolean");
        verifyBody(
          item.body,
          resource,
          ctx,
          new Map(localTypes),
          `${itemPath}.body`,
          inLoop,
          nestDepth,
        );
        break;
      }
      case "else": {
        verifyBody(
          item.body,
          resource,
          ctx,
          new Map(localTypes),
          `${itemPath}.body`,
          inLoop,
          nestDepth,
        );
        break;
      }
      case "for": {
        ctx.checkExpressionScope(item.over, `${itemPath}.over`, extras);
        checkType(item.over, `${itemPath}.over`, {
          type: "array",
          items: "any",
        });
        const loopLocals = new Map(localTypes);
        loopLocals.set(item.as, undefined);
        extras.add(item.as);
        if (item.index !== undefined) {
          loopLocals.set(item.index, "integer");
          extras.add(item.index);
        }
        verifyBody(
          item.body,
          resource,
          ctx,
          loopLocals,
          `${itemPath}.body`,
          true,
          nestDepth,
        );
        break;
      }
      case "while": {
        ctx.checkExpressionScope(item.when, `${itemPath}.when`, extras);
        checkType(item.when, `${itemPath}.when`, "boolean");
        verifyBody(
          item.body,
          resource,
          ctx,
          new Map(localTypes),
          `${itemPath}.body`,
          true,
          nestDepth,
        );
        break;
      }
      case "try": {
        verifyBody(
          item.body,
          resource,
          ctx,
          new Map(localTypes),
          `${itemPath}.body`,
          inLoop,
          nestDepth,
        );
        const catchLocals = new Map(localTypes);
        if (item.catch.as !== undefined) {
          catchLocals.set(item.catch.as, "any");
        }
        verifyBody(
          item.catch.body,
          resource,
          ctx,
          catchLocals,
          `${itemPath}.catch.body`,
          inLoop,
          nestDepth,
        );
        break;
      }
      case "raise": {
        ctx.checkExpressionScope(item.message, `${itemPath}.message`, extras);
        checkType(item.message, `${itemPath}.message`, "string");
        break;
      }
      case "function": {
        if (nestDepth >= 1) {
          ctx.emit({
            path: itemPath,
            level: "medium",
            reason: `nested function "${item.name}" cannot contain another nested function (max depth is root → one helper)`,
          });
        }
        const nestedParams = item.body.filter(
          (s): s is Extract<FunctionBodyItem, { kind: "param" }> =>
            s.kind === "param",
        );
        ctx.scope.functions.set(item.name, {
          name: item.name,
          returns: item.returns,
          params: nestedParams,
        });
        extras.add(item.name);

        const nestedLocals = new Map<string, ValueType | undefined>();
        for (const p of nestedParams) {
          nestedLocals.set(p.name, p.type);
        }
        // Verify nested body against the nested function's returns contract.
        const nestedAsResource: FunctionResource = {
          kind: "function",
          name: item.name,
          returns: item.returns,
          body: item.body,
        };
        verifyBody(
          item.body,
          nestedAsResource,
          ctx,
          nestedLocals,
          `${itemPath}.body`,
          false,
          nestDepth + 1,
        );
        if (item.returns !== "void" && !bodyHasReturn(item.body)) {
          ctx.emit({
            path: `${itemPath}.returns`,
            level: "medium",
            reason: `function "${item.name}" declares returns = ${formatFunctionValueType(item.returns)} but has no return = … path`,
          });
        }
        break;
      }
      default: {
        const _e: never = item;
        void _e;
      }
    }
  }
}

/** Used by expression call-site checks (re-export assignability helper). */
export { functionValueTypeAssignable, formatFunctionValueType };

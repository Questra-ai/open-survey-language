/**
 * Resource registry — the canonical contract every resource kind implements.
 *
 * Adding a new resource kind:
 *   1. Create `src/resources/<my-kind>.ts` exporting `<myKind>Kind` (a
 *      `ResourceKindSpec`) plus the resource's TS type.
 *   2. Register it in `src/resources/index.ts` by adding it to the
 *      `RESOURCE_KINDS` array and to the `Resource` union.
 *   See docs/adding-resources.md for input/output and editor coverage.
 *
 * The registry powers:
 *   - `ProgramSchema` (zod discriminated union derived from each kind's `schema`).
 *   - The HCL parser's dispatch (`parse-hcl/assemble.ts` calls `fromHcl`).
 *   - The verifier's per-kind rule pipeline (`verifier/index.ts` calls `verify`).
 *   - `hasName` / `exposesPresented` / `exposesValue` / `exposesAnswered`
 *     predicates (driven by `authoring` and `exposes`).
 *
 * All three downstream consumers (HCL parser, verifier, type predicates)
 * read this registry. Specialized output facts and HCL attribute overrides
 * are also owned here; the shared member catalog supplies descriptions/policy.
 */
import type { ResourceOutputs } from "./definition.ts";
import type { z } from "zod";
import type { OutputContract } from "../expressions/resource-types.ts";
import type { ResourceScopeIndex, ResourceScope } from "./scopes.ts";
import type {
  Choice,
  ChoiceEntriesSource,
  ChoiceSource,
  Confirmation,
  Constraint,
  DataType,
  Expression,
} from "../shared/index.ts";

// Forward reference to the resource union; resolved by `./index.ts`.
// Using `import('./index.ts')` keeps this module free of runtime cycles —
// the import is type-only.
type ResourceUnion = import("./index.ts").Resource;
export type { ResourceUnion as Resource };

// ---------------------------------------------------------------------------
// Verifier shared types
// ---------------------------------------------------------------------------

export type Finding = {
  path: string;
  level: "medium" | "low";
  reason: string;
  /**
   * A diagnostic code more specific than the level, such as
   * `condition-always-true`. Findings with a code are reported apart from
   * the other findings at the same path.
   */
  code?: string;
  /** Other resources responsible for this finding (e.g. a blocking terminate). */
  relatedPaths?: string[];
};

export type Scope = {
  quotaLimitProblems?: ReadonlyMap<import("./quota.ts").QuotaCell, string>;
  resourceScopes?: ResourceScopeIndex;
  resourceScope?: ResourceScope;
  /**
   * Names declared upstream in document order. The value is the resource's
   * `kind` so we can scope-check `<name>.value` / `.presented` against
   * what kind exposes which field.
   */
  declared: Map<string, ResourceUnion["kind"]>;
  /**
   * Declared `outcome` resources by name. Every field that names an outcome
   * resolves through `checkOutcomeReference` (`./outcome.ts`).
   */
  outcomes: Map<string, import("./outcome.ts").OutcomeResource>;
  /**
   * Set of every named resource in the program, regardless of declaration
   * order. Used by the `skip.to` check to distinguish a forward jump
   * to a target that EXISTS later in the program (legitimate, no finding)
   * from a jump to a target that exists nowhere (real bug).
   */
  allNames: Set<string>;
  /**
   * The loops whose body is being verified, innermost last. Inside a loop's
   * body, `<loop>.item` and `<loop>.index` mean the current pass.
   */
  enclosingLoops?: ReadonlySet<string>;
  /**
   * The `when` of the element being verified. Its top-level conjuncts guard
   * loop indexes in that element's other fields.
   */
  elementWhen?: string;
  /**
   * Choice values declared on each statically-choice-backed binding,
   * indexed by resource name. Used by the value-existence check to flag
   * expressions like `contains(S6.value, 5)` where `5` isn't a valid choice
   * value of `S6`. Only populated for resources whose choices are a literal
   * list (and `choiceList` resources, which always are). Choices produced by
   * an expression are computed at runtime and are skipped.
   */
  choiceValues: Map<string, ReadonlySet<string | number | boolean>>;
};

/**
 * Context passed to a kind's `verify` rule. The orchestrator assembles
 * this once per resource visit; rules use the `check*` methods rather
 * than calling into the verifier internals directly.
 */
export type VerifyContext = {
  scope: Scope;
  findings: Finding[];
  visited: Set<string>;
  path: string;

  /** Flag a finding at the supplied path. */
  emit(finding: Finding): void;
  /** Mark a path as visited (counts toward total nodes). */
  visit(path: string): void;

  /** Check that every identifier referenced in `expr` is in scope and exposes the accessed member. */
  checkExpressionScope(
    expr: Expression,
    path: string,
    extraBuiltins?: ReadonlySet<string>,
    /**
     * The field is a condition, such as `when`: its whole is read as true or
     * false, so `&&` and `||` there test and never choose a value.
     */
    condition?: boolean,
  ): void;
  /** Infer static possibilities in the current lexical scope; no runtime execution. */
  expressionType(
    expr: string,
    locals?: ReadonlyMap<
      string,
      import("../expressions/value-types.ts").ValueType
    >,
    implicitParameterType?: import("../expressions/value-types.ts").ValueType,
  ): import("../expressions/value-types.ts").ValueType;
  /** Check statically known produced values against a receiving contract. */
  checkExpressionType(
    expr: string,
    path: string,
    expected: import("../expressions/value-types.ts").ValueType,
    locals?: ReadonlyMap<
      string,
      import("../expressions/value-types.ts").ValueType
    >,
    implicitParameterType?: import("../expressions/value-types.ts").ValueType,
    /**
     * The field is a condition, such as `when` or a validation `expression`:
     * the host reads its whole as true or false, so it must be exactly that,
     * not null. A value of a declared true-or-false type, such as a `var`'s
     * expression, may still be null when unanswered.
     */
    condition?: boolean,
  ): void;
  /** Check `${ident}` interpolations in content resolve to declared bindings. */
  checkPipeReferences(content: string, path: string): void;
  /** Check content holds Markdown and only the HTML the language allows. */
  checkContentMarkup(content: string, path: string): void;
  /** Recurse into a DataType (choice questions and grids) checking its choices, rows and columns. */
  visitDataType(type: DataType, path: string, selfRefName?: string): void;
  /** Recurse into a list of resources (used by forEach to descend into its body). */
  visitResources(resources: ResourceUnion[], parentPath: string): void;
};

// ---------------------------------------------------------------------------
// HCL map context
// ---------------------------------------------------------------------------

/**
 * Helpers passed to a kind's `fromHcl` mapper. The orchestrator
 * (`parse-hcl/assemble.ts`) constructs this once per program and threads
 * it through every resource. Pure functions only — no side effects.
 */
export type HclMapContext = {
  isObject(v: unknown): v is Record<string, unknown>;
  toNumber(v: unknown): number | undefined;
  stripInterp(v: unknown): unknown;
  mapValue(v: unknown): unknown;

  unwrapRuntimeExpression(raw: unknown, attr: string): Expression | undefined;
  requireRuntimeExpression(raw: unknown, attr: string): Expression;
  /**
   * Read a Content-typed attribute (Markdown with `${...}` template slots).
   * Returns the raw template-bearing string verbatim — no interpolation
   * stripping, no escaping.
   */
  readContent(raw: unknown): string | undefined;
  /**
   * Read a plain-text attribute: literal text, never piped. Decodes the HCL
   * escapes and refuses an interpolation, a directive or a bare expression.
   * A value that is not a string is returned as it is.
   */
  readPlainText(raw: unknown, attribute: string): unknown;
  /**
   * Read a `pattern`: literal text. Decodes the HCL escapes and refuses an
   * interpolation, a directive or a bare expression.
   */
  readPattern(raw: unknown): unknown;
  /**
   * The source of the bare expression a value is (`value = city.value`),
   * or undefined for a value written as it is.
   */
  bareExpression(raw: unknown): string | undefined;

  readElementFields(
    body: Record<string, unknown>,
  ): import("../shared/element-fields.ts").ElementFields;

  mapChoiceSource(raw: unknown): ChoiceSource;
  /** A literal list of choices and groups, or an expression. */
  mapChoiceEntries(
    raw: unknown,
    options: import("../parse-hcl/shared-mappers.ts").ChoiceEntriesOptions,
  ): ChoiceEntriesSource;
  mapChoice(raw: unknown): Choice;

  // Convenience pass-throughs for kinds that need raw shapes:
  asValidation(raw: unknown): Constraint[] | undefined;
  asConfirmation(raw: unknown): Confirmation[] | undefined;
};

// ---------------------------------------------------------------------------
// Resource kind spec
// ---------------------------------------------------------------------------

export type ResourceKindSpec<
  TResource extends { kind: string } = ResourceUnion,
> = {
  /** The discriminator value (e.g. `"radio"`, `"var"`). */
  kind: TResource["kind"];
  /** The zod schema for this resource. */
  schema: z.ZodType<TResource>;
  /** One-line summary; shown in the generated catalog and in editor hover. */
  description: string;
  /**
   * Authoring shape:
   *   - `anonymous`: `kind { ... }` (no label): `metadata`.
   *   - `named`: `kind "Name" { ... }` (labeled) — every other kind.
   */
  authoring: "anonymous" | "named";
  /**
   * Which runtime members the resource's name exposes inside expressions.
   *   - `presented`: `<name>.presented` is "execution reached this resource".
   *   - `value`: `<name>.value` is the answer or value.
   *   - `answered`: `<name>.answered` is "respondent submitted a value".
   */
  exposes: { presented: boolean; value: boolean; answered: boolean };
  /** Input binding: participates in shared input validation and tooling. */
  inputBinding?: true;
  /** Availability and list shape of each member, derived from `members`. */
  outputs: Readonly<Record<string, { available: boolean; array?: boolean }>>;
  /** Produced types owned by this resource, derived from `members`. */
  outputType: OutputContract<TResource>;
  /** The closed set of members an expression can read; `exposes` and `outputs` are derived from it. */
  members: ResourceOutputs<TResource>;
  /** Resource-local special encoding, using the shared HCL renderer. */
  toHcl?: (
    resource: TResource,
    context: {
      attribute(name: string, value: unknown): string;
      expression(name: string, source: string): string;
      block(parts: string[]): string;
    },
  ) => string;
  /** HCL-only attribute differences from the normalized schema. */
  hclAttributes?: { add?: readonly string[]; omit?: readonly string[] };
  /** HCL → IR mapping. */
  fromHcl: (
    label: string | undefined,
    body: Record<string, unknown>,
    ctx: HclMapContext,
  ) => TResource;
  /**
   * Verifier rule. Called by the verifier orchestrator for each resource
   * of this kind. Implementations should:
   *   1. Run kind-specific checks (calling `ctx.check*` methods).
   *   2. Update `ctx.scope` to reflect this resource's declarations
   *      (e.g. adding the name to `scope.declared`).
   *
   * Trivial kinds (e.g. `outcome`) may omit this — the
   * orchestrator falls back to a no-op + auto-declaration.
   */
  verify?: (resource: TResource, ctx: VerifyContext) => void;
};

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
  ChoiceSource,
  Constraint,
  ContestedAnnotations,
  DataType,
  Expression,
  ExternalSource,
  InputSpec,
  MatrixAnswer,
} from "../shared/index.ts";
import type { FunctionValueType } from "../shared/function-value-type.ts";
import type { Identifier } from "../shared/identifier.ts";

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
  /** Other resources responsible for this finding (e.g. a blocking terminate). */
  relatedPaths?: string[];
};

export type Scope = {
  resourceScopes?: ResourceScopeIndex;
  resourceScope?: ResourceScope;
  /**
   * Names declared upstream in document order. The value is the resource's
   * `kind` so we can scope-check `<name>.value` / `.presented` against
   * what kind exposes which field.
   */
  declared: Map<string, ResourceUnion["kind"]>;
  /**
   * Termination reason codes declared via `terminationReason` resources.
   * Every `terminate.code` is checked against this set; dangling refs are
   * surfaced as low-confidence findings.
   */
  terminationCodes: Set<string>;
  /**
   * Choice list names declared via `choiceList` resources. Every
   * `ChoiceSource` of kind `fromList` resolves its `listName` here.
   */
  choiceLists: Set<string>;
  /**
   * Set of every named resource in the program, regardless of declaration
   * order. Used by the `goto.target` check to distinguish a forward jump
   * to a target that EXISTS later in the program (legitimate, no finding)
   * from a jump to a target that exists nowhere (real bug).
   */
  allNames: Set<string>;
  /**
   * Resources declared inside a `forEach` body, indexed by the
   * immediately-enclosing loop name. Used by the expression scope check
   * to validate cross-boundary access of the form
   * `<loopName>.<bodyResourceName>` — which lifts a per-iteration body
   * binding to a `T[]` of length `iterations` for consumption from
   * outside the loop. Bare references (`Q1` from outside the loop) are
   * intentionally NOT in `declared`; the only way to read a loop-body
   * resource from outside is through this loop-namespaced form.
   *
   * Nested loops are kept flat: an inner loop's body items are indexed
   * under the inner loop's name. Cross-loop references must therefore
   * chain through each enclosing loop (`outerLoop.innerLoop` exposes
   * the inner loop's per-outer-iteration array; further drilling needs
   * a list comprehension `[for it in outerLoop.innerLoop : it.<prop>]`).
   */
  loopBodies: Map<string, Map<string, ResourceUnion["kind"]>>;
  /** Lexical iterator values, distinct from named forEach resources. */
  loopIterators?: ReadonlySet<string>;
  /**
   * Choice values declared on each statically-choice-backed binding,
   * indexed by resource name. Used by the value-existence check to flag
   * expressions like `contains(S6, 5)` where `5` isn't a valid choice
   * value of `S6`. Only populated for resources whose `ChoiceSource.kind`
   * is `static` (and `choiceList` resources, which carry a static items
   * list directly). `fromSelections` / `fromList` / `expression` sources are
   * skipped — `fromSelections` and `fromList` transitively borrow the upstream
   * source's choice set (whose own static index already validates), and
   * `expression` choice sources are computed at runtime.
   */
  choiceValues: Map<string, ReadonlySet<string | number | boolean>>;
  /**
   * The study-wide sample-size goal declared at `metadata.totalRespondents`,
   * if any. Quota buckets that use `maxPercent` / `minPercent` anchor their
   * percentages against this number; the verifier flags `*Percent` on a
   * bucket when this is undefined.
   */
  totalRespondents?: number;
  /**
   * User-declared `function` callables, keyed by name. Used by expression
   * call-site arity / return-type checks. Populated when a `function`
   * resource is verified (and pre-seeded for forward refs).
   */
  functions: Map<
    string,
    {
      name: Identifier;
      returns: FunctionValueType;
      params: ReadonlyArray<{
        name: Identifier;
        type: FunctionValueType;
        variadic?: boolean;
      }>;
    }
  >;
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
     * When set, a top-level call to a user `function` must return a type
     * assignable to this host type (e.g. `compute` binding type).
     */
    expectedFunctionReturn?: FunctionValueType,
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
  ): void;
  /** Check `${ident}` interpolations in HTML content resolve to declared bindings. */
  checkPipeReferences(content: string, path: string): void;
  /** Check HTML tags in content are balanced (paired open/close). */
  checkHtmlBalance(content: string, path: string): void;
  /** Recurse into a DataType (oneOf/manyOf/orderOf/matrix/experiment) checking its choices. */
  visitDataType(
    type: DataType,
    path: string,
    selfRefName?: string,
    choicePredicate?: "showIf" | "when",
  ): void;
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
   * Read a Content-typed attribute (HTML with `${...}` template slots).
   * Returns the raw template-bearing string verbatim — no interpolation
   * stripping, no escaping.
   */
  readContent(raw: unknown): string | undefined;

  readResourceTags(body: Record<string, unknown>): {
    section?: string;
    page?: string;
    slot?: "screener" | "main" | "closing";
    when?: Expression;
    label?: string;
    minDwellSeconds?: number;
  };
  readContested(body: Record<string, unknown>): {
    contested?: ContestedAnnotations;
  };

  mapChoiceSource(raw: unknown): ChoiceSource;
  mapChoice(raw: unknown): Choice;
  mapComputeChoice(raw: unknown): Choice;
  mapExternalSource(raw: unknown): ExternalSource;
  mapMatrixAnswer(raw: unknown): MatrixAnswer;

  // Convenience pass-throughs for kinds that need raw shapes:
  asInputSpec(raw: unknown): InputSpec | undefined;
  asValidation(raw: unknown): Constraint[] | undefined;
};

// ---------------------------------------------------------------------------
// Resource kind spec
// ---------------------------------------------------------------------------

export type ResourceKindSpec<
  TResource extends { kind: string } = ResourceUnion,
> = {
  /** The discriminator value (e.g. `"oneOf"`, `"compute"`). */
  kind: TResource["kind"];
  /** The zod schema for this resource. */
  schema: z.ZodType<TResource>;
  /** One-line summary; surfaces in docs and (eventually) LSP hovers. */
  description: string;
  /**
   * Authoring shape:
   *   - `anonymous`: `kind { ... }` (no label) — only `metadata` today.
   *   - `named`: `kind "Name" { ... }` (labeled) — every other kind.
   */
  authoring: "anonymous" | "named";
  /**
   * When `false`, omit this kind from `buildLanguageDigest()` so greenfield
   * programming agents do not invent it. Defaults to `true`.
   */
  agentVisible?: boolean;
  /**
   * Which runtime members the resource's name exposes inside expressions.
   *   - `presented`: `<name>.presented` is "execution reached this resource".
   *   - `value`: `<name>.value` is the bound value (or `<name>` directly).
   *   - `answered`: `<name>.answered` is "respondent submitted a value".
   */
  exposes: { presented: boolean; value: boolean; answered: boolean };
  /** Input binding: participates in shared input validation and tooling. */
  inputBinding?: true;
  /** Kind-specific expression outputs. Omission means unknown unless the member catalog closes applicability. */
  outputs?: Readonly<Record<string, { available?: boolean; array?: boolean }>>;
  /** Produced types owned by this resource; undefined means unresolved. */
  outputType?: OutputContract<TResource>;
  /** Opt in to rejecting expression members absent from this resource contract. */
  closedOutputs?: true;
  /** Canonical output declarations for migrated resources; legacy facts are derived. */
  members?: ResourceOutputs<TResource>;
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
   * Trivial kinds (e.g. `terminationReason`) may omit this — the
   * orchestrator falls back to a no-op + auto-declaration.
   */
  verify?: (resource: TResource, ctx: VerifyContext) => void;
};

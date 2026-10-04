/**
 * Expression member registry — answers "what attributes can I reference
 * on a binding inside an expression?"
 *
 * This is the canonical list. The verifier consults `EXPRESSION_MEMBERS`
 * to validate `<binding>.<prop>` accesses; downstream tooling (LSP
 * hovers, generated docs) reads the same list.
 *
 * To add a member: document it in `EXPRESSION_MEMBERS` and add kind-specific
 * facts to the owning resource specs (`outputs`). Update the
 * verifier's `expression-checks.ts` only if the new member needs special
 * resolution (most don't — the registry alone suffices).
 */
import type { Resource } from "../resources/registry.ts";

export type ExpressionMemberSpec = {
  /** Member name, e.g. `'value'`, `'presented'`, `'length'`. */
  name: string;
  /** `'property'` for `<x>.foo`; `'method'` for `<x>.foo(...)`. */
  kind: "property" | "method";
  /** Short human-readable description; surfaces in docs and LSP hovers. */
  description: string;
  /**
   * Predicate over a resource kind: returns `true` when the member is
   * defined on bindings of that kind. Used by the verifier to flag
   * `<x>.foo` accesses where `<x>`'s kind doesn't expose `.foo`.
   *
   * Returning `undefined` means "I don't know" — the verifier defers to
   * a permissive default (no finding emitted). Use this for members
   * whose applicability depends on the binding's DataType, not on its
   * resource kind (e.g. `.contains` only makes sense on manyOf/oneOf
   * answers, but the check happens elsewhere).
   */
  appliesToKind?: (kind: Resource["kind"]) => boolean | undefined;
  /**
   * Predicate over a resource kind: returns `true` when accessing this
   * member yields an ARRAY (e.g. `selected` on `manyOf`/`orderOf`).
   * The verifier uses this to flag the broadcast pattern
   * `<binding>.<arrayMember>.<prop>` and steer the author toward a
   * `[for it in <binding>.<arrayMember> : it.<prop>]` comprehension
   * instead.
   *
   * Returning `undefined` means "I don't know — don't flag". Members
   * that are always scalar (`value`, `presented`, `answered`) can omit
   * this field entirely.
   */
  returnsArrayOnKind?: (kind: Resource["kind"]) => boolean | undefined;
  /** Idiomatic example expression — used in generated docs. */
  example: string;
};

// The capability predicates are sourced from the resource registry — we
// avoid a parallel hardcoded list. The functions are shaped so they
// accept just the `kind` discriminator.
import {
  exposesAnswered,
  exposesPresented,
  exposesValue,
  getResourceKind,
  RESOURCE_KINDS,
} from "../resources/index.ts";

const exposesPresentedByKind = (kind: Resource["kind"]): boolean =>
  exposesPresented({ kind } as Resource);
const exposesValueByKind = (kind: Resource["kind"]): boolean =>
  exposesValue({ kind } as Resource);
const exposesAnsweredByKind = (kind: Resource["kind"]): boolean =>
  exposesAnswered({ kind } as Resource);

/** Compatibility bridge: per-kind output facts live beside schemas and mappers.
 * Undefined is deliberately not false: some outputs depend on the answer type.
 */
const outputAvailable =
  (name: string, closed = true) =>
  (kind: Resource["kind"]): boolean | undefined =>
    getResourceKind(kind)?.outputs?.[name]?.available ??
    (closed ? false : undefined);
const outputArray =
  (name: string) =>
  (kind: Resource["kind"]): boolean | undefined =>
    getResourceKind(kind)?.outputs?.[name]?.array;

const LEGACY_EXPRESSION_MEMBERS: ReadonlyArray<ExpressionMemberSpec> = [
  {
    name: "value",
    kind: "property",
    description:
      'The bound value of the resource. On `scalar` / `oneOf` inputs, `<X>.value` and bare `<X>` are interchangeable; the normalizer collapses them. On `videoResponse`, `.value` is the platform recording identifier (string). On `textHighlight`, `.value` is `{ [unitKey]: markerValue }` for highlighted units (1-based word index when `tokens.kind = "text"`, else choice values). Available on input bindings (`scalar` / `oneOf` / `manyOf` / `orderOf` / `matrix` / `cardSort` / `maxdiffPick` / `conjointPick` / `videoResponse` / `textHighlight`), `compute`, and `receive`.',
    appliesToKind: exposesValueByKind,
    example: "S2.value === 1",
  },
  {
    name: "presented",
    kind: "property",
    description:
      "True when execution reached this resource (the page rendered, the input was shown, or an external value was received). Used to gate downstream resources on whether an upstream one was visible. Available on runtime-presentable kinds.",
    appliesToKind: exposesPresentedByKind,
    example: "Q3.presented",
  },
  {
    name: "answered",
    kind: "property",
    description:
      "True when the respondent submitted or supplied a value for this binding (distinct from `.presented`, which is only that the resource ran). Available on input bindings and `receive`.",
    appliesToKind: exposesAnsweredByKind,
    example: "Q1.answered",
  },
  {
    name: "entryTrace",
    kind: "property",
    description:
      "On a supported choice `otherSpecify` follow-up with `entryTrace` enabled (scalar tracing is retired): ordered samples of character length taken while the respondent typed (`number[]`). Peak / max is derived with `max(<name>.entryTrace)` when a separate peak field is required — there is no first-class peak member.",
    appliesToKind: outputAvailable("entryTrace", false),
    returnsArrayOnKind: outputArray("entryTrace"),
    example: "max(QC1.entryTrace)",
  },
  {
    name: "selected",
    kind: "property",
    description:
      "The selected Choice for `oneOf`/`scalar` (a single Choice — `Q.selected.label` accesses its label), or `Choice[]` for `manyOf`/`orderOf` (the array of selected Choices in selection / rank order). Bare member access on the array form (`Q.selected.label` for a `manyOf`) is forbidden — use `[for c in Q.selected : c.label]` to extract a property from every selected choice. Lookup tables / per-choice attribute bags do not exist; model them as a separate derived `compute` whose `choice {}` blocks use `when = contains([...], Q.value)` predicates.",
    returnsArrayOnKind: outputArray("selected"),
    example:
      "Q1.selected.label  // oneOf — single Choice; for manyOf use [for c in Q1.selected : c.label]",
  },
  {
    name: "assigned",
    kind: "property",
    description:
      'The per-respondent assignment produced by a `sample` or `cross` resource. For sample the shape is `T[rounds][pickN]`; for cross it is `Tuple[tasksPerVersion][conceptsPerTask]`. The canonical iterator for `forEach` — wrap your per-screen ask (`maxdiffPick`, `conjointPick`, or any `oneOf` / etc.) in `forEach { over = <name>.assigned, as = "..." }` so the loop runs once per round and the inner ask sees the per-iteration `T[]`.',
    appliesToKind: outputAvailable("assigned"),
    returnsArrayOnKind: outputArray("assigned"),
    example:
      'forEach "claimsLoop" { over = claimSets.assigned, as = "claim"; maxdiffPick "Q1" { items = claim, ... } }',
  },
  {
    name: "most",
    kind: "property",
    description:
      'On a `maxdiffPick` ask, the item the respondent picked as "most" on this screen — a SINGLE entry of the same shape as the entries in the upstream `items` (typically the per-iteration `as` binding of an enclosing `forEach` over `<sample>.assigned`). When the sample\'s `items` are Choice-like records (`{ value, label, ... }`), `Q1.most` is one such record and `Q1.most.label` is the picked label. Read inside the body of the enclosing `forEach`. To get the array of picks across all screens from outside the loop, use `[for it in <loopName>.<askName> : it.most]` — returns the per-screen picks as a `T[]` of length `rounds`.',
    appliesToKind: outputAvailable("most"),
    returnsArrayOnKind: outputArray("most"),
    example: "Q1.most.label  // inside the enclosing forEach body",
  },
  {
    name: "least",
    kind: "property",
    description:
      'On a `maxdiffPick` ask, the item the respondent picked as "least" on this screen — a SINGLE entry of the same shape as the entries in the upstream `items`. When the sample\'s `items` are Choice-like records, `Q1.least.label` is the picked label. To get the array across all screens from outside the loop, use `[for it in <loopName>.<askName> : it.least]`.',
    appliesToKind: outputAvailable("least"),
    returnsArrayOnKind: outputArray("least"),
    example: "Q1.least.label  // inside the enclosing forEach body",
  },
  {
    name: "rows",
    kind: "property",
    description:
      "On a `matrix`, the static array of row Choices — `{ value, label, ... }` records sourced directly from the matrix's `rows` ChoiceSource. Carries NO respondent data; this is the static dimension list, not the answers. To read the respondent's answer for a row, index into `<matrix>.value[row.value]` (shape varies by `answer.kind` — scalar `ColValue|null` for `pickOne`, `ColValue[]` for `pickMany`, `Record<colValue, scalar>` for `rate`/`allocate`). Bare member access on the array (`Q.rows.value`) is forbidden — use `[for r in Q.rows : r.value]` or iterate via `forEach { over = Q.rows, as = \"row\" }`.",
    appliesToKind: outputAvailable("rows"),
    returnsArrayOnKind: outputArray("rows"),
    example:
      'forEach "loop" { over = [for r in Q2.rows : r if Q2.value[r.value] == 1] as = "row" ... }',
  },
  {
    name: "cols",
    kind: "property",
    description:
      'On a `matrix`, the static array of column Choices — `{ value, label, ... }` records sourced directly from the matrix\'s `cols` ChoiceSource. Mirror of `.rows`; carries NO respondent data. Use `[for c in Q.cols : c.label]` or iterate via `forEach { over = Q.cols, as = "col" }` instead of bare member access on the array.',
    appliesToKind: outputAvailable("cols"),
    returnsArrayOnKind: outputArray("cols"),
    example: "[for c in Q2.cols : c.label]",
  },
  {
    name: "answerCount",
    kind: "method",
    description:
      "On a `matrix`, the number of rows (statements) whose selected answer is the given column — mirrors Qualtrics `SelectedAnswerCount/<col>`. Argument is the column code. Contrast with per-row count `Q.row(n).value.length` (Qualtrics `SelectedChoicesCount/<row>`).",
    appliesToKind: outputAvailable("answerCount"),
    example: 'Q1.answerCount("1") < 1',
  },
  {
    name: "cards",
    kind: "property",
    description:
      "On a `cardSort`, the static array of card Choices — `{ value, label, ... }` records sourced from the card sort's `cards` ChoiceSource. Carries NO respondent data; read assignments through `<cardSort>.value[card.value]`.",
    appliesToKind: outputAvailable("cards"),
    returnsArrayOnKind: outputArray("cards"),
    example:
      '[for card in snackSort.cards : card if snackSort.value[card.value] == "healthy"]',
  },
  {
    name: "categories",
    kind: "property",
    description:
      "On a `cardSort`, the static array of category Choices — `{ value, label, ... }` records sourced from the card sort's `categories` ChoiceSource. Carries NO respondent data; use it for iteration or labels, not respondent answers.",
    appliesToKind: outputAvailable("categories"),
    returnsArrayOnKind: outputArray("categories"),
    example: "[for category in snackSort.categories : category.label]",
  },
  {
    name: "tokens",
    kind: "property",
    description:
      'On a `textHighlight`, the tokens axis. When `tokens.kind = "text"`, this is the authored passage object (`{ kind, text, unit? }`) — platforms expand `text` into word units at runtime. When `tokens.kind = "static"`, this is the explicit choice list. Carries NO respondent highlight data; read paints through `<textHighlight>.value[unitKey]`.',
    appliesToKind: outputAvailable("tokens"),
    example: 'Q4.tokens.kind == "text"',
  },
  {
    name: "markers",
    kind: "property",
    description:
      "On a `textHighlight`, the static array of marker pens — `{ value, label, color, ... }` records. Carries NO respondent data; use for iteration or labels. Each marker's `color` is the CSS paint used when that pen is active.",
    appliesToKind: outputAvailable("markers"),
    returnsArrayOnKind: outputArray("markers"),
    example: '[for m in Q4.markers : m if m.color == "#39B54A"]',
  },
  // ---------------------------------------------------------------------------
  // Asset members — exposed by the `image` / `video` / `audio` / `file`
  // resources. Authors render assets by interpolating these into HTML
  // attributes inside content fields:
  //   prompt = "<img src=\"${logo.source}\" alt=\"${logo.alt}\">"
  // The runtime substitutes the slot with the asset's resolved URI / metadata
  // (or, for pending sources, the canonical pending placeholder URI — so the
  // markup stays valid even before the bytes are provided).
  // ---------------------------------------------------------------------------
  {
    name: "source",
    kind: "property",
    description:
      'On an asset resource (`image` / `video` / `audio` / `file`), the resolved URI (a `questra://files/{id}`, `https://...`, or `data:...` URL for concrete sources, or the canonical `questra://pending/<name>` placeholder URI for pending sources). Drop into HTML `src` / `href` attributes inside content fields (`<img src="${logo.source}">`).',
    appliesToKind: outputAvailable("source"),
    example: '<img src="${logo.source}" alt="${logo.alt}">',
  },
  {
    name: "alt",
    kind: "property",
    description:
      "On an asset resource (`image` / `video` / `audio` / `file`), the accessibility text supplied at declaration. Empty string when omitted. Drop into the HTML `alt` attribute alongside `${name.source}`.",
    appliesToKind: outputAvailable("alt"),
    example: '<img src="${logo.source}" alt="${logo.alt}">',
  },
  {
    name: "mimeType",
    kind: "property",
    description:
      'On an asset resource (`image` / `video` / `audio` / `file`), the declared MIME type (e.g. `"image/png"`). Empty string when the source is pending and no MIME was declared. Useful for `<source type="${clip.mimeType}">` inside `<video>` / `<audio>` elements.',
    appliesToKind: outputAvailable("mimeType"),
    example: '<source src="${clip.source}" type="${clip.mimeType}">',
  },
  {
    name: "width",
    kind: "property",
    description:
      "On an asset resource (typically `image` / `video`), the declared pixel width (or `null` when omitted). Drop into the HTML `width` attribute.",
    appliesToKind: outputAvailable("width"),
    example: '<img src="${logo.source}" width="${logo.width}">',
  },
  {
    name: "height",
    kind: "property",
    description:
      "On an asset resource (typically `image` / `video`), the declared pixel height (or `null` when omitted). Drop into the HTML `height` attribute.",
    appliesToKind: outputAvailable("height"),
    example: '<img src="${logo.source}" height="${logo.height}">',
  },
  {
    name: "durationMs",
    kind: "property",
    description:
      "On an asset resource (typically `video` / `audio`), the declared duration in milliseconds (or `null` when omitted).",
    appliesToKind: outputAvailable("durationMs"),
    example: '<video src="${clip.source}" data-duration="${clip.durationMs}">',
  },
];

export const EXPRESSION_MEMBERS: ReadonlyArray<ExpressionMemberSpec> = [
  ...LEGACY_EXPRESSION_MEMBERS,
  ...Array.from(
    new Map(
      RESOURCE_KINDS.flatMap((resource) =>
        Object.entries(resource.members ?? {}).map(
          ([name, output]) =>
            [
              name,
              {
                name,
                kind: output.kind ?? "property",
                description: output.description,
                example: output.example,
                appliesToKind: (kind: Resource["kind"]) =>
                  getResourceKind(kind)?.outputs?.[name]?.available ?? false,
                returnsArrayOnKind: (kind: Resource["kind"]) =>
                  getResourceKind(kind)?.outputs?.[name]?.array,
              },
            ] as const,
        ),
      ),
    ).values(),
  ).filter(
    (member) =>
      !LEGACY_EXPRESSION_MEMBERS.some((old) => old.name === member.name),
  ),
];

/** One resource-aware view for docs, hosts and verifier, retaining legacy unknowns. */
export function resourceMembers(
  kind: Resource["kind"],
): readonly ExpressionMemberSpec[] {
  const resource = getResourceKind(kind);
  return EXPRESSION_MEMBERS.map((member) => {
    const own = resource?.members?.[member.name];
    return {
      ...member,
      ...(own
        ? {
            description: own.description,
            example: own.example,
            kind: own.kind ?? ("property" as const),
          }
        : {}),
      appliesToKind: () => resourceKindExposesMember(kind, member.name),
      returnsArrayOnKind: () =>
        own
          ? resource?.outputs?.[member.name]?.array
          : member.returnsArrayOnKind?.(kind),
    };
  });
}

const MEMBERS_BY_NAME: ReadonlyMap<string, ExpressionMemberSpec> = new Map(
  EXPRESSION_MEMBERS.map((m) => [m.name, m] as const),
);

export function getExpressionMember(
  name: string,
  kind?: Resource["kind"],
): ExpressionMemberSpec | undefined {
  return kind
    ? resourceMembers(kind).find((member) => member.name === name)
    : MEMBERS_BY_NAME.get(name);
}

/**
 * Used by the verifier: resolve whether `<r.kind>` exposes the given
 * member. Returns `undefined` for "don't know, don't flag" — preserving
 * the verifier's permissive default for members that aren't in the
 * registry or for members whose applicability depends on the data type
 * rather than the resource kind.
 */
export function resourceKindExposesMember(
  kind: Resource["kind"],
  member: string,
): boolean | undefined {
  const resource = getResourceKind(kind);
  if (resource?.members && Object.hasOwn(resource.members, member)) return true;
  if (resource?.closedOutputs) {
    if (member === "value" || member === "answered" || member === "presented")
      return resource.exposes[member];
    return resource.outputs?.[member]?.available === true;
  }
  const spec = MEMBERS_BY_NAME.get(member);
  if (!spec || !spec.appliesToKind) return undefined;
  return spec.appliesToKind(kind);
}

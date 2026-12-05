/**
 * Expression member registry: what an expression can read from an element.
 *
 * Every element kind declares its own closed `members` map beside its schema
 * (see `resources/definition.ts`). This module gathers those maps into one
 * list for the verifier, the language service and the generated reference.
 * A kind exposes exactly the members it declares; any other member is an
 * error.
 */
import type { Resource } from "../resources/registry.ts";

export type ExpressionMemberSpec = {
  /** Member name, e.g. `'value'`, `'presented'`, `'selected'`. */
  name: string;
  /** `'property'` for `<x>.foo`; `'method'` for `<x>.foo(...)`. */
  kind: "property" | "method";
  /** Short human-readable description; surfaces in docs and editor hovers. */
  description: string;
  /** Whether bindings of the kind have the member. */
  appliesToKind: (kind: Resource["kind"]) => boolean | undefined;
  /**
   * Whether reading the member on the kind yields a list (`selected` on
   * `checkbox`), so `<binding>.<member>.<prop>` would broadcast over it.
   * `undefined` when the shape depends on the element's own fields.
   */
  returnsArrayOnKind: (kind: Resource["kind"]) => boolean | undefined;
  /** Idiomatic example expression, used in generated docs. */
  example: string;
};

import { getResourceKind, RESOURCE_KINDS } from "../resources/index.ts";

/** Wording for a member several kinds share; each kind describes its own. */
const SHARED_SUMMARIES: Readonly<Record<string, string>> = {
  value:
    "The element's answer or value. An answer is always read through `.value`: the element's name on its own is the element, not its answer, so `Q1 == 1` and `contains(Q1, 1)` are errors.",
  presented: "Whether the element was shown to the respondent.",
  answered: "Whether an answer was submitted or a value supplied.",
  selected:
    "The picked choice or choices as records with their `value` and `label`. On a list, read a field of every record with a `for`: `[for c in Q1.selected : c.label]`.",
  elapsedSeconds:
    "Seconds spent on the page or on the screen showing the element, from render to submission across visits; null when it was not presented or its screen has not been submitted.",
};

export const EXPRESSION_MEMBERS: ReadonlyArray<ExpressionMemberSpec> = [
  ...new Set([
    ...Object.keys(SHARED_SUMMARIES),
    ...RESOURCE_KINDS.flatMap((resource) => Object.keys(resource.members)),
  ]),
].map((name) => {
  const owner = RESOURCE_KINDS.find((resource) =>
    Object.hasOwn(resource.members, name),
  )!;
  const own = owner.members[name]!;
  return {
    name,
    kind: own.kind ?? "property",
    description: SHARED_SUMMARIES[name] ?? own.description,
    example: own.example,
    appliesToKind: (kind: Resource["kind"]) =>
      resourceKindExposesMember(kind, name),
    returnsArrayOnKind: (kind: Resource["kind"]) =>
      getResourceKind(kind)?.outputs?.[name]?.array,
  };
});

/** Every member with the descriptions of one kind, for docs, hosts and the verifier. */
export function resourceMembers(
  kind: Resource["kind"],
): readonly ExpressionMemberSpec[] {
  const resource = getResourceKind(kind);
  return EXPRESSION_MEMBERS.map((member) => {
    const own = resource?.members[member.name];
    return own
      ? {
          ...member,
          description: own.description,
          example: own.example,
          kind: own.kind ?? ("property" as const),
        }
      : member;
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
 * Whether elements of `kind` have `member`. Every kind's member set is
 * closed; the result is `undefined` only for a kind that does not exist.
 */
export function resourceKindExposesMember(
  kind: Resource["kind"],
  member: string,
): boolean | undefined {
  const resource = getResourceKind(kind);
  return resource ? Object.hasOwn(resource.members, member) : undefined;
}

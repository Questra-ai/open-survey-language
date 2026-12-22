/**
 * `page` — one screen. Its elements are nested blocks inside it, shown
 * together. Nesting never changes how an element is referenced: names stay
 * flat, as they do inside a `group`.
 *
 * An element written outside any page is a page of its own, where it is
 * written.
 */
import { z } from "zod";
import { ANNOTATION_FIELDS, type Annotations } from "../shared/annotations.ts";
import { expressionField, type Expression } from "../shared/expression.ts";
import { type Identifier, IdentifierSchema } from "../shared/identifier.ts";
import { defineResource } from "./definition.ts";
import {
  hasNestedBody,
  lazyResourceSchema,
  readNestedBody,
} from "./nested-body.ts";
import type { Resource, ResourceKindSpec } from "./registry.ts";

/** What a page may hold directly: what a respondent sees on one screen. */
export const PAGE_BODY_KINDS: ReadonlySet<string> = new Set([
  "text",
  "number",
  "date",
  "time",
  "textList",
  "numberList",
  "radio",
  "checkbox",
  "rank",
  "radioGrid",
  "checkboxGrid",
  "numberGrid",
  "textGrid",
  "maxdiff",
  "conjoint",
  "recording",
  "textHighlight",
  "aiFollowUp",
  "custom",
  "display",
  "group",
  "var",
]);

/** @public */
export type PageResource = {
  kind: "page";
  name: Identifier;
  /** The elements on the page, in the order they are shown. */
  body: Resource[];
  /** The least time, in seconds, a respondent stays on the page. */
  minSeconds?: number;
  /** Whether respondents may return from or across this page; overrides enclosing group and metadata. */
  allowBack?: boolean;
  /** When false, the whole page is skipped. */
  when?: Expression;
  annotations?: Annotations;
};

/** @public */
export const PageResourceSchema = z
  .object({
    kind: z.literal("page"),
    name: IdentifierSchema,
    body: z.array(lazyResourceSchema),
    minSeconds: z.number().int().positive().optional(),
    allowBack: z.boolean().optional(),
    when: expressionField("boolean").optional(),
    ...ANNOTATION_FIELDS,
  })
  .strict() as z.ZodType<PageResource>;

export const pageKind: ResourceKindSpec<PageResource> =
  defineResource<PageResource>({
    kind: "page",
    schema: PageResourceSchema,
    authoring: "named",
    description:
      "One screen. Its elements are nested inside it and keep their own names; optional `minSeconds`, `allowBack` and `when`. Exposes `.elapsedSeconds`.",
    members: {
      elapsedSeconds: {
        schema: z.number().nonnegative().nullable(),
        description:
          "Seconds spent on this page from render to submission across visits; null when the page was not presented or has not been submitted.",
        example: "about.elapsedSeconds",
      },
    },
    fromHcl(name, body, ctx) {
      const minSeconds = ctx.toNumber(body["minSeconds"]);
      const when = ctx.unwrapRuntimeExpression(body["when"], "when");
      return {
        kind: "page",
        name: name!,
        body: readNestedBody(body),
        ...(minSeconds !== undefined ? { minSeconds } : {}),
        ...(body["allowBack"] !== undefined
          ? { allowBack: body["allowBack"] as boolean }
          : {}),
        ...(when !== undefined ? { when } : {}),
      };
    },
    verify(resource, ctx) {
      resource.body.forEach((child, i) => {
        if (child.kind !== "page" && !PAGE_BODY_KINDS.has(child.kind))
          ctx.emit({
            path: `${ctx.path}.body[${i}]`,
            level: "low",
            reason: `page "${resource.name}" cannot hold a ${child.kind}: a page holds questions, display, var and groups`,
          });
      });
      // A page is one screen: no page inside it, at any depth, and a group
      // inside it cannot set `allowBack` for only part of the screen.
      const nestedPages = (rs: Resource[], at: string): void =>
        rs.forEach((child, i) => {
          const path = `${at}[${i}]`;
          if (child.kind === "page")
            ctx.emit({
              path,
              level: "low",
              reason: `page "${child.name}" is inside page "${resource.name}"; a page cannot contain another page`,
            });
          else if (hasNestedBody(child)) {
            if (child.kind === "group" && child.allowBack !== undefined)
              ctx.emit({
                path: `${path}.allowBack`,
                level: "low",
                reason: `group "${child.name}" is inside page "${resource.name}": back-navigation applies to a whole screen, so write \`allowBack\` on the page instead`,
              });
            nestedPages(child.body, `${path}.body`);
          }
        });
      nestedPages(resource.body, `${ctx.path}.body`);
      // Names stay flat: the children's names belong to the enclosing scope.
      ctx.visitResources(resource.body, `${ctx.path}.body`);
      ctx.scope.declared.set(resource.name, "page");
    },
  });

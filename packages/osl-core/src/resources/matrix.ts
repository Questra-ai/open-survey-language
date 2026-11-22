import {
  arrayType,
  memberType,
  unanswered,
} from "../expressions/value-types.ts";
import { choiceSourceType, scalarType } from "../shared/answer-types.ts";
/**
 * `matrix` — grid input binding. Presents a prompt and a rows × cols grid;
 * the cell semantics are encoded in `answer` (pickOne / pickMany / rate /
 * allocate).
 *
 * Authored as:
 *   matrix "<Name>" {
 *     prompt = "..."
 *     rows   = { ... }
 *     cols   = { ... }
 *     answer = { kind = "rate", scalar = "integer" }
 *   }
 *
 * Accessor surface (see `expressions/members.ts`):
 *
 *   M.rows / M.cols  — static row / column Choices (no respondent data).
 *                      Each entry is `{ value, label, ... }`. Iterate via
 *                      `forEach { over = M.rows, as = "item" }` and read
 *                      the respondent's answer through `M.value[item.value]`.
 *   M.value          — the respondent's answers; shape varies by
 *                      `answer.kind` (see below).
 *   M.presented      — boolean: did the matrix render?
 *   M.answered       — boolean: did the respondent submit answers?
 *
 * `M.value` shape (discriminated by `answer.kind`):
 *
 *   pickOne   → { [rowValue]: ColValue | null }
 *               // null = row presented but unanswered (only when not required).
 *
 *   pickMany  → { [rowValue]: ColValue[] }
 *               // [] = row presented with no selections.
 *
 *   rate      → { [rowValue]: { [colValue]: number | boolean | null } }
 *               // independent scalar per cell; cell type from answer.scalar.
 *
 *   allocate  → { [rowValue]: { [colValue]: number } }
 *               // unallocated cells default to 0.
 *
 * Canonical access patterns:
 *
 *   M.value[row.value]                      → answer for row `row` (pickOne: ColValue|null;
 *                                              pickMany: ColValue[]; rate/allocate: cell record).
 *   M.value[row.value][col.value]            → cell scalar for rate / allocate.
 *   contains(M.value[row.value], colValue)   → "did row `row` select column `colValue`" (pickMany).
 */
import { z } from "zod";
import {
  ChoiceEntriesSourceSchema,
  type ChoiceEntriesSource,
} from "../shared/choice-source.ts";
import { ContentSchema, type Content } from "../shared/content.ts";
import { IdentifierSchema, type Identifier } from "../shared/identifier.ts";
import {
  INPUT_FIELDS,
  readInputFields,
  type InputFields,
} from "../shared/input-fields.ts";
import {
  MatrixAnswerSchema,
  type MatrixAnswer,
} from "../shared/matrix-answer.ts";
import {
  RESOURCE_TAG_FIELDS,
  type ResourceTags,
} from "../shared/resource-tags.ts";
import { verifyInputResourceCommon } from "../verifier/input-resource.ts";
import type { ResourceKindSpec } from "./registry.ts";

const EndLabelsSchema = z
  .object({
    row: z
      .object({
        left: ContentSchema.optional(),
        right: ContentSchema.optional(),
      })
      .optional(),
    col: z
      .object({
        top: ContentSchema.optional(),
        bottom: ContentSchema.optional(),
      })
      .optional(),
  })
  .optional();

type MatrixEndLabels = {
  row?: { left?: Content; right?: Content };
  col?: { top?: Content; bottom?: Content };
};

export const MatrixResourceSchema = z.object({
  kind: z.literal("matrix"),
  name: IdentifierSchema,
  rows: ChoiceEntriesSourceSchema,
  cols: ChoiceEntriesSourceSchema,
  answer: MatrixAnswerSchema,
  /** Bipolar end labels (e.g. "Strongly disagree" / "Strongly agree"). */
  endLabels: EndLabelsSchema,
  ...INPUT_FIELDS,
  ...RESOURCE_TAG_FIELDS,
});

export type MatrixResource = {
  kind: "matrix";
  name: Identifier;
  rows: ChoiceEntriesSource;
  cols: ChoiceEntriesSource;
  answer: MatrixAnswer;
  endLabels?: MatrixEndLabels;
} & InputFields &
  ResourceTags;

export const matrixKind: ResourceKindSpec<MatrixResource> & {
  inputBinding: true;
} = {
  kind: "matrix",
  schema: MatrixResourceSchema,
  description:
    "Grid input. Rows × cols with per-cell semantics encoded in `answer` (pickOne/pickMany/rate/allocate).",
  authoring: "named",
  exposes: { presented: true, value: true, answered: true },
  inputBinding: true,
  outputs: {
    rows: { available: true, array: true },
    cols: { available: true, array: true },
    answerCount: { available: true },
  },
  outputType(resource, member, ctx) {
    if (member === "rows" || member === "cols")
      return arrayType(choiceSourceType(resource[member], ctx));
    if (member === "answerCount") return "integer";
    if (member === "value") {
      const column = memberType(choiceSourceType(resource.cols, ctx), "value");
      const answer = resource.answer;
      const row =
        answer.kind === "pickOne"
          ? unanswered(column)
          : answer.kind === "pickMany"
            ? arrayType(column)
            : { type: "record" as const, values: scalarType(answer.scalar) };
      return unanswered({ type: "record", values: row });
    }
  },
  toHcl(resource, ctx) {
    return ctx.block(
      Object.entries(resource)
        .filter(
          ([key, value]) =>
            key !== "kind" && key !== "name" && value !== undefined,
        )
        .map(([key, value]) => {
          if (key !== "rows" && key !== "cols")
            return ctx.attribute(key, value);
          const axis = value as ChoiceEntriesSource;
          return axis.kind === "expression"
            ? ctx.expression(key, axis.expression)
            : ctx.attribute(key, axis.choices);
        }),
    );
  },
  fromHcl(label, body, ctx) {
    const name = label!;
    if (body["rows"] === undefined || body["cols"] === undefined) {
      throw new Error(`matrix "${name}" must declare \`rows\` and \`cols\``);
    }
    const answerRaw = body["answer"];
    if (!ctx.isObject(answerRaw)) {
      throw new Error(
        `matrix "${name}" must declare an \`answer = { kind = "...", ... }\` block`,
      );
    }
    const answer = ctx.mapMatrixAnswer(answerRaw);
    const endLabels = readEndLabels(body["endLabels"], ctx);
    return {
      kind: "matrix",
      name,
      ...readInputFields("matrix", name, body, ctx),
      rows: ctx.mapChoiceEntries(body["rows"], {
        owner: `matrix "${name}"`,
        attribute: "rows",
      }),
      cols: ctx.mapChoiceEntries(body["cols"], {
        owner: `matrix "${name}"`,
        attribute: "cols",
      }),
      answer,
      ...(endLabels !== undefined ? { endLabels } : {}),
      ...ctx.readResourceTags(body),
    };
  },
  verify(resource, ctx) {
    verifyInputResourceCommon(resource, ctx);
    ctx.visitDataType(
      {
        kind: "matrix",
        rows: resource.rows,
        cols: resource.cols,
        answer: resource.answer,
        ...(resource.endLabels !== undefined
          ? { endLabels: resource.endLabels }
          : {}),
      },
      ctx.path,
      resource.name,
    );
  },
};

function readEndLabels(
  raw: unknown,
  ctx: {
    isObject: (v: unknown) => v is Record<string, unknown>;
    readContent: (v: unknown) => string | undefined;
  },
): MatrixEndLabels | undefined {
  if (!ctx.isObject(raw)) return undefined;
  const out: MatrixEndLabels = {};
  const row = raw["row"];
  if (ctx.isObject(row)) {
    const part: { left?: string; right?: string } = {};
    if (row["left"] !== undefined) part.left = ctx.readContent(row["left"]);
    if (row["right"] !== undefined) part.right = ctx.readContent(row["right"]);
    if (Object.keys(part).length > 0) out.row = part;
  }
  const col = raw["col"];
  if (ctx.isObject(col)) {
    const part: { top?: string; bottom?: string } = {};
    if (col["top"] !== undefined) part.top = ctx.readContent(col["top"]);
    if (col["bottom"] !== undefined)
      part.bottom = ctx.readContent(col["bottom"]);
    if (Object.keys(part).length > 0) out.col = part;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

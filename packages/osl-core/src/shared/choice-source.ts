/**
 * Choice sources — where a list of choices comes from. `choices` is a literal
 * list or an expression, nothing else:
 *
 *   - `static`: the list as written (`choices = [{ value, label }, ...]`).
 *   - `expression`: any expression that evaluates to a list of choices, such
 *     as `brands.choices`, `Q1.selected` or
 *     `concat(Q7.shown, [{ value = 97, label = "None of them" }])`.
 *
 * `ChoiceEntriesSource` is the form questions use, whose literal list may
 * hold groups. `ChoiceSource` is the flat form, a list of choices only.
 */
import { z } from "zod";
import {
  ChoiceSchema,
  choiceEntriesSchema,
  writtenListSchema,
  type Choice,
  type ChoiceEntry,
} from "./choice.ts";
import { expressionField, type Expression } from "./expression.ts";

/**
 * A literal list or an expression, for the given list schema. An expression
 * is checked against the list's written form, so a literal entry inside it
 * accepts exactly what a literal list accepts.
 */
export function choiceSourceSchema<L extends z.ZodType>(list: L) {
  return z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("static"), choices: list }),
    z.object({
      kind: z.literal("expression"),
      /** Must evaluate to a list of choices. */
      expression: expressionField(writtenListSchema(list)),
    }),
  ]);
}

/** A flat list of choices, written out or produced by an expression. */
export const ChoiceSourceSchema = choiceSourceSchema(z.array(ChoiceSchema));
export type ChoiceSource =
  | { kind: "static"; choices: Choice[] }
  | { kind: "expression"; expression: Expression };

/** A list of choices and groups, written out or produced by an expression. */
export const ChoiceEntriesSourceSchema = choiceSourceSchema(
  choiceEntriesSchema(ChoiceSchema, "choice list"),
);
export type ChoiceEntriesSource =
  | { kind: "static"; choices: ChoiceEntry[] }
  | { kind: "expression"; expression: Expression };

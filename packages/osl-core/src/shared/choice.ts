import { z } from "zod";
import { ContentSchema } from "./content.ts";
import { expressionField } from "./expression.ts";
import { IdentifierSchema } from "./identifier.ts";

/**
 * Choice value — used in expressions AND as the dataset export code.
 *
 * - Strings can be any string. In an expression a string value is a
 *   quoted string: `contains(S5.value, "yogurt")`,
 *   `contains(S5.value, "Semi-retired")`.
 * - Numbers are referenced as numeric literals: `S2.value == 6`.
 * - Booleans are referenced as `true` / `false`.
 *
 * One field replaces the prior `name` + `value` pair. The dataset code IS
 * the in-program identifier — no shadow naming.
 */
export const ChoiceValueSchema = z.union([z.string(), z.number(), z.boolean()]);
export type ChoiceValue = z.infer<typeof ChoiceValueSchema>;

/**
 * Choice-level terminate: picking the choice ends the survey. Written
 * `terminate = true`, or `terminate = { outcome = nonBuyer, message = "…" }`
 * with both fields optional; `true` is the record with neither. Without an
 * `outcome` the exit ends with the built-in outcome `screenOut`. `message`
 * replaces the outcome's closing message, or the default one in
 * `metadata.defaultOutcomes`, for this exit and is translated, addressed
 * under the choice (`choices.<value>.terminate.message`).
 */
export const ChoiceTerminateSchema = z
  .object({
    /** The outcome the survey ends with, by name; `screenOut` when omitted. */
    outcome: IdentifierSchema.optional(),
    /** Replaces the outcome's closing message for this exit. Translatable. */
    message: ContentSchema.optional(),
  })
  .strict();
export type ChoiceTerminate = z.infer<typeof ChoiceTerminateSchema>;

/**
 * Choice-level otherSpecify flag. Optional `prompt` is the sub-prompt
 * shown above the free-text input. The write-in must be filled in when the
 * choice is picked unless `required` is `false`.
 */
export const ChoiceOtherSpecifySchema = z
  .object({
    prompt: ContentSchema.optional(),
    /** `false` makes the write-in optional; omitted or `true`, nonempty text is required when this choice is selected. */
    required: z.boolean().optional(),
  })
  .strict();
export type ChoiceOtherSpecify = z.infer<typeof ChoiceOtherSpecifySchema>;

export const ChoiceSchema = z.object({
  /**
   * The canonical identity of this choice — used in expressions, in the
   * dataset codeframe, and as the source-of-truth reference everywhere.
   */
  value: ChoiceValueSchema,
  label: ContentSchema,
  /** Keeps this choice in its written position when its list is reordered. */
  locked: z.literal(true).optional(),
  /** In a multi-select, selecting this choice clears all others. */
  exclusive: z.literal(true).optional(),
  /** Ends the survey when selected. See `ChoiceTerminate`. */
  terminate: ChoiceTerminateSchema.optional(),
  /** Surfaces a free-text follow-up input. See `ChoiceOtherSpecify`. */
  otherSpecify: ChoiceOtherSpecifySchema.optional(),
  /** Shows the choice only while true. */
  when: expressionField("boolean").optional(),
});
export type Choice = z.infer<typeof ChoiceSchema>;

/**
 * How a list of choices is ordered for each respondent:
 *
 *   - `shuffle`: a random order chosen for each respondent;
 *   - `alphabetical`: sorted by the labels the respondent reads, in the
 *     language they are taking the survey in;
 *   - `rotate`: the written order, starting from an entry chosen for each
 *     respondent and wrapping around (A B C D may be C D A B);
 *   - `flip`: the written order or fully reversed, chosen for each respondent.
 *
 * It applies to the list it is written on: a question's `order` arranges its
 * top-level entries (a group moves as one unit) and a group's `order`
 * arranges only that group's choices. Locked entries keep their written
 * position and the others are arranged in the remaining positions. Whether
 * a respondent who goes back sees the same order is up to the host; an order
 * stored in a `var` or `pick` is kept.
 */
export const ChoiceOrderSchema = z.enum([
  "shuffle",
  "alphabetical",
  "rotate",
  "flip",
]);
export type ChoiceOrder = z.infer<typeof ChoiceOrderSchema>;

/** A group entry for the given choice shape: `{ key, label, order?, locked?, choices }`. */
export function choiceGroupSchema<C extends z.ZodType>(choice: C) {
  return z
    .object({
      /** Stable key; addresses the group's heading in a translation file. */
      key: IdentifierSchema,
      /** The group's visible heading. */
      label: ContentSchema,
      /** Order of this group's own choices; nothing is inherited from the question. */
      order: ChoiceOrderSchema.optional(),
      /** Keeps the group in its written position when the question is reordered. */
      locked: z.literal(true).optional(),
      choices: z.array(choice).min(1),
    })
    .strict();
}

export const ChoiceGroupSchema = choiceGroupSchema(ChoiceSchema);
export type ChoiceGroup = z.infer<typeof ChoiceGroupSchema>;

/** A list entry: a choice (it has a `value`) or a group of choices. */
export const ChoiceEntrySchema = z.union([ChoiceGroupSchema, ChoiceSchema]);
export type ChoiceEntry = Choice | ChoiceGroup;

type GroupOf<C> = { key: string; choices: C[] };

export function isChoiceGroup<C, G extends GroupOf<C>>(
  entry: C | G,
): entry is G {
  return (
    typeof entry === "object" &&
    entry !== null &&
    "key" in entry &&
    Array.isArray((entry as { choices?: unknown }).choices)
  );
}

/** Every choice of a list in written order, groups opened in place. */
export function flattenChoices<C>(entries: ReadonlyArray<C | GroupOf<C>>): C[] {
  return entries.flatMap((entry) =>
    isChoiceGroup<C, GroupOf<C>>(entry) ? entry.choices : [entry],
  );
}

/**
 * Map every choice of a list, keeping groups. `null` drops a choice; a group
 * left with no choices is dropped.
 */
export function mapChoiceEntries<C, G extends GroupOf<C>>(
  entries: ReadonlyArray<C | G>,
  fn: (choice: C) => C | null,
): Array<C | G> {
  const out: Array<C | G> = [];
  for (const entry of entries) {
    if (isChoiceGroup<C, G>(entry)) {
      const choices = entry.choices
        .map(fn)
        .filter((choice): choice is C => choice !== null);
      if (choices.length) out.push({ ...entry, choices });
    } else {
      const mapped = fn(entry);
      if (mapped !== null) out.push(mapped);
    }
  }
  return out;
}

/**
 * How each choice setting is written, in a literal list and in a list
 * expression alike: a flag is `true` or `false`, `otherSpecify` and
 * `terminate` are `true`, `false` or their record, and inside an expression a
 * `when` is the condition's boolean. The normalized form keeps only what is
 * on (`locked: true`, `otherSpecify: {}`, `terminate: {}`).
 *
 * This is the one definition of a setting's type: a literal entry inside a
 * list expression is checked against it, and a list an element produces
 * (`brands.choices`, `Q1.shown`, a grid's `rows`) is typed with it.
 */
export const WRITTEN_SETTINGS: Readonly<Record<string, z.ZodType>> = {
  locked: z.boolean(),
  exclusive: z.boolean(),
  when: z.boolean(),
  otherSpecify: z.union([z.boolean(), ChoiceOtherSpecifySchema]),
  terminate: z.union([z.boolean(), ChoiceTerminateSchema]),
};

/** The settings a choice shape has, in their written form. */
function writtenSettings(shape: Readonly<Record<string, unknown>>) {
  return Object.fromEntries(
    Object.entries(WRITTEN_SETTINGS)
      .filter(([key]) => Object.hasOwn(shape, key))
      .map(([key, schema]) => [key, schema.optional()]),
  );
}

/** Written forms of list schemas, by the normalized list schema. */
const WRITTEN_LISTS = new WeakMap<z.ZodType, z.ZodType>();

/**
 * The written form of a list of choices: what a literal entry inside a list
 * expression may be, such as the "None of them" in
 * `concat(Q7.shown, [{ value = 97, label = "None of them", terminate = true }])`.
 * It accepts exactly what a literal list accepts. A list with no written
 * form of its own is written as it is normalized.
 */
export function writtenListSchema(list: z.ZodType): z.ZodType {
  return WRITTEN_LISTS.get(list) ?? list;
}

function entriesSchema<C extends z.ZodType, G extends z.ZodType>(
  choice: C,
  group: G,
  owner: string,
) {
  return z.array(z.union([group, choice])).superRefine((entries, ctx) => {
    const values = new Set<string>();
    const keys = new Set<string>();
    (entries as ChoiceEntry[]).forEach((entry, i) => {
      const choices: Array<readonly [Choice, (string | number)[]]> = [];
      if (isChoiceGroup<Choice, ChoiceGroup>(entry)) {
        if (keys.has(entry.key))
          ctx.addIssue({
            code: "custom",
            path: [i, "key"],
            message: `${owner} group keys must be unique`,
          });
        keys.add(entry.key);
        entry.choices.forEach((choice, j) =>
          choices.push([choice, [i, "choices", j]]),
        );
      } else choices.push([entry, [i]]);
      for (const [choice, path] of choices) {
        const key = `${typeof choice.value}:${JSON.stringify(choice.value)}`;
        if (values.has(key))
          ctx.addIssue({
            code: "custom",
            path: [...path, "value"],
            message: `${owner} choice values must be unique by type and value`,
          });
        values.add(key);
      }
    });
  });
}

/**
 * The list form of `choices`: entries that are choices or groups, with choice
 * values unique by type and value across the whole list and group keys unique.
 */
export function choiceEntriesSchema<C extends z.ZodType<Choice>>(
  choice: C,
  owner: string,
) {
  const list = entriesSchema(choice, choiceGroupSchema(choice), owner);
  if (choice instanceof z.ZodObject) {
    const written = choice.extend(writtenSettings(choice.shape));
    const group = choiceGroupSchema(written);
    WRITTEN_LISTS.set(
      list,
      entriesSchema(written, group.extend(writtenSettings(group.shape)), owner),
    );
  }
  return list;
}

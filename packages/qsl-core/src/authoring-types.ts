import {
  schemas,
  type ChoiceValue,
  type Field,
  type OneOf,
  type ManyOf,
  type Resource,
} from "./schema";
import type { Block, Span } from "./source";
import type { Diagnostic } from "./compiler";

export interface AnswerBinding extends Span {
  name: string;
  kind: "oneOf" | "manyOf";
  shape: "scalar" | "array";
  values: ChoiceValue[];
  nullable: boolean;
}
export interface SelectionSource {
  kind: "fromSelections";
  sourceName: string;
  order?: "sourceOrder" | "docOrder";
}
export interface TerminationReason {
  kind: "terminationReason";
  name: string;
  disposition: "complete" | "screenOut" | "overQuota";
  label?: string;
}
export interface Terminate {
  kind: "terminate";
  name: string;
  code: string;
  when?: string;
  message?: string;
}
export type AuthoringSelection =
  | (Omit<OneOf, "choices"> & {
      choices: OneOf["choices"] | SelectionSource;
      when?: string;
    })
  | (Omit<ManyOf, "choices"> & {
      choices: ManyOf["choices"] | SelectionSource;
      when?: string;
    });
export type AuthoringResource =
  | Exclude<Resource, OneOf | ManyOf>
  | AuthoringSelection
  | TerminationReason
  | Terminate;
/** Deliberately not a Program: execution requires the startup compiler and path checks. */
export interface AuthoringDefinition {
  profile: "qsl-authoring";
  resources: AuthoringResource[];
  bindings: Record<
    string,
    Pick<AnswerBinding, "shape" | "values" | "nullable">
  >;
}
export interface AuthoringAnalysis {
  blocks: Block[];
  diagnostics: Diagnostic[];
  definition?: AuthoringDefinition;
}
const when: Field = {
  description:
    "Boolean predicate over earlier answers. Supports .value, .answered, ==, !=, &&, ||, ! and contains(array, literal). Checked at startup and executed by the demo server.",
  insertText: "when = ${1:Eligible}.value == ${2:true}",
};
export const authoringSchemas: Record<
  string,
  { description: string; fields: Record<string, Field> }
> = {
  ...schemas,
  oneOf: {
    ...schemas.oneOf,
    fields: {
      ...schemas.oneOf.fields,
      when,
      prompt: {
        ...schemas.oneOf.fields.prompt!,
        description:
          "Question text with scalar ${Earlier.value}, ${Earlier.selected.label} or ${Earlier.answered} slots. References must precede this input; server resolves plain text.",
      },
      instructions: {
        ...schemas.oneOf.fields.instructions!,
        description:
          "Guidance text with the same checked scalar piping slots as prompt.",
      },
      choices: {
        ...schemas.oneOf.fields.choices!,
        description:
          "Literal static choices, or fromSelections referencing an earlier manyOf. Inherited typed codes are checked statically; the server resolves the respondent subset.",
      },
    },
  },
  manyOf: {
    ...schemas.manyOf,
    fields: {
      ...schemas.manyOf.fields,
      when,
      prompt: {
        ...schemas.manyOf.fields.prompt!,
        description:
          "Question text with checked earlier scalar answer slots, e.g. ${Q1.selected.label}.",
      },
    },
  },
  terminationReason: {
    description:
      "Canonical termination reason declaration; disposition controls the terminal packet.",
    fields: {
      disposition: {
        description:
          "Required by this bounded authoring profile: complete, screenOut or overQuota.",
        insertText: 'disposition = "${1|screenOut,complete,overQuota|}"',
        required: true,
      },
      label: {
        description: "Optional literal label for the reason.",
        insertText: 'label = "${1:Not eligible}"',
      },
    },
  },
  terminate: {
    description:
      "Named termination declaration. References a declared terminationReason; an optional when predicate must be boolean.",
    fields: {
      code: {
        description: "Quoted name of a declared terminationReason.",
        insertText: 'code = "${1:ineligible}"',
        required: true,
      },
      when,
      message: {
        description:
          "Optional literal closing message. No interpolation in this bounded profile.",
        insertText: 'message = "${1:Thank you for your time.}"',
      },
    },
  },
};
export function bindingType(
  b: Pick<AnswerBinding, "shape" | "values" | "nullable">,
): string {
  const domain =
    b.values.map((v) => JSON.stringify(v)).join(" | ") || "unknown";
  return (
    (b.shape === "array" ? `Array<${domain}>` : domain) +
    (b.nullable ? " | null" : "")
  );
}

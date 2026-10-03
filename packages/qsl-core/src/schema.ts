export type ChoiceValue = string | number | boolean;
export interface Choice {
  value: ChoiceValue;
  label: string;
  exclusive?: boolean;
  /** Canonical choice termination, checked by the connected compiler. */
  terminate?: { code: string; message?: string };
}
export interface Metadata {
  kind: "metadata";
  name: string;
  locale: string;
}
export interface InputFields {
  name: string;
  prompt: string;
  instructions?: string;
  optional?: boolean;
  section?: string;
  page?: string;
  /** Teaching extension: inert presentation hints, not production ResourceTags. */
  tags?: string[];
}
export interface OneOf extends InputFields {
  kind: "oneOf";
  choices: { kind: "static"; choices: Choice[] };
}
export interface ManyOf extends InputFields {
  kind: "manyOf";
  choices: { kind: "static"; choices: Choice[] };
  min?: number;
  max?: number;
}
export interface MaxdiffAnswer {
  most: ChoiceValue;
  least: ChoiceValue;
}
export interface ConjointAnswer {
  profileId: string | null;
}
export interface ConjointAttribute {
  name: string;
  label: string;
  levels: { value: ChoiceValue; label: string }[];
}
export interface Profile {
  id: string;
  label: string;
  values: Record<string, ChoiceValue>;
}
export interface MaxdiffPick extends InputFields {
  kind: "maxdiffPick";
  items: { value: ChoiceValue; label: string }[];
  leftLabel: string;
  rightLabel: string;
}
export interface ConjointPick extends InputFields {
  kind: "conjointPick";
  attributes: ConjointAttribute[];
  profiles: Profile[];
  includeNoneOption: boolean;
  noneLabel?: string;
  display: "card" | "table";
}
export interface Matrix extends InputFields {
  kind: "matrix";
  rows: { kind: "static"; choices: { value: string; label: string }[] };
  cols: { kind: "static"; choices: { value: ChoiceValue; label: string }[] };
  answer: { kind: "pickOne" };
}
export type MatrixAnswer = Record<string, ChoiceValue | null>;
export type Question = OneOf | ManyOf | MaxdiffPick | ConjointPick | Matrix;
export type Resource = Metadata | Question;
export type Program = Resource[];
export type Answer<Q extends Question> = Q extends OneOf
  ? ChoiceValue
  : Q extends ManyOf
    ? ChoiceValue[]
    : Q extends MaxdiffPick
      ? MaxdiffAnswer
      : Q extends Matrix
        ? MatrixAnswer
        : ConjointAnswer;

export interface Field {
  description: string;
  insertText: string;
  required?: boolean;
}
const common: Record<string, Field> = {
  tags: {
    description:
      "Teaching-only list of inert presentation strings. presentation:swipe-cards requests a compatible renderer; unknown tags do nothing. Never code or validation rules.",
    insertText: 'tags = ["${1:presentation:swipe-cards}"]',
  },
  prompt: {
    description:
      "Respondent-facing question text. Literal string in this lesson.",
    insertText: 'prompt = "${1:Your question?}"',
    required: true,
  },
  choices: {
    description:
      "Static choices. Every value is a stable string, number or boolean code; label is display text.",
    insertText:
      'choices = [\n  { value = ${1:1}, label = "${2:First option}" },\n  { value = ${3:2}, label = "${4:Second option}" }\n]',
    required: true,
  },
  instructions: {
    description: "Optional respondent-facing answering guidance.",
    insertText: 'instructions = "${1:Choose an option.}"',
  },
  optional: {
    description:
      "Boolean. Inputs require a response by default; true permits no answer.",
    insertText: "optional = ${1|true,false|}",
  },
  section: {
    description: "Plain grouping label. Does not create a nested block.",
    insertText: 'section = "${1:main}"',
  },
  page: {
    description:
      "Plain page label. The teaching runtime presents one question per step.",
    insertText: 'page = "${1:page1}"',
  },
};
const { choices: _choices, ...inputFields } = common;
export const schemas: Record<
  Resource["kind"],
  { description: string; fields: Record<string, Field> }
> = {
  matrix: {
    description:
      "Single choice per stable row: answer is a row-ID-to-column-value map. Literal pickOne subset; server owns requiredness and offered values.",
    fields: {
      ...inputFields,
      rows: {
        description:
          "1–20 stable string row IDs and literal labels, in authored order.",
        insertText:
          'rows = [{ value = "${1:row_a}", label = "${2:First item}" }]',
        required: true,
      },
      cols: {
        description:
          "2–6 unique typed column values. Swipe uses first=left, second=right, optional third=additional choice.",
        insertText:
          'cols = [{ value = false, label = "${1:Not for me}" }, { value = true, label = "${2:For me}" }]',
        required: true,
      },
      answer: {
        description:
          'This lesson supports one offered column per row: { kind = "pickOne" }.',
        insertText: 'answer = { kind = "pickOne" }',
        required: true,
      },
    },
  },
  maxdiffPick: {
    description:
      "One fixed MaxDiff task. Pick distinct most/least item values; the block ID is the stable task ID. No design generation.",
    fields: {
      ...inputFields,
      items: {
        description:
          "Literal fixed task membership: at least two { value, label } items with unique typed codes. Authored order is preserved.",
        insertText:
          'items = [\n  { value = "${1:quiet}", label = "${2:Quiet space}" },\n  { value = "${3:outdoors}", label = "${4:Outdoor space}" }\n]',
        required: true,
      },
      leftLabel: {
        description: "Label for the most (best) selection.",
        insertText: 'leftLabel = "${1:Most important}"',
        required: true,
      },
      rightLabel: {
        description:
          "Label for the least (worst) selection. Must differ from leftLabel.",
        insertText: 'rightLabel = "${1:Least important}"',
        required: true,
      },
    },
  },
  conjointPick: {
    description:
      "One fixed CBC task. Choose a supplied profile ID, or an explicit none choice if enabled. No design generation or analysis.",
    fields: {
      ...inputFields,
      profiles: {
        description:
          "Literal full attribute maps, one per alternative, in fixed authored order. Values must be declared levels in tutorial.attributes.",
        insertText:
          'profiles = [\n  { ${1:duration} = ${2:30}, ${3:setting} = "${4:park}" },\n  { $1 = ${5:60}, $3 = "${6:studio}" }\n]',
        required: true,
      },
      includeNoneOption: {
        description:
          "Boolean. Adds an explicit none choice; different from an optional unanswered question.",
        insertText: "includeNoneOption = ${1|true,false|}",
      },
      noneLabel: {
        description:
          "Literal label for the configured none option. Requires includeNoneOption = true.",
        insertText: 'noneLabel = "${1:None of these}"',
      },
      display: {
        description:
          'Layout: "card" (default) or "table". Both show every attribute and preserve the same answer meaning.',
        insertText: 'display = "${1|card,table|}"',
      },
      tutorial: {
        description:
          "Tutorial-only metadata: attributes with typed levels/labels, and alternatives with stable IDs/labels matched to profiles by position. This is not a production QSL field.",
        insertText:
          'tutorial = {\n  attributes = [\n    { name = "${1:duration}", label = "${2:Duration}", levels = [{ value = 30, label = "30 minutes" }, { value = 60, label = "60 minutes" }] },\n    { name = "${3:setting}", label = "${4:Setting}", levels = [{ value = "park", label = "Park" }, { value = "studio", label = "Studio" }] }\n  ]\n  alternatives = [{ id = "${5:A}", label = "${6:Option A}" }, { id = "${7:B}", label = "${8:Option B}" }]\n}',
        required: true,
      },
    },
  },
  metadata: {
    description: "Survey envelope. An anonymous block with a name and locale.",
    fields: {
      name: {
        description: "Human-readable survey title.",
        insertText: 'name = "${1:My survey}"',
        required: true,
      },
      locale: {
        description: "Locale label, such as en-US. Defaults to en-US.",
        insertText: 'locale = "${1:en-US}"',
      },
    },
  },
  oneOf: {
    description:
      "Single select: answer is one choice value (string | number | boolean).",
    fields: common,
  },
  manyOf: {
    description:
      "Multiselect: answer is an array of choice values. Use min/max for selection counts.",
    fields: {
      ...common,
      min: {
        description:
          "Minimum selections, a nonnegative integer. Defaults to 0; required-response behavior still applies.",
        insertText: "min = ${1:1}",
      },
      max: {
        description:
          "Maximum selections, a positive integer. Defaults to the available choice count.",
        insertText: "max = ${1:2}",
      },
    },
  },
};
export function isKind(value: string): value is Resource["kind"] {
  return Object.hasOwn(schemas, value);
}

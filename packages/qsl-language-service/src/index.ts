import {
  analyzeExecutable,
  scan,
  tokenize,
  authoringSchemas as schemas,
  type Span,
  type Field,
  type HclParser,
} from "@qsl/core/portable";
import { authoringCompletions, authoringHover } from "./authoring";
const isKind = (kind: string) => Object.hasOwn(schemas, kind);
export function createLanguageService(parser: HclParser) {
  return {
    diagnostics: (source: string) => analyzeExecutable(source, parser),
    completions,
    hover,
    symbols,
  };
}
export interface Completion extends Span {
  label: string;
  detail: string;
  insertText: string;
}
export interface Hover extends Span {
  markdown: string;
}
export const blockSnippets: Record<string, string> = {
  terminationReason:
    'terminationReason "${1:ineligible}" {\n  disposition = "screenOut"\n  label = "${2:Not eligible}"\n}',
  terminate:
    'terminate "${1:EligibilityExit}" {\n  code = "${2:ineligible}"\n  when = ${3:Eligible}.value == false\n  message = "${4:Thank you for your time.}"\n}',
  matrix:
    'matrix "${1:preferences}" {\n  prompt = "${2:Which ideas appeal to you?}"\n  rows = [{ value = "garden", label = "Community garden" }, { value = "workshop", label = "Repair workshop" }]\n  cols = [{ value = false, label = "Not for me" }, { value = true, label = "For me" }]\n  answer = { kind = "pickOne" }\n  tags = ["presentation:swipe-cards"]\n}',
  maxdiffPick:
    'maxdiffPick "${1:MD_T01}" {\n  prompt = "${2:Which feature matters most and least?}"\n  leftLabel = "Most important"\n  rightLabel = "Least important"\n  items = [\n    { value = "quiet", label = "Quiet space" },\n    { value = "outdoor", label = "Outdoor space" },\n    { value = "nearby", label = "Close to home" }\n  ]\n}',
  conjointPick:
    'conjointPick "${1:CBC_T01}" {\n  prompt = "${2:Which activity would you choose?}"\n  profiles = [{ duration = 30, setting = "park" }, { duration = 60, setting = "studio" }]\n  includeNoneOption = true\n  noneLabel = "None of these"\n  display = "card"\n  tutorial = {\n    attributes = [\n      { name = "duration", label = "Duration", levels = [{ value = 30, label = "30 minutes" }, { value = 60, label = "60 minutes" }] },\n      { name = "setting", label = "Setting", levels = [{ value = "park", label = "Park" }, { value = "studio", label = "Studio" }] }\n    ]\n    alternatives = [{ id = "A", label = "Option A" }, { id = "B", label = "Option B" }]\n  }\n}',
  metadata: 'metadata {\n  name = "${1:Weekend survey}"\n  locale = "en-US"\n}',
  oneOf:
    'oneOf "${1:Q1}" {\n  prompt = "${2:Choose one activity.}"\n  choices = [\n    { value = 1, label = "${3:Walking}" },\n    { value = 2, label = "${4:Cycling}" }\n  ]\n}',
  manyOf:
    'manyOf "${1:Q2}" {\n  prompt = "${2:Which activities do you enjoy?}"\n  min = 1\n  max = 2\n  choices = [\n    { value = 1, label = "${3:Walking}" },\n    { value = 2, label = "${4:Cycling}" },\n    { value = 3, label = "${5:Swimming}" }\n  ]\n}',
};
const choiceFields: Record<string, Field> = {
  terminate: {
    description:
      "End after this offered choice is submitted. Use an explicit terminationReason code and optional literal message.",
    insertText:
      'terminate = { code = "${1:ineligible}", message = "${2:Thank you for your time.}" }',
  },
  value: {
    description:
      "Stable answer code: string, number or boolean. Unique within this question.",
    insertText: "value = ${1:1}",
  },
  label: {
    description: "Text shown to the respondent for this choice.",
    insertText: 'label = "${1:Option}"',
  },
  exclusive: {
    description: "In a multiselect, this choice must be selected alone.",
    insertText: "exclusive = ${1|true,false|}",
  },
};
const {
  exclusive: _exclusive,
  terminate: _terminate,
  ...itemFields
} = choiceFields;
const attributeFields: Record<string, Field> = {
  name: {
    description: "Stable attribute name used as a key in every full profile.",
    insertText: 'name = "${1:duration}"',
  },
  label: {
    description: "Respondent-facing attribute label.",
    insertText: 'label = "${1:Duration}"',
  },
  levels: {
    description:
      "At least two typed { value, label } levels. Profile values must match exactly.",
    insertText:
      'levels = [{ value = ${1:30}, label = "${2:30 minutes}" }, { value = ${3:60}, label = "${4:60 minutes}" }]',
  },
};
const alternativeFields: Record<string, Field> = {
  id: {
    description:
      "Stable alternative/profile ID within this fixed task. Submitted as profileId.",
    insertText: 'id = "${1:A}"',
  },
  label: {
    description: "Respondent-facing alternative heading.",
    insertText: 'label = "${1:Option A}"',
  },
};

export function completions(source: string, offset: number): Completion[] {
  const authored = authoringCompletions(source, offset);
  if (authored !== undefined) return authored;
  const tokens = tokenize(source);
  const token = tokens.find(
    (t) =>
      t.start < offset &&
      (offset < t.end || (offset === t.end && t.kind === "comment")),
  );
  if (token && ["string", "comment"].includes(token.kind)) return [];
  const prefix =
    /[A-Za-z_][A-Za-z0-9_]*$/.exec(source.slice(0, offset))?.[0] ?? "";
  const span = { start: offset - prefix.length, end: offset };
  const make = (fields: Record<string, Field>) =>
    Object.entries(fields)
      .filter(([key]) => key.startsWith(prefix))
      .map(([label, field]) => ({
        ...span,
        label,
        detail: field.description,
        insertText: field.insertText,
      }));
  const block = scan(source).find(
    (b) =>
      offset >= b.bodyStart &&
      (offset < b.end || (!b.closed && offset === b.end)),
  );
  if (!block)
    return Object.entries(schemas)
      .filter(([kind]) => kind.startsWith(prefix))
      .map(([kind, spec]) => ({
        ...span,
        label: kind,
        detail: spec.description,
        insertText: blockSnippets[kind]!,
      }));
  if (!isKind(block.kind)) return [];
  const before = source.slice(block.bodyStart, offset);
  if (
    /\b(optional|exclusive|includeNoneOption)\s*=\s*(?:t\w*|f\w*)?$/.test(
      before,
    )
  )
    return make({
      true: { description: "Boolean true.", insertText: "true" },
      false: { description: "Boolean false.", insertText: "false" },
    });
  if (block.kind === "conjointPick" && /\bdisplay\s*=\s*\w*$/.test(before))
    return make({
      card: { description: "Full profile cards.", insertText: '"card"' },
      table: {
        description: "All attributes in a comparison table.",
        insertText: '"table"',
      },
    });
  if (
    block.kind === "matrix" ||
    block.kind === "maxdiffPick" ||
    block.kind === "conjointPick"
  ) {
    const inside = tokens.filter(
      (t) =>
        t.start >= block.bodyStart && t.start < offset && t.kind !== "comment",
    );
    const stack: { symbol: string; field: string; start: number }[] = [];
    for (let i = 0; i < inside.length; i++) {
      const t = inside[i]!;
      if (t.kind !== "symbol") continue;
      if (t.text === "{" || t.text === "[") {
        const field =
          inside[i - 1]?.text === "="
            ? inside[i - 2]!.text
            : (stack.at(-1)?.field ?? "");
        stack.push({ symbol: t.text, field, start: t.end });
      } else if (t.text === "}" || t.text === "]") stack.pop();
    }
    if (stack.length) {
      const scope = stack.at(-1)!;
      if (scope.symbol !== "{") return [];
      let fields: Record<string, Field> = {};
      if (
        scope.field === "rows" ||
        scope.field === "cols" ||
        scope.field === "items" ||
        scope.field === "levels"
      )
        fields = itemFields;
      if (scope.field === "answer")
        fields = {
          kind: {
            description: "One column value per row.",
            insertText: 'kind = "pickOne"',
          },
        };
      if (scope.field === "attributes") fields = attributeFields;
      if (scope.field === "alternatives") fields = alternativeFields;
      if (scope.field === "tutorial")
        fields = {
          attributes: {
            description:
              "Tutorial-only attribute labels and typed level catalog.",
            insertText:
              'attributes = [\n  { name = "${1:duration}", label = "${2:Duration}", levels = [{ value = 30, label = "30 minutes" }, { value = 60, label = "60 minutes" }] }\n]',
          },
          alternatives: {
            description:
              "Tutorial-only stable IDs/labels, one per profile in matching order.",
            insertText:
              'alternatives = [{ id = "${1:A}", label = "${2:Option A}" }, { id = "${3:B}", label = "${4:Option B}" }]',
          },
        };
      if (scope.field === "profiles")
        for (const match of source
          .slice(block.bodyStart, block.end)
          .matchAll(/\bname\s*=\s*"([A-Za-z][A-Za-z0-9_]*)"/g))
          fields[match[1]!] = {
            description:
              "Use a typed literal from this attribute’s declared levels.",
            insertText: `${match[1]} = \${1:value}`,
          };
      const current = source.slice(scope.start, offset);
      return make(
        Object.fromEntries(
          Object.entries(fields).filter(
            ([key]) => !new RegExp(`\\b${key}\\s*=`).test(current),
          ),
        ),
      );
    }
  }
  const containers: string[] = [];
  for (const t of tokens.filter(
    (t) =>
      t.start >= block.bodyStart && t.start < offset && t.kind === "symbol",
  )) {
    if (t.text === "{" || t.text === "[") containers.push(t.text);
    if (t.text === "}" || t.text === "]") containers.pop();
  }
  if (containers.length) {
    if (containers.at(-1) !== "{") return [];
    const open = tokens
      .filter((t) => t.text === "{" && t.start < offset)
      .at(-1)!;
    const current = source.slice(open.end, offset);
    const fields = containers.includes("[")
      ? choiceFields
      : {
          kind: {
            description: "This lesson supports literal static choices.",
            insertText: 'kind = "static"',
          },
          choices: schemas.oneOf!.fields.choices!,
        };
    return make(
      Object.fromEntries(
        Object.entries(fields).filter(
          ([key]) => !new RegExp(`\\b${key}\\s*=`).test(current),
        ),
      ),
    );
  }
  // A field assignment must begin on its own line. Do not suggest keys inside a value.
  const line = before.slice(before.lastIndexOf("\n") + 1);
  if (/=/.test(line)) return [];
  const existing = new Set(
    block.attributes
      .filter((a) => a.keySpan.start !== span.start)
      .map((a) => a.key),
  );
  return make(
    Object.fromEntries(
      Object.entries(schemas[block.kind]!.fields).filter(
        ([key]) => !existing.has(key),
      ),
    ),
  );
}

export function hover(source: string, offset: number): Hover | undefined {
  const authored = authoringHover(source, offset);
  if (authored) return authored;
  const block = scan(source).find((b) => offset >= b.start && offset <= b.end);
  if (!block || !isKind(block.kind)) return;
  const inside = (span: Span) => offset >= span.start && offset < span.end;
  if (inside(block.kindSpan))
    return {
      ...block.kindSpan,
      markdown: `**${block.kind}**\n\n${schemas[block.kind]!.description}`,
    };
  if (block.nameSpan && inside(block.nameSpan))
    return {
      ...block.nameSpan,
      markdown: `**${block.name}**\n\nStable ${block.kind} resource ID. ${schemas[block.kind]!.description}`,
    };
  const attribute = block.attributes.find((a) => inside(a.keySpan));
  if (attribute && schemas[block.kind]!.fields[attribute.key])
    return {
      ...attribute.keySpan,
      markdown: `**${attribute.key}**\n\n${schemas[block.kind]!.fields[attribute.key]!.description}`,
    };
  const token = tokenize(source).find((t) => inside(t));
  if (
    token?.kind === "word" &&
    (block.kind === "maxdiffPick" || block.kind === "conjointPick")
  ) {
    const field = { ...itemFields, ...attributeFields, ...alternativeFields }[
      token.text
    ];
    if (field)
      return {
        ...token,
        markdown: `**${token.text}**\n\n${field.description}`,
      };
  }
  if (token?.kind === "word" && choiceFields[token.text])
    return {
      ...token,
      markdown: `**${token.text}**\n\n${choiceFields[token.text]!.description}`,
    };
}

export function symbols(source: string) {
  return scan(source).map((b) => ({
    name: b.name ?? b.kind,
    detail: b.kind,
    start: b.start,
    end: b.end,
    selection: b.nameSpan ?? b.kindSpan,
  }));
}

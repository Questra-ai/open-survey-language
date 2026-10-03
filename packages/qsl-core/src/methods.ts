import type {
  ConjointAttribute,
  ChoiceValue,
  ConjointPick,
  InputFields,
  MaxdiffPick,
  Profile,
} from "./schema";
type Body = Record<string, unknown>;
type Issue = (field: string, code: string, message: string) => void;
const object = (v: unknown): v is Body =>
  !!v && typeof v === "object" && !Array.isArray(v);
const literal = (v: unknown): v is string =>
  typeof v === "string" && !!v.trim() && !/\$\{|%\{/.test(v);
const value = (v: unknown): v is ChoiceValue =>
  typeof v === "boolean" ||
  (typeof v === "number" && Number.isFinite(v)) ||
  literal(v);
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(v);
function keys(body: Body, allowed: string[], field: string, issue: Issue) {
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    issue(
      field,
      "method-field",
      `${field} supports only ${allowed.join(", ")}.`,
    );
}

/** Literal adapters only. No expressions, sample/cross execution, or design generation. */
export function readMethod(
  kind: "maxdiffPick" | "conjointPick",
  body: Body,
  input: InputFields,
  issue: Issue,
): MaxdiffPick | ConjointPick | undefined {
  const startErrors: string[] = [];
  const report: Issue = (field, code, message) => {
    startErrors.push(code);
    issue(field, code, message);
  };
  if (kind === "maxdiffPick") {
    for (const label of ["leftLabel", "rightLabel"])
      if (!literal(body[label]))
        report(
          label,
          "method-label",
          `${label} must be a nonempty literal string.`,
        );
    if (body.leftLabel === body.rightLabel)
      report(
        "rightLabel",
        "method-label",
        "Most and least labels must differ.",
      );
    const items: MaxdiffPick["items"] = [];
    const codes = new Set<string>();
    if (!Array.isArray(body.items) || body.items.length < 2)
      report(
        "items",
        "maxdiff-items",
        "items must be a literal array containing at least two { value, label } items.",
      );
    else
      for (const [i, item] of body.items.entries()) {
        if (!object(item) || !value(item.value) || !literal(item.label)) {
          report(
            "items",
            "maxdiff-item",
            `items[${i}] needs a literal typed value and nonempty label.`,
          );
          continue;
        }
        keys(item, ["value", "label"], "items", report);
        const code = JSON.stringify(item.value);
        if (codes.has(code))
          report(
            "items",
            "duplicate-item",
            `Item value ${code} occurs more than once in this task.`,
          );
        codes.add(code);
        items.push({ value: item.value, label: item.label });
      }
    return startErrors.length
      ? undefined
      : {
          ...input,
          kind,
          items,
          leftLabel: body.leftLabel as string,
          rightLabel: body.rightLabel as string,
        };
  }
  if (
    body.includeNoneOption !== undefined &&
    typeof body.includeNoneOption !== "boolean"
  )
    report(
      "includeNoneOption",
      "boolean-type",
      "includeNoneOption must be true or false.",
    );
  if (
    body.noneLabel !== undefined &&
    (!literal(body.noneLabel) || body.includeNoneOption !== true)
  )
    report(
      "noneLabel",
      "none-label",
      "noneLabel must be literal text and requires includeNoneOption = true.",
    );
  if (
    body.display !== undefined &&
    !["card", "table"].includes(body.display as string)
  )
    report("display", "conjoint-display", 'display must be "card" or "table".');
  const tutorial = body.tutorial;
  if (!object(tutorial)) {
    report(
      "tutorial",
      "tutorial-metadata",
      "Fixed conjoint tasks require tutorial = { attributes = [...], alternatives = [...] }. This is explicit tutorial-only metadata.",
    );
    return;
  }
  keys(tutorial, ["attributes", "alternatives"], "tutorial", report);
  const attributes: ConjointAttribute[] = [];
  const names = new Set<string>();
  if (!Array.isArray(tutorial.attributes) || tutorial.attributes.length < 2)
    report(
      "tutorial",
      "conjoint-attributes",
      "tutorial.attributes must contain at least two named attributes with labels and levels.",
    );
  else
    for (const [i, raw] of tutorial.attributes.entries()) {
      if (!object(raw) || !id(raw.name) || !literal(raw.label)) {
        report(
          "tutorial",
          "conjoint-attribute",
          `attributes[${i}] needs a stable name and literal label.`,
        );
        continue;
      }
      keys(raw, ["name", "label", "levels"], "tutorial", report);
      if (names.has(raw.name))
        report(
          "tutorial",
          "duplicate-attribute",
          `Attribute ${raw.name} is duplicated.`,
        );
      names.add(raw.name);
      const levels: ConjointAttribute["levels"] = [];
      const codes = new Set<string>();
      if (!Array.isArray(raw.levels) || raw.levels.length < 2)
        report(
          "tutorial",
          "conjoint-levels",
          `Attribute ${raw.name} needs at least two declared levels.`,
        );
      else
        for (const [li, level] of raw.levels.entries()) {
          if (!object(level) || !value(level.value) || !literal(level.label)) {
            report(
              "tutorial",
              "conjoint-level",
              `${raw.name}.levels[${li}] needs a typed literal value and display label.`,
            );
            continue;
          }
          keys(level, ["value", "label"], "tutorial", report);
          const code = JSON.stringify(level.value);
          if (codes.has(code))
            report(
              "tutorial",
              "duplicate-level",
              `Attribute ${raw.name} repeats typed level ${code}.`,
            );
          codes.add(code);
          levels.push({ value: level.value, label: level.label });
        }
      attributes.push({ name: raw.name, label: raw.label, levels });
    }
  const profiles: Profile[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(body.profiles) || body.profiles.length < 2)
    report(
      "profiles",
      "conjoint-profiles",
      "profiles must be a literal array of at least two full attribute maps.",
    );
  else {
    const alternatives = tutorial.alternatives;
    if (
      !Array.isArray(alternatives) ||
      alternatives.length !== body.profiles.length
    )
      report(
        "tutorial",
        "conjoint-alternatives",
        "Supply exactly one tutorial.alternatives { id, label } entry per profile, in the same order.",
      );
    for (const [i, raw] of body.profiles.entries()) {
      const alt = Array.isArray(alternatives) ? alternatives[i] : undefined;
      if (!object(alt) || !id(alt.id) || !literal(alt.label)) {
        report(
          "tutorial",
          "conjoint-alternative",
          `alternatives[${i}] needs a stable id and literal label.`,
        );
        continue;
      }
      keys(alt, ["id", "label"], "tutorial", report);
      if (ids.has(alt.id))
        report(
          "tutorial",
          "duplicate-profile",
          `Alternative ID ${alt.id} is duplicated within this task.`,
        );
      ids.add(alt.id);
      if (!object(raw)) {
        report(
          "profiles",
          "conjoint-profile",
          `profiles[${i}] must be a full attribute map.`,
        );
        continue;
      }
      const values: Record<string, ChoiceValue> = {};
      keys(
        raw,
        attributes.map((a) => a.name),
        "profiles",
        report,
      );
      for (const attr of attributes) {
        const v = raw[attr.name];
        if (!value(v) || !attr.levels.some((level) => level.value === v))
          report(
            "profiles",
            "conjoint-profile-level",
            `profiles[${i}].${attr.name} must match a declared level exactly, including its type.`,
          );
        else
          Object.defineProperty(values, attr.name, {
            value: v,
            enumerable: true,
            writable: true,
            configurable: true,
          });
      }
      profiles.push({ id: alt.id, label: alt.label, values });
    }
  }
  return startErrors.length
    ? undefined
    : {
        ...input,
        kind,
        attributes,
        profiles,
        includeNoneOption: body.includeNoneOption === true,
        ...(body.includeNoneOption === true
          ? {
              noneLabel:
                typeof body.noneLabel === "string"
                  ? body.noneLabel
                  : "None of these",
            }
          : {}),
        display: body.display === "table" ? "table" : "card",
      };
}

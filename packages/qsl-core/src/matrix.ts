import type { ChoiceValue, InputFields, Matrix } from "./schema";
type Report = (field: string, code: string, message: string) => void;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const scalar = (v: unknown): v is ChoiceValue =>
  typeof v === "string" ||
  typeof v === "boolean" ||
  (typeof v === "number" && Number.isFinite(v));

/** Bounded, newly written adapter for QSL's literal pickOne matrix. */
export function readMatrix(
  body: Record<string, unknown>,
  base: InputFields,
  issue: Report,
): Matrix | undefined {
  function axis(field: "rows" | "cols") {
    let raw = body[field];
    if (object(raw)) {
      if (
        raw.kind !== "static" ||
        Object.keys(raw).some((k) => !["kind", "choices"].includes(k))
      )
        issue(
          field,
          "matrix-source",
          "Matrix axes support literal static choices only.",
        );
      raw = raw.choices;
    }
    const result: { value: ChoiceValue; label: string }[] = [];
    if (
      !Array.isArray(raw) ||
      raw.length < (field === "rows" ? 1 : 2) ||
      raw.length > (field === "rows" ? 20 : 6)
    ) {
      issue(
        field,
        "matrix-size",
        `${field} needs ${field === "rows" ? "1–20" : "2–6"} literal choices.`,
      );
      return result;
    }
    const seen = new Set<string>();
    for (const entry of raw) {
      if (
        !object(entry) ||
        !scalar(entry.value) ||
        typeof entry.label !== "string" ||
        !entry.label.trim()
      ) {
        issue(
          field,
          "matrix-choice",
          "Each axis choice needs a typed value and nonempty literal label.",
        );
        continue;
      }
      if (Object.keys(entry).some((k) => !["value", "label"].includes(k)))
        issue(
          field,
          "matrix-choice-field",
          "Only value and label are supported on matrix axis choices.",
        );
      if (
        field === "rows" &&
        (typeof entry.value !== "string" ||
          !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(entry.value))
      )
        issue(
          field,
          "matrix-row-id",
          "This teaching subset uses string row IDs: letter first, then letters/digits/underscores (max 64).",
        );
      if (
        /\$\{|%\{/.test(entry.label) ||
        (typeof entry.value === "string" && /\$\{|%\{/.test(entry.value))
      )
        issue(
          field,
          "unsupported-template",
          "Matrix choices must be literal; no expressions or templates.",
        );
      const key = JSON.stringify(entry.value);
      if (seen.has(key))
        issue(field, "matrix-duplicate", `Duplicate ${field} value ${key}.`);
      seen.add(key);
      result.push({ value: entry.value, label: entry.label });
    }
    return result;
  }
  const rows = axis("rows"),
    cols = axis("cols");
  if (
    !object(body.answer) ||
    body.answer.kind !== "pickOne" ||
    Object.keys(body.answer).length !== 1
  )
    issue(
      "answer",
      "matrix-answer",
      'This lesson supports answer = { kind = "pickOne" } only.',
    );
  return {
    ...base,
    kind: "matrix",
    rows: { kind: "static", choices: rows as Matrix["rows"]["choices"] },
    cols: { kind: "static", choices: cols },
    answer: { kind: "pickOne" },
  };
}

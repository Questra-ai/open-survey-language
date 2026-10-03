import { authoringContext, bindingType, tokenize } from "@qsl/core/portable";
import type { Completion, Hover } from "./index";

export function authoringCompletions(
  source: string,
  offset: number,
): Completion[] | undefined {
  const { blocks, bindings } = authoringContext(source);
  const block = blocks.find(
    (b) =>
      offset >= b.bodyStart &&
      (offset < b.end || (!b.closed && offset === b.end)),
  );
  if (!block) return;
  const token = tokenize(source).find(
    (t) => t.start < offset && offset <= t.end,
  );
  if (token?.kind === "comment") return [];
  const before = source.slice(block.bodyStart, offset);
  const prior = bindings.filter((b) => b.start < block.start);
  function quotedValues(
    match: RegExpMatchArray,
    values: { label: string; detail: string }[],
  ): Completion[] {
    const quote = match[1] === '"',
      prefix = match[2] ?? "";
    let start = offset - prefix.length,
      end = offset;
    if (quote && token?.kind === "string") {
      start = token.start + 1;
      end =
        token.text.endsWith('"') && token.text.length > 1
          ? token.end - 1
          : offset;
    }
    const closed =
      quote &&
      token?.kind === "string" &&
      token.text.endsWith('"') &&
      token.text.length > 1;
    return values
      .filter((v) => v.label.startsWith(prefix))
      .map((v) => ({
        start,
        end,
        label: v.label,
        detail: v.detail,
        insertText: quote
          ? v.label + (closed ? "" : '"')
          : JSON.stringify(v.label),
      }));
  }
  const sourceName = before.match(
    /\bsourceName\s*=\s*("?)([A-Za-z_][A-Za-z0-9_]*|)$/,
  );
  if (sourceName && (block.kind === "oneOf" || block.kind === "manyOf"))
    return quotedValues(
      sourceName,
      prior
        .filter((b) => b.kind === "manyOf")
        .map((b) => ({
          label: b.name,
          detail: `${b.name}.value: ${bindingType(b)}. Server resolves only the selected choices.`,
        })),
    );
  const code = before.match(/\bcode\s*=\s*("?)([A-Za-z_][A-Za-z0-9_]*|)$/);
  if (code && ["terminate", "oneOf", "manyOf"].includes(block.kind))
    return quotedValues(
      code,
      blocks
        .filter((b) => b.kind === "terminationReason" && b.name)
        .map((b) => ({
          label: b.name!,
          detail:
            "Declared terminationReason. Checked startup reason; server emits the terminal disposition.",
        })),
    );
  const disposition = before.match(
    /\bdisposition\s*=\s*("?)([A-Za-z_][A-Za-z0-9_]*|)$/,
  );
  if (disposition && block.kind === "terminationReason")
    return quotedValues(
      disposition,
      ["screenOut", "complete", "overQuota"].map((label) => ({
        label,
        detail: "Canonical termination disposition.",
      })),
    );
  const choice = block.attributes.find(
    (a) =>
      a.key === "choices" &&
      offset >= a.valueSpan.start &&
      offset <= a.valueSpan.end,
  );
  if (choice && (block.kind === "oneOf" || block.kind === "manyOf")) {
    const text = source.slice(choice.valueSpan.start, offset);
    const kind = text.match(/^\{\s*kind\s*=\s*("?)([A-Za-z_][A-Za-z0-9_]*|)$/);
    if (kind)
      return quotedValues(
        kind,
        ["static", "fromSelections"].map((label) => ({
          label,
          detail:
            label === "static"
              ? "Literal choices."
              : "Carry-forward declaration from an earlier manyOf.",
        })),
      );
    const order = text.match(/\border\s*=\s*("?)([A-Za-z_][A-Za-z0-9_]*|)$/);
    if (order)
      return quotedValues(
        order,
        ["sourceOrder", "docOrder"].map((label) => ({
          label,
          detail:
            "Deterministic declared ordering; no randomization in this profile.",
        })),
      );
    if (/kind\s*=\s*"fromSelections"/.test(text) && !text.includes("}")) {
      if (token?.kind === "string") return [];
      const prefix = /[A-Za-z_][A-Za-z0-9_]*$/.exec(text)?.[0] ?? "";
      return [
        {
          label: "sourceName",
          insertText: 'sourceName = "${1:Activities}"',
          detail:
            "Earlier manyOf resource, with inherited typed choice domain.",
        },
        {
          label: "order",
          insertText: 'order = "${1|sourceOrder,docOrder|}"',
          detail:
            "Source display order or document order; random ordering is unsupported.",
        },
      ]
        .filter(
          (x) =>
            x.label.startsWith(prefix) &&
            !new RegExp(`\\b${x.label}\\s*=`).test(text),
        )
        .map((x) => ({ ...x, start: offset - prefix.length, end: offset }));
    }
  }
  const when = block.attributes.find(
    (a) =>
      a.key === "when" &&
      offset >= a.valueSpan.start &&
      offset <= a.valueSpan.end,
  );
  const textField = block.attributes.find(
    (a) =>
      ["prompt", "instructions"].includes(a.key) &&
      offset >= a.valueSpan.start &&
      offset <= a.valueSpan.end,
  );
  const contentPrefix = textField
    ? source.slice(textField.valueSpan.start, offset)
    : "";
  const inSlot =
    contentPrefix.lastIndexOf("${") > contentPrefix.lastIndexOf("}");
  if (inSlot) {
    const slot = contentPrefix.slice(contentPrefix.lastIndexOf("${") + 2);
    const selected = /\b([A-Za-z][A-Za-z0-9_]*)\.selected\.([A-Za-z_]*)$/.exec(
      slot,
    );
    if (selected)
      return prior.some((b) => b.name === selected[1] && b.kind === "oneOf") &&
        "label".startsWith(selected[2]!)
        ? [
            {
              start: offset - selected[2]!.length,
              end: offset,
              label: "label",
              insertText: "label",
              detail:
                "string: selected option label; checked for every reachable path",
            },
          ]
        : [];
    const member = /\b([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z_]*)$/.exec(slot);
    if (member) {
      const b = prior.find((b) => b.name === member[1]);
      return b
        ? [
            { label: "answered", detail: "boolean" },
            ...(b.shape === "scalar"
              ? [
                  { label: "value", detail: bindingType(b) },
                  { label: "selected", detail: "Choice; pipe selected.label" },
                ]
              : []),
          ]
            .filter((m) => m.label.startsWith(member[2]!))
            .map((m) => ({
              ...m,
              start: offset - member[2]!.length,
              end: offset,
              insertText: m.label,
            }))
        : [];
    }
    const prefix = /[A-Za-z_][A-Za-z0-9_]*$/.exec(slot)?.[0] ?? "";
    return prior
      .filter((b) => b.name.startsWith(prefix))
      .map((b) => ({
        start: offset - prefix.length,
        end: offset,
        label: b.name,
        insertText: b.name,
        detail: `${b.name}.value: ${bindingType(b)}`,
      }));
  }
  if (!when || !["oneOf", "manyOf", "terminate"].includes(block.kind)) return;
  const text = source.slice(when.valueSpan.start, offset);
  const member = /\b([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z_]*)$/.exec(text);
  if (member) {
    const binding = prior.find((b) => b.name === member[1]);
    return binding
      ? [
          { label: "value", detail: bindingType(binding) },
          {
            label: "answered",
            detail:
              "boolean; use as a guard for optional/conditionally presented answers",
          },
        ]
          .filter((m) => m.label.startsWith(member[2]!))
          .map((m) => ({
            start: offset - member[2]!.length,
            end: offset,
            label: m.label,
            insertText: m.label,
            detail: `${binding.name}.${m.label}: ${m.detail}`,
          }))
      : [];
  }
  // Literal suggestions are from the actual referenced code domain, preserving scalar types.
  const compare =
    /\b([A-Za-z][A-Za-z0-9_]*)\.value\s*(?:==|!=)\s*("?)([A-Za-z0-9_-]*)$/.exec(
      text,
    );
  const contains =
    /\bcontains\s*\(\s*([A-Za-z][A-Za-z0-9_]*)\.value\s*,\s*("?)([A-Za-z0-9_-]*)$/.exec(
      text,
    );
  const literal = compare ?? contains;
  if (literal) {
    const binding = prior.find((b) => b.name === literal[1]);
    if (
      !binding ||
      (compare ? binding.shape !== "scalar" : binding.shape !== "array")
    )
      return [];
    const quote = literal[2] === '"',
      prefix = literal[3]!;
    return binding.values
      .filter(
        (v) =>
          (!quote || typeof v === "string") && String(v).startsWith(prefix),
      )
      .map((v) => {
        const closed =
          quote &&
          token?.kind === "string" &&
          token.text.endsWith('"') &&
          token.text.length > 1;
        return {
          start: offset - prefix.length - (quote ? 1 : 0),
          end: closed ? token!.end : offset,
          label: JSON.stringify(v),
          insertText: JSON.stringify(v),
          detail: `Offered ${typeof v} code from ${binding.name}.`,
        };
      });
  }
  if (token?.kind === "string") return [];
  const prefix = /[A-Za-z_][A-Za-z0-9_]*$/.exec(text)?.[0] ?? "";
  const arrayPosition = /\bcontains\s*\(\s*[A-Za-z_]*$/.test(text);
  return [
    ...prior
      .filter((b) => !arrayPosition || b.kind === "manyOf")
      .map((b) => ({
        label: b.name,
        insertText: arrayPosition ? `${b.name}.value` : b.name,
        detail: `${b.name}.value: ${bindingType(b)}`,
      })),
    ...(!arrayPosition
      ? [
          {
            label: "contains",
            insertText: 'contains(${1:Activities}.value, ${2:"walking"})',
            detail:
              "Typed membership check: manyOf.value and an offered literal code.",
          },
        ]
      : []),
  ]
    .filter((x) => x.label.startsWith(prefix))
    .map((x) => ({ ...x, start: offset - prefix.length, end: offset }));
}

export function authoringHover(
  source: string,
  offset: number,
): Hover | undefined {
  const { blocks, bindings } = authoringContext(source);
  const block = blocks.find((b) => offset >= b.start && offset <= b.end);
  if (!block) return;
  for (const field of block.attributes.filter((a) =>
    ["when", "prompt", "instructions"].includes(a.key),
  )) {
    const text = source.slice(field.valueSpan.start, field.valueSpan.end);
    for (const m of text.matchAll(
      /\b([A-Za-z][A-Za-z0-9_]*)\.(selected\.label|value|answered)\b/g,
    )) {
      const start = field.valueSpan.start + m.index!,
        end = start + m[0].length;
      if (
        field.key !== "when" &&
        text.lastIndexOf("${", m.index!) <= text.lastIndexOf("}", m.index!)
      )
        continue;
      const b = bindings.find((b) => b.name === m[1] && b.start < block.start);
      if (b && offset >= start && offset < end)
        return {
          start,
          end,
          markdown: `**${m[0]}**: \`${m[2] === "value" ? bindingType(b) : m[2] === "answered" ? "boolean" : b.shape === "scalar" ? "string" : "unsupported array property"}\`\n\nEarlier ${b.kind} answer. Checked at startup; resolved on the server.`,
        };
    }
  }
  const local = source.slice(block.bodyStart, block.end);
  for (const m of local.matchAll(
    /\b(sourceName|code)\s*=\s*"([A-Za-z][A-Za-z0-9_]*)"/g,
  )) {
    const start = block.bodyStart + m.index!,
      end = start + m[0].length;
    if (offset < start || offset >= end) continue;
    const b = bindings.find((b) => b.name === m[2] && b.start < block.start);
    if (m[1] === "sourceName" && b?.kind === "manyOf")
      return {
        start,
        end,
        markdown: `**${b.name}**: \`${bindingType(b)}\`\n\nCarries the selected subset of these typed codes and original labels. The server resolves this subset for each respondent.`,
      };
    if (
      m[1] === "code" &&
      blocks.some((b) => b.kind === "terminationReason" && b.name === m[2])
    )
      return {
        start,
        end,
        markdown: `**${m[2]}** — declared terminationReason.\n\nThe startup compiler checks this reason; the server executes termination.`,
      };
  }
}

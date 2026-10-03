import {
  RESOURCE_KINDS,
  dynamicFieldInventory,
  describeDynamicContract,
} from "@qsl/core/portable";
import {
  STANDARD_FUNCTIONS,
  EXPRESSION_MEMBERS,
  SESSION_MEMBER_SPECS,
} from "@qsl/core/expressions";
import { hclAttributesForKind } from "@qsl/language-service";
import { z } from "zod";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import prettier from "prettier";
const check = process.argv.includes("--check");
async function output(file, value, parser = "markdown") {
  const text = await prettier.format(
    typeof value === "string" ? value : JSON.stringify(value),
    { parser },
  );
  if (check) {
    if ((await readFile(file, "utf8")) !== text)
      throw Error(file + " differs; run spec:generate");
  } else await writeFile(file, text);
}
await mkdir("spec/schemas", { recursive: true });
const lines = [
  "# Resource catalog — working draft 0.2.0",
  "",
  "Generated from the canonical resource registry. All 29 current resource kinds are included. Each linked JSON Schema describes the normalized IR, including nested types, required fields, bounds and defaults. HCL uses the listed attributes plus kind-specific blocks described in the specification. JSON Schema cannot express every semantic refinement; resource validators and verifier rules remain part of the normative contract.",
  "",
];
for (const r of RESOURCE_KINDS) {
  await output(
    `spec/schemas/${r.kind}.json`,
    z.toJSONSchema(r.schema, { unrepresentable: "any" }),
    "json",
  );
  lines.push(
    `## ${r.kind}`,
    "",
    r.description,
    "",
    `HCL form: ${r.authoring === "anonymous" ? "anonymous block" : "one quoted identifier label"}.`,
    "",
    `Fields: ${
      [...hclAttributesForKind(r.kind)]
        .sort()
        .map((x) => "`" + x + "`")
        .join(", ") || "none"
    }.`,
    "",
    `Output members accepted by kind checks: ${
      EXPRESSION_MEMBERS.filter((m) => m.appliesToKind?.(r.kind) === true)
        .map((m) => `[${m.name}](expressions.md#${m.name.toLowerCase()})`)
        .join(", ") || "none"
    }.`,
    "",
    `Output members with unresolved applicability: ${
      EXPRESSION_MEMBERS.filter((m) => m.appliesToKind?.(r.kind) === undefined)
        .map((m) => `[${m.name}](expressions.md#${m.name.toLowerCase()})`)
        .join(", ") || "none"
    }. Acceptance is not a complete runtime answer type; see the linked member contracts.`,
    "",
    `[Complete normalized schema](schemas/${r.kind}.json) · [Mapping and semantic constraints](../packages/qsl-core/src/resources/${["image", "video", "audio", "file"].includes(r.kind) ? "asset" : r.kind === "terminationReason" ? "termination-reason" : r.kind === "videoResponse" ? "video-response" : r.kind === "textHighlight" ? "text-highlight" : r.kind === "cardSort" ? "card-sort" : r.kind === "maxdiffPick" ? "maxdiff-pick" : r.kind === "conjointPick" ? "conjoint-pick" : r.kind === "forEach" ? "for-each" : r.kind === "choiceList" ? "choice-list" : r.kind === "oneOf" ? "one-of" : r.kind === "manyOf" ? "many-of" : r.kind === "orderOf" ? "order-of" : r.kind}.ts)`,
    "",
  );
}
await output("spec/fields.md", lines.join("\n"));
await output(
  "spec/dynamic-fields.json",
  Object.fromEntries(
    RESOURCE_KINDS.map((spec) => [
      spec.kind,
      {
        producedValue: spec.outputType
          ? "resource-owned"
          : "not exposed or unresolved",
        fields: [
          ...new Map(
            dynamicFieldInventory(
              spec.schema,
              new Set(RESOURCE_KINDS.map((kind) => kind.schema)),
            ).map((site) => {
              const entry = {
                path: site.path,
                ...describeDynamicContract(site.contract),
              };
              return [JSON.stringify(entry), entry];
            }),
          ).values(),
        ],
      },
    ]),
  ),
  "json",
);
const expr = [
  "# Expression reference — working draft 0.2.0",
  "",
  "Generated from the same registries used by verification and editor tooling. Applicability that depends on a binding’s data type is checked by the verifier, rather than inferred solely from its resource kind.",
  "",
  "## Functions",
  "",
];
for (const f of STANDARD_FUNCTIONS)
  expr.push(
    `### ${f.name}`,
    "",
    "`" + f.signature + "`",
    "",
    f.description,
    "",
  );
expr.push("## Members", "");
for (const m of EXPRESSION_MEMBERS)
  expr.push(
    `### ${m.name}`,
    "",
    m.description,
    "",
    `Kind: ${m.kind}. Example: \`${m.example}\`.`,
    "",
    `Resource kinds not ruled out by the registry: ${RESOURCE_KINDS.filter(
      (r) => m.appliesToKind?.(r.kind) !== false,
    )
      .map((r) => r.kind)
      .join(", ")}.`,
    "",
  );
expr.push("## Session fields", "");
for (const m of SESSION_MEMBER_SPECS)
  expr.push(
    `### ${m.name}`,
    "",
    "`" + m.signature + "`",
    "",
    m.description,
    "",
  );
await output("spec/expressions.md", expr.join("\n"));
const grammar = JSON.parse(
  await readFile("packages/qsl-vscode/syntaxes/qsl.tmLanguage.json", "utf8"),
);
grammar.patterns.find((p) => p.name === "keyword.control.qsl").match =
  "\\b(" + RESOURCE_KINDS.map((r) => r.kind).join("|") + ")\\b";
await output(
  "packages/qsl-vscode/syntaxes/qsl.tmLanguage.json",
  grammar,
  "json",
);

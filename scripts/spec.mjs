import {
  RESOURCE_KINDS,
  RESOURCE_SOURCE_PATHS,
  outputSchema,
  dynamicFieldInventory,
  describeDynamicContract,
  TranslationFileSchema,
} from "@questra-ai/osl-core/portable";
import {
  STANDARD_FUNCTIONS,
  EXPRESSION_MEMBERS,
  resourceMembers,
  resourceKindExposesMember,
  SESSION_MEMBER_SPECS,
  FILE_MEMBERS,
} from "@questra-ai/osl-core/expressions";
import { hclAttributesForKind } from "@questra-ai/osl-language-service";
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
await mkdir("spec/outputs", { recursive: true });
const lines = [
  "# Resource catalog — working draft 0.1.0",
  "",
  "[Specification overview](README.md) · [Shared language rules](language.md) · [Element reference](README.md#supported-element-types)",
  "",
  `Generated from the canonical resource registry. Every current resource kind is included. Each linked JSON Schema describes the normalized IR, including nested types, required fields, bounds and defaults. HCL uses the listed attributes plus kind-specific blocks described in the specification. JSON Schema cannot express every semantic refinement; resource validators and verifier rules remain part of the normative contract.`,
  "",
];
for (const r of RESOURCE_KINDS) {
  if (r.members)
    await output(
      `spec/outputs/${r.kind}.json`,
      z.toJSONSchema(outputSchema(r.members), { unrepresentable: "any" }),
      "json",
    );
  await output(
    `spec/schemas/${r.kind}.json`,
    z.toJSONSchema(r.schema, { unrepresentable: "any" }),
    "json",
  );
  lines.push(
    `## ${r.kind}`,
    "",
    `[${r.kind} element guide](elements/${r.kind}.md)`,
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
      resourceMembers(r.kind)
        .filter((m) => m.appliesToKind?.(r.kind) === true)
        .map((m) => `[${m.name}](expressions.md#${m.name.toLowerCase()})`)
        .join(", ") || "none"
    }.`,
    "",
    `Output members with unresolved applicability: ${
      resourceMembers(r.kind)
        .filter((m) => m.appliesToKind?.(r.kind) === undefined)
        .map((m) => `[${m.name}](expressions.md#${m.name.toLowerCase()})`)
        .join(", ") || "none"
    }. Acceptance is not a complete runtime answer type; see the linked member contracts.`,
    "",
    `[Complete normalized schema](schemas/${r.kind}.json) · [Mapping and semantic constraints](../packages/osl-core/src/resources/${RESOURCE_SOURCE_PATHS[r.kind]})`,
    "",
  );
  if (r.members)
    lines.push(
      `Output schema: [${r.kind}](outputs/${r.kind}.json). Cross-field refinements remain normative in the resource module.`,
      "",
      ...Object.entries(r.members).flatMap(([name, member]) => [
        `- **${name}**: ${member.description} Example: \`${member.example}\`.`,
        "",
      ]),
    );
}
await output("spec/fields.md", lines.join("\n"));
await output(
  "spec/schemas/translation-file.json",
  z.toJSONSchema(TranslationFileSchema, { unrepresentable: "any" }),
  "json",
);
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
  "# Expression reference — working draft 0.1.0",
  "",
  "Generated from the same registries used by verification and editor tooling. Applicability that depends on a binding’s data type is checked by the verifier, rather than inferred solely from its resource kind.",
  "",
  "[Specification overview](README.md) · [Expression and scope rules](language.md#expressions-and-references) · [Element reference](README.md#supported-element-types)",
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
expr.push(
  "## File members",
  "",
  'A file, `file("name")`, is read through one of these members.',
  "",
);
for (const [name, description] of Object.entries(FILE_MEMBERS))
  expr.push(`### file(…).${name}`, "", description, "");
expr.push("## Members", "");
for (const m of EXPRESSION_MEMBERS) {
  const owners = RESOURCE_KINDS.filter((r) => r.members?.[m.name]);
  expr.push(
    `### ${m.name}`,
    "",
    owners.length
      ? `Shared contract (resource-specific contracts below take precedence): ${m.description}`
      : m.description,
    "",
    `Kind: ${m.kind}. Example: \`${m.example}\`.`,
    "",
    `Resource kinds not ruled out by the registry: ${RESOURCE_KINDS.filter(
      (r) => resourceKindExposesMember(r.kind, m.name) !== false,
    )
      .map((r) => r.kind)
      .join(", ")}.`,
    "",
  );
  for (const owner of owners) {
    const member = owner.members[m.name];
    expr.push(
      `**${owner.kind}**: ${member.description} Example: \`${member.example}\`.`,
      "",
    );
  }
}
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
  await readFile("packages/osl-vscode/syntaxes/osl.tmLanguage.json", "utf8"),
);
grammar.patterns.find((p) => p.name === "keyword.control.osl").match =
  "\\b(" + RESOURCE_KINDS.map((r) => r.kind).join("|") + ")\\b";
await output(
  "packages/osl-vscode/syntaxes/osl.tmLanguage.json",
  grammar,
  "json",
);

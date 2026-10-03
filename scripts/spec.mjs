import { authoringSchemas } from "@qsl/core/portable";
import { readFile, writeFile, readdir } from "node:fs/promises";
import prettier from "prettier";
const fields = [
  "# Field catalog — working draft 0.1.0",
  "",
  "Generated from the shared schema; normative with spec/README.md. Do not edit manually.",
  "",
];
for (const [kind, schema] of Object.entries(authoringSchemas)) {
  fields.push(
    "## " + kind,
    "",
    schema.description,
    "",
    "| Field | Required | Contract |",
    "| --- | --- | --- |",
  );
  for (const [name, f] of Object.entries(schema.fields))
    fields.push(
      `| ${name} | ${f.required ? "yes" : "no"} | ${f.description.replaceAll("|", "\\|")} |`,
    );
  fields.push("");
}
const codes = new Map();
for (const name of await readdir("packages/qsl-core/src")) {
  if (!name.endsWith(".ts")) continue;
  const source = await readFile("packages/qsl-core/src/" + name, "utf8");
  for (const match of source.matchAll(
    /(?:issue\(|new (?:PathError|ExpressionError)\(|code:)\s*[\s\S]{0,180}?"([a-z]+(?:-[a-z]+)+)"/g,
  )) {
    const code = match[1];
    if (!codes.has(code)) codes.set(code, new Set());
    codes.get(code).add(name);
  }
}
// A conservative catalog also includes literal diagnostic identifiers used via helper functions.
for (const name of await readdir("packages/qsl-core/src")) {
  const source = await readFile("packages/qsl-core/src/" + name, "utf8");
  for (const match of source.matchAll(/"([a-z]+(?:-[a-z]+)+)"/g)) {
    const code = match[1];
    if (
      ["qsl-authoring", "qsl-executable", "screen-out", "over-quota"].includes(
        code,
      )
    )
      continue;
    if (!codes.has(code)) codes.set(code, new Set());
    codes.get(code).add(name);
  }
}
for (const code of ["qsl-authoring", "qsl-executable"]) codes.delete(code);
const diagnostics = [
  "# Diagnostic identifiers — working draft 0.1.0",
  "",
  "Generated source identifier inventory. The listed module contains the exact condition and message; the spec defines the semantic requirements. Tests pin exercised codes and ranges. No code is an API success signal.",
  "",
  "| Identifier | Implementation |",
  "| --- | --- |",
  ...Array.from(codes)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([code, files]) =>
        `| ${code} | ${[...files].map((f) => "[" + f + "](../packages/qsl-core/src/" + f + ")").join(", ")} |`,
    ),
  "",
];
for (const [file, lines] of [
  ["spec/fields.md", fields],
  ["spec/diagnostics.md", diagnostics],
]) {
  const content = await prettier.format(lines.join("\n"), {
    parser: "markdown",
  });
  if (process.argv.includes("--check")) {
    if ((await readFile(file, "utf8")) !== content)
      throw new Error(file + " differs; run npm run spec:generate");
  } else await writeFile(file, content);
}

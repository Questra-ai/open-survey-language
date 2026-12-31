import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "@cdktf/hcl2json";
import { createLanguageService } from "@questra-ai/osl-language-service";
import {
  ProgramSchema,
  compileHcl,
  serializeProgramToHcl,
} from "@questra-ai/osl-core";

const service = createLanguageService(parse);
const source = await readFile("fixtures/template-signs.osl", "utf8");

test("signs before values and conditions verify, keep their meaning and round-trip", async () => {
  const { diagnostics, program } = await service.diagnostics(source);
  assert.deepEqual(diagnostics, []);
  const [, , member, summary, notes, receipt] = program;
  assert.deepEqual(
    member.choices.choices.map((choice) => choice.label),
    [
      'Yes, I save 5${"%"}%{if price.answered} of ${"$"}${price.value}%{endif}',
      "No, I pay $%{if price.answered}${price.value}%{else}0%{endif}",
    ],
  );
  assert.equal(
    summary.expression,
    '`Paid ${"$"}${price.value}, less %{if member.value == 1}5${"%"}%{else}0${"%"}%{endif}%{if price.value > 10}$%{else}${"%"}%{endif}{x}`',
  );
  assert.equal(
    notes.expression,
    '[for n in [1, 2] : "Ticket ${n}: ${"$"}${price.value}, 5${"%"}%{if n == 1} off%{endif}"]',
  );
  assert.equal(
    receipt.content,
    [
      'You paid ${"$"}${price.value}, and saved %{if member.value == 1}5${"%"}%{else}0${"%"}%{endif}.',
      'Three signs: ${"$$$"}${price.value}. In US$%{if price.value > 10} and more%{endif}, 5%${price.value}.',
      "Type $${name}, 5%%{rate} or $${code} as shown.",
      "",
    ].join("\n"),
  );
  const again = await compileHcl(serializeProgramToHcl(program));
  assert.equal(again.error, undefined);
  assert.deepEqual(ProgramSchema.parse(again.program), program);
});

test("findings and hover beside a sign point at what is written there", async () => {
  // Each change is on a line with a sign before it, or a line below one.
  for (const [from, to, expected] of [
    [
      '"Paid ${"$"}${price.value}, less ${member.value == 1 ? "5%" : "0%"}${price.value > 10 ? "$" : "%"}{x}"',
      '"Paid ${"$"}${cost.value}, 5${"%"}{x}"',
      ["low", '"Paid ${"$"}${cost.value}, 5${"%"}{x}"'],
    ],
    [
      'name = "Synthetic signs before values contract"',
      'name = "Costs ${"$"}${price.value}"',
      ["parse", "${"],
    ],
    [
      'name = "Synthetic signs before values contract"',
      'name = "Costs ${"$"}{5}"\n  nmae = "x"',
      ["unknown-attribute", "nmae"],
    ],
    [
      "as shown.\n  EOT\n}",
      "as shown.\n  EOT\n  whn = true\n}",
      ["unknown-attribute", "whn"],
    ],
  ]) {
    const changed = source.replace(from, () => to);
    assert.notEqual(changed, source, from);
    const { diagnostics } = await service.diagnostics(changed);
    assert.deepEqual(
      diagnostics.map((d) => [d.code, changed.slice(d.start, d.end)]),
      [expected],
      to,
    );
  }
  const at = source.lastIndexOf("price.value > 10}") + "price.".length;
  const hover = service.hover(source, at + 1);
  assert.deepEqual([hover.start, hover.end], [at, at + "value".length]);
});

test("a conditional's null branch in text shows nothing", async () => {
  const contentOf = async (content) => {
    const { program, error } = await compileHcl(`number "price" {
  prompt = "What did the ticket cost?"
}
display "receipt" {
  content = ${content}
}
`);
    assert.equal(error, undefined);
    return program.at(-1).content;
  };
  for (const [withNull, withBlank] of [
    [
      '"Paid${price.value > 10 ? " a lot" : null}."',
      '"Paid${price.value > 10 ? " a lot" : ""}."',
    ],
    [
      '"Paid ${price.value > 10 ? null /* no note */ : price.value}."',
      '"Paid ${price.value > 10 ? "" /* no note */ : price.value}."',
    ],
    [
      '"Paid ${price.value > 10 ? "a lot" : price.value > 5 ? null : "little"}."',
      '"Paid ${price.value > 10 ? "a lot" : price.value > 5 ? "" : "little"}."',
    ],
    [
      '<<EOT\nPaid ${~ price.value > 10 ? "a lot" : null ~} today\nEOT',
      '<<EOT\nPaid ${~ price.value > 10 ? "a lot" : "" ~} today\nEOT',
    ],
  ])
    assert.equal(await contentOf(withNull), await contentOf(withBlank));

  // The word itself, a comparison and an expression keep their null.
  for (const [content, expected] of [
    [
      '"Type ${price.value == null ? "null" : "0"}."',
      "Type %{if price.value == null}null%{else}0%{endif}.",
    ],
    [
      '"${price.value > 10 ? "a lot" : null}"',
      '${price.value > 10 ? "a lot" : null}',
    ],
    [
      '"Paid ${upper(price.value > 10 ? "a lot" : null)}."',
      'Paid ${upper(price.value > 10 ? "a lot" : null)}.',
    ],
  ])
    assert.equal(await contentOf(content), expected);
});

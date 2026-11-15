import test from "node:test";
import assert from "node:assert/strict";
import {
  compileHcl,
  ProgramSchema,
  serializeProgramToHcl,
  choiceListOutputs,
  OneOfAnswerSchema,
} from "@questra-ai/osl-core/portable";
import { createLanguageService } from "@questra-ai/osl-language-service";
import { parse } from "@cdktf/hcl2json";
const source = `choiceList "Dictionary" {
 choices = [{ value = true, label = "Yes" }, {value = false, label = "No"}]
}
oneOf "Pick" {
 prompt = "Choose"
 choices = [for item in Dictionary.choices : item]
}
compute "Copy" {
 type = "boolean"
 expression = Pick.value
}
`;
test("combined dictionary output feeds direct oneOf comprehension and retains typed roundtrip", async () => {
  const service = createLanguageService(parse);
  assert.deepEqual((await service.diagnostics(source)).diagnostics, []);
  const first = ProgramSchema.parse((await compileHcl(source, parse)).program);
  const serialized = serializeProgramToHcl(first);
  assert.match(
    serialized,
    /choices = \[for item in Dictionary.choices : item\]/,
  );
  assert.deepEqual(
    ProgramSchema.parse((await compileHcl(serialized, parse)).program),
    first,
  );
  assert.deepEqual(
    choiceListOutputs(first[0]).choices.map((c) => c.value),
    [true, false],
  );
  assert(
    OneOfAnswerSchema.safeParse({
      value: true,
      selected: { value: true, label: "Yes" },
      answered: true,
      presented: true,
      otherText: null,
      noAnswer: null,
      entryTrace: null,
    }).success,
  );
  assert(
    (
      await service.diagnostics(
        source.replace('type = "boolean"', 'type = "number"'),
      )
    ).diagnostics.some((d) => d.message.includes("boolean | null")),
  );
});

import { describe, expect, it } from "vitest";
import {
  MATRIX_ANSWER_KIND_NAMES,
  MATRIX_ANSWER_KINDS,
  MatrixAnswerSchema,
} from "./matrix-answer.ts";

function zodDiscriminatorKinds(schema: {
  options: ReadonlyArray<{ shape: { kind: { value: string } } }>;
}): string[] {
  return schema.options.map((option) => option.shape.kind.value);
}

describe("nested kind registries", () => {
  it("keeps MATRIX_ANSWER_KINDS in sync with MatrixAnswerSchema", () => {
    const fromZod = new Set(zodDiscriminatorKinds(MatrixAnswerSchema));
    const fromRegistry = new Set(MATRIX_ANSWER_KIND_NAMES);
    expect(fromRegistry).toEqual(fromZod);
    expect(MATRIX_ANSWER_KINDS).toHaveLength(fromZod.size);
  });
});

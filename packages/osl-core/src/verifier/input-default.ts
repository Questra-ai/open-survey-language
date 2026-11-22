import { checkboxMinimumSatisfied } from "../resources/checkbox-bounds.ts";
/** Conservative declaration checks. A host must validate resolved answers at runtime. */
import type { InputResource } from "../resources/index.ts";
import type { VerifyContext } from "../resources/registry.ts";
import { literalExpressionValue } from "../shared/expression-result.ts";

export function verifyInputDefault(
  resource: InputResource,
  ctx: VerifyContext,
): void {
  const literal =
    resource.default === undefined
      ? { known: true as const, value: null }
      : literalExpressionValue(resource.default);
  const disabled =
    resource.disabled === undefined
      ? { known: true as const, value: false }
      : literalExpressionValue(resource.disabled);
  const autoSet = resource.autoSet
    ? literalExpressionValue(resource.autoSet.when)
    : { known: true as const, value: false };
  const emit = (reason: string) =>
    ctx.emit({
      path: `${ctx.path}.${resource.default === undefined ? "disabled" : "default"}`,
      level: "low",
      reason,
    });
  if (
    disabled.known &&
    disabled.value === true &&
    !resource.optional &&
    literal.known &&
    literal.value === null &&
    autoSet.known &&
    autoSet.value === false
  )
    emit(
      "required disabled input has no initial answer; provide a valid default, enable editing or make it optional",
    );
  if (
    resource.default === undefined ||
    !literal.known ||
    literal.value === null
  )
    return;
  const value = literal.value;
  if (
    resource.kind === "radio" ||
    resource.kind === "checkbox" ||
    resource.kind === "rank"
  ) {
    const values =
      resource.kind === "radio" ? [value] : Array.isArray(value) ? value : [];
    if (new Set(values.map((v) => JSON.stringify(v))).size !== values.length)
      emit("default selections must be unique");
    if (resource.choices.kind === "static") {
      const choices = resource.choices.choices;
      for (const v of values) {
        const choice = choices.find((c) => c.value === v);
        if (!choice)
          emit(`default value ${JSON.stringify(v)} is not a declared choice`);
        else if (
          [choice.showIf, "when" in choice ? choice.when : undefined].some(
            (expr) => {
              if (typeof expr !== "string") return false;
              const result = literalExpressionValue(expr);
              return result.known && result.value === false;
            },
          )
        )
          emit(`default value ${JSON.stringify(v)} is statically hidden`);
      }
      if (
        resource.kind === "checkbox" &&
        values.length > 1 &&
        choices.some(
          (c) => "exclusive" in c && c.exclusive && values.includes(c.value),
        )
      )
        emit(
          "default cannot combine an exclusive choice with other selections",
        );
    }
    if (resource.kind !== "radio" && Array.isArray(value)) {
      if (
        resource.kind === "checkbox"
          ? !checkboxMinimumSatisfied(value.length, resource)
          : resource.min !== undefined && value.length < resource.min
      )
        emit("default has fewer selections than min");
      if (resource.max !== undefined && value.length > resource.max)
        emit("default has more selections than max");
    }
  }
  if (resource.kind === "scalar" && resource.repeat && Array.isArray(value)) {
    if (
      value.length < resource.repeat.min ||
      value.length > resource.repeat.max
    )
      emit("default length is outside repeat bounds");
  }
  for (const constraint of resource.validation ?? []) {
    if (
      (constraint.kind === "min" || constraint.kind === "max") &&
      typeof value === "number"
    ) {
      const bound =
        typeof constraint.value === "number"
          ? { known: true as const, value: constraint.value }
          : literalExpressionValue(constraint.value);
      if (
        bound.known &&
        typeof bound.value === "number" &&
        (constraint.kind === "min" ? value < bound.value : value > bound.value)
      )
        emit(`default violates ${constraint.kind} constraint`);
    }
    if (
      constraint.kind === "length" &&
      (typeof value === "string" || Array.isArray(value)) &&
      ((constraint.min !== undefined && value.length < constraint.min) ||
        (constraint.max !== undefined && value.length > constraint.max))
    )
      emit("default violates length constraint");
    if (constraint.kind === "regex" && typeof value === "string") {
      try {
        if (!new RegExp(constraint.pattern).test(value))
          emit("default violates regex constraint");
      } catch {
        /* Invalid patterns are not executable validation evidence. */
      }
    }
    if (constraint.kind === "expression") {
      const result = literalExpressionValue(constraint.expression);
      if (result.known && result.value === false)
        emit("default cannot satisfy a constant-false validation predicate");
    }
  }
}

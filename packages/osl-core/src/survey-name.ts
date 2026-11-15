export type SurveyNameResource = {
  kind: string;
  name?: unknown;
  locale?: unknown;
  [key: string]: unknown;
};

export type SurveyNameProgram = ReadonlyArray<SurveyNameResource>;

export function isSurveyNameProgram(
  value: unknown,
): value is SurveyNameProgram {
  return (
    Array.isArray(value) &&
    value.every(
      (resource): resource is SurveyNameResource =>
        resource !== null &&
        typeof resource === "object" &&
        "kind" in resource &&
        typeof resource.kind === "string",
    )
  );
}

export function normalizeSurveyName(
  name: string | null | undefined,
): string | undefined {
  const trimmed = name?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export function getSurveyName(program: SurveyNameProgram): string | undefined {
  for (const resource of program) {
    if (resource.kind === "metadata" && typeof resource.name === "string") {
      return normalizeSurveyName(resource.name);
    }
  }
  return undefined;
}

export function setSurveyName(
  program: SurveyNameProgram,
  name: string,
): SurveyNameResource[] {
  const normalized = normalizeSurveyName(name);
  if (!normalized) {
    throw new Error("Survey name must not be empty.");
  }

  let foundMetadata = false;
  const next = program.map((resource) => {
    if (resource.kind !== "metadata") return resource;
    foundMetadata = true;
    return { ...resource, name: normalized };
  });

  if (foundMetadata) return next;
  return [{ kind: "metadata", name: normalized, locale: "en-US" }, ...next];
}

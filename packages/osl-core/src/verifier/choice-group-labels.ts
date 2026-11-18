import type { Choice } from "../shared/choice.ts";
import type { Finding } from "../resources/registry.ts";
import { checkContentMarkup } from "./content-markup.ts";

export function checkChoiceGroupLabels(
  choices: readonly Choice[],
  path: string,
  findings: Finding[],
): void {
  const groupLabels = new Map<string, string>();
  choices.forEach((choice, i) => {
    if (choice.groupLabel === undefined) return;
    const labelPath = `${path}[${i}].groupLabel`;
    if (!choice.group) {
      findings.push({
        path: labelPath,
        level: "low",
        reason: "groupLabel requires a group identifier",
      });
    } else {
      const previous = groupLabels.get(choice.group);
      if (previous !== undefined && previous !== choice.groupLabel) {
        findings.push({
          path: labelPath,
          level: "low",
          reason: `group "${choice.group}" has conflicting visible headings`,
        });
      }
      groupLabels.set(choice.group, choice.groupLabel);
    }
    checkContentMarkup(choice.groupLabel, labelPath, findings);
  });
}

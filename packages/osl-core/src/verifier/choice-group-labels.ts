import {
  isChoiceGroup,
  type Choice,
  type ChoiceEntry,
  type ChoiceGroup,
} from "../shared/choice.ts";
import type { Finding } from "../resources/registry.ts";
import { checkContentMarkup } from "./content-markup.ts";

/** A group's heading is visible text: nonempty and in the allowed markup. */
export function checkChoiceGroups(
  entries: readonly ChoiceEntry[],
  path: string,
  findings: Finding[],
): void {
  entries.forEach((entry, i) => {
    if (!isChoiceGroup<Choice, ChoiceGroup>(entry)) return;
    const labelPath = `${path}[${i}].label`;
    if (entry.label.trim().length === 0)
      findings.push({
        path: labelPath,
        level: "low",
        reason: `choice group "${entry.key}" label is empty`,
      });
    checkContentMarkup(entry.label, labelPath, findings);
  });
}

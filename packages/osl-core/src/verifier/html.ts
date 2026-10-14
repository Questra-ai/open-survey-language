/**
 * HTML balance check — flags unbalanced tag pairs in Content fields.
 *
 * Conservative: only checks a fixed list of common emphasis / structural
 * tags (`strong`, `em`, `u`, `b`, `i`, `p`, `span`, `div`). Anything
 * exotic is silently allowed.
 */
import type { Finding } from "../resources/registry.ts";

export function checkHtmlBalance(
  content: string,
  path: string,
  findings: Finding[],
): void {
  if (typeof content !== "string") return;
  const tagsToCheck = ["strong", "em", "u", "b", "i", "p", "span", "div"];
  for (const tag of tagsToCheck) {
    const opens = countMatches(content, new RegExp(`<${tag}\\b[^>]*>`, "gi"));
    const closes = countMatches(content, new RegExp(`</${tag}>`, "gi"));
    if (opens !== closes) {
      findings.push({
        path,
        level: "medium",
        reason: `unbalanced <${tag}> tags (${opens} open, ${closes} close)`,
      });
    }
  }
}

function countMatches(s: string, re: RegExp): number {
  return (s.match(re) ?? []).length;
}

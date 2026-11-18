/**
 * Content markup check — content is Markdown, and the only raw HTML it may
 * hold is `<u>…</u>`, `<br>` and `<span style="…">…</span>` whose style
 * declares only `color` and `background-color`. Anything else is an error.
 *
 * The rule itself lives in `../shared/content-markup.ts`.
 */
import type { Finding } from "../resources/registry.ts";
import { contentMarkupIssues } from "../shared/content-markup.ts";

export function checkContentMarkup(
  content: string,
  path: string,
  findings: Finding[],
): void {
  if (typeof content !== "string") return;
  for (const reason of contentMarkupIssues(content))
    findings.push({ path, level: "low", reason });
}

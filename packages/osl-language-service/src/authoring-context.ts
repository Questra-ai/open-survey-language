/** Source locations select a core scope; editor adapters do not invent scope rules. */
import {
  buildResourceScopes,
  resourceTypeEnvironment,
  scanProgramBlocksFlat,
  type Program,
  type Resource,
  type ScannedSourceBlock,
} from "@questra-ai/osl-core/portable";
import type { OslDocument } from "./language-service.ts";

export function authoringContext(document: OslDocument, offset: number) {
  const blocks = scanProgramBlocksFlat(document.text);
  const blockPaths = new Map<string, ScannedSourceBlock>();
  const build = (
    candidates: ScannedSourceBlock[],
    parent: string,
  ): Resource[] => {
    const roots = candidates.filter(
      (block) =>
        !candidates.some(
          (other) =>
            other !== block &&
            other.offset < block.offset &&
            other.endOffset >= block.endOffset,
        ),
    );
    return roots.map((block, i) => {
      const path = `${parent}[${i}]`;
      blockPaths.set(path, block);
      const attr = (key: string) => {
        const a = block.attributes.find((a) => a.key === key);
        return a
          ? document.text.slice(a.valueOffset ?? a.offset, a.endOffset).trim()
          : "";
      };
      const node = {
        kind: block.kind,
        name: block.label ?? "",
        ...(block.kind === "forEach"
          ? { as: attr("as").replace(/^"|"$/g, ""), over: attr("over") }
          : {}),
      } as unknown as Resource;
      if (
        node.kind === "page" ||
        node.kind === "group" ||
        node.kind === "forEach"
      )
        node.body = build(
          candidates.filter(
            (child) =>
              child.offset > block.offset && child.endOffset < block.endOffset,
          ),
          `${path}.body`,
        );
      return node;
    });
  };
  const skeleton = build(blocks, "program");
  const index = buildResourceScopes(document.program ?? (skeleton as Program));
  const enclosing = [...blockPaths]
    .filter(([, block]) => offset >= block.offset && offset <= block.endOffset)
    .sort(
      (a, b) => a[1].endOffset - a[1].offset - (b[1].endOffset - b[1].offset),
    )[0];
  const scope = (enclosing ? index.byPath.get(enclosing[0]) : undefined) ?? {
    declared: new Map(),
    iterators: new Map(),
  };
  const visible = blocks.filter(
    (block) => block.label && scope.declared.has(block.label),
  );
  return {
    index,
    scope,
    visible,
    block: enclosing?.[1],
    path: enclosing?.[0],
    env: document.program ? resourceTypeEnvironment(index, scope) : undefined,
  };
}

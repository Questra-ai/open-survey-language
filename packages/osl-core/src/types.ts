/**
 * Public types barrel — re-exports the canonical IR shape from its
 * decomposed homes:
 *   - leaf building blocks live under `./shared/` (one file per concept).
 *   - resource kinds live under `./resources/` (one file per kind).
 *
 * This file exists so `@questra-ai/osl-core/portable/types` keeps the same surface
 * after the round-1 reorg. New code should import from the same sub-path
 * (`@questra-ai/osl-core/portable/types`); deep imports into `./shared/` or
 * `./resources/` are internal.
 */
export * from "./shared/index.ts";
export * from "./resources/index.ts";

/**
 * Public types barrel — re-exports the canonical IR shape from its
 * decomposed homes:
 *   - leaf building blocks live under `./shared/` (one file per concept).
 *   - resource kinds live under `./resources/` (one file per kind).
 *
 * Consumers import from this barrel; deep imports into `./shared/` or
 * `./resources/` are internal.
 */
export * from "./shared/index.ts";
export * from "./resources/index.ts";

/**
 * Public HCL parser barrel — re-exports from `./parse-hcl/index.ts`.
 *
 * The HCL parser is decomposed under `./parse-hcl/`: scanner, assembler,
 * interpolation helpers, and the shared mappers used by per-kind
 * `fromHcl` functions.
 */
export * from "./parse-hcl/index.ts";

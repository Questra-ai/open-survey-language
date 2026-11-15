/**
 * Public expressions barrel — re-exports from `./expressions/index.ts`.
 *
 * The expression sub-language is decomposed under `./expressions/`:
 * parser, serializer, normalizer, env-aware rules, and the three
 * registries (members / functions / globals) live in separate files.
 *
 * This file exists so `@questra-ai/osl-core/expressions` keeps the same
 * surface after the round-1 reorg.
 */
export * from "./expressions/index.ts";

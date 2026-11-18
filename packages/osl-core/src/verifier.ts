/**
 * Public verifier barrel — re-exports from `./verifier/index.ts`.
 *
 * Per-kind rules live with their schema/types in `./resources/<kind>.ts`.
 * The orchestrator and shared utilities (expression-checks, pipe, content-markup, scope)
 * live under `./verifier/`.
 */
export * from "./verifier/index.ts";

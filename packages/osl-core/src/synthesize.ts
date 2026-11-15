/**
 * IR → IR synthesizers — small helpers that lift implicit information
 * from the IR into explicit synthetic resources for adapters to
 * consume through their existing resource-level paths.
 */
export {
  groupChoiceTerminates,
  synthesizeChoiceTerminates,
  isChoiceInputResource,
} from "./synthesize/choice-terminates.ts";
export type { ChoiceTerminateGroup } from "./synthesize/choice-terminates.ts";

/**
 * IR → IR synthesizers — small helpers that lift implicit information
 * from the IR into explicit synthetic resources for adapters to
 * consume through their existing resource-level paths.
 */
export {
  groupChoiceTerminates,
  synthesizeChoiceTerminates,
  isChoiceInputResource,
  groupGridColumnTerminates,
  synthesizeGridColumnTerminates,
  isPickGridResource,
} from "./synthesize/choice-terminates.ts";
export type {
  ChoiceTerminateGroup,
  GridColumnTerminateGroup,
} from "./synthesize/choice-terminates.ts";

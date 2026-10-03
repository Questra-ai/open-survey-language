/** Generic context for resource-owned structural output definitions. */
import type { ValueType } from "./value-types.ts";
export type OutputContext = {
  resource(name: string): unknown;
  expression(source: string): ValueType;
};
export type OutputContract<R = unknown> = (
  resource: R,
  member: string,
  context: OutputContext,
) => ValueType | undefined;

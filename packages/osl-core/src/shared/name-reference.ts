/**
 * A field that names another element, such as `outcome = underage` on a
 * `terminate` or `to = Q9` on a `skip`. The name is written as a bare
 * identifier, never as a quoted string; the normalized resource stores it.
 */
import { IdentifierSchema, type Identifier } from "./identifier.ts";

/**
 * A mapping error that belongs to one attribute of the block being mapped.
 * The assembler prefixes it with the attribute's source location.
 */
export class HclAttributeError extends Error {
  readonly attribute: string;
  /** The template sequence the error is about, when it is about one. */
  readonly fragment: string | undefined;
  constructor(attribute: string, message: string, fragment?: string) {
    super(message);
    this.name = "HclAttributeError";
    this.attribute = attribute;
    this.fragment = fragment;
  }
}

/**
 * Read `<attribute> = <name>`. hcl2json renders a bare identifier as
 * `${name}`; a quoted string arrives without the wrapper and is refused.
 */
export function readNameReference(
  raw: unknown,
  attribute: string,
  target: string,
  example: string,
): Identifier {
  const name =
    typeof raw === "string"
      ? /^\$\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}$/.exec(raw)?.[1]
      : undefined;
  if (name === undefined)
    throw new HclAttributeError(
      attribute,
      `${attribute} must name ${target} without quotes, for example \`${attribute} = ${example}\``,
    );
  return IdentifierSchema.parse(name);
}

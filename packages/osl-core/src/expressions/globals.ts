/**
 * The `session` binding: what an expression can read about the respondent's
 * session. It holds exactly these fields:
 *
 *   session.device.type      desktop, tablet or mobile
 *   session.device.os        the operating system family
 *   session.device.browser   the browser family
 *   session.locale           the language the survey is being taken in
 *   session.elapsedSeconds   time since the respondent started
 *
 * Each host says which fields it can honour. Anything else about a session
 * (a raw user agent, a browser version) may be recorded with a response but
 * is not something logic can read.
 */
import type { ValueType } from "./value-types.ts";

export const SESSION_ROOT = "session";

export type SessionMemberSpec = {
  /** Path below `session`: `device.type`, `locale`. */
  name: string;
  /** Reading shape — e.g. `session.locale -> string`. */
  signature: string;
  description: string;
  type: ValueType;
  /** Every value the field can hold, where the specification lists them all. */
  values?: readonly string[];
};

/** Every field of `session`, in the order the reference lists them. */
export const SESSION_MEMBER_SPECS: ReadonlyArray<SessionMemberSpec> = [
  {
    name: "device.type",
    signature: "session.device.type -> string",
    description:
      'The kind of device the respondent is using: `"desktop"`, `"tablet"` or `"mobile"`.',
    type: "string",
    values: ["desktop", "tablet", "mobile"],
  },
  {
    name: "device.os",
    signature: "session.device.os -> string",
    description:
      'The operating system family of the device, such as `"iOS"`, `"Android"`, `"Windows"` or `"macOS"`.',
    type: "string",
  },
  {
    name: "device.browser",
    signature: "session.device.browser -> string",
    description:
      'The browser family, such as `"Chrome"`, `"Safari"`, `"Firefox"` or `"Edge"`.',
    type: "string",
  },
  {
    name: "locale",
    signature: "session.locale -> string",
    description:
      'The language the respondent is taking the survey in, as a locale such as `"fr-CA"`: the source locale or one of the survey\'s translated locales.',
    type: "string",
  },
  {
    name: "elapsedSeconds",
    signature: "session.elapsedSeconds -> number",
    description:
      "Seconds since the respondent started the survey, measured by the host and including time away from the screen. A speeder check reads it: `session.elapsedSeconds < 180`.",
    type: "number",
  },
];

/** Fields of `session` that group other fields rather than hold a value. */
export const SESSION_GROUPS: Readonly<Record<string, string>> = {
  device: "The respondent's device: `type`, `os` and `browser`.",
};

/** The type of the whole `session` binding, closed. */
export const SESSION_VALUE_TYPE: ValueType = (() => {
  const root: Record<string, ValueType> = {};
  const groups: Record<string, Record<string, ValueType>> = {};
  for (const spec of SESSION_MEMBER_SPECS) {
    const [head, leaf] = spec.name.split(".");
    if (leaf === undefined) root[head!] = spec.type;
    else (groups[head!] ??= {})[leaf] = spec.type;
  }
  for (const [name, fields] of Object.entries(groups))
    root[name] = { type: "object", fields };
  return { type: "object", fields: root };
})();

/** The fields directly under `session`, or under one of its groups. */
export function sessionFieldsUnder(group?: string): string[] {
  const names = SESSION_MEMBER_SPECS.map((spec) => spec.name.split("."));
  return [
    ...new Set(
      group === undefined
        ? names.map((parts) => parts[0]!)
        : names
            .filter((parts) => parts.length > 1 && parts[0] === group)
            .map((parts) => parts[1]!),
    ),
  ];
}

function fieldList(names: readonly string[], prefix: string): string {
  return names.map((name) => `${prefix}${name}`).join(", ");
}

/**
 * Why reading `session` with this member chain is not allowed, or undefined
 * when the chain reads one of the session's fields. `members` is the chain
 * after `session` (empty for a bare `session`); members past a field (such as
 * `.length` on a text) are left to the type checks.
 */
export function sessionReadIssue(
  members: readonly string[],
): string | undefined {
  const leaves = SESSION_MEMBER_SPECS.map((spec) => `session.${spec.name}`);
  const [head, next] = members;
  if (head === undefined)
    return `session is not a value; read one of its fields: ${leaves.join(", ")}`;
  if (Object.hasOwn(SESSION_GROUPS, head)) {
    const fields = sessionFieldsUnder(head);
    if (next === undefined)
      return `session.${head} groups ${fields.join(", ")}; read one of them, such as session.${head}.${fields[0]}`;
    if (!fields.includes(next))
      return `expression references "session.${head}.${next}" but session.${head} does not expose ".${next}"; its fields are ${fieldList(fields, `session.${head}.`)}`;
    return undefined;
  }
  if (!sessionFieldsUnder().includes(head))
    return `expression references "session.${head}" but session does not expose ".${head}"; its fields are ${leaves.join(", ")}`;
  return undefined;
}

/** Always-in-scope session root — access fields via `session.<field>`. */
export const SURVEY_GLOBALS: ReadonlyArray<string> = [SESSION_ROOT];

/**
 * Session context exposed to every expression as the `session` binding.
 *
 * Fields are **fixed at session init** (or derived once from the init
 * request, e.g. user-agent parsing). They do not change as the respondent
 * advances.
 *
 * Authoring convention: `session.<field>` with snake_case field names.
 */

export const SESSION_ROOT = "session";

export type SessionMemberSpec = {
  name: string;
  /** Calling shape — e.g. `session.device_type -> string`. */
  signature: string;
  description: string;
};

export const SESSION_MEMBER_SPECS: ReadonlyArray<SessionMemberSpec> = [
  {
    name: "device_type",
    signature: "session.device_type -> string",
    description:
      "Device class: 'desktop' / 'tablet' / 'mobile', at session init.",
  },

  {
    name: "browser",
    signature: "session.browser -> string",
    description:
      "Browser family at session init — e.g. 'Chrome', 'Safari', 'Firefox'.",
  },

  {
    name: "os",
    signature: "session.os -> string",
    description:
      "Operating system family at session init — e.g. 'iOS', 'macOS', 'Windows'.",
  },
];

const SESSION_MEMBER_NAMES = new Set(
  SESSION_MEMBER_SPECS.map((spec) => spec.name),
);

export function sessionExposesMember(member: string): boolean {
  return SESSION_MEMBER_NAMES.has(member);
}

/** Always-in-scope session root — access fields via `session.<field>`. */
export const SURVEY_GLOBALS: ReadonlyArray<string> = [SESSION_ROOT];

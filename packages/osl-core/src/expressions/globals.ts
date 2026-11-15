/**
 * Session context exposed to every expression as the `session` binding.
 *
 * Fields are **fixed at session init** (or derived once from the init
 * request, e.g. user-agent parsing). They do not change as the respondent
 * advances — use `now()` for the current clock when comparing elapsed time.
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
      "Device class: 'desktop' / 'tablet' / 'mobile'. Derived from the user agent at session init.",
  },
  {
    name: "user_agent",
    signature: "session.user_agent -> string",
    description: "Raw User-Agent header at session init, untruncated.",
  },
  {
    name: "browser",
    signature: "session.browser -> string",
    description:
      "Browser family at session init — e.g. 'Chrome', 'Safari', 'Firefox'.",
  },
  {
    name: "browser_version",
    signature: "session.browser_version -> string",
    description: "Browser version string (semver-shaped) at session init.",
  },
  {
    name: "os",
    signature: "session.os -> string",
    description:
      "Operating system family at session init — e.g. 'iOS', 'macOS', 'Windows'.",
  },
  {
    name: "architecture",
    signature: "session.architecture -> string",
    description: "CPU architecture at session init — 'x86_64', 'arm64', etc.",
  },
  {
    name: "survey_started_at",
    signature: "session.survey_started_at -> number",
    description:
      "Unix epoch seconds when the interview started. Pair with `now()` for elapsed-time checks, e.g. `now() - session.survey_started_at < 180`.",
  },
];

/** @deprecated Use `SESSION_MEMBER_SPECS`. */
export type SurveyGlobalSpec = SessionMemberSpec;

/** @deprecated Use `SESSION_MEMBER_SPECS`. */
export const SURVEY_GLOBAL_SPECS = SESSION_MEMBER_SPECS;

const SESSION_MEMBER_NAMES = new Set(
  SESSION_MEMBER_SPECS.map((spec) => spec.name),
);

export function sessionExposesMember(member: string): boolean {
  return SESSION_MEMBER_NAMES.has(member);
}

/** Always-in-scope session root — access fields via `session.<field>`. */
export const SURVEY_GLOBALS: ReadonlyArray<string> = [SESSION_ROOT];

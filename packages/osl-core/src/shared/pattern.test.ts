import { describe, expect, it } from "vitest";
import { portablePatternIssue } from "./pattern.ts";

describe("portable pattern subset", () => {
  it.each([
    "[0-9]{5}",
    "^[A-Z]{2}[0-9]{4}$",
    "[A-Za-z ,.'-]+",
    "(?:[0-9]{3}-)?[0-9]{4}",
    "(red|green|blue)",
    "a|",
    "[^,]*",
    "[-a-z]",
    "[a-z-]",
    "[\\]\\[\\\\^]",
    "\\$[0-9]+\\.[0-9]{2}",
    "https?://[a-z.]+/?",
    "x{2,}y{0,3}z{1000}",
    ".+",
    "ü+é?",
  ])("accepts %s", (pattern) => {
    expect(portablePatternIssue(pattern)).toBeUndefined();
  });

  it.each([
    [
      "(?<=a)b",
      "pattern uses a lookbehind at position 1, which is outside the portable pattern subset",
    ],
    [
      "a(?<!b)",
      "pattern uses a lookbehind at position 2, which is outside the portable pattern subset",
    ],
    [
      "(a)\\1",
      "pattern uses a backreference at position 4, which is outside the portable pattern subset",
    ],
    [
      "(?<y>a)\\k<y>",
      "pattern uses a named group at position 1, which is outside the portable pattern subset",
    ],
    [
      "(?P<y>a)",
      "pattern uses a named group at position 1, which is outside the portable pattern subset",
    ],
    [
      "a(?=b)",
      "pattern uses a lookahead at position 2, which is outside the portable pattern subset",
    ],
    [
      "(?i)abc",
      'pattern uses the group form "(?i" at position 1, which is outside the portable pattern subset; only ( … ) and (?: … ) are',
    ],
    [
      "\\d{5}",
      'pattern uses the escape "\\d" at position 1, which is outside the portable pattern subset',
    ],
    [
      "\\bword",
      'pattern uses the escape "\\b" at position 1, which is outside the portable pattern subset',
    ],
    [
      "a*?",
      "pattern has a lazy, possessive or repeated quantifier at position 3, which is outside the portable pattern subset",
    ],
    [
      "a++",
      "pattern has a lazy, possessive or repeated quantifier at position 3, which is outside the portable pattern subset",
    ],
    ["*a", 'pattern has a quantifier "*" at position 1 with nothing to repeat'],
    ["^*", "pattern has a quantifier at position 2 with nothing to repeat"],
    [
      "a{x}",
      'pattern has a "{" at position 2 that is not a quantifier; write \\{ for the character',
    ],
    ["a{1001}", "pattern repeats more than 1000 times at position 2"],
    [
      "a{3,2}",
      "pattern has a quantifier at position 2 whose maximum is below its minimum",
    ],
    [
      "a]",
      'pattern has an unescaped "]" at position 2; write \\] for the character',
    ],
    ["(ab", 'pattern has an unclosed "(" at position 1'],
    ["ab)", 'pattern has an unmatched ")" at position 3'],
    ["[ab", 'pattern has an unclosed "[" at position 1'],
    ["[]a]", "pattern has an empty character class at position 1"],
    [
      "[a[b]]",
      'pattern has an unescaped "[" inside a character class at position 3; write \\[',
    ],
    [
      "[a&&b]",
      'pattern has "&&" inside a character class at position 3, which some engines read as a set operation',
    ],
    [
      "[a-c-e]",
      'pattern has a "-" at position 5 directly after a range; write \\-',
    ],
    [
      "[z-a]",
      "pattern has a character range at position 2 whose end comes before its start",
    ],
    ["abc\\", "pattern ends with a lone backslash"],
    ["", "pattern is empty"],
  ])("rejects %s", (pattern, reason) => {
    expect(portablePatternIssue(pattern)).toBe(reason);
  });
});

/**
 * The portable `pattern` subset: the regular-expression syntax that every
 * mainstream engine reads the same way, so a pattern that verifies behaves the
 * same on every host.
 *
 *   - Literals: any character except `\ ^ $ . | ? * + ( ) [ ] { }`, which
 *     are written escaped (`\.`). `/` may also be escaped.
 *   - Character classes: `.` and bracket classes such as `[a-z0-9]` or
 *     `[^,]`. Inside brackets, `\`, `[` and `]` are written escaped, and so is
 *     `-` unless it is the first or last member; `^` may be escaped. Doubled
 *     `&&`, `--`, `~~` and `||` are not allowed in a class. Shorthand classes
 *     (`\d`, `\w`, `\s`) are not in the subset: engines disagree on whether
 *     they match non-ASCII characters.
 *   - Anchors: `^` and `$`.
 *   - Groups: `( … )` and `(?: … )`.
 *   - Alternation: `|`.
 *   - Quantifiers: `*`, `+`, `?`, `{n}`, `{n,}`, `{n,m}` with counts up to
 *     1000, each following something it can repeat. Lazy (`*?`) and
 *     possessive (`*+`) forms are not in the subset.
 *
 * Everything else is outside it, in particular lookahead and lookbehind,
 * backreferences, named groups, inline flags and escapes such as `\b`, `\n`
 * or `A`. The pattern must match the whole value.
 */

/** Characters with a meaning outside a bracket class. */
const META = new Set([..."\\^$.|?*+()[]{}"]);
/** Characters that may follow `\` outside a bracket class. */
const ESCAPABLE = new Set([...META, "/"]);
/** Characters that may follow `\` inside a bracket class. */
const CLASS_ESCAPABLE = new Set([..."\\[]^-"]);
/** Largest repetition count every engine accepts. */
const MAX_REPEAT = 1000;

class PatternIssue extends Error {}

/** A reason the pattern is outside the portable subset, or undefined when it is inside. */
export function portablePatternIssue(pattern: string): string | undefined {
  try {
    new PatternReader(pattern).read();
    return undefined;
  } catch (error) {
    if (error instanceof PatternIssue) return error.message;
    throw error;
  }
}

class PatternReader {
  private i = 0;
  constructor(private readonly src: string) {}

  read(): void {
    if (this.src.length === 0) this.fail("is empty");
    this.alternation();
    if (this.i < this.src.length) {
      // Only an unmatched `)` stops an alternation at the top level.
      this.fail(`has an unmatched ")" at position ${this.i + 1}`);
    }
  }

  private fail(reason: string): never {
    throw new PatternIssue(`pattern ${reason}`);
  }

  private peek(offset = 0): string | undefined {
    return this.src[this.i + offset];
  }

  private alternation(): void {
    this.sequence();
    while (this.peek() === "|") {
      this.i += 1;
      this.sequence();
    }
  }

  private sequence(): void {
    for (;;) {
      const c = this.peek();
      if (c === undefined || c === "|" || c === ")") return;
      const repeatable = this.atom();
      this.quantifier(repeatable);
    }
  }

  /** Reads one atom; returns whether a quantifier may follow it. */
  private atom(): boolean {
    const start = this.i;
    const c = this.peek()!;
    if (c === "^" || c === "$") {
      this.i += 1;
      return false;
    }
    if (c === ".") {
      this.i += 1;
      return true;
    }
    if (c === "(") {
      this.group();
      return true;
    }
    if (c === "[") {
      this.bracketClass();
      return true;
    }
    if (c === "\\") {
      this.escape(false);
      return true;
    }
    if (c === "*" || c === "+" || c === "?")
      this.fail(
        `has a quantifier "${c}" at position ${start + 1} with nothing to repeat`,
      );
    if (c === "{")
      this.fail(
        `has a "{" at position ${start + 1} that is not a quantifier; write \\{ for the character`,
      );
    if (c === "}" || c === "]")
      this.fail(
        `has an unescaped "${c}" at position ${start + 1}; write \\${c} for the character`,
      );
    this.i += 1;
    return true;
  }

  private group(): void {
    const start = this.i;
    this.i += 1;
    if (this.peek() === "?") {
      const next = this.peek(1);
      const after = this.peek(2);
      if (next === ":") this.i += 2;
      else if (next === "<" && (after === "=" || after === "!"))
        this.fail(
          `uses a lookbehind at position ${start + 1}, which is outside the portable pattern subset`,
        );
      else if (next === "=" || next === "!")
        this.fail(
          `uses a lookahead at position ${start + 1}, which is outside the portable pattern subset`,
        );
      else if (next === "<" || next === "P" || next === "'")
        this.fail(
          `uses a named group at position ${start + 1}, which is outside the portable pattern subset`,
        );
      else
        this.fail(
          `uses the group form "(?${next ?? ""}" at position ${start + 1}, which is outside the portable pattern subset; only ( … ) and (?: … ) are`,
        );
    }
    this.alternation();
    if (this.peek() !== ")")
      this.fail(`has an unclosed "(" at position ${start + 1}`);
    this.i += 1;
  }

  private escape(inClass: boolean): void {
    const start = this.i;
    const next = this.peek(1);
    if (next === undefined) this.fail("ends with a lone backslash");
    if (/[1-9]/.test(next) || next === "k")
      this.fail(
        `uses a backreference at position ${start + 1}, which is outside the portable pattern subset`,
      );
    if ((inClass ? CLASS_ESCAPABLE : ESCAPABLE).has(next)) {
      this.i += 2;
      return;
    }
    this.fail(
      `uses the escape "\\${next}" at position ${start + 1}, which is outside the portable pattern subset`,
    );
  }

  private quantifier(repeatable: boolean): void {
    const start = this.i;
    const c = this.peek();
    if (c === "*" || c === "+" || c === "?") this.i += 1;
    else if (c === "{") this.counted();
    else return;
    if (!repeatable)
      this.fail(
        `has a quantifier at position ${start + 1} with nothing to repeat`,
      );
    const after = this.peek();
    if (after === "?" || after === "+" || after === "*" || after === "{")
      this.fail(
        `has a lazy, possessive or repeated quantifier at position ${this.i + 1}, which is outside the portable pattern subset`,
      );
  }

  private counted(): void {
    const start = this.i;
    const match = /^\{(\d+)(,(\d*))?\}/.exec(this.src.slice(this.i));
    if (!match)
      this.fail(
        `has a "{" at position ${start + 1} that is not a quantifier; write \\{ for the character`,
      );
    const min = Number(match[1]);
    const max =
      match[3] === undefined || match[3] === "" ? min : Number(match[3]);
    if (min > MAX_REPEAT || max > MAX_REPEAT)
      this.fail(
        `repeats more than ${MAX_REPEAT} times at position ${start + 1}`,
      );
    if (match[2] !== undefined && match[3] !== "" && max < min)
      this.fail(
        `has a quantifier at position ${start + 1} whose maximum is below its minimum`,
      );
    this.i += match[0].length;
  }

  private bracketClass(): void {
    const start = this.i;
    this.i += 1;
    if (this.peek() === "^") this.i += 1;
    const first = this.i;
    let members = 0;
    for (;;) {
      const c = this.peek();
      if (c === undefined)
        this.fail(`has an unclosed "[" at position ${start + 1}`);
      if (c === "]") {
        if (members === 0)
          this.fail(`has an empty character class at position ${start + 1}`);
        this.i += 1;
        return;
      }
      if (c === "[")
        this.fail(
          `has an unescaped "[" inside a character class at position ${this.i + 1}; write \\[`,
        );
      if (
        (c === "&" || c === "-" || c === "~" || c === "|") &&
        this.peek(1) === c
      )
        this.fail(
          `has "${c}${c}" inside a character class at position ${this.i + 1}, which some engines read as a set operation`,
        );
      if (c === "-") {
        // A literal `-` may only open or close the class.
        if (this.i !== first && this.peek(1) !== "]")
          this.fail(
            `has a "-" at position ${this.i + 1} that is neither a range nor the first or last member; write \\-`,
          );
        this.i += 1;
        members += 1;
        continue;
      }
      const rangeStart = this.i;
      const low = this.classChar();
      members += 1;
      if (
        this.peek() === "-" &&
        this.peek(1) !== "]" &&
        this.peek(1) !== undefined
      ) {
        this.i += 1;
        const high = this.classChar();
        if (high < low)
          this.fail(
            `has a character range at position ${rangeStart + 1} whose end comes before its start`,
          );
        if (this.peek() === "-" && this.peek(1) !== "]")
          this.fail(
            `has a "-" at position ${this.i + 1} directly after a range; write \\-`,
          );
      }
    }
  }

  /** Reads one member character of a bracket class and returns its code point. */
  private classChar(): number {
    const c = this.peek()!;
    if (c === "\\") {
      const next = this.peek(1);
      this.escape(true);
      return next!.codePointAt(0)!;
    }
    const code = this.src.codePointAt(this.i)!;
    this.i += code > 0xffff ? 2 : 1;
    return code;
  }
}

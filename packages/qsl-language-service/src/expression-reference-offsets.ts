/** Find dotted expression roots, excluding content strings and comments. */
export function expressionReferenceOffsets(
  source: string,
  name: string,
): number[] {
  const offsets: number[] = [];
  let i = 0;
  function string() {
    i++;
    while (i < source.length) {
      if (source[i] === "\\") {
        i += 2;
        continue;
      }
      if (source[i] === '"') {
        i++;
        return;
      }
      if (source.startsWith("$${", i)) {
        i += 3;
        continue;
      }
      if (source.startsWith("${", i)) {
        i += 2;
        code(true);
        continue;
      }
      i++;
    }
  }
  function code(nested = false) {
    let braces = 0;
    while (i < source.length) {
      if (source[i] === '"') {
        string();
        continue;
      }
      if (source.startsWith("//", i) || source[i] === "#") {
        while (i < source.length && source[i] !== "\n") i++;
        continue;
      }
      if (source.startsWith("/*", i)) {
        const end = source.indexOf("*/", i + 2);
        i = end < 0 ? source.length : end + 2;
        continue;
      }
      if (source[i] === "{") braces++;
      if (source[i] === "}") {
        if (nested && braces === 0) {
          i++;
          return;
        }
        braces--;
      }
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
      if (match) {
        if (
          match[0] === name &&
          /^\s*\./.test(source.slice(i + name.length)) &&
          !/[.\w]/.test(source[i - 1] ?? "")
        )
          offsets.push(i);
        i += match[0].length;
      } else i++;
    }
  }
  code();
  return offsets;
}

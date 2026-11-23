/**
 * Literal text in an authored HCL string. HCL reads `${…}` as an
 * interpolation and `%{…}` as a directive in every quoted string; a field
 * that is literal (plain text, an annotation value) takes neither. The
 * escapes `$${` and `%%{` write a literal `${` and `%{`.
 */
export type TemplateSequence = "${" | "%{";

/** The decoded text, or the first unescaped template sequence in it. */
export function decodeLiteralText(
  raw: string,
): { text: string } | { sequence: TemplateSequence } {
  let text = "";
  for (let i = 0; i < raw.length; i += 1) {
    const two = raw.slice(i, i + 2);
    const three = raw.slice(i, i + 3);
    if (three === "$${" || three === "%%{") {
      text += three.slice(1);
      i += 2;
    } else if (two === "${" || two === "%{") {
      return { sequence: two };
    } else text += raw[i];
  }
  return { text };
}

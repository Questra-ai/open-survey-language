export interface Position {
  line: number;
  character: number;
}
export interface Range {
  start: Position;
  end: Position;
}
export interface MarkdownContent {
  kind: "markdown";
  value: string;
}
export interface Diagnostic {
  range: Range;
  severity: "error" | "warning" | "information" | "hint";
  source?: string;
  code?: string;
  message: string;
}
export type CompletionItemKind =
  | "text"
  | "keyword"
  | "field"
  | "property"
  | "variable"
  | "function"
  | "snippet"
  | "value";
export interface CompletionItem {
  label: string;
  kind?: CompletionItemKind;
  detail?: string;
  documentation?: MarkdownContent | string;
  insertText?: string;
  replacementRange?: Range;
  sortText?: string;
}
export interface Hover {
  contents: MarkdownContent;
  range?: Range;
}
export interface Location {
  uri?: string;
  range: Range;
}
export interface DocumentSymbol {
  name: string;
  kind: string;
  detail?: string;
  range: Range;
  selectionRange?: Range;
  children?: readonly DocumentSymbol[];
}

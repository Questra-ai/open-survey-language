// Type-level proof of the browser editor entries of the root package, written
// the way a bundled web application would write it: the application supplies
// Monaco, the package supplies the language and the parser.
import * as monaco from "monaco-editor";
import {
  createBrowserParser,
  type ParserWasmSource,
} from "@questra-ai/osl/browser-parser";
import { OSL_LANGUAGE_ID, registerOsl } from "@questra-ai/osl/monaco";

export async function mount(element: HTMLElement, wasm: ParserWasmSource) {
  const parser = await createBrowserParser(wasm);
  const adapter = registerOsl(monaco, parser);
  const model = monaco.editor.createModel("", OSL_LANGUAGE_ID);
  const editor = monaco.editor.create(element, { model });
  await adapter.check(model);
  const labels: string[] = adapter.service
    .completions(model.getValue(), 0)
    .map((completion) => completion.label);
  return {
    labels,
    dispose() {
      editor.dispose();
      model.dispose();
      adapter.dispose();
    },
  };
}

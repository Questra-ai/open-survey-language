import "monaco-editor/esm/vs/editor/editor.all.js";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api";
import { createBrowserParser } from "@qsl/browser-parser";
import { registerQsl } from "@qsl/monaco";
(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker: () => new Worker("./dist/editor.worker.js"),
};
const status = document.querySelector("#status")!;
try {
  const parser = await createBrowserParser("./dist/parser.wasm");
  const adapter = registerQsl(monaco, parser);
  const source = await (await fetch("../recording.qsl.hcl")).text();
  const model = monaco.editor.createModel(source, "qsl");
  const editor = monaco.editor.create(
    document.querySelector("#editor") as HTMLElement,
    {
      model,
      automaticLayout: true,
      minimap: { enabled: false },
      hover: { above: false },
      fontSize: 15,
      theme: "vs-dark",
    },
  );
  async function update() {
    await adapter.check(model);
    const markers = monaco.editor.getModelMarkers({ resource: model.uri });
    status.textContent = markers.length
      ? markers.map((m) => `${m.code}: ${m.message}`).join("\n")
      : "Valid QSL · shared verification passed";
  }
  model.onDidChangeContent(() => void update());
  await update();
  // Exposed only by this local demonstration for deterministic integration tests.
  Object.assign(window, {
    qslDemo: { model, adapter, monaco, editor, ready: true },
  });
} catch (error) {
  status.textContent = String(error);
  throw error;
}

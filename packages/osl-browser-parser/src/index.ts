import type { HclParser } from "@questra-ai/osl-core/portable";
type Bridge = {
  parse?: (
    filename: string,
    source: string,
    callback: (error: string | null, result: string) => void,
  ) => void;
};
type GoRuntime = {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
};
let initialization: Promise<HclParser> | undefined;
/** Load the pinned, unmodified Go wasm_exec.js before calling. One Go instance per page. */
export function createBrowserParser(wasmUrl: string | URL): Promise<HclParser> {
  return (initialization ??= initialize(wasmUrl));
}
async function initialize(wasmUrl: string | URL): Promise<HclParser> {
  const host = globalThis as unknown as {
    Go?: new () => GoRuntime;
    global?: { __parse_terraform_config_wasm__?: Bridge };
    __parse_terraform_config_wasm__?: Bridge;
  };
  if (!host.Go)
    throw new Error(
      "Load wasm_exec.js before creating the OSL browser parser.",
    );
  const response = await fetch(wasmUrl);
  if (!response.ok)
    throw new Error(`OSL parser fetch failed: ${response.status}`);
  const go = new host.Go();
  const bridge: Bridge = {};
  host.__parse_terraform_config_wasm__ = bridge;
  // Upstream main.go looks up global.global, including in browsers.
  host.global ??= {};
  host.global.__parse_terraform_config_wasm__ = bridge;
  const wasm = await WebAssembly.instantiate(
    await response.arrayBuffer(),
    go.importObject,
  );
  let failure: unknown;
  void go.run(wasm.instance).catch((error) => {
    failure = error;
  });
  for (let i = 0; !bridge.parse && i < 200; i++) {
    if (failure) throw failure;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  if (!bridge.parse) throw new Error("OSL parser did not initialize.");
  return (filename, source) =>
    new Promise((resolve, reject) => {
      if (failure) return reject(failure);
      bridge.parse!(filename, source, (error, result) => {
        if (error) return reject(new Error(error));
        try {
          resolve(JSON.parse(result));
        } catch (error) {
          reject(error);
        }
      });
    });
}

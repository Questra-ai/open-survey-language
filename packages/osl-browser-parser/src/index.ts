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
/** Where the parser WebAssembly comes from: a URL to fetch, or its bytes. */
export type ParserWasmSource = string | URL | ArrayBuffer | Uint8Array;
let initialization: Promise<HclParser> | undefined;
/**
 * Load the pinned, unmodified Go wasm_exec.js before calling. One Go instance
 * per page or worker. The WebAssembly may be gzip-compressed (the form the
 * parser package ships); it is decompressed here when the transport has not
 * already done so. A failed load is not cached, so a later call retries.
 */
export function createBrowserParser(
  wasm: ParserWasmSource,
): Promise<HclParser> {
  return (initialization ??= initialize(wasm).catch((error) => {
    initialization = undefined;
    throw error;
  }));
}
async function wasmBytes(wasm: ParserWasmSource): Promise<BufferSource> {
  let bytes: Uint8Array;
  if (typeof wasm === "string" || wasm instanceof URL) {
    const response = await fetch(wasm);
    if (!response.ok)
      throw new Error(`OSL parser fetch failed: ${response.status}`);
    bytes = new Uint8Array(await response.arrayBuffer());
  } else bytes = wasm instanceof Uint8Array ? wasm : new Uint8Array(wasm);
  // gzip magic number; a WebAssembly module starts with "\0asm" instead.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes as BufferSource;
  const inflated = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(inflated).arrayBuffer();
}
async function initialize(source: ParserWasmSource): Promise<HclParser> {
  const host = globalThis as unknown as {
    Go?: new () => GoRuntime;
    global?: { __parse_terraform_config_wasm__?: Bridge };
    __parse_terraform_config_wasm__?: Bridge;
  };
  if (!host.Go)
    throw new Error(
      "Load wasm_exec.js before creating the OSL browser parser.",
    );
  const bytes = await wasmBytes(source);
  const go = new host.Go();
  const bridge: Bridge = {};
  host.__parse_terraform_config_wasm__ = bridge;
  // Upstream main.go looks up global.global, including in browsers.
  host.global ??= {};
  host.global.__parse_terraform_config_wasm__ = bridge;
  const wasm = await WebAssembly.instantiate(bytes, go.importObject);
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

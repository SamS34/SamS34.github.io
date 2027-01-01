// Runs Curio's on-device models away from the page, so typing never stutters
// while a photo is being read. Every file comes from this same server.
import * as ort from './ort.wasm.min.mjs';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('./', import.meta.url).href;
ort.env.logLevel = 'error';

const sessions = new Map();

function session(url) {
  let opening = sessions.get(url);
  if (!opening) {
    opening = (async () => {
      const reply = await fetch(url);
      if (!reply.ok) throw new Error(`model download failed (${reply.status})`);
      return ort.InferenceSession.create(new Uint8Array(await reply.arrayBuffer()), {
        executionProviders: ['wasm'],
      });
    })();
    sessions.set(url, opening);
    // A dropped connection must not disable the model until the next reload.
    opening.catch(() => sessions.delete(url));
  }
  return opening;
}

let queue = Promise.resolve();

self.onmessage = (event) => {
  const { id, model, data, shape } = event.data;
  queue = queue.then(async () => {
    try {
      const active = await session(model);
      const input = new ort.Tensor('float32', data, shape);
      const result = await active.run({ [active.inputNames[0]]: input });
      const outputs = active.outputNames.map((name) => ({
        data: result[name].data instanceof Float32Array
          ? result[name].data
          : Float32Array.from(result[name].data, Number),
        shape: Array.from(result[name].dims),
      }));
      self.postMessage({ id, outputs });
    } catch (error) {
      self.postMessage({ id, error: String(error?.message ?? error) });
    }
  });
};

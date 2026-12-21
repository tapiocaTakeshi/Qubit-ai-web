// Runs Qubit Fox with qubit.cpp compiled to WebAssembly, off the main thread.
// Messages in:  {type:"load", modelUrl} | {type:"generate", id, prompt, maxTokens, temperature} | {type:"stop", id}
// Messages out: {type:"progress", loaded, total} | {type:"ready"} | {type:"token", id, text}
//               {type:"done", id, generated, inputTokens, ms, stopped} | {type:"error", id?, message}
import createQubit from "./qubit-wasm.mjs";

const CACHE = "qubit-fox-v1";
const CTX = 1024;
let module;
let loading;
let stopId = null;

async function fetchModel(url) {
  const cache = await caches.open(CACHE).catch(() => null);
  const hit = await cache?.match(url);
  if (hit) {
    const buf = new Uint8Array(await hit.arrayBuffer());
    postMessage({ type: "progress", loaded: buf.length, total: buf.length, cached: true });
    return buf;
  }
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`モデルのダウンロードに失敗しました (HTTP ${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  let last = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (loaded - last > 1 << 20) {
      last = loaded;
      postMessage({ type: "progress", loaded, total });
    }
  }
  const buf = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.length; }
  postMessage({ type: "progress", loaded, total: total || loaded });
  // Keep the 80 MB download for the next visit; failure to cache is not fatal.
  await cache?.put(url, new Response(buf, { headers: { "Content-Type": "application/octet-stream" } })).catch(() => {});
  return buf;
}

async function load(modelUrl) {
  const [m, bytes] = await Promise.all([createQubit(), fetchModel(modelUrl)]);
  m.FS.writeFile("/model.gguf", bytes);
  const rc = m.ccall("qubit_load", "number", ["string", "number"], ["/model.gguf", CTX]);
  m.FS.unlink("/model.gguf");
  if (rc !== 0) throw new Error(`モデルを読み込めませんでした (${rc})`);
  module = m;
}

async function generate({ id, prompt, maxTokens, temperature }) {
  const m = module;
  const seed = (Math.random() * 0xffffffff) >>> 0;
  const n = m.ccall("qubit_start", "number", ["string", "number", "number", "number"], [prompt, maxTokens, temperature, seed]);
  if (n < 0) throw new Error("入力が長すぎます。");
  const next = m.cwrap("qubit_next", "number", []);
  const t0 = performance.now();
  let stopped = false;
  for (;;) {
    if (stopId === id) { stopped = true; break; }
    const p = next();
    if (!p) break;
    postMessage({ type: "token", id, text: m.UTF8ToString(p) });
    // let "stop" messages in between tokens
    await new Promise(r => setTimeout(r, 0));
  }
  postMessage({
    type: "done", id, stopped, inputTokens: n,
    generated: m.ccall("qubit_n_generated", "number", [], []),
    ms: Math.round(performance.now() - t0),
  });
}

let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.type === "stop") { stopId = data.id; return; }
  if (data.type === "load") {
    loading ??= load(data.modelUrl);
    loading.then(() => postMessage({ type: "ready" }), e => {
      loading = undefined;
      postMessage({ type: "error", message: e?.message ?? String(e) });
    });
    return;
  }
  if (data.type === "generate") {
    queue = queue.then(async () => {
      try {
        if (!module) throw new Error("モデルが読み込まれていません。");
        await generate(data);
      } catch (e) {
        postMessage({ type: "error", id: data.id, message: e?.message ?? String(e) });
      }
    });
  }
};

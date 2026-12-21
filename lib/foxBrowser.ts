"use client";
// Qubit Fox in the browser: qubit.cpp compiled to WebAssembly, running in a Web Worker.
import { buildFoxPrompt } from "./foxPrompt.ts";
import type { GenerateResult } from "./runpod";

export const FOX_MODEL_URL =
  "https://huggingface.co/tapiocaTakeshi/qubit_ai_100m/resolve/main/qubit-fox-q8_0.gguf";

export type LoadProgress = { loaded: number; total: number; cached?: boolean };

type WorkerMessage =
  | ({ type: "progress" } & LoadProgress)
  | { type: "ready" }
  | { type: "token"; id: number; text: string }
  | { type: "done"; id: number; generated: number; inputTokens: number; ms: number; stopped: boolean }
  | { type: "error"; id?: number; message: string };

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let nextId = 1;
const progressListeners = new Set<(p: LoadProgress) => void>();

function getWorker() {
  worker ??= new Worker("/qubit/worker.mjs", { type: "module" });
  return worker;
}

/** Downloads (or reads from cache) the model and starts qubit.cpp. Safe to call repeatedly. */
export function loadFox(onProgress?: (p: LoadProgress) => void): Promise<void> {
  if (onProgress) progressListeners.add(onProgress);
  if (!ready) {
    const w = getWorker();
    ready = new Promise<void>((resolve, reject) => {
      const onMessage = (e: MessageEvent<WorkerMessage>) => {
        const msg = e.data;
        if (msg.type === "progress") progressListeners.forEach(l => l(msg));
        else if (msg.type === "ready") { w.removeEventListener("message", onMessage); resolve(); }
        else if (msg.type === "error" && msg.id == null) {
          w.removeEventListener("message", onMessage);
          ready = null;
          reject(new Error(msg.message));
        }
      };
      w.addEventListener("message", onMessage);
      w.postMessage({ type: "load", modelUrl: FOX_MODEL_URL });
    });
  }
  return ready.finally(() => { if (onProgress) progressListeners.delete(onProgress); });
}

export async function generateFoxInBrowser(
  prompt: string,
  options: { signal?: AbortSignal; onToken?: (text: string) => void; onProgress?: (p: LoadProgress) => void;
    maxTokens?: number; temperature?: number } = {},
): Promise<GenerateResult & { stopped: boolean }> {
  await loadFox(options.onProgress);
  options.signal?.throwIfAborted();
  const w = getWorker();
  const id = nextId++;
  let text = "";
  return new Promise((resolve, reject) => {
    const abort = () => w.postMessage({ type: "stop", id });
    options.signal?.addEventListener("abort", abort, { once: true });
    const cleanup = () => {
      w.removeEventListener("message", onMessage);
      options.signal?.removeEventListener("abort", abort);
    };
    const onMessage = (e: MessageEvent<WorkerMessage>) => {
      const msg = e.data;
      if (!("id" in msg) || msg.id !== id) return;
      if (msg.type === "token") {
        text += msg.text;
        options.onToken?.(msg.text);
      } else if (msg.type === "done") {
        cleanup();
        resolve({
          text: text.trim(),
          stopped: msg.stopped,
          meta: {
            id: "browser", status: msg.stopped ? "stopped" : "COMPLETED",
            delayTime: null, executionTime: msg.ms,
            generatedTokens: msg.generated, inputTokens: msg.inputTokens, workerId: null,
            tokensPerSecond: msg.ms > 0 ? Math.round((msg.generated / msg.ms) * 10000) / 10 : null,
          },
          debugTokens: [],
        });
      } else if (msg.type === "error") {
        cleanup();
        reject(new Error(msg.message));
      }
    };
    w.addEventListener("message", onMessage);
    w.postMessage({ type: "generate", id, prompt: buildFoxPrompt(prompt),
      maxTokens: options.maxTokens ?? 120, temperature: options.temperature ?? 0.7 });
  });
}

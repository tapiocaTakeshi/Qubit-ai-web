// Client for a qubit.cpp `llama-server` running the Qubit Fox (neuroquantum) GGUF.
// Server-side only: the server URL and optional API key never reach the browser.
import type { DebugToken, GenerateResult } from "./runpod";

export type FoxOptions = {
  maxTokens?: number;
  temperature?: number;
  onToken?: (text: string) => void;
};

type TopProb = { id: number; token: string; prob: number };
type TokenProb = { id: number; token: string; prob: number; top_probs?: TopProb[] };
type CompletionChunk = {
  content?: string;
  stop?: boolean;
  stop_type?: string;
  tokens_predicted?: number;
  tokens_evaluated?: number;
  timings?: { prompt_ms?: number; predicted_ms?: number; predicted_per_second?: number };
  completion_probabilities?: TokenProb[];
  error?: { message?: string } | string;
};

// Qubit Fox was trained on documents that start with `<bof><s>`; BOS is not added automatically.
const PREFIX = "<bof><s>";
// Users must not be able to inject control tokens into the prompt.
const SPECIAL_TOKENS = /<\/?(?:bof|eof|s|unk|pad)>/gi;
const DEBUG_STEPS = 32;

export function isFoxConfigured() {
  return Boolean(process.env.QUBIT_CPP_URL?.trim());
}

function getConfig() {
  const raw = process.env.QUBIT_CPP_URL?.trim();
  if (!raw) throw new Error("QUBIT_CPP_URL が設定されていません。");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("QUBIT_CPP_URL が不正です。");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("QUBIT_CPP_URL が不正です。");
  return { base: url.href.replace(/\/+$/, ""), apiKey: process.env.QUBIT_CPP_API_KEY?.trim() };
}

export function buildFoxPrompt(text: string) {
  return PREFIX + text.replace(SPECIAL_TOKENS, "");
}

export async function generateFox(prompt: string, signal?: AbortSignal, options: FoxOptions = {}): Promise<GenerateResult> {
  const { base, apiKey } = getConfig();
  const timeout = AbortSignal.timeout(120_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const started = Date.now();

  const res = await fetch(`${base}/completion`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      prompt: buildFoxPrompt(prompt),
      n_predict: clamp(options.maxTokens ?? 120, 1, 512),
      temperature: clamp(options.temperature ?? 0.7, 0, 2),
      top_k: 40,
      top_p: 0.9,
      repeat_penalty: 1.2,
      stop: ["</s>", "<eof>"],
      n_probs: 5,
      post_sampling_probs: true,
      cache_prompt: true,
      stream: true,
    }),
    signal: requestSignal,
    cache: "no-store",
  });
  if (!res.ok || !res.body) {
    throw new Error(res.status === 401 ? "qubit.cpp サーバーの認証に失敗しました。" : `qubit.cpp server error ${res.status}`);
  }

  let text = "";
  let final: CompletionChunk | undefined;
  const debugTokens: DebugToken[] = [];
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handle = (chunk: CompletionChunk) => {
    if (chunk.error) throw new Error("qubit.cpp での生成に失敗しました。");
    if (chunk.content) {
      text += chunk.content;
      options.onToken?.(chunk.content);
    }
    for (const p of chunk.completion_probabilities ?? []) {
      if (debugTokens.length >= DEBUG_STEPS) break;
      const top = p.top_probs ?? [];
      debugTokens.push({
        step: debugTokens.length,
        generated_id: p.id,
        is_eof: false,
        is_eos: false,
        top5_ids: top.map(t => t.id),
        top5_probs: top.map(t => t.prob),
        token: p.token,
        top5_tokens: top.map(t => t.token),
      });
    }
    if (chunk.stop) final = chunk;
  };

  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop() ?? "";
    for (const line of lines) {
      const data = line.startsWith("data: ") ? line.slice(6).trim() : "";
      if (!data || data === "[DONE]") continue;
      handle(JSON.parse(data) as CompletionChunk);
    }
    if (done) break;
  }
  if (!final) throw new Error("qubit.cpp の応答が途中で終了しました。");

  return {
    text: text.trim(),
    meta: {
      id: "qubit.cpp",
      status: final.stop_type ?? "COMPLETED",
      delayTime: final.timings?.prompt_ms != null ? Math.round(final.timings.prompt_ms) : null,
      executionTime: final.timings?.predicted_ms != null ? Math.round(final.timings.predicted_ms) : Date.now() - started,
      generatedTokens: final.tokens_predicted ?? null,
      inputTokens: final.tokens_evaluated ?? null,
      workerId: null,
      tokensPerSecond: final.timings?.predicted_per_second != null
        ? Math.round(final.timings.predicted_per_second * 10) / 10 : null,
    },
    debugTokens,
  };
}

function clamp(n: number, min: number, max: number) {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}

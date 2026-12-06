import { resolveEndpointId, type ModelId } from "./models.ts";

export type DebugToken = {
  step: number;
  generated_id: number;
  is_eof: boolean;
  is_eos: boolean;
  top5_ids: number[];
  top5_probs: number[];
};

export type RunPodDebug = {
  generated_token_count?: number;
  input_len?: number;
  vocab_size?: number;
  debug_tokens?: DebugToken[];
  [key: string]: unknown;
};

export type RunPodResponse = {
  id: string;
  status: string;
  delayTime?: number;
  executionTime?: number;
  workerId?: string;
  output?: {
    generated_text?: string;
    debug?: RunPodDebug;
    agent?: AgentResult;
    error?: string;
  };
  error?: string;
};

export type AgentResult = {
  version: 1;
  protocol?: 2;
  tool_choice?: string;
  stop_reason?: string;
  status: "completed" | "limited" | "fallback" | "failed";
  steps: { tool: string; input: string; status: string; output: string }[];
  warnings: string[];
  sources: { title: string; url: string; text: string }[];
  available_tools: string[];
};

export type GenerateOptions = {
  mode?: "chat" | "agent";
  history?: { role: "user" | "assistant"; content: string }[];
  toolChoice?: "auto" | "none" | "required" | "calculator" | "web_search" | "document_search";
  maxSteps?: number;
  documents?: string[];
  model?: ModelId;
};

export function validateAgentOptions(options: GenerateOptions): void {
  if (!["auto", "none", "required", "calculator", "web_search", "document_search"].includes(options.toolChoice ?? "auto")) {
    throw new Error("処理の指定が不正です。");
  }
  const steps = options.maxSteps ?? 3;
  if (!Number.isInteger(steps) || steps < 1 || steps > 4) throw new Error("処理回数は1〜4回で指定してください。");
  const docs = options.documents ?? [];
  if (!Array.isArray(docs) || docs.length > 10 || docs.some(d => typeof d !== "string" || !d.trim() || d.length > 4000)) {
    throw new Error("資料は各4000文字以内で、最大10件までです。");
  }
  if (options.toolChoice === "document_search" && docs.length === 0) throw new Error("文書検索には資料を入力してください。");
}

export type GenerateResult = {
  text: string;
  agent?: AgentResult;
  meta: {
    id: string;
    status: string;
    delayTime: number | null;
    executionTime: number | null;
    generatedTokens: number | null;
    inputTokens: number | null;
    workerId: string | null;
  };
  debugTokens: DebugToken[];
};

const RUNPOD_BASE = "https://api.runpod.ai/v2";

function getConfig(model?: ModelId) {
  const apiKey = process.env.RUNPOD_API_KEY?.trim();
  const endpointId = resolveEndpointId(model);
  if (!apiKey) throw new Error("RUNPOD_API_KEY が設定されていません。");
  if (!endpointId) throw new Error("RUNPOD_ENDPOINT_ID が設定されていません。");
  return { apiKey, endpointId };
}

export async function generate(prompt: string, signal?: AbortSignal, options: GenerateOptions = {}): Promise<GenerateResult> {
  const { apiKey, endpointId } = getConfig(options.model);
  const agentMode = options.mode === "agent";
  if (agentMode) validateAgentOptions(options);
  const history = Array.isArray(options.history) ? options.history : [];
  // The current inference backend accepts a single prompt. Keep recent turns
  // in ordinary chat too, so follow-up messages are not treated as unrelated
  // one-shot questions.
  const effectivePrompt = agentMode ? prompt : formatConversationPrompt(prompt, history);
  const timeout = AbortSignal.timeout(240_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const base = `${RUNPOD_BASE}/${encodeURIComponent(endpointId)}`;
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` };
  let jobId: string | undefined;
  let terminal = false;

  try {
    const res = await fetch(`${base}/${agentMode ? "run" : "runsync"}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ input: {
        action: agentMode ? "agent" : "inference", prompt: effectivePrompt,
        ...(options.model ? { model: options.model } : {}),
        ...(agentMode ? { parameters: { protocol: 2, max_steps: options.maxSteps ?? 3,
          tool_choice: options.toolChoice ?? "auto", documents: options.documents ?? [], history } } : {}),
      } }),
      signal: requestSignal,
      cache: "no-store",
    });

    if (!res.ok) {
      throw new Error(`RunPod API error ${res.status}`);
    }

    let data = (await res.json()) as RunPodResponse;
    jobId = data.id;
    while (data.status === "IN_QUEUE" || data.status === "IN_PROGRESS") {
      if (!jobId) throw new Error("RunPod job ID がありません。");
      await pause(1500, requestSignal);
      const status = await fetch(`${base}/status/${encodeURIComponent(jobId)}`, {
        headers, signal: requestSignal, cache: "no-store",
      });
      if (!status.ok) throw new Error(`RunPod status error ${status.status}`);
      data = (await status.json()) as RunPodResponse;
    }
    terminal = ["COMPLETED", "FAILED", "CANCELLED", "TIMED_OUT"].includes(data.status);

    if (data.status !== "COMPLETED") {
      throw new Error(`RunPod status: ${data.status}`);
    }
    if (data.output?.error) throw new Error("モデル処理に失敗しました。RunPodのログと入力の長さを確認してください。");
    if (agentMode && (!isAgentResult(data.output?.agent) || data.output?.agent?.protocol !== 2)) {
      throw new Error("関数指定に非対応の応答です。Qubit側のprotocol 2対応イメージを先にデプロイしてください。");
    }

    const debug = data.output?.debug ?? {};

    return {
      text: data.output?.generated_text ?? "",
      ...(agentMode ? { agent: data.output!.agent } : {}),
      meta: {
        id: data.id,
        status: data.status,
        delayTime: data.delayTime ?? null,
        executionTime: data.executionTime ?? null,
        generatedTokens: debug.generated_token_count ?? null,
        inputTokens: debug.input_len ?? null,
        workerId: data.workerId ?? null,
      },
      debugTokens: Array.isArray(debug.debug_tokens) ? debug.debug_tokens : [],
    };
  } finally {
    // Cancelling the browser request alone does not cancel paid RunPod work.
    if (jobId && !terminal) {
      try {
        const cancelled = await fetch(`${base}/cancel/${encodeURIComponent(jobId)}`, {
          method: "POST", headers, signal: AbortSignal.timeout(5000), cache: "no-store",
        });
        if (!cancelled.ok) console.warn("RunPod cancellation failed", jobId, cancelled.status);
      } catch {
        console.warn("RunPod cancellation could not be confirmed", jobId);
      }
    }
  }
}

function formatConversationPrompt(prompt: string, history: { role: "user" | "assistant"; content: string }[]): string {
  if (history.length === 0) return prompt;
  const turns = history.slice(-6).map(turn =>
    (turn.role === "user" ? "ユーザー" : "Qubit ai") + ": " + turn.content,
  ).join("\n");
  return "質問: これまでの会話を踏まえて、最後のユーザー発言に直接答えてください。\n" +
    "会話履歴:\n" + turns + "\nユーザー: " + prompt + "\n回答:";
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

function isAgentResult(value: unknown): value is AgentResult {
  if (!value || typeof value !== "object") return false;
  const a = value as AgentResult;
  return a.version === 1 && ["completed", "limited", "fallback", "failed"].includes(a.status)
    && Array.isArray(a.steps) && a.steps.length <= 4 && a.steps.every(s => s &&
      typeof s.tool === "string" && typeof s.input === "string" &&
      typeof s.output === "string" && ["completed", "failed"].includes(s.status))
    && Array.isArray(a.warnings) && a.warnings.every(w => typeof w === "string")
    && Array.isArray(a.available_tools) && a.available_tools.every(t => typeof t === "string")
    && Array.isArray(a.sources) && a.sources.every(s => s && typeof s.title === "string" &&
      typeof s.url === "string" && typeof s.text === "string");
}

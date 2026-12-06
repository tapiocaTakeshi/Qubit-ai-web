import type { ModelId } from "./models";

// ウェブ版（Next.js）の /api/generate を呼ぶ。RunPod の鍵はサーバー側だけに置く。
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");

export type HistoryTurn = { role: "user" | "assistant"; content: string };

export type GenerateMeta = {
  id: string;
  executionTime: number | null;
  delayTime: number | null;
  generatedTokens: number | null;
  inputTokens: number | null;
};

export async function generate(
  prompt: string,
  model: ModelId,
  history: HistoryTurn[],
  signal?: AbortSignal,
): Promise<{ text: string; meta?: GenerateMeta }> {
  if (!API_URL) {
    throw new Error("接続先が未設定です。EXPO_PUBLIC_API_URL にウェブ版のURLを設定してください。");
  }
  const res = await fetch(`${API_URL}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt,
      model,
      mode: "chat",
      history: history.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(-2000) })),
    }),
    signal,
  });
  let data: { text?: string; meta?: GenerateMeta; error?: string };
  try {
    data = await res.json();
  } catch {
    throw new Error(`サーバーの応答を読めませんでした（HTTP ${res.status}）`);
  }
  if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
  return { text: data.text || "（空の応答）", meta: data.meta };
}

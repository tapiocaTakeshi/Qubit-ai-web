import { NextResponse } from "next/server";
import { generate, type AgentProgress, type GenerateOptions } from "@/lib/runpod";
import { generateFox, isFoxConfigured } from "@/lib/qubitcpp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_PROMPT_LENGTH = 4000;

export async function POST(req: Request) {
  let prompt: unknown;
  let mode: unknown;
  let model: unknown;
  let history: unknown;
  try {
    ({ prompt, mode = "chat", model = "default", history = [] } = await req.json());
  } catch {
    return NextResponse.json({ error: "リクエストボディが不正です。" }, { status: 400 });
  }

  if (mode !== "chat" && mode !== "agent") {
    return NextResponse.json({ error: "mode が不正です。" }, { status: 400 });
  }
  if (model !== "default" && model !== "3b" && model !== "fox") {
    return NextResponse.json({ error: "model が不正です。" }, { status: 400 });
  }
  if (mode === "agent" && model === "fox") {
    return NextResponse.json({ error: "Qubit Fox (qubit.cpp) はエージェントに対応していません。" }, { status: 400 });
  }
  if (mode === "agent" && process.env.QUBIT_AGENT_ENABLED !== "true") {
    return NextResponse.json({ error: "エージェントは未有効化です。対応するQubitをデプロイ後、QUBIT_AGENT_ENABLED=true を設定してください。" }, { status: 503 });
  }
  if (!Array.isArray(history) || history.length > 6 || history.some(m =>
    !m || !["user", "assistant"].includes(m.role) || typeof m.content !== "string" || m.content.length > 2000
  )) {
    return NextResponse.json({ error: "会話履歴が不正です。" }, { status: 400 });
  }

  if (typeof prompt !== "string" || prompt.trim().length === 0) {
    return NextResponse.json({ error: "prompt を入力してください。" }, { status: 400 });
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return NextResponse.json(
      { error: `prompt は ${MAX_PROMPT_LENGTH} 文字以内にしてください。` },
      { status: 400 },
    );
  }

  if (model === "fox") return streamFox(prompt.trim(), req.signal);

  try {
    if (mode === "agent") {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          const send = (event: string, payload: unknown) => {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
          };
          send("progress", { agent_event: { sequence: 0, type: "connected", label: "エージェントに接続しました" } });
          void generate(prompt.trim(), req.signal, {
            mode, model, history,
            onProgress: (progress: AgentProgress) => send("progress", progress),
          } as GenerateOptions)
            .then(result => { send("complete", result); controller.close(); })
            .catch(error => {
              send("error", { error: error instanceof Error ? error.message : "不明なエラーが発生しました。" });
              controller.close();
            });
        },
        cancel() { /* req.signal cancellation is handled by generate */ },
      });
      return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
    }
    const result = await generate(prompt.trim(), req.signal, { mode, model, history } as GenerateOptions);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "不明なエラーが発生しました。";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

// Qubit Fox on qubit.cpp: stream generated text to the browser as it is produced.
function streamFox(prompt: string, signal: AbortSignal) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
        } catch {
          // client disconnected
        }
      };
      void generateFox(prompt, signal, { onToken: text => send("token", { text }) })
        .then(result => send("complete", result))
        .catch(error => send("error", { error: foxErrorMessage(error, signal) }))
        .finally(() => { try { controller.close(); } catch { /* already closed */ } });
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
}

// Which backends this deployment can serve (no secrets, only booleans).
export function GET() {
  return NextResponse.json({
    fox: isFoxConfigured(),
    runpod: Boolean(process.env.RUNPOD_API_KEY?.trim() && process.env.RUNPOD_ENDPOINT_ID?.trim()),
  });
}

function foxErrorMessage(error: unknown, signal: AbortSignal) {
  if (signal.aborted) return "停止しました。";
  // Messages raised by lib/qubitcpp.ts are safe to show; network errors may contain internal hosts.
  if (error instanceof Error && /^(qubit\.cpp|QUBIT_CPP)/.test(error.message)) return error.message;
  return "qubit.cpp サーバーに接続できません。QUBIT_CPP_URL と llama-server の起動状態を確認してください。";
}

import { NextResponse } from "next/server";
import { generate } from "@/lib/runpod";
import { DEFAULT_MODEL, isModelId } from "@/lib/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_PROMPT_LENGTH = 4000;

export async function POST(req: Request) {
  let prompt: unknown;
  let history: unknown;
  let model: unknown;
  try {
    ({ prompt, history = [], model = DEFAULT_MODEL } = await req.json());
  } catch {
    return NextResponse.json({ error: "リクエストボディが不正です。" }, { status: 400 });
  }

  if (!isModelId(model)) {
    return NextResponse.json({ error: "model が不正です。" }, { status: 400 });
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

  try {
    const result = await generate(prompt.trim(), req.signal, { history, model });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "不明なエラーが発生しました。";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

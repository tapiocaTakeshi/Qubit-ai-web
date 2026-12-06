"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GenerateResult } from "@/lib/runpod";
import { DEFAULT_MODEL, MODELS, getModel, isModelId, type ModelId } from "@/lib/models";
import ModelPicker, { ModelIcon } from "@/components/ModelPicker";

type Message =
  | { id: string; role: "user"; content: string }
  | {
      id: string;
      role: "assistant";
      content: string;
      model?: ModelId;
      meta?: GenerateResult["meta"];
      error?: boolean;
    };

const SUGGESTIONS = [
  "ChatGPTについて教えて",
  "量子コンピュータとは何ですか？",
  "自己紹介をしてください",
  "日本の首都はどこ？",
];

function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export default function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [model, setModel] = useState<ModelId>(DEFAULT_MODEL);

  useEffect(() => {
    const saved = window.localStorage.getItem("qubit-model");
    if (isModelId(saved)) setModel(saved);
  }, []);
  const selectModel = (id: ModelId) => {
    setModel(id);
    window.localStorage.setItem("qubit-model", id);
    textareaRef.current?.focus();
  };
  const current = getModel(model);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestRef = useRef(0);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [messages, loading]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [input]);

  const send = useCallback(
    async (text: string) => {
      const prompt = text.trim();
      if (!prompt || loading || abortRef.current) return;
      const requestId = ++requestRef.current;

      setMessages((m) => [...m, { id: uid(), role: "user", content: prompt }]);
      setInput("");
      setLoading(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, model,
            history: messages.filter(m => !(m.role === "assistant" && m.error))
              .slice(-6).map(m => ({ role: m.role, content: m.content.slice(-2000) })),
          }),
          signal: controller.signal,
        });
        const data = (await res.json()) as GenerateResult & { error?: string };
        if (requestId !== requestRef.current) return;
        if (!res.ok || data.error) {
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        setMessages((m) => [
          ...m,
          {
            id: uid(),
            role: "assistant",
            content: data.text || "（空の応答）",
            model,
            meta: data.meta,
          },
        ]);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        if (controller.signal.aborted) {
          setMessages((m) => [
            ...m,
            { id: uid(), role: "assistant", model, content: "応答の受信を停止しました。", error: true },
          ]);
        } else {
          const message = err instanceof Error ? err.message : "不明なエラー";
          setMessages((m) => [
            ...m,
            { id: uid(), role: "assistant", model, content: `エラー: ${message}`, error: true },
          ]);
        }
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          abortRef.current = null;
          textareaRef.current?.focus();
        }
      }
    },
    [loading, messages, model],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  };

  const stop = () => abortRef.current?.abort();
  const clear = () => {
    stop();
    ++requestRef.current;
    abortRef.current = null;
    setLoading(false);
    setMessages([]);
  };

  return (
    <div className="flex h-dvh flex-col">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-border bg-bg/85 px-4 py-3 backdrop-blur">
        <Image
          src="/logo.png"
          alt="Qubit ai"
          width={28}
          height={28}
          priority
          className="hidden rounded-md sm:block dark:invert"
        />
        <ModelPicker value={model} onChange={selectModel} disabled={loading} />
        <div className="ml-auto flex items-center gap-3">
          <button
            type="button"
            onClick={clear}
            disabled={messages.length === 0 && !loading}
            className="rounded-md border border-border px-3 py-1.5 text-xs text-muted transition hover:bg-panel disabled:cursor-not-allowed disabled:opacity-40"
          >
            クリア
          </button>
        </div>
      </header>

      <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-6">
        <div role="log" aria-label="会話" className="mx-auto flex w-full max-w-3xl flex-col gap-5">
          {messages.length === 0 && !loading && (
            <div className="flex flex-col items-center gap-6 py-10 text-center sm:py-14">
              <ModelIcon model={current} size={112} className="opacity-95" />
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">{current.name}</h1>
                <p className="mt-1 text-sm text-muted">
                  {current.params} パラメーター · {current.description}
                </p>
              </div>
              <div role="radiogroup" aria-label="モデルを選択" className="flex w-full max-w-xl justify-center gap-1.5 sm:gap-2">
                {MODELS.map((m) => {
                  const active = m.id === model;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={`${m.name}（${m.params}）`}
                      onClick={() => selectModel(m.id)}
                      className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl border px-1 py-2.5 text-[11px] transition ${
                        active ? "border-fg bg-panel shadow-sm" : "border-border hover:border-fg/40"
                      }`}
                    >
                      <ModelIcon model={m} size={36} className={active ? "" : "opacity-60"} />
                      <span className="truncate font-medium">{m.name.replace("Qubit ", "")}</span>
                      <span className="text-muted">{m.params}</span>
                    </button>
                  );
                })}
              </div>
              <div className="grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="rounded-xl border border-border bg-panel px-4 py-3 text-left text-sm transition hover:border-fg/40"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <MessageBubble key={m.id} message={m} fallbackModel={model} />
          ))}

          {loading && (
            <div className="flex items-start gap-3">
              <Avatar model={model} />
              <div className="rounded-2xl rounded-tl-sm border border-border bg-panel px-4 py-3">
                <div role="status" className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm text-muted">{current.name} が考えています</span>
                  <span className="qubit-dot inline-block h-2 w-2 rounded-full bg-fg" />
                  <span className="qubit-dot inline-block h-2 w-2 rounded-full bg-fg" />
                  <span className="qubit-dot inline-block h-2 w-2 rounded-full bg-fg" />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <footer className="border-t border-border bg-bg/85 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
        <form
          className="mx-auto flex w-full max-w-3xl items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label="メッセージ"
            placeholder="メッセージを入力… (Enter で送信 / Shift+Enter で改行)"
            rows={1}
            maxLength={4000}
            disabled={loading}
            className="max-h-[200px] min-h-[44px] flex-1 resize-none rounded-xl border border-border bg-panel px-4 py-2.5 text-sm shadow-sm transition focus:border-fg/50 disabled:opacity-60"
          />
          {loading ? (
            <button
              type="button"
              onClick={stop}
              className="h-[44px] rounded-xl border border-border px-4 text-sm transition hover:bg-panel"
            >
              停止
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="flex h-[44px] w-[44px] items-center justify-center rounded-xl bg-accent text-sm font-medium text-accent-fg transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="sr-only">送信</span>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            </button>
          )}
        </form>
        <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-muted">
          {current.name}（{current.params}）は研究用モデルです。応答には誤りが含まれる場合があります。
        </p>
      </footer>
    </div>
  );
}

function Avatar({ model }: { model: ModelId }) {
  return (
    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-panel">
      <ModelIcon model={getModel(model)} size={24} />
    </div>
  );
}

function MessageBubble({ message, fallbackModel }: { message: Message; fallbackModel: ModelId }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-user-bubble px-4 py-2.5 text-sm text-user-fg">
          {message.content}
        </div>
      </div>
    );
  }

  const { meta } = message;
  const used = getModel(message.model ?? fallbackModel);

  return (
    <div className="flex items-start gap-3">
      <Avatar model={used.id} />
      <div className="flex min-w-0 max-w-[85%] flex-col gap-2">
        <span className="px-1 text-xs font-medium text-muted">{used.name}</span>
        <div
          className={`whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm border px-4 py-2.5 text-sm ${
            message.error
              ? "border-red-500/40 bg-red-500/5 text-red-600 dark:text-red-400"
              : "border-border bg-panel"
          }`}
        >
          {message.content}
        </div>

        {meta && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-[11px] text-muted">
            {meta.executionTime != null && <span>実行 {meta.executionTime} ms</span>}
            {meta.delayTime != null && <span>待機 {meta.delayTime} ms</span>}
            {meta.inputTokens != null && <span>入力 {meta.inputTokens} tok</span>}
            {meta.generatedTokens != null && <span>生成 {meta.generatedTokens} tok</span>}
          </div>
        )}

      </div>
    </div>
  );
}

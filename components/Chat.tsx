"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent, GenerateResult } from "@/lib/runpod";
import { generateFoxInBrowser, loadFox, type LoadProgress } from "@/lib/foxBrowser";

type Message =
  | { id: string; role: "user"; content: string }
  | {
      id: string;
      role: "assistant";
      content: string;
      meta?: GenerateResult["meta"];
      debugTokens?: GenerateResult["debugTokens"];
      agent?: GenerateResult["agent"];
      error?: boolean;
      lead?: string;
      streaming?: boolean;
    };

type Model = "default" | "3b" | "fox";

const MODEL_LABELS: Record<Model, string> = {
  default: "RunPod Serverless",
  "3b": "Qubit 3B · RunPod",
  fox: "Qubit Fox · qubit.cpp",
};
const FOX_BROWSER_LABEL = "Qubit Fox · ブラウザ内で実行 (qubit.cpp WebAssembly)";

function formatProgress(p: LoadProgress) {
  if (p.cached) return "モデルをキャッシュから読み込み中";
  const mb = (n: number) => (n / 1024 / 1024).toFixed(0);
  const pct = p.total ? ` ${Math.floor((p.loaded / p.total) * 100)}%` : "";
  return `モデルをダウンロード中${pct}（${mb(p.loaded)}${p.total ? ` / ${mb(p.total)}` : ""} MB）`;
}

const SUGGESTIONS = [
  "ChatGPTについて教えて",
  "量子コンピュータとは何ですか？",
  "自己紹介をしてください",
  "日本の首都はどこ？",
];

// Qubit Fox is a pre-trained base model: it continues the text instead of answering.
const FOX_SUGGESTIONS = [
  "人工知能とは、",
  "量子コンピュータは",
  "東京は日本の首都であり、",
  "昔々、ある村に",
];

function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export default function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [agentMode, setAgentMode] = useState(false);
  const [model, setModel] = useState<Model>("default");
  const [liveEvents, setLiveEvents] = useState<AgentEvent[]>([]);
  // null until the server says whether a qubit.cpp llama-server is configured
  const [foxServer, setFoxServer] = useState<boolean | null>(null);
  const [loadProgress, setLoadProgress] = useState<LoadProgress | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestRef = useRef(0);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    fetch("/api/generate")
      .then(r => r.json() as Promise<{ fox?: boolean; runpod?: boolean }>)
      .then(b => {
        setFoxServer(Boolean(b.fox));
        // Without llama-server or RunPod, Fox still works by running in the browser.
        if (b.fox || !b.runpod) setModel(m => (m === "default" ? "fox" : m));
      })
      .catch(() => setFoxServer(false));
  }, []);

  const fox = model === "fox";
  const foxInBrowser = fox && foxServer === false;
  const useAgent = agentMode && !fox;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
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
      setLiveEvents([]);

      const controller = new AbortController();
      abortRef.current = controller;
      const streamId = uid();

      const runInBrowser = async () => {
          await loadFox(setLoadProgress);
          if (requestId !== requestRef.current) return;
          setLoadProgress(null);
          controller.signal.throwIfAborted();
          setMessages(m => [...m, { id: streamId, role: "assistant", content: "", lead: prompt, streaming: true }]);
          const done = await generateFoxInBrowser(prompt, {
            signal: controller.signal,
            onToken: text => {
              if (requestId !== requestRef.current) return;
              setMessages(m => m.map(x => (x.id === streamId && x.role === "assistant"
                ? { ...x, content: x.content + text } : x)));
            },
          });
          if (requestId !== requestRef.current) return;
          setMessages(m => m.map(x => (x.id === streamId && x.role === "assistant"
            ? { ...x, content: done.text || "（続きは生成されませんでした）", streaming: false,
                meta: done.meta, debugTokens: done.debugTokens } : x)));
      };

      try {
        if (fox && !foxServer) {
          await runInBrowser();
          return;
        }
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, model, mode: useAgent ? "agent" : "chat",
            history: messages.filter(m => !(m.role === "assistant" && m.error))
              .slice(-6).map(m => ({ role: m.role, content: m.content.slice(-2000) })),
          }),
          signal: controller.signal,
        });
        let data: (GenerateResult & { error?: string });
        if (fox && res.ok && res.body) {
          setMessages(m => [...m, { id: streamId, role: "assistant", content: "", lead: prompt, streaming: true }]);
          let completed: GenerateResult | undefined;
          let gotToken = false;
          let serverFailed = false;
          await readEvents(res.body, (type, payload) => {
            if (requestId !== requestRef.current) return;
            if (type === "token") {
              gotToken = true;
              const text = (payload as { text: string }).text;
              setMessages(m => m.map(x => (x.id === streamId && x.role === "assistant"
                ? { ...x, content: x.content + text } : x)));
            } else if (type === "complete") completed = payload as GenerateResult;
            else if (type === "error") {
              // The configured llama-server is unreachable or wrong: fall back to running in the browser.
              if (!gotToken && !controller.signal.aborted) serverFailed = true;
              else throw new Error((payload as { error?: string }).error ?? "生成に失敗しました。");
            }
          });
          if (requestId !== requestRef.current) return;
          if (serverFailed) {
            console.warn("qubit.cpp server failed; running Qubit Fox in the browser instead");
            setFoxServer(false);
            setMessages(m => m.filter(x => x.id !== streamId));
            await runInBrowser();
            return;
          }
          if (!completed) throw new Error("qubit.cpp の完了応答を受信できませんでした。");
          const done = completed;
          setMessages(m => m.map(x => (x.id === streamId && x.role === "assistant"
            ? { ...x, content: done.text || "（続きは生成されませんでした）", streaming: false,
                meta: done.meta, debugTokens: done.debugTokens } : x)));
          return;
        }
        if (useAgent && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let completed: GenerateResult | undefined;
          while (true) {
            const chunk = await reader.read();
            buffer += decoder.decode(chunk.value ?? new Uint8Array(), { stream: !chunk.done });
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";
            for (const frame of frames) {
              const type = frame.match(/^event: (.+)$/m)?.[1];
              const body = frame.match(/^data: (.+)$/m)?.[1];
              if (!body) continue;
              const payload = JSON.parse(body) as { agent_event?: AgentEvent; error?: string } & GenerateResult;
              if (type === "progress" && payload.agent_event) {
                setLiveEvents(events => events.some(e => e.sequence === payload.agent_event!.sequence)
                  ? events : [...events, payload.agent_event!]);
              } else if (type === "complete") completed = payload as GenerateResult;
              else if (type === "error") throw new Error(payload.error ?? "エージェント処理に失敗しました。");
            }
            if (chunk.done) break;
          }
          if (!completed) throw new Error("エージェントの完了応答を受信できませんでした。");
          data = completed as GenerateResult & { error?: string };
        } else {
          data = (await res.json()) as GenerateResult & { error?: string };
        }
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
            meta: data.meta,
            debugTokens: data.debugTokens,
            agent: data.agent,
          },
        ]);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setMessages(m => m.filter(x => !(x.id === streamId && x.role === "assistant" && x.content === "")).map(x =>
          x.id === streamId && x.role === "assistant" ? { ...x, streaming: false } : x));
        if (fox && controller.signal.aborted) {
          setMessages((m) => [...m, { id: uid(), role: "assistant", content: "生成を停止しました。", error: true }]);
        } else if (controller.signal.aborted) {
          setMessages((m) => [
            ...m,
            { id: uid(), role: "assistant", content: "応答の受信を停止しました。サーバー側にも取消を要求しますが、確定状況はRunPodで確認してください。", error: true },
          ]);
        } else {
          const message = err instanceof Error ? err.message : "不明なエラー";
          setMessages((m) => [
            ...m,
            { id: uid(), role: "assistant", content: `エラー: ${message}`, error: true },
          ]);
        }
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          setLoadProgress(null);
          setLiveEvents([]);
          abortRef.current = null;
          textareaRef.current?.focus();
        }
      }
    },
    [loading, useAgent, fox, foxServer, model, messages],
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
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-border bg-bg/85 px-4 py-3 shadow-sm backdrop-blur">
        <Image
          src="/logo.png"
          alt="Qubit ai"
          width={36}
          height={36}
          priority
          className="rounded-md dark:invert"
        />
        <div className="flex flex-col leading-tight">
          <span className="text-base font-semibold tracking-tight">Qubit ai</span>
          <span className="text-xs text-muted">{foxInBrowser ? FOX_BROWSER_LABEL : MODEL_LABELS[model]}</span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs">
            <span className="text-muted">モデル</span>
            <select
              value={model}
              disabled={loading}
              onChange={(e) => {
                const next = e.target.value as Model;
                setModel(next);
                // start the 80 MB download as soon as the user picks the in-browser model
                if (next === "fox" && foxServer === false) void loadFox().catch(() => {});
              }}
              className="rounded-md border border-border bg-panel px-2 py-1.5 text-xs outline-none focus:border-accent/50"
              aria-label="モデル"
            >
              <option value="default">標準</option>
              <option value="3b">Qubit 3B</option>
              <option value="fox">Qubit Fox (qubit.cpp)</option>
            </select>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 text-xs">
            <input type="checkbox" checked={useAgent} disabled={loading || fox}
              onChange={e => setAgentMode(e.target.checked)} className="accent-accent" />
            エージェント
          </label>
          <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-muted">
            <input
              type="checkbox"
              checked={showDebug}
              onChange={(e) => setShowDebug(e.target.checked)}
              className="accent-accent"
            />
            デバッグ
          </label>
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
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
          {messages.length === 0 && !loading && (
            <div className="flex flex-col items-center gap-6 py-16 text-center">
              <div className="flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-to-br from-accent/15 to-accent/5 ring-1 ring-accent/20">
                <Image
                  src="/logo.png"
                  alt=""
                  width={56}
                  height={56}
                  priority
                  className="opacity-90 dark:invert"
                />
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Qubit ai</h1>
                <p className="mt-2 text-sm text-muted">
                  {fox
                    ? `Qubit Fox は qubit.cpp で動く日本語のベースモデルです。書き出しを入力すると続きを書きます。${
                        foxInBrowser ? "このブラウザの中で動き、初回だけモデル（約 80 MB）をダウンロードします。" : ""}`
                    : "質問を入力すると Qubit ai が応答します。"}
                </p>
              </div>
              <div className="grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
                {(fox ? FOX_SUGGESTIONS : SUGGESTIONS).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="group flex items-center justify-between gap-2 rounded-xl border border-border bg-panel px-4 py-3 text-left text-sm shadow-sm transition hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-md"
                  >
                    <span>{s}</span>
                    <span className="text-muted transition group-hover:translate-x-0.5 group-hover:text-accent">
                      →
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <MessageBubble key={m.id} message={m} showDebug={showDebug} />
          ))}

          {loading && !messages.some(m => m.role === "assistant" && m.streaming) && (
            <div className="flex items-start gap-3">
              <Avatar />
              <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-border bg-panel px-4 py-3 shadow-sm">
                <div role="status" className="flex items-center gap-1.5">
                  <span className="text-xs text-muted">
                    {loadProgress ? formatProgress(loadProgress) : useAgent ? "エージェント実行中" : fox && !foxServer ? "モデルを準備中" : "生成中"}
                  </span>
                  <span className="qubit-dot inline-block h-2 w-2 rounded-full bg-accent" />
                  <span className="qubit-dot inline-block h-2 w-2 rounded-full bg-accent" />
                  <span className="qubit-dot inline-block h-2 w-2 rounded-full bg-accent" />
                </div>
                {useAgent && liveEvents.length > 0 && <ol className="mt-3 space-y-1.5 border-l border-accent/25 pl-3 text-xs">
                  {liveEvents.map(event => <li key={event.sequence} className="flex items-center gap-2 text-muted">
                    <span className={event.type === "action" ? "text-accent" : "text-emerald-500"}>{event.type === "action" ? "◉" : "✓"}</span>
                    <span>{event.label}</span>
                  </li>)}
                </ol>}
              </div>
            </div>
          )}
        </div>
      </div>

      <footer
        className="border-t border-border bg-bg px-4 pt-3"
        style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
      >
        <form
          className="mx-auto flex w-full max-w-3xl items-end gap-2 rounded-2xl border border-border bg-panel p-2 shadow-sm transition focus-within:border-accent/50 focus-within:shadow-md"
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
            placeholder={fox ? "文章の書き出しを入力… (例: 人工知能とは、)" : "メッセージを入力… (Enter で送信 / Shift+Enter で改行)"}
            rows={1}
            maxLength={4000}
            disabled={loading}
            className="max-h-[200px] min-h-[36px] flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none disabled:opacity-60"
          />
          {loading ? (
            <button
              type="button"
              onClick={stop}
              aria-label="停止"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-muted transition hover:bg-bg hover:text-fg"
            >
              <StopIcon />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              aria-label="送信"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-fg transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <SendIcon />
            </button>
          )}
        </form>
        <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-muted">
          Qubit ai は研究用モデルです。応答には誤りが含まれる場合があります。
        </p>
      </footer>
    </div>
  );
}

async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (type: string, payload: unknown) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const chunk = await reader.read();
    buffer += decoder.decode(chunk.value ?? new Uint8Array(), { stream: !chunk.done });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const type = frame.match(/^event: (.+)$/m)?.[1];
      const data = frame.match(/^data: (.+)$/m)?.[1];
      if (type && data) onEvent(type, JSON.parse(data));
    }
    if (chunk.done) break;
  }
}

function AgentTrace({ agent }: { agent: NonNullable<GenerateResult["agent"]> }) {
  const labels = { completed: "回答生成完了", limited: "上限で終了", fallback: "通常回答に切替", failed: "回答生成失敗" };
  const tools: Record<string, string> = { calculator: "計算", web_search: "Web検索", document_search: "文書検索" };
  return (
    <div className="space-y-2 text-xs">
      <details className="rounded-md border border-border px-3 py-2" open>
        <summary className="cursor-pointer">エージェント · {labels[agent.status]} · {agent.steps.length}処理</summary>
        <ol className="mt-2 space-y-2">
          {agent.steps.map((step, i) => (
            <li key={i} className="min-w-0 break-words">
              <span>{i + 1}. {tools[step.tool] ?? step.tool} · {step.status === "completed" ? "実行済み" : "失敗"}</span>
              <p className="mt-1 text-muted">{step.input}</p>
              <details className="mt-1"><summary className="cursor-pointer text-muted">処理結果</summary>
                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all">{step.output}</pre>
              </details>
            </li>
          ))}
        </ol>
        {agent.steps.length === 0 && <p className="mt-2 text-muted">ツールの実行はありません。</p>}
      </details>
      {agent.warnings.map((warning, i) => <p key={i} role="status" className="break-words text-muted">{warning}</p>)}
      {agent.sources.length > 0 && <div className="space-y-1">
        <p className="text-muted">検索で取得した資料（回答の正しさを保証するものではありません）</p>
        {agent.sources.map((source, i) => {
          try {
            const url = new URL(source.url);
            if (url.protocol !== "https:" || url.username || url.password) return null;
            return <a key={i} href={url.href} target="_blank" rel="noopener noreferrer"
              className="block break-all underline">{source.title || url.hostname}</a>;
          } catch { return null; }
        })}
      </div>}
    </div>
  );
}

function Avatar() {
  return (
    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent/20 to-accent/5 ring-1 ring-accent/20">
      <Image src="/logo.png" alt="" width={18} height={18} className="dark:invert" />
    </div>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5">
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label="コピー"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // clipboard unavailable; no-op
        }
      }}
      className="absolute -right-2 -top-2 hidden h-6 w-6 items-center justify-center rounded-full border border-border bg-panel text-muted opacity-0 shadow-sm transition group-hover:flex group-hover:opacity-100 hover:text-fg"
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </button>
  );
}

function MessageBubble({ message, showDebug }: { message: Message; showDebug: boolean }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="group relative max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-user-bubble px-4 py-2.5 text-sm leading-relaxed text-user-fg shadow-sm">
          {message.content}
          <CopyButton text={message.content} />
        </div>
      </div>
    );
  }

  const { meta, debugTokens } = message;

  return (
    <div className="flex items-start gap-3">
      <Avatar />
      <div className="flex min-w-0 max-w-[85%] flex-col gap-2">
        {message.agent && <AgentTrace agent={message.agent} />}
        <div
          className={`group relative whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm border px-4 py-2.5 text-sm leading-relaxed shadow-sm ${
            message.error
              ? "border-red-500/40 bg-red-500/5 text-red-600 dark:text-red-400"
              : "border-border bg-panel"
          }`}
        >
          {message.lead && <span className="text-muted">{message.lead}</span>}
          {message.content}
          {message.streaming && <span className="qubit-caret ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 bg-accent" />}
          {!message.error && !message.streaming && <CopyButton text={(message.lead ?? "") + message.content} />}
        </div>

        {meta && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-[11px] text-muted">
            {meta.executionTime != null && <span>実行 {meta.executionTime} ms</span>}
            {meta.delayTime != null && <span>待機 {meta.delayTime} ms</span>}
            {meta.inputTokens != null && <span>入力 {meta.inputTokens} tok</span>}
            {meta.generatedTokens != null && <span>生成 {meta.generatedTokens} tok</span>}
            {meta.tokensPerSecond != null && <span>{meta.tokensPerSecond} tok/s</span>}
          </div>
        )}

        {showDebug && debugTokens && debugTokens.length > 0 && (
          <details className="rounded-xl border border-border bg-panel px-3 py-2 text-xs">
            <summary className="cursor-pointer select-none text-muted">
              デバッグトークン（先頭 {debugTokens.length} ステップ）
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full border-collapse font-mono text-[11px]">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="pr-3 pb-1 font-normal">step</th>
                    <th className="pr-3 pb-1 font-normal">gen id</th>
                    {debugTokens[0]?.token != null && <th className="pr-3 pb-1 font-normal">token</th>}
                    <th className="pr-3 pb-1 font-normal">top-5 id (prob)</th>
                  </tr>
                </thead>
                <tbody>
                  {debugTokens.map((t) => (
                    <tr key={t.step} className="border-t border-border">
                      <td className="pr-3 py-1">{t.step}</td>
                      <td className="pr-3 py-1">{t.generated_id}</td>
                      {t.token != null && <td className="pr-3 py-1 whitespace-pre">{JSON.stringify(t.token)}</td>}
                      <td className="pr-3 py-1 whitespace-nowrap">
                        {t.top5_ids
                          .map((id, i) => `${t.top5_tokens ? JSON.stringify(t.top5_tokens[i]) : id} (${t.top5_probs[i]?.toFixed(3) ?? "-"})`)
                          .join("  ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {meta?.id && meta.id !== "qubit.cpp" && meta.id !== "browser" && <p className="mt-2 text-muted">job: {meta.id}</p>}
          </details>
        )}
      </div>
    </div>
  );
}

"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { MODELS, getModel, type ModelId, type QubitModel } from "@/lib/models";

export function ModelIcon({ model, size, className = "" }: { model: QubitModel; size: number; className?: string }) {
  return (
    <Image
      src={model.icon}
      alt=""
      width={size}
      height={size}
      className={`shrink-0 select-none dark:invert ${className}`}
      draggable={false}
    />
  );
}

export default function ModelPicker({
  value,
  onChange,
  disabled,
}: {
  value: ModelId;
  onChange: (id: ModelId) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const current = getModel(value);

  useEffect(() => {
    if (!open) return;
    const index = MODELS.findIndex((m) => m.id === value);
    itemRefs.current[index]?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open, value]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`モデル: ${current.name}（${current.params}）。変更する`}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="flex items-center gap-2.5 rounded-xl border border-transparent py-1 pr-2.5 pl-1.5 transition hover:border-border hover:bg-panel disabled:cursor-not-allowed disabled:opacity-60 aria-expanded:border-border aria-expanded:bg-panel"
      >
        <ModelIcon model={current} size={32} />
        <span className="flex flex-col items-start leading-tight">
          <span className="text-sm font-semibold tracking-tight">{current.name}</span>
          <span className="text-[11px] text-muted">{current.params} パラメーター</span>
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className={`h-4 w-4 text-muted transition-transform ${open ? "rotate-180" : ""}`}
          fill="currentColor"
        >
          <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
        </svg>
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="モデルを選択"
          onKeyDown={onMenuKeyDown}
          className="absolute top-full left-0 z-30 mt-2 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-panel p-1.5 shadow-xl shadow-black/10"
        >
          <p className="px-3 pt-1.5 pb-2 text-[11px] font-medium tracking-wide text-muted">モデル</p>
          {MODELS.map((m, i) => {
            const active = m.id === value;
            return (
              <button
                key={m.id}
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onChange(m.id);
                  close();
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-bg focus-visible:bg-bg ${
                  active ? "bg-bg" : ""
                }`}
              >
                <ModelIcon model={m} size={36} />
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="flex items-baseline gap-2">
                    <span className="text-sm font-medium">{m.name}</span>
                    <span className="rounded-full border border-border px-1.5 text-[10px] text-muted">{m.params}</span>
                  </span>
                  <span className="mt-0.5 truncate text-xs text-muted">{m.description}</span>
                </span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  className={`h-4 w-4 shrink-0 ${active ? "opacity-100" : "opacity-0"}`}
                  fill="currentColor"
                >
                  <path d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L8 12.6l7.3-7.3a1 1 0 0 1 1.4 0Z" />
                </svg>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

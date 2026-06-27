"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { Input } from "@/components/ui/input";

/**
 * Inline input used for both "new file/folder" (when `initial` is empty) and
 * rename (when `initial` is the existing name). Commits on Enter, cancels on
 * Escape or blur-without-submit.
 */
export function NameInput({
  initial,
  placeholder,
  disabled,
  onSubmit,
  onCancel,
}: {
  initial: string;
  placeholder?: string;
  disabled?: boolean;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement | null>(null);
  const submittedRef = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    if (initial) {
      const dot = initial.lastIndexOf(".");
      const end = dot > 0 ? dot : initial.length;
      el.setSelectionRange(0, end);
    }
  }, [initial]);

  function commit() {
    if (submittedRef.current) return;
    const next = value.trim();
    if (!next || next === initial) {
      onCancel();
      return;
    }
    submittedRef.current = true;
    onSubmit(next);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  }

  return (
    <Input
      ref={ref}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => commit()}
      className="h-7 px-2 text-xs"
      aria-label={placeholder ?? "Name"}
    />
  );
}

export function ConfirmRow({
  message,
  pending,
  onConfirm,
  onCancel,
}: {
  message: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="mx-2 mt-1 flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-[11px]">
      <span className="text-destructive">{message}</span>
      <div className="flex justify-end gap-1">
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted disabled:opacity-50"
          disabled={pending}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className="rounded bg-destructive px-1.5 py-0.5 text-white hover:bg-destructive/80 disabled:opacity-50"
          disabled={pending}
          onClick={onConfirm}
        >
          {pending ? "Deleting…" : "Delete"}
        </button>
      </div>
    </div>
  );
}

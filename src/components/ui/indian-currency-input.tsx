"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { formatIndianCurrencyDisplay, sanitizeIndianCurrencyRaw } from "@/lib/money";
import { cn } from "@/lib/utils";

function countTokensBefore(str: string, cursor: number): number {
  let count = 0;
  const limit = Math.max(0, Math.min(cursor, str.length));
  for (let i = 0; i < limit; i += 1) {
    if (/[0-9.]/.test(str[i])) count += 1;
  }
  return count;
}

function cursorPosForTokenCount(formatted: string, tokenCount: number): number {
  if (!formatted) return 0;
  if (tokenCount <= 0) return formatted.startsWith("₹") ? 1 : 0;

  let seen = 0;
  for (let i = 0; i < formatted.length; i += 1) {
    if (/[0-9.]/.test(formatted[i])) {
      seen += 1;
      if (seen === tokenCount) return i + 1;
    }
  }
  return formatted.length;
}

export interface IndianCurrencyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> {
  value: string;
  onValueChange: (rawValue: string) => void;
  inputRef?: React.Ref<HTMLInputElement>;
}

/**
 * Controlled currency input that displays live Indian numbering format (e.g. ₹1,00,000)
 * while emitting clean numeric strings (e.g. "100000") to form state and keeping cursor intact.
 */
export function IndianCurrencyInput({
  value,
  onValueChange,
  onKeyDown,
  className,
  inputRef,
  ...props
}: IndianCurrencyInputProps) {
  const localRef = React.useRef<HTMLInputElement | null>(null);
  const pendingCursorRef = React.useRef<number | null>(null);

  const formatted = React.useMemo(() => formatIndianCurrencyDisplay(value), [value]);

  const setMergedRef = React.useCallback(
    (node: HTMLInputElement | null) => {
      localRef.current = node;
      if (!inputRef) return;
      if (typeof inputRef === "function") {
        inputRef(node);
      } else {
        (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = node;
      }
    },
    [inputRef],
  );

  React.useLayoutEffect(() => {
    if (pendingCursorRef.current === null) return;
    const el = localRef.current;
    const nextPos = pendingCursorRef.current;
    pendingCursorRef.current = null;
    if (el && document.activeElement === el) {
      const clamped = Math.max(0, Math.min(nextPos, formatted.length));
      el.setSelectionRange(clamped, clamped);
    }
  }, [formatted]);

  function applyEdit(rawCandidate: string, tokensBefore: number) {
    const nextRaw = sanitizeIndianCurrencyRaw(rawCandidate);
    const nextFormatted = formatIndianCurrencyDisplay(nextRaw);
    pendingCursorRef.current = cursorPosForTokenCount(nextFormatted, tokensBefore);
    onValueChange(nextRaw);
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const rawInput = event.target.value;
    const selection = event.target.selectionStart ?? rawInput.length;
    const tokensBefore = countTokensBefore(rawInput, selection);
    applyEdit(rawInput, tokensBefore);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;

    const el = event.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start === null || end === null || start !== end) return;

    if (event.key === "Backspace") {
      if (start <= 1 && formatted.startsWith("₹")) {
        event.preventDefault();
        return;
      }
      if (formatted[start - 1] === "," && start >= 2) {
        event.preventDefault();
        const edited = formatted.slice(0, start - 2) + formatted.slice(start);
        const tokensBefore = countTokensBefore(formatted, start - 2);
        applyEdit(edited, tokensBefore);
      }
    } else if (event.key === "Delete" && formatted[start] === ",") {
      event.preventDefault();
      const edited = formatted.slice(0, start + 1) + formatted.slice(start + 2);
      const tokensBefore = countTokensBefore(formatted, start + 1);
      applyEdit(edited, tokensBefore);
    }
  }

  return (
    <Input
      ref={setMergedRef}
      type="text"
      inputMode="decimal"
      value={formatted}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      className={cn("num", className)}
      {...props}
    />
  );
}

import { useCallback, useEffect, useRef, useState } from "react";

import { copyText } from "../utils/clipboard.ts";

const DEFAULT_RESET_MS = 2000;

export function useCopyFeedback(value: string, resetMs = DEFAULT_RESET_MS) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearResetTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearResetTimer, [clearResetTimer]);

  const copy = useCallback(() => {
    void copyText(value).then((ok) => {
      if (!ok) return;
      setCopied(true);
      clearResetTimer();
      timerRef.current = window.setTimeout(() => setCopied(false), resetMs);
    });
  }, [value, resetMs, clearResetTimer]);

  return { copied, copy };
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Toast } from "@/components/Toasts";

export function useToasts(maxVisible = 3, successMs = 4000, errorMs = 9000) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, []);

  const pushToast = useCallback(
    (type: Toast["type"], message: string) => {
      const toast: Toast = { id: crypto.randomUUID(), type, message };
      setToasts((prev) => [toast, ...prev].slice(0, maxVisible));
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== toast.id));
        timersRef.current = timersRef.current.filter((id) => id !== timer);
      }, type === "error" ? errorMs : successMs);
      timersRef.current.push(timer);
    },
    [maxVisible, successMs, errorMs],
  );

  const dismissToast = useCallback((id: string) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  return { toasts, pushToast, dismissToast };
}

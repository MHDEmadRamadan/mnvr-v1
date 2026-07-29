"use client";

import { useCallback, useState } from "react";
import type { Toast } from "@/components/Toasts";

export function useToasts(maxVisible = 3, autoDismissMs = 2600) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const pushToast = useCallback(
    (type: Toast["type"], message: string) => {
      const toast: Toast = { id: crypto.randomUUID(), type, message };
      setToasts((prev) => [toast, ...prev].slice(0, maxVisible));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== toast.id));
      }, autoDismissMs);
    },
    [maxVisible, autoDismissMs],
  );

  return { toasts, pushToast };
}

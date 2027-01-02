"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchIssuesForSelectedExport } from "@/lib/issues-api";
import type { Issue } from "@/types/issue";

const NO_LIST: readonly Issue[] = [];

/**
 * The record open in the details panel. It is read again when it opens, after each lifecycle step, and when the list
 * it came from changes without holding it any more, so the panel never offers a step that the record has passed.
 */
export function useViewedIssue(pushToast: (type: "success" | "error", message: string) => void, list = NO_LIST) {
  const [opened, setOpened] = useState<Issue | null>(null);
  const id = opened?.id;
  const listed = opened ? list.find((item) => item.id === id) : undefined;

  const refresh = useCallback(async () => {
    if (!id) return;
    const rows = await fetchIssuesForSelectedExport([id]).catch(() => null);
    if (!rows) return;
    const fresh = rows[0]?.deletedAt ? null : (rows[0] ?? null);
    setOpened((now) => (now?.id === id ? fresh : now));
    if (!fresh) pushToast("error", "This record is no longer available. It may be in the Recycle Bin.");
  }, [id, pushToast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the record was read again
    if (id && !listed) void refresh();
  }, [id, listed, list, refresh]);

  const onLifecycleChange = useCallback(
    (message: string) => {
      pushToast("success", message);
      return refresh();
    },
    [pushToast, refresh],
  );

  return { viewIssue: listed ?? opened, setViewIssue: setOpened, onLifecycleChange };
}

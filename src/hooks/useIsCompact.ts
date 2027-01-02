"use client";

import { useSyncExternalStore } from "react";

/** Phones and upright tablets: too narrow for the table next to its row buttons, so records show as cards. */
const QUERY = "(max-width: 1023px)";

function subscribe(cb: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export function useIsCompact(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
}

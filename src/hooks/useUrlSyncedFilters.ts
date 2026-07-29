"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  defaultFilterState,
  filtersEqual,
  mergeFiltersIntoParams,
  normalizeIssuesFilterState,
  parseFiltersFromParams,
  type IssuesFilterState,
} from "@/lib/issue-filters";

export function useUrlSyncedFilters(debounceMs = 300) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const skipUrlWriteRef = useRef(false);

  // Mount-only snapshot for Reset Filters (useState initializer runs once).
  const [stableInitial] = useState(() =>
    parseFiltersFromParams(new URLSearchParams(searchParams.toString())),
  );

  const [filters, setFilters] = useState<IssuesFilterState>(stableInitial);
  const debouncedFilters = useDebouncedValue(filters, debounceMs);

  // URL → state sync
  useEffect(() => {
    const fromUrl = parseFiltersFromParams(new URLSearchParams(searchParams.toString()));
    setFilters((prev) => {
      if (filtersEqual(prev, fromUrl)) return prev;
      skipUrlWriteRef.current = true;
      return fromUrl;
    });
  }, [searchParams]);

  // State → URL sync
  useEffect(() => {
    if (skipUrlWriteRef.current) {
      skipUrlWriteRef.current = false;
      return;
    }
    const next = mergeFiltersIntoParams(
      new URLSearchParams(searchParams.toString()),
      debouncedFilters,
    );
    const qs = next.toString();
    const target = qs ? `${pathname}?${qs}` : pathname;
    if (qs !== searchParams.toString()) {
      router.replace(target, { scroll: false });
    }
  }, [debouncedFilters, pathname, router, searchParams]);

  const handleFilterChange = useCallback((next: IssuesFilterState) => {
    setFilters(normalizeIssuesFilterState(next));
  }, []);

  const clearFilters = useCallback(() => {
    setFilters(defaultFilterState());
  }, []);

  return {
    filters,
    setFilters,
    debouncedFilters,
    initialFilterState: stableInitial as IssuesFilterState,
    handleFilterChange,
    clearFilters,
  };
}

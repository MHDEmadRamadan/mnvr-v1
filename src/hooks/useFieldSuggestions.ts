"use client";

import { toUserMessage } from "@/lib/user-error";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MaintenanceFormFieldConfig } from "@/config/maintenance-form-config";
import { mergeSuggestionsWithCurrentValue } from "@/lib/combobox-filter";
import { getAllFieldSuggestions } from "@/lib/form-suggestions/suggestions-client";
import type { FormSuggestionFieldName } from "@/lib/form-suggestions/field-map";
import { useAuth } from "@/contexts/AuthContext";

type SuggestionsMap = Partial<Record<FormSuggestionFieldName, string[]>>;

export function useFieldSuggestions(enabled = true) {
  const { getAccessToken } = useAuth();
  const [suggestions, setSuggestions] = useState<SuggestionsMap>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadGen = useRef(0);

  const load = useCallback(async () => {
    const gen = ++loadGen.current;
    setLoading(true);
    setError(null);
    try {
      // Empty filters → all non-deleted issues (form autocomplete).
      const data = await getAllFieldSuggestions(getAccessToken, { filters: {} });
      if (gen !== loadGen.current) return;
      setSuggestions(data);
    } catch (e) {
      if (gen !== loadGen.current) return;
      setError(toUserMessage(e, "Suggestions could not be loaded. You can still type the value."));
    } finally {
      if (gen === loadGen.current) setLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      void load();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, load]);

  const refresh = useCallback(async () => {
    await load();
  }, [load]);

  const getComboboxOptions = useCallback(
    (field: MaintenanceFormFieldConfig, currentValue?: string | null): string[] => {
      const fieldName = field.suggestionField;
      if (!fieldName) return mergeSuggestionsWithCurrentValue([], currentValue);
      const dbValues = suggestions[fieldName as FormSuggestionFieldName] ?? [];
      return mergeSuggestionsWithCurrentValue(dbValues, currentValue);
    },
    [suggestions],
  );

  return useMemo(
    () => ({ getComboboxOptions, loading, error, refresh, suggestions }),
    [getComboboxOptions, loading, error, refresh, suggestions],
  );
}

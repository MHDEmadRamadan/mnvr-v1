"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { filterComboboxOptions } from "@/lib/combobox-filter";
import { FieldShell, inputClass } from "@/components/form/FieldShell";
import { fieldControlAriaProps } from "@/lib/form-validation";
import type { EntityExistenceTone } from "@/lib/form-entity-hints";

type ComboboxFieldProps = {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
  allowCustom?: boolean;
  error?: string;
  hint?: string;
  hintTone?: EntityExistenceTone;
  required?: boolean;
  placeholder?: string;
  autoComplete?: string;
  /** Minimum typed characters before showing suggestions (default 0). */
  minCharsForSuggestions?: number;
  /** Cap filtered suggestion count (default unlimited). */
  maxSuggestions?: number;
  className?: string;
  fieldKey?: string;
};

/** Dropdown list z-index — above IssueModal (z-50) and accordion panels (overflow-hidden). */
const LISTBOX_Z_INDEX = 200;
/** Matches max-h-52 plus the gap; with less room than this below the field, the list opens upwards. */
const LIST_MAX_HEIGHT = 216;

export function ComboboxField({
  label,
  value,
  options,
  onChange,
  onCommit,
  allowCustom = true,
  error,
  hint,
  hintTone,
  required,
  placeholder,
  autoComplete,
  minCharsForSuggestions = 0,
  maxSuggestions,
  className,
  fieldKey,
}: ComboboxFieldProps) {
  const controlId = useId();
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [listRect, setListRect] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);

  /** Input shows committed value until the user types; filtering uses draft only so Edit focus shows full suggestions. */
  const displayQuery = draft ?? value;
  const isBrowsing = open && draft === null;
  const filterQuery = draft ?? "";
  const showSuggestions = isBrowsing || filterQuery.trim().length >= minCharsForSuggestions;
  const filtered = showSuggestions
    ? filterComboboxOptions(options, isBrowsing ? "" : filterQuery, maxSuggestions)
    : [];
  const exactMatch = options.some((o) => o.toLowerCase() === displayQuery.trim().toLowerCase());
  const canCreate = allowCustom && displayQuery.trim() !== "" && !exactMatch;
  const listItems = canCreate ? [...filtered, `__create__:${displayQuery.trim()}`] : filtered;
  const canPortal = typeof document !== "undefined";

  const commit = useCallback(
    (next: string) => {
      onChange(next);
      onCommit?.(next);
      setDraft(null);
      setOpen(false);
      setListRect(null);
    },
    [onChange, onCommit],
  );

  const updateListPosition = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    const place = below < LIST_MAX_HEIGHT && rect.top > below ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 };
    setListRect({ ...place, left: rect.left, width: rect.width });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updateListPosition();
    const onReposition = () => updateListPosition();
    window.addEventListener("scroll", onReposition, true);
    window.addEventListener("resize", onReposition);
    return () => {
      window.removeEventListener("scroll", onReposition, true);
      window.removeEventListener("resize", onReposition);
    };
  }, [open, updateListPosition, displayQuery, listItems.length]);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      setOpen(false);
      setListRect(null);
      setDraft(null);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  function selectIndex(index: number) {
    const item = listItems[index];
    if (!item) return;
    if (item.startsWith("__create__:")) {
      commit(item.slice("__create__:".length));
    } else {
      commit(item);
    }
  }

  const listbox =
    open && listItems.length > 0 && listRect && canPortal
      ? createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            onMouseDown={(e) => e.preventDefault()}
            style={{
              position: "fixed",
              top: listRect.top,
              bottom: listRect.bottom,
              left: listRect.left,
              width: listRect.width,
              zIndex: LISTBOX_Z_INDEX,
            }}
            className="max-h-52 overflow-auto rounded-lg border border-line bg-surface py-1 shadow-lg"
          >
            {listItems.map((item, index) => {
              const isCreate = item.startsWith("__create__:");
              const labelText = isCreate ? `Add "${item.slice("__create__:".length)}"` : item;
              return (
                <li
                  key={`${item}-${index}`}
                  role="option"
                  aria-selected={index === highlight}
                  className={[
                    "cursor-pointer px-3 py-2 text-sm",
                    index === highlight
                      ? "bg-accent-soft text-accent"
                      : "text-ink",
                    isCreate ? "border-t border-line font-medium" : "",
                  ].join(" ")}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectIndex(index);
                  }}
                  onMouseEnter={() => setHighlight(index)}
                >
                  {labelText}
                </li>
              );
            })}
          </ul>,
          document.body,
        )
      : null;

  return (
    <FieldShell
      label={label}
      error={error}
      hint={hint}
      hintTone={hintTone}
      required={required}
      className={className}
      fieldKey={fieldKey}
      controlId={controlId}
    >
      <div ref={rootRef} className="relative">
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          value={displayQuery}
          placeholder={placeholder === undefined ? "Search or type…" : placeholder}
          autoComplete={autoComplete}
          className={inputClass(error)}
          {...fieldControlAriaProps(controlId, error)}
          onFocus={() => {
            setOpen(true);
            updateListPosition();
          }}
          onChange={(e) => {
            const next = e.target.value;
            setDraft(next);
            onChange(next);
            setOpen(true);
            setHighlight(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              updateListPosition();
              setHighlight((h) => Math.min(h + 1, Math.max(0, listItems.length - 1)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlight((h) => Math.max(h - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (open && listItems.length > 0) selectIndex(highlight);
              else if (displayQuery.trim()) commit(displayQuery.trim());
            } else if (e.key === "Escape" && open) {
              // Closes the suggestions only; a second Escape reaches the dialog around the form.
              e.preventDefault();
              setOpen(false);
              setListRect(null);
              setDraft(null);
            }
          }}
          onBlur={() => {
            if (displayQuery.trim()) onCommit?.(displayQuery.trim());
            // Leaving with Tab must close the list too, or it stays on top of Save.
            setOpen(false);
            setListRect(null);
            setDraft(null);
          }}
        />
      </div>
      {listbox}
    </FieldShell>
  );
}

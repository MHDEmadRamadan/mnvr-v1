"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { emptyMaintenanceRecordForm, type MaintenanceRecordFormValues } from "@/types/maintenance-record";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  MAINTENANCE_FIELD_SECTION_MAP,
  MAINTENANCE_FORM_SECTIONS,
  fieldsForSection,
  type MaintenanceFormSectionId,
  type MaintenanceFormFieldConfig,
} from "@/config/maintenance-form-config";
import type { EntityExistenceHint } from "@/lib/form-entity-hints";
import { FormFieldRenderer } from "@/components/form/FormFieldRenderer";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { getSectionsWithErrors, scrollAndFocusField } from "@/lib/form-validation";

type MaintenanceRecordFormProps = {
  values: MaintenanceRecordFormValues;
  errors: Record<string, string>;
  onChange: (patch: Partial<MaintenanceRecordFormValues>) => void;
  getComboboxOptions: (field: MaintenanceFormFieldConfig, currentValue?: string | null) => string[];
  suggestionsLoading?: boolean;
  suggestionsError?: string | null;
  /** Non-blocking informational hints (create mode vehicle / IMEI detection). */
  fieldHints?: Partial<Record<keyof MaintenanceRecordFormValues, EntityExistenceHint>>;
  /** Set on failed submit to expand sections, scroll, and focus the first invalid field. */
  focusErrorKey?: string | null;
  onFocusErrorHandled?: () => void;
  /** Fields that can no longer change, with the reason. */
  lockedFields?: Partial<Record<keyof MaintenanceRecordFormValues, string>>;
};

function countSectionErrors(
  sectionId: MaintenanceFormSectionId,
  errors: Record<string, string>,
): number {
  return fieldsForSection(sectionId).filter((field) => errors[field.key]).length;
}

const EMPTY = emptyMaintenanceRecordForm();
/** Sections someone has to fill in start open, so nothing required is out of sight. */
const REQUIRED_SECTIONS = MAINTENANCE_FORM_SECTIONS.map((s) => s.id).filter((id) => fieldsForSection(id).some((f) => f.required));
const ALL_SECTIONS = MAINTENANCE_FORM_SECTIONS.map((s) => s.id);

export function MaintenanceRecordForm({
  values,
  errors,
  onChange,
  getComboboxOptions,
  suggestionsLoading,
  suggestionsError,
  fieldHints,
  focusErrorKey,
  onFocusErrorHandled,
  lockedFields,
}: MaintenanceRecordFormProps) {
  const baseId = useId();
  const [openSections, setOpenSections] = useState<Set<MaintenanceFormSectionId>>(
    () => new Set(REQUIRED_SECTIONS),
  );

  const toggleSection = useCallback((id: MaintenanceFormSectionId) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const errorCount = Object.keys(errors).length;

  const sectionsWithErrors = useMemo(
    () => getSectionsWithErrors(errors, MAINTENANCE_FIELD_SECTION_MAP),
    [errors],
  );

  const effectiveOpenSections = useMemo(() => {
    const next = new Set(openSections);
    for (const section of sectionsWithErrors) {
      next.add(section as MaintenanceFormSectionId);
    }
    return next;
  }, [openSections, sectionsWithErrors]);

  useEffect(() => {
    if (!focusErrorKey) return;

    const timer = window.setTimeout(() => {
      // Keep these sections open once their errors clear, so they don't close while someone is typing.
      setOpenSections((prev) => new Set([...prev, ...(sectionsWithErrors as Iterable<MaintenanceFormSectionId>)]));
      scrollAndFocusField(focusErrorKey);
      onFocusErrorHandled?.();
    }, 50);

    return () => window.clearTimeout(timer);
  }, [focusErrorKey, onFocusErrorHandled, sectionsWithErrors]);

  return (
    <div className="space-y-3">
      {errorCount > 0 ? (
        <div
          role="alert"
          className="rounded-lg border border-bad-line bg-bad-soft px-3 py-2 text-sm text-bad"
        >
          {errorCount === 1
            ? "1 field needs your attention before saving."
            : `${errorCount} fields need your attention before saving.`}
        </div>
      ) : null}

      {suggestionsLoading ? (
        <p className="text-xs text-ink-muted" role="status">
          Loading field suggestions…
        </p>
      ) : null}
      {suggestionsError ? (
        <p className="text-xs text-warn" role="status">
          Suggestions unavailable: {suggestionsError}. You can still type custom values.
        </p>
      ) : null}

      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="xs"
          onClick={() => setOpenSections(new Set(effectiveOpenSections.size === ALL_SECTIONS.length ? REQUIRED_SECTIONS : ALL_SECTIONS))}
        >
          {effectiveOpenSections.size === ALL_SECTIONS.length ? "Show required sections only" : "Open all sections"}
        </Button>
      </div>

      {MAINTENANCE_FORM_SECTIONS.map((section) => {
        const filled = fieldsForSection(section.id).filter((f) => values[f.key] !== EMPTY[f.key]).length;
        const open = effectiveOpenSections.has(section.id);
        const panelId = `${baseId}-${section.id}`;
        const fields = fieldsForSection(section.id);
        const sectionErrorCount = countSectionErrors(section.id, errors);

        return (
          <div key={section.id} className={`${dashboardPanel} overflow-hidden`}>
            <button
              type="button"
              id={`${panelId}-trigger`}
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => toggleSection(section.id)}
              className={[
                "flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold transition-colors",
                sectionErrorCount > 0
                  ? "text-bad hover:bg-bad-soft"
                  : "text-ink hover:bg-subtle",
              ].join(" ")}
            >
              <span className="flex items-center gap-2">
                {section.title}
                {sectionErrorCount > 0 ? (
                  <span className="rounded-full bg-bad-soft px-2 py-0.5 text-xs font-medium text-bad">
                    {sectionErrorCount} {sectionErrorCount === 1 ? "error" : "errors"}
                  </span>
                ) : null}
              </span>
              <span className="flex items-center gap-2 text-xs font-normal text-ink-muted">
                {filled > 0 ? `${filled} filled` : section.id === "jordan" || REQUIRED_SECTIONS.includes(section.id) ? "" : "Optional"}
                <Icon name="down" className={`h-4 w-4 ${open ? "rotate-180" : ""}`} />
              </span>
            </button>
            {open ? (
              <div
                id={panelId}
                role="region"
                aria-labelledby={`${panelId}-trigger`}
                className="border-t border-line px-4 py-4"
              >
                {section.description ? (
                  <p className="mb-4 text-sm text-ink-muted">{section.description}</p>
                ) : null}
                <div className={section.gridClassName}>
                  {fields
                    .filter((field) => {
                      if (!field.visibleWhen) return true;
                      return Boolean(values[field.visibleWhen]);
                    })
                    .map((field) => (
                    <FormFieldRenderer
                      key={field.key}
                      field={field}
                      values={values}
                      errors={errors}
                      onChange={onChange}
                      getComboboxOptions={getComboboxOptions}
                      fieldHints={fieldHints}
                      locked={lockedFields?.[field.key]}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

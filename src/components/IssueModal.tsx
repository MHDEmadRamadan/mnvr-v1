"use client";

import { useCallback, useEffect, useState } from "react";
import type { Issue, IssueCreateInput, IssueUpdateInput } from "@/types/issue";
import {
  emptyMaintenanceRecordForm,
  type MaintenanceRecordFormValues,
  type VehicleConfirmations,
} from "@/types/maintenance-record";
import { MAINTENANCE_FORM_FIELD_ORDER } from "@/config/maintenance-form-config";
import { issueToMaintenanceForm, issueToMaintenanceUpdate } from "@/lib/issues-mapper";
import {
  validateMaintenanceRecordForm,
  validateMaintenanceRecordFields,
} from "@/lib/maintenance-record-schema";
import { applyMaintenanceFormPatch } from "@/lib/maintenance-form-patch";
import { getFirstErrorKey, reconcileFieldErrors } from "@/lib/form-validation";
import { deviceExistenceHint, vehicleExistenceHint, type EntityExistenceHint } from "@/lib/form-entity-hints";
import { VehicleConfirmationError, type VehicleConfirmationRequest } from "@/lib/maintenance-record-rpc";
import { VehicleConfirmPanel } from "@/components/issues/VehicleConfirmPanel";
import { StoredReadingsNote } from "@/components/issues/StoredReadingsNote";
import { useFieldSuggestions } from "@/hooks/useFieldSuggestions";
import { MaintenanceRecordForm } from "@/components/issues/MaintenanceRecordForm";
import { dashboardBtnPrimary, dashboardBtnSecondary, dashboardPanel } from "@/components/issues/dashboard-ui";

const ENTITY_HINT_DEBOUNCE_MS = 300;

export function IssueModal({
  open,
  issue,
  onClose,
  onSave,
}: {
  open: boolean;
  issue: Issue | null;
  /** Resolves to false when the save was refused; the page has already said why. */
  onSave: (values: IssueCreateInput | IssueUpdateInput, editingId?: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const isEdit = !!issue;
  const [values, setValues] = useState<MaintenanceRecordFormValues>(emptyMaintenanceRecordForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [focusErrorKey, setFocusErrorKey] = useState<string | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [fieldHints, setFieldHints] = useState<
    Partial<Record<keyof MaintenanceRecordFormValues, EntityExistenceHint>>
  >({});
  const [confirmRequests, setConfirmRequests] = useState<VehicleConfirmationRequest[]>([]);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const {
    getComboboxOptions,
    loading: suggestionsLoading,
    error: suggestionsError,
    refresh,
    suggestions,
  } = useFieldSuggestions(open);

  useEffect(() => {
    if (!open) return;
    /* eslint-disable react-hooks/set-state-in-effect -- reset form when modal opens */
    setValues(isEdit && issue ? issueToMaintenanceForm(issue) : emptyMaintenanceRecordForm());
    setErrors({});
    setFocusErrorKey(null);
    setSubmitAttempted(false);
    setSaveSuccess(false);
    setFieldHints({});
    setConfirmRequests([]);
    setConfirmed({});
  }, [open, isEdit, issue]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  useEffect(() => {
    if (!open) {
      setFieldHints({});
      return;
    }

    const timer = window.setTimeout(() => {
      const suggestionsReady = !suggestionsLoading && !suggestionsError;
      const next: Partial<Record<keyof MaintenanceRecordFormValues, EntityExistenceHint>> = {};
      const vehicleHint = vehicleExistenceHint(
        values.vehicleNumber,
        suggestions.vehicle_number,
        suggestionsReady,
      );
      const imeiHint = deviceExistenceHint(values.imei, suggestions.imei, suggestionsReady);
      if (vehicleHint) next.vehicleNumber = vehicleHint;
      if (imeiHint) next.imei = imeiHint;
      setFieldHints(next);
    }, ENTITY_HINT_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [
    open,
    values.vehicleNumber,
    values.imei,
    suggestions.vehicle_number,
    suggestions.imei,
    suggestionsLoading,
    suggestionsError,
  ]);

  const handleChange = useCallback((patch: Partial<MaintenanceRecordFormValues>) => {
    if ("vehicleNumber" in patch || "imei" in patch) {
      // An answer only holds for the vehicle and device it was given for.
      setConfirmRequests([]);
      setConfirmed({});
    }
    setValues((prev) => {
      const next = applyMaintenanceFormPatch(prev, patch);
      if (submitAttempted) {
        const changedKeys = Object.keys(patch) as (keyof MaintenanceRecordFormValues)[];
        const fieldErrors = validateMaintenanceRecordFields(next, changedKeys);
        setErrors((prevErrors) => reconcileFieldErrors(prevErrors, fieldErrors, changedKeys));
      }
      return next;
    });
  }, [submitAttempted]);

  const handleFocusErrorHandled = useCallback(() => {
    setFocusErrorKey(null);
  }, []);

  if (!open) return null;

  const needsAnswer = confirmRequests.some((request) => !confirmed[request.kind]);
  const heading = isEdit ? "Edit Maintenance Record" : "Add Maintenance Record";
  const contextLabel = isEdit
    ? [issue.issueType, issue.deviceImei, issue.vehicleNumber].filter(Boolean).join(" · ") ||
      "Update all related vehicle, device, and issue fields"
    : "Create a complete maintenance record — vehicle, device, status, hardware, storage, replacements, and issue.";

  const submit = async () => {
    const validated = validateMaintenanceRecordForm(values);
    if (!validated.success) {
      setSubmitAttempted(true);
      setErrors(validated.errors);
      setFocusErrorKey(getFirstErrorKey(validated.errors, MAINTENANCE_FORM_FIELD_ORDER));
      return;
    }

    const answers: VehicleConfirmations = {};
    for (const request of confirmRequests) {
      if (!confirmed[request.kind]) continue;
      if (request.kind === "new_vehicle") answers.confirmNewVehicle = true;
      if (request.kind === "move_device") answers.confirmMoveFrom = request.from_vehicle_id;
      if (request.kind === "record_only") answers.confirmRecordOnly = true;
    }

    setSubmitting(true);
    setErrors({});
    setFocusErrorKey(null);
    setSaveSuccess(false);
    try {
      if (isEdit && issue) {
        try {
          const payload = issueToMaintenanceUpdate(issue, validated.data);
          if (!(await onSave({ ...payload, ...answers }, issue.id))) return;
        } catch (e) {
          if (e instanceof VehicleConfirmationError) throw e;
          const message =
            e instanceof Error ? e.message : "Invalid record identifiers — close and reopen this issue.";
          setErrors({ vehicleNumber: message });
          setFocusErrorKey("vehicleNumber");
          return;
        }
      } else {
        if (!(await onSave({ ...validated.data, ...answers }))) return;
      }
      await refresh();
      setSaveSuccess(true);
    } catch (e) {
      if (!(e instanceof VehicleConfirmationError)) throw e;
      setConfirmRequests(e.requests);
      setConfirmed({});
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/50 dark:bg-black/70" onClick={onClose} aria-hidden="true" />
      <div className="absolute inset-0 overflow-auto p-4 sm:p-6">
        <div className={`mx-auto w-full max-w-4xl ${dashboardPanel} shadow-2xl`}>
          <div className="flex items-start justify-between gap-4 border-b border-zinc-200/80 px-5 py-4 dark:border-zinc-800">
            <div className="min-w-0">
              <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{heading}</div>
              <div className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{contextLabel}</div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-2 py-1 text-sm text-zinc-500 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Close
            </button>
          </div>

          <div className="max-h-[min(70vh,720px)] overflow-y-auto p-5">
            {issue ? <StoredReadingsNote issue={issue} /> : null}
            <MaintenanceRecordForm
              values={values}
              errors={errors}
              onChange={handleChange}
              getComboboxOptions={getComboboxOptions}
              suggestionsLoading={suggestionsLoading}
              suggestionsError={suggestionsError}
              fieldHints={fieldHints}
              focusErrorKey={focusErrorKey}
              onFocusErrorHandled={handleFocusErrorHandled}
            />
          </div>

          {confirmRequests.length > 0 ? (
            <VehicleConfirmPanel
              requests={confirmRequests}
              confirmed={confirmed}
              onConfirm={(kind, value) => setConfirmed((prev) => ({ ...prev, [kind]: value }))}
            />
          ) : null}

          <div className="flex items-center justify-between gap-3 border-t border-zinc-200/80 px-5 py-4 dark:border-zinc-800">
            {saveSuccess ? (
              <span className="text-sm text-emerald-600 dark:text-emerald-400" role="status">
                Saved successfully
              </span>
            ) : (
              <span aria-hidden="true" />
            )}
            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className={dashboardBtnSecondary} disabled={submitting}>
                Cancel
              </button>
              <button type="button" onClick={() => void submit()} disabled={submitting || needsAnswer} className={dashboardBtnPrimary}>
                {submitting ? "Saving…" : isEdit ? "Save changes" : "Create record"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

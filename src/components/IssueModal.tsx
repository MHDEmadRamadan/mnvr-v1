"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
import {
  mergeConfirmationRequests,
  VehicleConfirmationError,
  type VehicleConfirmationRequest,
} from "@/lib/maintenance-record-rpc";
import { VehicleConfirmPanel } from "@/components/issues/VehicleConfirmPanel";
import { StoredReadingsNote } from "@/components/issues/StoredReadingsNote";
import { useFieldSuggestions } from "@/hooks/useFieldSuggestions";
import { MaintenanceRecordForm } from "@/components/issues/MaintenanceRecordForm";
import { DeleteConfirmModal } from "@/components/DeleteConfirmModal";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

/** The choice decides the visit's whole lifecycle, so it is made once. */
const JORDAN_LOCK = { jordanReported: "Fixed after the first save. Add a new issue for a new visit." };

const ENTITY_HINT_DEBOUNCE_MS = 300;

export function IssueModal({
  open,
  issue,
  onClose,
  onSave,
}: {
  open: boolean;
  issue: Issue | null;
  /** Resolves to null once saved, or to the reason when the save was refused. */
  onSave: (values: IssueCreateInput | IssueUpdateInput, editingId?: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const isEdit = !!issue;
  const [values, setValues] = useState<MaintenanceRecordFormValues>(emptyMaintenanceRecordForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [focusErrorKey, setFocusErrorKey] = useState<string | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [askDiscard, setAskDiscard] = useState(false);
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
    setSaveError(null);
    setAskDiscard(false);
    setFieldHints({});
    setConfirmRequests([]);
    setConfirmed({});
  }, [open, isEdit, issue]);

  const initial = useMemo(
    () => JSON.stringify(isEdit && issue ? issueToMaintenanceForm(issue) : emptyMaintenanceRecordForm()),
    [isEdit, issue],
  );
  const dirty = open && JSON.stringify(values) !== initial;
  const requestClose = useCallback(() => {
    if (submitting) return;
    if (dirty) setAskDiscard(true);
    else onClose();
  }, [dirty, onClose, submitting]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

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
  const heading = isEdit ? "Edit maintenance record" : "Add maintenance record";
  const contextLabel = isEdit
    ? [issue.issueType, issue.deviceImei, issue.vehicleNumber].filter(Boolean).join(" · ") ||
      "Changes apply to this visit only."
    : "Save when the device works again. Vehicle, IMEI and issue type are required. Leave any reading you did not take empty.";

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
    setSaveError(null);
    try {
      if (isEdit && issue) {
        try {
          const payload = issueToMaintenanceUpdate(issue, validated.data);
          const refused = await onSave({ ...payload, ...answers }, issue.id);
          if (refused) return setSaveError(refused);
        } catch (e) {
          if (e instanceof VehicleConfirmationError) throw e;
          const message =
            e instanceof Error ? e.message : "Invalid record identifiers — close and reopen this issue.";
          setErrors({ vehicleNumber: message });
          setFocusErrorKey("vehicleNumber");
          return;
        }
      } else {
        const refused = await onSave({ ...validated.data, ...answers });
        if (refused) return setSaveError(refused);
      }
      await refresh();
    } catch (e) {
      if (!(e instanceof VehicleConfirmationError)) throw e;
      const next = mergeConfirmationRequests(confirmRequests, confirmed, e.requests);
      setConfirmRequests(next.requests);
      setConfirmed(next.confirmed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Dialog
        open
        size="form"
        onClose={requestClose}
        title={heading}
        description={contextLabel}
        footer={
          <div className="space-y-3">
            {confirmRequests.length > 0 ? (
              <VehicleConfirmPanel
                requests={confirmRequests}
                confirmed={confirmed}
                onConfirm={(kind, value) => setConfirmed((prev) => ({ ...prev, [kind]: value }))}
              />
            ) : null}
            {saveError ? <Alert title="Not saved">{saveError}</Alert> : null}
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={requestClose} disabled={submitting}>
                Cancel
              </Button>
              <Button onClick={() => void submit()} disabled={submitting || needsAnswer}>
                {submitting ? "Saving…" : isEdit ? "Save changes" : "Create record"}
              </Button>
            </div>
          </div>
        }
      >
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
          lockedFields={issue?.visitStatus ? JORDAN_LOCK : undefined}
        />
      </Dialog>
      <DeleteConfirmModal
        open={askDiscard}
        title="Discard your changes?"
        description="What you entered has not been saved."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onClose={() => setAskDiscard(false)}
        onConfirm={onClose}
      />
    </>
  );
}

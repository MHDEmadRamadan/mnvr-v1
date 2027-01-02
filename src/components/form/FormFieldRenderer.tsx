"use client";

import type { MaintenanceRecordFormValues } from "@/types/maintenance-record";
import type { MaintenanceFormFieldConfig } from "@/config/maintenance-form-config";
import type { EntityExistenceHint } from "@/lib/form-entity-hints";
import { ComboboxField } from "@/components/form/ComboboxField";
import { TextField } from "@/components/form/TextField";
import { TextAreaField } from "@/components/form/TextAreaField";
import { IntField, FloatField } from "@/components/form/NumericFields";
import { BoolField, RecordedBoolField } from "@/components/form/BoolField";
import { EnumField } from "@/components/form/EnumField";
import { ReplacementChangeToggleField } from "@/components/form/ReplacementChangeToggleField";
import { SummarySsdField } from "@/components/form/SummarySsdField";

type FormFieldRendererProps = {
  field: MaintenanceFormFieldConfig;
  values: MaintenanceRecordFormValues;
  errors: Record<string, string>;
  onChange: (patch: Partial<MaintenanceRecordFormValues>) => void;
  getComboboxOptions: (field: MaintenanceFormFieldConfig, currentValue?: string | null) => string[];
  /** Optional non-blocking hints keyed by form field (e.g. vehicle / IMEI existence). */
  fieldHints?: Partial<Record<keyof MaintenanceRecordFormValues, EntityExistenceHint>>;
  /** Why this field can no longer change (yes / no fields only). */
  locked?: string;
};

export function FormFieldRenderer({
  field,
  values,
  errors,
  onChange,
  getComboboxOptions,
  fieldHints,
  locked,
}: FormFieldRendererProps) {
  const error = errors[field.key];
  const fieldKey = field.key;
  const hintInfo = fieldHints?.[field.key];
  const set =
    <K extends keyof MaintenanceRecordFormValues>(key: K) =>
    (value: MaintenanceRecordFormValues[K]) =>
      onChange({ [key]: value });

  switch (field.type) {
    case "text":
      return (
        <TextField
          label={field.label}
          value={values[field.key] as string}
          onChange={set(field.key) as (v: string) => void}
          error={error}
          hint={hintInfo?.message ?? field.helperText}
          hintTone={hintInfo?.tone}
          required={field.required}
          autoComplete={field.autoComplete}
          placeholder={field.placeholder}
          className={field.className}
          fieldKey={fieldKey}
        />
      );

    case "textarea":
      return (
        <TextAreaField
          label={field.label}
          value={values[field.key] as string}
          onChange={set(field.key) as (v: string) => void}
          error={error}
          required={field.required}
          className={field.className}
          hideLabel={field.hideLabel}
          fieldKey={fieldKey}
        />
      );

    case "summary-ssd":
      return (
        <SummarySsdField
          label={field.label}
          value={values.summarySsd}
          onChange={set("summarySsd")}
          error={error}
          required={field.required}
          className={field.className}
          fieldKey={fieldKey}
        />
      );

    case "combobox": {
      const strValue = values[field.key] as string;
      const options = getComboboxOptions(field, strValue);
      return (
        <ComboboxField
          label={field.label}
          value={strValue}
          options={options}
          onChange={set(field.key) as (v: string) => void}
          allowCustom={field.allowCustom ?? true}
          error={error}
          hint={hintInfo?.message ?? field.helperText}
          hintTone={hintInfo?.tone}
          required={field.required}
          placeholder={field.placeholder}
          autoComplete={field.autoComplete}
          minCharsForSuggestions={field.suggestionMinChars}
          maxSuggestions={field.maxSuggestions}
          className={field.className}
          fieldKey={fieldKey}
        />
      );
    }

    case "boolean":
      return (
        <BoolField
          label={field.label}
          disabled={Boolean(locked)}
          hint={locked ?? field.helperText}
          checked={values[field.key] as boolean}
          onChange={set(field.key) as (v: boolean) => void}
          error={error}
          className={field.className}
          fieldKey={fieldKey}
        />
      );

    case "recorded-boolean":
      return (
        <RecordedBoolField
          label={field.label}
          value={values[field.key] as boolean | null}
          onChange={set(field.key) as (v: boolean | null) => void}
          labels={field.booleanLabels}
          error={error}
          className={field.className}
          fieldKey={fieldKey}
        />
      );

    case "replacement-change":
      return (
        <ReplacementChangeToggleField
          label={field.label}
          value={values[field.key] as string | null}
          onChange={set(field.key) as (v: string | null) => void}
          placeholder={field.placeholder}
          error={error}
          className={field.className}
          fieldKey={fieldKey}
        />
      );

    case "enum":
      return (
        <EnumField
          label={field.label}
          value={values[field.key] as string}
          options={field.enumOptions ?? []}
          onChange={set(field.key) as (v: string) => void}
          error={error}
          required={field.required}
          className={field.className}
          fieldKey={fieldKey}
        />
      );

    case "int":
      return (
        <IntField
          label={field.label}
          value={values[field.key] as number | null}
          onChange={set(field.key) as (v: number | null) => void}
          error={error}
          required={field.required}
          className={field.className}
          fieldKey={fieldKey}
        />
      );

    case "float":
      return (
        <FloatField
          label={field.label}
          value={values[field.key] as number | null}
          onChange={set(field.key) as (v: number | null) => void}
          error={error}
          required={field.required}
          className={field.className}
          fieldKey={fieldKey}
        />
      );

    default:
      return null;
  }
}

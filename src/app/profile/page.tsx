"use client";

import { useState, type FormEvent } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { validatePasswordChangeFields } from "@/lib/auth-validation";
import { TextField } from "@/components/form/TextField";
import { useFormFieldErrors } from "@/hooks/useFormFieldErrors";
import { Button } from "@/components/ui/button";

const PASSWORD_FIELD_ORDER = ["currentPassword", "newPassword", "confirmPassword"] as const;

export default function ProfilePage() {
  const { profile, changePassword } = useAuth();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [apiError, setApiError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showFieldErrors, setShowFieldErrors] = useState(false);
  const { errors, applyErrors, clearErrors } = useFormFieldErrors(PASSWORD_FIELD_ORDER);

  function syncPasswordErrors(
    current = currentPassword,
    newPwd = newPassword,
    confirm = confirmPassword,
  ) {
    if (!showFieldErrors) return;
    const fieldErrors = validatePasswordChangeFields(current, newPwd, confirm);
    if (Object.keys(fieldErrors).length > 0) {
      applyErrors(fieldErrors);
    } else {
      clearErrors();
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setApiError(null);
    setSuccess(null);
    clearErrors();

    const fieldErrors = validatePasswordChangeFields(currentPassword, newPassword, confirmPassword);
    if (Object.keys(fieldErrors).length > 0) {
      setShowFieldErrors(true);
      applyErrors(fieldErrors);
      return;
    }

    setSubmitting(true);
    const result = await changePassword(currentPassword, newPassword);
    setSubmitting(false);

    if (result.error) {
      setApiError(result.error);
      return;
    }

    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setSuccess("Password updated successfully.");
  }

  function revalidate(changed: (typeof PASSWORD_FIELD_ORDER)[number], next: {
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  }) {
    syncPasswordErrors(
      next.currentPassword ?? currentPassword,
      next.newPassword ?? newPassword,
      next.confirmPassword ?? confirmPassword,
    );
    void changed;
  }

  if (!profile) {
    return (
      <div className="rounded-lg border border-line bg-surface p-6">
        <p className="text-sm text-ink-muted">Loading profile…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="rounded-lg border border-line bg-surface p-6">
        <h1 className="text-xl font-semibold text-ink">My profile</h1>
        <p className="mt-1 text-sm text-ink-muted">
          View your account details and update your password.
        </p>

        <dl className="mt-6 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-ink-muted">
              Full name
            </dt>
            <dd className="mt-1 text-sm text-ink">{profile.fullName || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-muted">
              Email
            </dt>
            <dd className="mt-1 text-sm text-ink">{profile.email ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-muted">
              Role
            </dt>
            <dd className="mt-1 text-sm capitalize text-ink">{profile.role}</dd>
          </div>
        </dl>
      </div>

      <div className="rounded-lg border border-line bg-surface p-6">
        <h2 className="text-sm font-semibold text-ink">Change password</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Enter your current password to set a new one.
        </p>

        <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
          <TextField
            label="Current password"
            type="password"
            fieldKey="currentPassword"
            variant="auth"
            required
            value={currentPassword}
            onChange={(value) => {
              setCurrentPassword(value);
              revalidate("currentPassword", { currentPassword: value });
            }}
            error={errors.currentPassword}
            autoComplete="current-password"
            disabled={submitting}
          />

          <TextField
            label="New password"
            type="password"
            fieldKey="newPassword"
            variant="auth"
            required
            value={newPassword}
            onChange={(value) => {
              setNewPassword(value);
              revalidate("newPassword", { newPassword: value });
            }}
            error={errors.newPassword}
            autoComplete="new-password"
            disabled={submitting}
          />

          <TextField
            label="Confirm new password"
            type="password"
            fieldKey="confirmPassword"
            variant="auth"
            required
            value={confirmPassword}
            onChange={(value) => {
              setConfirmPassword(value);
              revalidate("confirmPassword", { confirmPassword: value });
            }}
            error={errors.confirmPassword}
            autoComplete="new-password"
            disabled={submitting}
          />

          {apiError ? (
            <p
              className="rounded-md bg-bad-soft px-3 py-2 text-sm text-bad"
              role="alert"
            >
              {apiError}
            </p>
          ) : null}

          {success ? (
            <p
              className="rounded-md bg-ok-soft px-3 py-2 text-sm text-ok"
              role="status"
            >
              {success}
            </p>
          ) : null}

          <Button type="submit" disabled={submitting}>
            {submitting ? "Updating…" : "Update password"}
          </Button>
        </form>
      </div>
    </div>
  );
}

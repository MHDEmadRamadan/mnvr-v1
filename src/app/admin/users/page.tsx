"use client";

import { useCallback, useEffect, useState } from "react";
import type { CreateUserInput, Profile, UserRole } from "@/types/auth";
import { toUserMessage } from "@/lib/user-error";
import { useAuth } from "@/contexts/AuthContext";
import {
  validateCreateUserFields,
  validateResetPasswordFields,
} from "@/lib/auth-validation";
import { TextField } from "@/components/form/TextField";
import { EnumField } from "@/components/form/EnumField";
import { useFormFieldErrors } from "@/hooks/useFormFieldErrors";
import {
  createAdminUser,
  fetchAdminUsers,
  resetAdminUserPassword,
  updateAdminUser,
} from "@/lib/users-api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { formatDisplayDay } from "@/components/data-table/cells";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

function formatDate(value: string | null) {
  if (!value) return "—";
  return formatDisplayDay(value);
}

type ConfirmAction =
  | { type: "role"; user: Profile; nextRole: UserRole }
  | { type: "disable"; user: Profile }
  | { type: "enable"; user: Profile };

const CREATE_USER_FIELD_ORDER = ["email", "password"] as const;
const RESET_PASSWORD_FIELD_ORDER = ["password", "confirmPassword"] as const;
const USER_ROLES = ["user", "admin"] as const;

export default function AdminUsersPage() {
  const { getAccessToken, isAdmin, profile } = useAuth();
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Shown inside the open dialog, next to what caused it. */
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showCreateErrors, setShowCreateErrors] = useState(false);
  const [showResetErrors, setShowResetErrors] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  /** Pending role shown in the select while the confirm dialog is open. */
  const [pendingRoleByUserId, setPendingRoleByUserId] = useState<Record<string, UserRole>>({});

  const [resetTarget, setResetTarget] = useState<Profile | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetStep, setResetStep] = useState<"form" | "confirm">("form");

  const [form, setForm] = useState<CreateUserInput>({
    email: "",
    password: "",
    fullName: "",
    role: "user",
  });

  const {
    errors: createErrors,
    applyErrors: applyCreateErrors,
    reconcileField: reconcileCreateField,
    clearErrors: clearCreateErrors,
  } = useFormFieldErrors(CREATE_USER_FIELD_ORDER);

  const {
    errors: resetErrors,
    applyErrors: applyResetErrors,
    clearErrors: clearResetErrors,
  } = useFormFieldErrors(RESET_PASSWORD_FIELD_ORDER);

  function syncResetPasswordErrors(password = resetPassword, confirm = resetConfirm) {
    if (!showResetErrors) return;
    const fieldErrors = validateResetPasswordFields(password, confirm);
    if (Object.keys(fieldErrors).length > 0) {
      applyResetErrors(fieldErrors);
    } else {
      clearResetErrors();
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await fetchAdminUsers(getAccessToken);
      setUsers(rows);
    } catch (e) {
      setError(toUserMessage(e, "Try again in a moment."));
    } finally {
      setLoading(false);
    }
  }, [getAccessToken]);

  useEffect(() => {
    if (!isAdmin) return;

    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const rows = await fetchAdminUsers(getAccessToken);
        if (!cancelled) setUsers(rows);
      } catch (e) {
        if (!cancelled) setError(toUserMessage(e, "Try again in a moment."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAdmin, getAccessToken]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setDialogError(null);
    setSuccess(null);
    clearCreateErrors();

    const fieldErrors = validateCreateUserFields(form.email, form.password);
    if (Object.keys(fieldErrors).length > 0) {
      setShowCreateErrors(true);
      applyCreateErrors(fieldErrors);
      return;
    }

    setSaving(true);
    try {
      await createAdminUser(getAccessToken, form);
      setForm({ email: "", password: "", fullName: "", role: "user" });
      setShowAdd(false);
      setSuccess("User created.");
      await load();
    } catch (err) {
      setDialogError(toUserMessage(err, "Failed to create user"));
    } finally {
      setSaving(false);
    }
  }

  async function applyConfirmAction() {
    if (!confirmAction) return;
    setSaving(true);
    setDialogError(null);
    setSuccess(null);

    try {
      if (confirmAction.type === "role") {
        const result = await updateAdminUser(getAccessToken, confirmAction.user.id, {
          role: confirmAction.nextRole,
        });
        setUsers((prev) =>
          prev.map((u) =>
            u.id === confirmAction.user.id ? { ...u, role: confirmAction.nextRole } : u,
          ),
        );
        setPendingRoleByUserId((prev) => {
          const next = { ...prev };
          delete next[confirmAction.user.id];
          return next;
        });
        setSuccess(result.message ?? "Role updated. User signed out on all devices.");
      } else {
        const disabled = confirmAction.type === "disable";
        const result = await updateAdminUser(getAccessToken, confirmAction.user.id, { disabled });
        setSuccess(
          result.message ??
            (disabled
              ? "User disabled and signed out on all devices."
              : "User enabled."),
        );
      }
      setConfirmAction(null);
      await load();
    } catch (err) {
      setDialogError(toUserMessage(err, "Failed to update user"));
    } finally {
      setSaving(false);
    }
  }

  function cancelConfirmAction() {
    if (confirmAction?.type === "role") {
      setPendingRoleByUserId((prev) => {
        const next = { ...prev };
        delete next[confirmAction.user.id];
        return next;
      });
    }
    setConfirmAction(null);
  }

  function openResetPassword(user: Profile) {
    setResetTarget(user);
    setResetPassword("");
    setResetConfirm("");
    setResetStep("form");
    clearResetErrors();
    setShowResetErrors(false);
    setDialogError(null);
    setSuccess(null);
  }

  async function submitResetPassword() {
    if (!resetTarget) return;

    setDialogError(null);
    clearResetErrors();

    const fieldErrors = validateResetPasswordFields(resetPassword, resetConfirm);
    if (Object.keys(fieldErrors).length > 0) {
      setShowResetErrors(true);
      applyResetErrors(fieldErrors);
      return;
    }

    if (resetStep === "form") {
      setResetStep("confirm");
      return;
    }

    setSaving(true);
    setDialogError(null);
    setSuccess(null);

    try {
      const result = await resetAdminUserPassword(getAccessToken, resetTarget.id, {
        password: resetPassword,
      });
      setSuccess(result.message);
      setResetTarget(null);
      await load();
    } catch (err) {
      setDialogError(toUserMessage(err, "Failed to reset password"));
    } finally {
      setSaving(false);
    }
  }

  if (!isAdmin) {
    return (
      <div className={dashboardPanel}>
        <p className="text-sm text-ink-soft">Admin access required.</p>
      </div>
    );
  }

  const closeReset = () => {
    setResetTarget(null);
    setResetStep("form");
    setDialogError(null);
  };
  const closeAdd = () => {
    setShowAdd(false);
    setForm({ email: "", password: "", fullName: "", role: "user" });
    clearCreateErrors();
    setShowCreateErrors(false);
    setDialogError(null);
  };
  const dialogProblem = dialogError ? <Alert>{dialogError}</Alert> : null;
  const confirmText = !confirmAction
    ? null
    : confirmAction.type === "role"
      ? {
          title: `Make this person ${confirmAction.nextRole === "admin" ? "an Admin" : "a User"}?`,
          effect:
            confirmAction.nextRole === "admin"
              ? "Admins can see and change every record, delete records and manage accounts."
              : "Users can add records and edit their own. They lose access to Analytics, Users and the Recycle Bin.",
          button: "Change role",
        }
      : confirmAction.type === "disable"
        ? { title: "Disable this account?", effect: "The person can no longer sign in. Their records stay.", button: "Disable account" }
        : { title: "Enable this account?", effect: "The person can sign in again with their current password.", button: "Enable account" };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Users"
        description="Who can sign in, and what they can do."
        actions={
          <Button
            onClick={() => {
              setDialogError(null);
              setSuccess(null);
              setShowAdd(true);
            }}
          >
            <Icon name="plus" className="h-4 w-4" />
            Add user
          </Button>
        }
      />

      {error ? (
        <Alert
          title="Users could not be loaded"
          action={
            <Button variant="secondary" size="sm" disabled={loading || saving} onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}
      {success ? <Alert tone="ok">{success}</Alert> : null}

      <Dialog
        open={!!confirmAction}
        onClose={saving ? () => {} : cancelConfirmAction}
        title={confirmText?.title ?? ""}
        description={
          confirmAction ? (
            <>
              <strong className="block text-ink">{confirmAction.user.fullName || confirmAction.user.email}</strong>
              {confirmText?.effect}
              {confirmAction.type === "enable" ? null : " They are signed out on all devices right away."}
            </>
          ) : null
        }
        footer={
          <div className="space-y-3">
            {dialogProblem}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={cancelConfirmAction}>
                Cancel
              </Button>
              <Button
                variant={confirmAction?.type === "disable" ? "destructive" : "default"}
                disabled={saving}
                onClick={() => void applyConfirmAction()}
              >
                {saving ? "Saving…" : confirmText?.button}
              </Button>
            </div>
          </div>
        }
      />

      <Dialog
        open={!!resetTarget}
        onClose={saving ? () => {} : closeReset}
        title="Reset password"
        description={
          <>
            <strong className="block break-all text-ink">{resetTarget?.email}</strong>
            {resetStep === "form"
              ? "Choose a new password and give it to the person yourself."
              : "The new password works right away, and the person is signed out on all devices."}
          </>
        }
        footer={
          <div className="space-y-3">
            {dialogProblem}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={closeReset}>
                Cancel
              </Button>
              <Button disabled={saving} onClick={() => void submitResetPassword()}>
                {saving ? "Resetting…" : resetStep === "form" ? "Continue" : "Reset password"}
              </Button>
            </div>
          </div>
        }
      >
        {resetStep === "form" ? (
          <div className="space-y-4">
            <TextField
              label="New password"
              type="password"
              fieldKey="password"
              variant="auth"
              required
              autoComplete="new-password"
              value={resetPassword}
              onChange={(value) => {
                setResetPassword(value);
                syncResetPasswordErrors(value, resetConfirm);
              }}
              error={resetErrors.password}
              disabled={saving}
            />
            <TextField
              label="Confirm new password"
              type="password"
              fieldKey="confirmPassword"
              variant="auth"
              required
              autoComplete="new-password"
              value={resetConfirm}
              onChange={(value) => {
                setResetConfirm(value);
                syncResetPasswordErrors(resetPassword, value);
              }}
              error={resetErrors.confirmPassword}
              disabled={saving}
            />
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={showAdd}
        onClose={saving ? () => {} : closeAdd}
        title="Add user"
        description="The person signs in with this email and password. They can change the password in their profile."
        footer={
          <div className="space-y-3">
            {dialogProblem}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={closeAdd}>
                Cancel
              </Button>
              <Button type="submit" form="add-user" disabled={saving}>
                {saving ? "Creating…" : "Create user"}
              </Button>
            </div>
          </div>
        }
      >
        <form id="add-user" onSubmit={handleCreate} className="space-y-4" noValidate>
          <TextField
            label="Full name"
            fieldKey="fullName"
            variant="auth"
            value={form.fullName}
            onChange={(value) => setForm((f) => ({ ...f, fullName: value }))}
          />
          <TextField
            label="Email"
            type="email"
            fieldKey="email"
            variant="auth"
            required
            autoComplete="off"
            value={form.email}
            onChange={(value) => {
              setForm((f) => ({ ...f, email: value }));
              if (showCreateErrors) reconcileCreateField("email", validateCreateUserFields(value, form.password));
            }}
            error={createErrors.email}
          />
          <TextField
            label="Password"
            type="password"
            fieldKey="password"
            variant="auth"
            required
            autoComplete="new-password"
            value={form.password}
            onChange={(value) => {
              setForm((f) => ({ ...f, password: value }));
              if (showCreateErrors) reconcileCreateField("password", validateCreateUserFields(form.email, value));
            }}
            error={createErrors.password}
          />
          <EnumField
            label="Role"
            fieldKey="role"
            variant="auth"
            value={form.role}
            options={USER_ROLES}
            optionLabel={(role) => (role === "admin" ? "Admin" : "User")}
            onChange={(value) => setForm((f) => ({ ...f, role: value }))}
          />
        </form>
      </Dialog>

      {error && users.length === 0 ? null : (
      <div className={`${dashboardPanel} overflow-hidden`}>
        {loading && users.length === 0 ? (
          <div className="space-y-3 p-4" role="status" aria-label="Loading users">
            {[0, 1, 2].map((n) => (
              <div key={n} className="h-10 animate-pulse rounded bg-hover" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-muted">No users yet.</p>
        ) : (
          <table className="block w-full text-left text-sm lg:table" aria-busy={loading}>
            <thead className="hidden bg-subtle text-xs text-ink-soft lg:table-header-group">
              <tr>
                {["Person", "Role", "Status", "Created", ""].map((h) => (
                  <th key={h} scope="col" className="border-b border-line px-4 py-2.5 font-semibold">
                    {h || <span className="sr-only">Actions</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="block divide-y divide-line lg:table-row-group">
              {users.map((user) => (
                <tr key={user.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 lg:table-row lg:p-0">
                  <td className="w-full min-w-0 lg:w-auto lg:px-4 lg:py-3">
                    <span className="flex items-center gap-2 font-medium text-ink">
                      {user.fullName || "No name"}
                      {user.id === profile?.id ? <Badge>You</Badge> : null}
                    </span>
                    <span className="block break-all text-ink-muted">{user.email ?? "No email"}</span>
                  </td>
                  <td className="lg:px-4 lg:py-3">
                    <select
                      aria-label={`Role of ${user.fullName || user.email}`}
                      value={pendingRoleByUserId[user.id] ?? user.role}
                      disabled={saving && confirmAction?.type === "role" && confirmAction.user.id === user.id}
                      onChange={(e) => {
                        const nextRole = e.target.value as UserRole;
                        if (nextRole === user.role) {
                          setPendingRoleByUserId((prev) => {
                            const next = { ...prev };
                            delete next[user.id];
                            return next;
                          });
                          return;
                        }
                        setPendingRoleByUserId((prev) => ({ ...prev, [user.id]: nextRole }));
                        setDialogError(null);
                        setConfirmAction({ type: "role", user, nextRole });
                      }}
                      className="h-9 rounded-md border border-line-strong bg-surface px-2 text-sm lg:h-8"
                    >
                      <option value="user">User</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                  <td className="lg:px-4 lg:py-3">
                    <Badge variant={user.disabledAt ? "danger" : "success"}>{user.disabledAt ? "Disabled" : "Active"}</Badge>
                  </td>
                  <td className="text-ink-muted lg:px-4 lg:py-3">
                    <span className="lg:hidden">Created </span>
                    {formatDate(user.createdAt)}
                  </td>
                  <td className="w-full lg:w-px lg:px-4 lg:py-3">
                    <div className="flex gap-2 lg:justify-end">
                      <Button variant="secondary" size="sm" onClick={() => openResetPassword(user)}>
                        Reset password
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setDialogError(null);
                          setConfirmAction({ type: user.disabledAt ? "enable" : "disable", user });
                        }}
                      >
                        {user.disabledAt ? "Enable" : "Disable"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      )}
    </div>
  );
}

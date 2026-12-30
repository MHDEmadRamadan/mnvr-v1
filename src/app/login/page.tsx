"use client";

import { Suspense, useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { AUTH_LOGOUT_MESSAGE_KEY } from "@/lib/auth-permissions";
import { safeNextPath } from "@/lib/safe-next";
import { BrandMark } from "@/components/layout/Brand";
import { validateLoginFields } from "@/lib/auth-validation";
import { TextField } from "@/components/form/TextField";
import { useFormFieldErrors } from "@/hooks/useFormFieldErrors";
import { Button } from "@/components/ui/button";

const LOGIN_FIELD_ORDER = ["email", "password"] as const;

let logoutNoticeCache: string | null | undefined;

function readLogoutNoticeClient(): string | null {
  if (logoutNoticeCache !== undefined) return logoutNoticeCache;
  try {
    const message = sessionStorage.getItem(AUTH_LOGOUT_MESSAGE_KEY);
    if (message) sessionStorage.removeItem(AUTH_LOGOUT_MESSAGE_KEY);
    logoutNoticeCache = message;
    return message;
  } catch {
    logoutNoticeCache = null;
    return null;
  }
}

function LoginForm() {
  const { signIn, loading: authLoading, isAuthenticated } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [apiError, setApiError] = useState<string | null>(null);
  const notice = useSyncExternalStore(
    () => () => {},
    readLogoutNoticeClient,
    () => null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [showFieldErrors, setShowFieldErrors] = useState(false);
  const { errors, applyErrors, reconcileField, clearErrors } = useFormFieldErrors(LOGIN_FIELD_ORDER);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      router.replace(next);
    }
  }, [authLoading, isAuthenticated, next, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setApiError(null);
    clearErrors();

    const fieldErrors = validateLoginFields(email, password);
    if (Object.keys(fieldErrors).length > 0) {
      setShowFieldErrors(true);
      applyErrors(fieldErrors);
      setSubmitting(false);
      return;
    }

    setSubmitting(true);
    const result = await signIn(email.trim(), password);
    if (result.error) {
      setApiError(result.error);
      setSubmitting(false);
      return;
    }

    setSubmitting(false);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="w-full max-w-md rounded-lg border border-line bg-surface p-6 sm:p-8">
        <div className="mb-8 text-center">
          <div className="mb-4 flex justify-center">
            <BrandMark className="h-12 w-12" />
          </div>
          <h1 className="text-xl font-semibold text-ink">Sign in</h1>
          <p className="mt-1 text-sm text-ink-muted">
            MNVR DevicePulse, device maintenance records
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <TextField
            label="Email"
            type="email"
            fieldKey="email"
            variant="auth"
            required
            value={email}
            onChange={(value) => {
              setEmail(value);
              if (showFieldErrors) reconcileField("email", validateLoginFields(value, password));
            }}
            error={errors.email}
            autoComplete="email"
            disabled={submitting || authLoading}
          />

          <TextField
            label="Password"
            type="password"
            fieldKey="password"
            variant="auth"
            required
            value={password}
            onChange={(value) => {
              setPassword(value);
              if (showFieldErrors) reconcileField("password", validateLoginFields(email, value));
            }}
            error={errors.password}
            autoComplete="current-password"
            disabled={submitting || authLoading}
          />

          {notice ? (
            <p
              className="rounded-md bg-warn-soft px-3 py-2 text-sm text-warn"
              role="status"
            >
              {notice}
            </p>
          ) : null}

          {apiError ? (
            <p
              className="rounded-md bg-bad-soft px-3 py-2 text-sm text-bad"
              role="alert"
            >
              {apiError}
            </p>
          ) : null}

          <Button type="submit" className="w-full" disabled={submitting || authLoading}>
            {submitting ? "Signing in…" : "Sign in"}
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-ink-muted">
          No account yet, or forgot your password? Ask an Admin.
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-ink-muted">Loading…</div>}>
      <LoginForm />
    </Suspense>
  );
}

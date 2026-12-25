"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { VisitForm } from "@/components/visits/VisitForm";
import { ErrorNote, VisitsSwitchedOff } from "@/components/visits/VisitsCommon";
import { VisitFormError, buildVisitPayload, emptyVisitForm, isVisitsV2Enabled, type VisitFormState } from "@/lib/visits/visit-model";
import { VisitApiError, createVisit, loadLookups, type VisitLookups } from "@/lib/visits/visits-api";

export default function NewVisitPage() {
  const enabled = isVisitsV2Enabled();
  const router = useRouter();
  const [lookups, setLookups] = useState<VisitLookups | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ payload: Record<string, unknown>; imei: string } | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  // Save sits at the bottom of a long form: bring the confirmation or error into view.
  useEffect(() => {
    if (pending || error) topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [pending, error]);

  useEffect(() => {
    if (enabled) loadLookups().then(setLookups).catch((e: Error) => setError(e.message));
  }, [enabled]);

  if (!enabled) return <VisitsSwitchedOff />;

  async function save(payload: Record<string, unknown>, confirmNewDevice: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await createVisit(payload, confirmNewDevice);
      router.push(`/visits/${res.visit_id}`);
    } catch (e) {
      if (e instanceof VisitApiError && e.kind === "unknown_imei") {
        setPending({ payload, imei: String(payload.imei) });
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setBusy(false);
    }
  }

  function submit(form: VisitFormState) {
    try {
      void save(buildVisitPayload(form, "create"), false);
    } catch (e) {
      setError(e instanceof VisitFormError ? e.message : String(e));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <h1 className="text-lg font-semibold">New maintenance visit</h1>
      <div ref={topRef} />
      <ErrorNote text={error} />
      {pending && (
        <div role="dialog" aria-label="Create new device" className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950/40">
          <p>
            No device with IMEI <span className="font-mono font-semibold">{pending.imei}</span> exists. Check the IMEI. If it
            is correct, create the new device.
          </p>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={() => void save(pending.payload, true).then(() => setPending(null))}>
              Create New Device
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setPending(null)}>
              Go back and check the IMEI
            </Button>
          </div>
        </div>
      )}
      {lookups ? (
        <VisitForm mode="create" initial={emptyVisitForm()} lookups={lookups} busy={busy} onSubmit={submit} onCancel={() => router.push("/visits")} />
      ) : (
        !error && <p className="text-sm text-zinc-500">Loading…</p>
      )}
    </div>
  );
}

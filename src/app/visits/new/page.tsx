"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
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
  // One id for all attempts: if an answer gets lost, the next Save finds the visit instead of recording it twice.
  const [visitId] = useState(() => crypto.randomUUID());
  const sent = useRef<string | null>(null);
  const [savedEarlier, setSavedEarlier] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  // Save sits at the bottom of a long form: bring the confirmation or error into view.
  useEffect(() => {
    if (pending || error || savedEarlier) topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [pending, error, savedEarlier]);

  useEffect(() => {
    if (enabled) loadLookups().then(setLookups).catch((e: Error) => setError(e.message));
  }, [enabled]);

  if (!enabled) return <VisitsSwitchedOff />;

  async function save(payload: Record<string, unknown>, confirmNewDevice: boolean) {
    setBusy(true);
    setError(null);
    try {
      const before = sent.current;
      sent.current = JSON.stringify(payload);
      const res = await createVisit({ ...payload, visit_id: visitId }, confirmNewDevice);
      if (res.already_saved && before !== null && before !== sent.current) {
        setSavedEarlier(res.visit_id);
        setBusy(false);
        return;
      }
      router.push(`/visits/${res.visit_id}`);
    } catch (e) {
      if (e instanceof VisitApiError && e.kind === "unknown_imei") {
        setPending({ payload, imei: String(payload.imei) });
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
      // Only after a refusal: once saved, the button stays off until the visit opens, so a second press can't record it twice.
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
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="New maintenance visit" description="Only the IMEI and “Jordan Team informed” are required. Anything left empty is shown as “Not Recorded”. Save completes the visit, so save when the device is working." />
      <div ref={topRef} className="scroll-mt-20" />
      <ErrorNote text={error} />
      {savedEarlier && (
        <Alert tone="warn" title="Your first attempt was saved after all">
          What you changed after it is not saved. <Link className="font-medium underline" href={`/visits/${savedEarlier}`}>Open the saved visit</Link> and make those changes with Edit.
        </Alert>
      )}
      {pending && (
        <div role="dialog" aria-label="Create new device" className="space-y-3 rounded-lg border border-warn-line bg-warn-soft p-4 text-sm text-ink">
          <p>
            No device with IMEI <span className="font-mono font-semibold">{pending.imei}</span> exists. Check the IMEI. If it
            is correct, create the new device.
          </p>
          <div className="flex flex-wrap gap-2">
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
        // Locked while the new-device question is open, so what is saved is what is on the screen.
        <fieldset disabled={!!pending || !!savedEarlier} className="contents">
          <VisitForm mode="create" initial={emptyVisitForm()} lookups={lookups} busy={busy} onSubmit={submit} onCancel={() => router.push("/visits")} />
        </fieldset>
      ) : (
        !error && <p className="text-sm text-ink-muted">Loading…</p>
      )}
    </div>
  );
}

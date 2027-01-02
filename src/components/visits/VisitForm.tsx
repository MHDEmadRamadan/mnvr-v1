"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { dashboardInput } from "@/components/issues/dashboard-ui";
import type { VisitLookups } from "@/lib/visits/visits-api";
import {
  SNAPSHOT_FIELDS,
  STORAGE_FIELDS,
  emptyAction,
  emptyIssue,
  type DriveRole,
  type ReplacementEntry,
  type VisitFormState,
} from "@/lib/visits/visit-model";

const PLATFORMS = ["V1", "V2", "V3"];
const input = dashboardInput;
const area = `${dashboardInput} min-h-20`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 rounded-lg border border-line bg-surface p-4 sm:p-5">
      <legend className="float-left mb-3 w-full text-base font-semibold text-ink">{title}</legend>
      <div className="clear-both grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

const fieldText = "flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-soft";

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`${fieldText} ${wide ? "sm:col-span-2" : ""}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/** Several controls under one heading. A label may only name one control. */
function Group({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`${fieldText} ${wide ? "sm:col-span-2" : ""}`}>
      <span aria-hidden="true">{label}</span>
      {children}
    </div>
  );
}

const ISSUE_SLOTS: Record<string, { slot: string; label: string }[]> = {
  ssd_storage: [
    { slot: "ssd", label: "SSD issue" },
    { slot: "partition", label: "Partition issue" },
  ],
};

type Props = {
  mode: "create" | "update";
  initial: VisitFormState;
  lookups: VisitLookups;
  busy: boolean;
  onSubmit: (form: VisitFormState) => void;
  onCancel?: () => void;
};

export function VisitForm({ mode, initial, lookups, busy, onSubmit, onCancel }: Props) {
  const [f, setF] = useState<VisitFormState>(initial);
  const set = <K extends keyof VisitFormState>(k: K, v: VisitFormState[K]) => setF((p) => ({ ...p, [k]: v }));

  const issue = (key: string) => f.issues[key] ?? emptyIssue();
  const setIssue = (key: string, patch: Partial<ReturnType<typeof emptyIssue>>) =>
    setF((p) => ({ ...p, issues: { ...p.issues, [key]: { ...(p.issues[key] ?? emptyIssue()), ...patch } } }));
  const action = (code: string) => f.actions[code] ?? emptyAction();
  const setAction = (code: string, patch: Partial<ReturnType<typeof emptyAction>>) =>
    setF((p) => ({ ...p, actions: { ...p.actions, [code]: { ...(p.actions[code] ?? emptyAction()), ...patch } } }));
  const setStorage = (role: DriveRole, k: string, v: string) =>
    setF((p) => ({ ...p, storage: { ...p.storage, [role]: { ...p.storage[role], [k]: v } } }));
  const setRepl = (i: number, patch: Partial<ReplacementEntry>) =>
    setF((p) => ({ ...p, replacements: p.replacements.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));

  const replacementOptions = [...lookups.components.map((c) => ({ key: c.code ?? "", name: c.name })), { key: "entire_mnvr", name: "Entire MNVR" }];

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(f);
      }}
    >
      <Section title="Visit">
        <Field label="Device IMEI *">
          <input
            className={input}
            name="imei"
            value={f.imei}
            disabled={mode === "update"}
            onChange={(e) => set("imei", e.target.value)}
            autoComplete="off"
          />
        </Field>
        <Group label="Jordan Team informed *">
          <div className="flex h-9 items-center gap-4 text-sm" role="radiogroup" aria-label="Jordan Team informed">
            {(["yes", "no"] as const).map((v) => (
              <label key={v} className="flex min-h-9 items-center gap-2 text-ink">
                <input
                  type="radio"
                  name="is_jordan"
                  value={v}
                  checked={f.isJordan === v}
                  disabled={mode === "update"}
                  onChange={() => set("isJordan", v)}
                />
                {v === "yes" ? "Yes" : "No"}
              </label>
            ))}
            {mode === "update" && <span className="text-xs text-ink-muted">Fixed after the first Save</span>}
          </div>
        </Group>
        <Field label="Vehicle number">
          <input className={input} name="vehicle_number" value={f.vehicle_number} onChange={(e) => set("vehicle_number", e.target.value)} />
        </Field>
        <Field label="Visit kind">
          <select className={input} name="visit_kind" value={f.visit_kind} onChange={(e) => set("visit_kind", e.target.value as VisitFormState["visit_kind"])}>
            <option value="">—</option>
            <option value="on_site">On site</option>
            <option value="rma">RMA</option>
          </select>
        </Field>
        {f.visit_kind === "rma" && (
          <Field label="Removed from vehicle (RMA)">
            <input className={input} value={f.rma_removed_from_vehicle} onChange={(e) => set("rma_removed_from_vehicle", e.target.value)} />
          </Field>
        )}
        <Field label="Customer">
          <select className={input} value={f.customer_id} onChange={(e) => set("customer_id", e.target.value)}>
            <option value="">—</option>
            {lookups.customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Location">
          <select className={input} value={f.location_id} onChange={(e) => set("location_id", e.target.value)}>
            <option value="">—</option>
            {lookups.locations.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Other location">
          <input className={input} value={f.location_other} onChange={(e) => set("location_other", e.target.value)} />
        </Field>
        <Field label="IMR number">
          <input className={input} value={f.imr_number} onChange={(e) => set("imr_number", e.target.value)} />
        </Field>
        <Field label="Device condition">
          <select className={input} value={f.device_condition_id} onChange={(e) => set("device_condition_id", e.target.value)}>
            <option value="">—</option>
            {lookups.conditions.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </Field>
        <Field label="General note" wide>
          <textarea className={area} name="general_note" value={f.general_note} onChange={(e) => set("general_note", e.target.value)} />
        </Field>
        <Field label="Pending actions (notes, not a status)" wide>
          <textarea className={area} value={f.pending_actions} onChange={(e) => set("pending_actions", e.target.value)} />
        </Field>
      </Section>

      <Section title="Device readings at this visit">
        {SNAPSHOT_FIELDS.map(([k, label]) => (
          <Field key={k} label={label}>
            {k === "platform" ? (
              <select className={input} value={f.snapshot.platform} onChange={(e) => set("snapshot", { ...f.snapshot, platform: e.target.value })}>
                <option value="">—</option>
                {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
              </select>
            ) : k === "v3_storage_config" ? (
              <select
                className={input}
                value={f.snapshot.v3_storage_config}
                disabled={f.snapshot.platform !== "V3"}
                onChange={(e) => set("snapshot", { ...f.snapshot, v3_storage_config: e.target.value })}
              >
                <option value="">—</option>
                <option value="emmc_ssd">eMMC + SSD</option>
                <option value="ssd128_msata">SSD 128 + mSATA</option>
                <option value="emmc_msata">eMMC + mSATA</option>
              </select>
            ) : (
              <input className={input} name={`snapshot.${k}`} value={f.snapshot[k]} onChange={(e) => set("snapshot", { ...f.snapshot, [k]: e.target.value })} />
            )}
          </Field>
        ))}
      </Section>

      {(["os", "recording"] as DriveRole[]).map((role) => (
        <Section key={role} title={role === "os" ? "OS drive" : "Recording drive"}>
          {STORAGE_FIELDS.map(([k, label]) => (
            <Field key={k} label={label}>
              {k === "drive_type" ? (
                <select className={input} value={f.storage[role].drive_type} onChange={(e) => setStorage(role, k, e.target.value)}>
                  <option value="">—</option>
                  <option value="ssd">SSD</option>
                  <option value="emmc">eMMC</option>
                  <option value="msata">mSATA</option>
                </select>
              ) : (
                <input
                  className={input}
                  inputMode={["power_on_hours", "power_cycles", "power_loss"].includes(k) ? "numeric" : undefined}
                  value={f.storage[role][k]}
                  onChange={(e) => setStorage(role, k, e.target.value)}
                />
              )}
            </Field>
          ))}
        </Section>
      ))}

      <Section title="Component issues">
        {lookups.components.flatMap((c) =>
          (ISSUE_SLOTS[c.code ?? ""] ?? [{ slot: "general", label: c.name }]).map(({ slot, label }) => {
            const key = `${c.code}/${slot}`;
            const e = issue(key);
            return (
              <div key={key} className="rounded-md border border-line px-3 py-1.5 sm:col-span-2">
                <label className="flex min-h-9 items-center gap-2 text-sm font-medium text-ink">
                  <Checkbox checked={e.enabled} onChange={(ev) => setIssue(key, { enabled: ev.target.checked })} />
                  {slot === "general" ? c.name : `${c.name}: ${label}`}
                </label>
                {e.enabled && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {c.code === "other" && (
                      <Field label="Component name">
                        <input className={input} value={e.other_component_text} onChange={(ev) => setIssue(key, { other_component_text: ev.target.value })} />
                      </Field>
                    )}
                    <Field label="Issue">
                      <input className={input} value={e.issue} onChange={(ev) => setIssue(key, { issue: ev.target.value })} />
                    </Field>
                    {slot === "ssd" && (
                      <Field label="SSD error detail">
                        <input className={input} value={e.ssd_error_detail} onChange={(ev) => setIssue(key, { ssd_error_detail: ev.target.value })} />
                      </Field>
                    )}
                    {slot === "partition" && (
                      <>
                        <Field label="Affected partition">
                          <input className={input} value={e.affected_partition} onChange={(ev) => setIssue(key, { affected_partition: ev.target.value })} />
                        </Field>
                        <Field label="Partition condition">
                          <input className={input} value={e.partition_condition} onChange={(ev) => setIssue(key, { partition_condition: ev.target.value })} />
                        </Field>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          }),
        )}
      </Section>

      <Section title="Actions taken">
        {lookups.actionTypes.map((t) => {
          const code = t.code ?? "";
          const a = action(code);
          return (
            <div key={code} className="text-sm">
              <label className="flex min-h-9 items-center gap-2 text-ink">
                <Checkbox checked={a.enabled} onChange={(ev) => setAction(code, { enabled: ev.target.checked })} />
                {t.name}
              </label>
              {a.enabled && code === "pmm_firmware_updated" && (
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <input className={input} aria-label="Firmware before" placeholder="Firmware before" value={a.firmware_before} onChange={(ev) => setAction(code, { firmware_before: ev.target.value })} />
                  <input className={input} aria-label="Firmware after" placeholder="Firmware after" value={a.firmware_after} onChange={(ev) => setAction(code, { firmware_after: ev.target.value })} />
                </div>
              )}
              {a.enabled && code === "platform_conversion" && (
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <select className={input} aria-label="From platform" value={a.conversion_from} onChange={(ev) => setAction(code, { conversion_from: ev.target.value })}>
                    <option value="">From…</option>
                    {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
                  </select>
                  <select className={input} aria-label="To platform" value={a.conversion_to} onChange={(ev) => setAction(code, { conversion_to: ev.target.value })}>
                    <option value="">To…</option>
                    {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
                  </select>
                  <input className={`${input} col-span-2`} aria-label="Details" placeholder="Details" value={a.conversion_details} onChange={(ev) => setAction(code, { conversion_details: ev.target.value })} />
                </div>
              )}
              {a.enabled && code === "other" && (
                <input className={`${input} mt-1`} aria-label="Describe the action" placeholder="Describe the action" value={a.other_text} onChange={(ev) => setAction(code, { other_text: ev.target.value })} />
              )}
            </div>
          );
        })}
        <Group label="Repaired components" wide>
          <div role="group" aria-label="Repaired components" className="flex flex-wrap gap-x-5 gap-y-1 text-sm font-normal text-ink">
            {lookups.components.map((c) => (
              <label key={c.code} className="flex min-h-9 items-center gap-2">
                <Checkbox
                  checked={f.repaired_components.includes(c.code ?? "")}
                  onChange={(ev) =>
                    set(
                      "repaired_components",
                      ev.target.checked ? [...f.repaired_components, c.code ?? ""] : f.repaired_components.filter((x) => x !== c.code),
                    )
                  }
                />
                {c.name}
              </label>
            ))}
          </div>
        </Group>
      </Section>

      <Section title="Replacements">
        {f.replacements.map((r, i) => {
          const noCondition = r.key === "entire_mnvr" || r.key === "sim_modem" || r.key === "antenna";
          return (
            <div key={i} className="grid gap-2 rounded-md border border-line px-3 py-1.5 sm:col-span-2 sm:grid-cols-3">
              <select className={input} aria-label="Replaced part" value={r.key} onChange={(e) => setRepl(i, { key: e.target.value })}>
                {replacementOptions.map((o) => (
                  <option key={o.key} value={o.key}>{o.name}</option>
                ))}
              </select>
              <select
                className={input}
                aria-label="New or used"
                value={noCondition ? "" : r.part_condition}
                disabled={noCondition}
                onChange={(e) => setRepl(i, { part_condition: e.target.value as ReplacementEntry["part_condition"] })}
              >
                <option value="">{noCondition ? "New/Used does not apply" : "New or used?"}</option>
                <option value="new">New</option>
                <option value="used">Used</option>
              </select>
              <input className={input} aria-label="New part model" placeholder="New part model" value={r.new_part_model} onChange={(e) => setRepl(i, { new_part_model: e.target.value })} />
              <input className={input} aria-label="New serial" placeholder="New serial" value={r.new_serial} onChange={(e) => setRepl(i, { new_serial: e.target.value })} />
              {r.key === "entire_mnvr" && (
                <input className={input} aria-label="New IMEI" placeholder="New IMEI" value={r.new_imei} onChange={(e) => setRepl(i, { new_imei: e.target.value })} />
              )}
              {r.key === "sim_modem" && (
                <input className={input} aria-label="New SIM number" placeholder="New SIM number" value={r.new_sim_number} onChange={(e) => setRepl(i, { new_sim_number: e.target.value })} />
              )}
              <Button variant="ghost" size="sm" onClick={() => set("replacements", f.replacements.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </div>
          );
        })}
        <div className="sm:col-span-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              set("replacements", [
                ...f.replacements,
                { key: lookups.components[0]?.code ?? "motherboard", part_condition: "", new_part_model: "", new_serial: "", new_imei: "", new_sim_number: "" },
              ])
            }
          >
            Add replacement
          </Button>
        </div>
      </Section>

      {f.isJordan === "yes" && (
        <Section title="Jordan Report">
          <Field label="Report link">
            <input className={input} value={f.jordan.report_url} onChange={(e) => set("jordan", { ...f.jordan, report_url: e.target.value })} />
          </Field>
          <Field label="Reviewed by">
            <input className={input} value={f.jordan.reviewed_by} onChange={(e) => set("jordan", { ...f.jordan, reviewed_by: e.target.value })} />
          </Field>
          <Field label="Escalation outcome">
            <select className={input} value={f.jordan.escalation_outcome} onChange={(e) => set("jordan", { ...f.jordan, escalation_outcome: e.target.value })}>
              <option value="">—</option>
              <option value="resolved_via_ota">Resolved via OTA</option>
              <option value="instructions_provided">Instructions provided</option>
              <option value="part_replaced_for_inspection">Part replaced for inspection</option>
            </select>
          </Field>
          <Field label="Report note" wide>
            <textarea className={area} value={f.jordan.report_note} onChange={(e) => set("jordan", { ...f.jordan, report_note: e.target.value })} />
          </Field>
        </Section>
      )}

      <div className="sticky bottom-0 z-10 flex gap-2 border-t border-line bg-surface px-4 py-3 sm:rounded-lg sm:border">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

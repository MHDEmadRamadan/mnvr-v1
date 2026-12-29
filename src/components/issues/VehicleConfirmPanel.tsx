"use client";

import { Checkbox } from "@/components/ui/checkbox";
import type { VehicleConfirmationRequest } from "@/lib/maintenance-record-rpc";

function describe(request: VehicleConfirmationRequest): { label: string; effect: string } {
  switch (request.kind) {
    case "new_vehicle":
      return {
        label: `Create ${request.vehicle} as a new vehicle`,
        effect: "This number is not in the system yet. No existing vehicle is renamed.",
      };
    case "move_device":
      return {
        label: `Move this device from ${request.from_vehicle ?? "its vehicle"} to ${request.vehicle}`,
        effect: "The device changes vehicle from now on. Its other records keep the vehicle they were saved with.",
      };
    case "record_only":
      return {
        label: `Save ${request.vehicle} on this record only`,
        effect: "No device moves to another vehicle, and other records do not change.",
      };
  }
}

/** Questions the database asked before changing a vehicle. Saving stays off until each one is ticked. */
export function VehicleConfirmPanel({
  requests,
  confirmed,
  onConfirm,
}: {
  requests: VehicleConfirmationRequest[];
  confirmed: Record<string, boolean>;
  onConfirm: (kind: VehicleConfirmationRequest["kind"], value: boolean) => void;
}) {
  return (
    <div
      role="alert"
      className="space-y-3 border-t border-amber-500/30 bg-amber-500/[0.06] px-5 py-4 dark:bg-amber-400/10"
    >
      <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
        Nothing is saved yet. Please confirm the vehicle change, then save again.
      </p>
      {requests.map((request) => {
        const { label, effect } = describe(request);
        const id = `confirm-${request.kind}`;
        return (
          <label key={request.kind} htmlFor={id} className="flex cursor-pointer items-start gap-2.5">
            <Checkbox
              id={id}
              className="mt-0.5"
              checked={Boolean(confirmed[request.kind])}
              onChange={(e) => onConfirm(request.kind, e.target.checked)}
            />
            <span className="text-sm text-zinc-800 dark:text-zinc-200">
              <span className="font-medium">{label}</span>
              <span className="block text-xs text-zinc-600 dark:text-zinc-400">{effect}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

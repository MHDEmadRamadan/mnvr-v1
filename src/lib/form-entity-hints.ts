/** Informational hints for create-form vehicle / IMEI fields (non-blocking). */

export type EntityExistenceTone = "existing" | "new";

export type EntityExistenceHint = {
  message: string;
  tone: EntityExistenceTone;
};

export function suggestionListHasExact(known: string[] | undefined, value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const needle = trimmed.toLowerCase();
  return (known ?? []).some((item) => item.trim().toLowerCase() === needle);
}

export function vehicleExistenceHint(
  value: string,
  knownVehicleNumbers: string[] | undefined,
  suggestionsReady: boolean,
): EntityExistenceHint | undefined {
  const trimmed = value.trim();
  if (!trimmed || !suggestionsReady) return undefined;
  return suggestionListHasExact(knownVehicleNumbers, trimmed)
    ? { message: "Existing vehicle found.", tone: "existing" }
    : { message: "New vehicle. A new vehicle record will be created.", tone: "new" };
}

export function deviceExistenceHint(
  value: string,
  knownImeis: string[] | undefined,
  suggestionsReady: boolean,
): EntityExistenceHint | undefined {
  const trimmed = value.trim();
  if (!trimmed || !suggestionsReady) return undefined;
  return suggestionListHasExact(knownImeis, trimmed)
    ? { message: "Existing device found.", tone: "existing" }
    : { message: "New device. A new device record will be created.", tone: "new" };
}

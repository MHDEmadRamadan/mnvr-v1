/**
 * Visit-centric maintenance (VC-5): data access for the new Visits screens.
 * Reads go through RLS (active users); writes go only through the database
 * functions, which check the caller, the visit's state and its timers.
 */
import { getSupabaseClient } from "@/lib/supabase";
import { parseVisitRpcError, type VisitRpcErrorKind, type VisitStatus } from "@/lib/visits/visit-model";

export class VisitApiError extends Error {
  constructor(public kind: VisitRpcErrorKind, message: string) {
    super(message);
  }
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fn, args);
  if (error) {
    const parsed = parseVisitRpcError(error.message);
    throw new VisitApiError(parsed.kind, parsed.text);
  }
  return data as T;
}

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new VisitApiError("other", res.error.message);
  return res.data as T;
}

export type VisitListRow = {
  id: string;
  status: VisitStatus;
  is_jordan: boolean;
  first_saved_at: string;
  edit_window_ends_at: string | null;
  monitoring_ends_at: string | null;
  deleted_at: string | null;
  is_test_data: boolean;
  general_note: string | null;
  technician_id: string;
  device: { imei: string } | null;
  vehicle: { vehicle_number: string } | null;
  technician: { full_name: string | null; email: string | null } | null;
};

const LIST_SELECT =
  "id,status,is_jordan,first_saved_at,edit_window_ends_at,monitoring_ends_at,deleted_at,is_test_data,general_note,technician_id," +
  "device:mnvr_devices!visits_device_id_fkey(imei),vehicle:fleet_vehicles!visits_vehicle_id_fkey(vehicle_number)," +
  "technician:profiles!visits_technician_id_fkey(full_name,email)";

export const VISITS_PAGE = 100;

/** Most devices or vehicles one search may match; more than that would not fit in a request address. */
export const SEARCH_MATCHES = 80;

export type VisitListFilters = { inRecycleBin?: boolean; search?: string; status?: VisitStatus | "" };
export type VisitListPage = { rows: VisitListRow[]; more: boolean; /** The search matched too many devices or vehicles to list them all. */ tooBroad: boolean };

/** Finds the devices and vehicles whose number contains the text, so the visits can be filtered on the server. */
async function searchIds(text: string): Promise<{ devices: string[]; vehicles: string[]; tooBroad: boolean }> {
  const s = getSupabaseClient();
  const pattern = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  const [devices, vehicles] = (
    await Promise.all([
      s.from("mnvr_devices").select("id").ilike("imei", pattern).order("imei").limit(SEARCH_MATCHES + 1),
      s.from("fleet_vehicles").select("id").ilike("vehicle_number", pattern).order("vehicle_number").limit(SEARCH_MATCHES + 1),
    ])
  ).map((res) => (check<{ id: string }[]>(res)).map((row) => row.id));
  return {
    devices: devices.slice(0, SEARCH_MATCHES),
    vehicles: vehicles.slice(0, SEARCH_MATCHES),
    tooBroad: devices.length > SEARCH_MATCHES || vehicles.length > SEARCH_MATCHES,
  };
}

/** One page, newest first. Older pages start at the last visit already shown, so new visits never shift them. */
export async function listVisits(opts: VisitListFilters & { after?: VisitListRow } = {}): Promise<VisitListPage> {
  const text = opts.search?.trim() ?? "";
  const found = text ? await searchIds(text) : null;
  if (found && found.devices.length + found.vehicles.length === 0) return { rows: [], more: false, tooBroad: false };
  let q = getSupabaseClient().from("visits").select(LIST_SELECT)
    .order("first_saved_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(VISITS_PAGE + 1);
  q = opts.inRecycleBin ? q.not("deleted_at", "is", null) : q.is("deleted_at", null);
  if (opts.status) q = q.eq("status", opts.status);
  if (found) {
    const parts = [
      found.devices.length ? `device_id.in.(${found.devices.join(",")})` : "",
      found.vehicles.length ? `vehicle_id.in.(${found.vehicles.join(",")})` : "",
    ];
    q = q.or(parts.filter(Boolean).join(","));
  }
  if (opts.after) {
    const { first_saved_at: at, id } = opts.after;
    q = q.or(`first_saved_at.lt."${at}",and(first_saved_at.eq."${at}",id.lt.${id})`);
  }
  const rows = check(await q) as unknown as VisitListRow[];
  return { rows: rows.slice(0, VISITS_PAGE), more: rows.length > VISITS_PAGE, tooBroad: found?.tooBroad ?? false };
}

export type Lookup = { id: string; code?: string; name: string; is_corrective?: boolean };
export type VisitLookups = {
  components: Lookup[];
  actionTypes: Lookup[];
  conditions: Lookup[];
  customers: Lookup[];
  locations: Lookup[];
};

export async function loadLookups(): Promise<VisitLookups> {
  const s = getSupabaseClient();
  const [components, actionTypes, conditions, customers, locations] = await Promise.all([
    s.from("components").select("id,code,name").eq("is_active", true).order("sort_order"),
    s.from("action_types").select("id,code,name,is_corrective").eq("is_active", true).order("sort_order"),
    s.from("device_condition_types").select("id,name").eq("is_active", true).order("sort_order"),
    s.from("customers").select("id,name").eq("is_active", true).order("sort_order"),
    s.from("visit_locations").select("id,name").eq("is_active", true).order("sort_order"),
  ]);
  return {
    components: check(components) as Lookup[],
    actionTypes: check(actionTypes) as Lookup[],
    conditions: check(conditions) as Lookup[],
    customers: check(customers) as Lookup[],
    locations: check(locations) as Lookup[],
  };
}

export type VisitDetail = {
  visit: Record<string, unknown> & {
    id: string;
    device_id: string;
    technician_id: string;
    status: VisitStatus;
    is_jordan: boolean;
    first_saved_at: string;
    edit_window_ends_at: string | null;
    monitoring_started_at: string | null;
    monitoring_ends_at: string | null;
    deleted_at: string | null;
    closure_type: string | null;
    closure_reason: string | null;
  };
  device: { imei: string } | null;
  vehicle: { vehicle_number: string } | null;
  technician: { full_name: string | null; email: string | null } | null;
  customer: { name: string } | null;
  location: { name: string } | null;
  condition: { name: string } | null;
  snapshot: Record<string, unknown> | null;
  storage: Record<string, unknown>[];
  issues: (Record<string, unknown> & { component: { code: string; name: string } | null })[];
  actions: (Record<string, unknown> & { action_type: { code: string; name: string } | null })[];
  repaired: { component: { code: string; name: string } | null }[];
  replacements: (Record<string, unknown> & { component: { code: string; name: string } | null })[];
  jordan: Record<string, unknown> | null;
  updates: { id: string; body: string; created_at: string; author: { full_name: string | null; email: string | null } | null }[];
  events: { id: string; from_status: string | null; to_status: string; event_kind: string; reason: string | null; occurred_at: string }[];
  exceptions: { id: string; technician_id: string; granted_at: string; expires_at: string; first_used_at: string | null; revoked_at: string | null }[];
};

export async function getVisitDetail(visitId: string): Promise<VisitDetail> {
  const s = getSupabaseClient();
  const visitRes = await s
    .from("visits")
    .select(
      "*,device:mnvr_devices!visits_device_id_fkey(imei),vehicle:fleet_vehicles!visits_vehicle_id_fkey(vehicle_number)," +
        "technician:profiles!visits_technician_id_fkey(full_name,email),customer:customers!visits_customer_id_fkey(name)," +
        "location:visit_locations!visits_location_id_fkey(name),condition:device_condition_types!visits_device_condition_id_fkey(name)",
    )
    .eq("id", visitId)
    .maybeSingle();
  const row = check(visitRes) as unknown as (VisitDetail["visit"] & Pick<VisitDetail, "device" | "vehicle" | "technician" | "customer" | "location" | "condition">) | null;
  if (!row) throw new VisitApiError("not_found", "Visit not found");
  const { device, vehicle, technician, customer, location, condition, ...visit } = row;

  const [snapshot, storage, issues, actions, repaired, replacements, jordan, updates, events, exceptions] = await Promise.all([
    s.from("visit_snapshots").select("*").eq("visit_id", visitId).maybeSingle(),
    s.from("visit_storage_readings").select("*").eq("visit_id", visitId).order("drive_role"),
    s.from("visit_component_issues").select("*,component:components(code,name)").eq("visit_id", visitId),
    s.from("visit_actions").select("*,action_type:action_types(code,name)").eq("visit_id", visitId),
    s.from("visit_repaired_components").select("component:components(code,name)").eq("visit_id", visitId),
    s.from("visit_replacements").select("*,component:components(code,name)").eq("visit_id", visitId),
    s.from("jordan_reports").select("*").eq("visit_id", visitId).maybeSingle(),
    s.from("jordan_report_updates").select("id,body,created_at,author:profiles!jordan_report_updates_author_id_fkey(full_name,email)").eq("visit_id", visitId).order("created_at"),
    s.from("visit_status_events").select("id,from_status,to_status,event_kind,reason,occurred_at").eq("visit_id", visitId).order("occurred_at"),
    s.from("edit_exceptions").select("id,technician_id,granted_at,expires_at,first_used_at,revoked_at").eq("visit_id", visitId).order("granted_at"),
  ]);

  return {
    visit,
    device,
    vehicle,
    technician,
    customer,
    location,
    condition,
    snapshot: check(snapshot) as Record<string, unknown> | null,
    storage: check(storage) as Record<string, unknown>[],
    issues: check(issues) as unknown as VisitDetail["issues"],
    actions: check(actions) as unknown as VisitDetail["actions"],
    repaired: check(repaired) as unknown as VisitDetail["repaired"],
    replacements: check(replacements) as unknown as VisitDetail["replacements"],
    jordan: check(jordan) as Record<string, unknown> | null,
    updates: check(updates) as unknown as VisitDetail["updates"],
    events: check(events) as VisitDetail["events"],
    exceptions: check(exceptions) as VisitDetail["exceptions"],
  };
}

export const createVisit = (payload: Record<string, unknown>, confirmNewDevice: boolean) =>
  rpc<{ visit_id: string; device_created: boolean; already_saved?: boolean }>("create_visit", { p_payload: payload, p_confirm_new_device: confirmNewDevice });
export const updateVisit = (visitId: string, payload: Record<string, unknown>) =>
  rpc<{ visit_id: string; edited_via: string; profile_updated: boolean }>("update_visit", { p_visit_id: visitId, p_payload: payload });
export const grantEditException = (visitId: string) => rpc<{ expires_at: string }>("grant_edit_exception", { p_visit_id: visitId });
export const confirmJordanResolution = (visitId: string) => rpc("confirm_jordan_resolution", { p_visit_id: visitId });
export const closeJordanReport = (visitId: string) => rpc("close_jordan_report", { p_visit_id: visitId });
export const administrativeClose = (visitId: string, reason: string) => rpc("administrative_close", { p_visit_id: visitId, p_reason: reason });
export const reopenJordanReport = (visitId: string) => rpc("reopen_jordan_report", { p_visit_id: visitId });
export const softDeleteVisits = (ids: string[]) => rpc<number>("soft_delete_visits", { p_visit_ids: ids });
export const restoreVisits = (ids: string[]) => rpc<{ restored: number; closed_on_restore: number }>("restore_visits", { p_visit_ids: ids });
export const addJordanReportUpdate = (visitId: string, body: string) => rpc("add_jordan_report_update", { p_visit_id: visitId, p_body: body });

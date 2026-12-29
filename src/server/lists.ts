import { inr } from "@/lib/money";
import { today } from "@/lib/dates";
import { db } from "./core";
import { flatPositions, flatStatus, type FlatPosition } from "./positions";
import type { Window } from "@/components/elevation";
import { PARKING_TYPE, SLOT_CATEGORY, type FlatStatus } from "@/lib/labels";
import { slotUse } from "./vehicles";

export const flatOptions = async (buildingId: string) => (await flatPositions(buildingId, today())).map((p) => ({ id: p.flatId, number: p.number, owner: p.owner, dueText: p.outstanding.gt(0) ? `${inr(p.outstanding)} due` : "" }));
export const accountOptions = async (buildingId: string) => (await db.bankAccount.findMany({ where: { buildingId, active: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] })).map((a) => ({ value: a.id, label: a.name }));
export const windowsOf = (ps: FlatPosition[]): Window[] => ps.map((p) => { const status = flatStatus(p); return { id: p.flatId, number: p.number, floor: p.floor, owner: p.owner, mobile: p.mobile, photoFileId: p.photoFileId, status, amount: (status === "ADVANCE" ? p.advance : p.outstanding).toNumber() }; });
export const countStatus = (w: Window[]) => { const c: Record<FlatStatus, number> = { PAID: 0, PARTIAL: 0, OUTSTANDING: 0, ADVANCE: 0, NO_CHARGE: 0 }; for (const x of w) c[x.status]++; return c; };
export type SP = Promise<Record<string, string | string[] | undefined>>;
/** Search params as plain strings; a bad month or date is dropped rather than causing an error. */
export async function params(sp: SP) {
  const raw = await sp, g = (k: string) => { const v = raw[k]; return (Array.isArray(v) ? v[0] : v)?.slice(0, 100) ?? ""; };
  return { get: g, month: (k = "month") => (/^20\d\d-(0[1-9]|1[0-2])$/.test(g(k)) ? `${g(k)}-01` : null), day: (k: string) => (/^20\d\d-(0[1-9]|1[0-2])-([012]\d|3[01])$/.test(g(k)) && !Number.isNaN(Date.parse(g(k))) ? g(k) : undefined) };
}
export const freeSlots = async (buildingId: string) => (await db.parkingSlot.findMany({ where: { buildingId }, include: { allocations: { where: { endedOn: null } } }, orderBy: { number: "asc" } })).filter((s) => ["AVAILABLE", "PARTLY", "RESERVED"].includes(slotUse(s))).map((s) => ({ value: s.id, label: `${s.number}, ${s.location} (${PARKING_TYPE[s.type].toLowerCase()}, ${SLOT_CATEGORY[s.category].toLowerCase()})` }));

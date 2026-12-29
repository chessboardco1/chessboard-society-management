import type { ParkingType, SlotCategory, SlotOwnership, SlotState, VehicleCategory, VehicleRequestType, VehicleStatus } from "@/generated/prisma/client";
import { addDays, iso, today } from "@/lib/dates";
import { REQUEST_TYPE, VEHICLE_CATEGORY, VEHICLE_STATUS } from "@/lib/labels";
import { AppError, Dec, ZERO, assertOpen, audit, clean, day, db, diff, locked, need, normRef, notFuture, notify, parseAmount, parseDay, staffIds, type Ctx, type Tx } from "./core";
import { chargeFlats } from "./billing";
import { ownsFlat } from "./payments";

export const prettyReg = (s: string) => {
  const n = normRef(s) ?? "", m = n.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/), bh = n.match(/^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/);
  return m ? [m[1], m[2].padStart(2, "0"), m[3], m[4].padStart(4, "0")].filter(Boolean).join(" ") : bh ? bh.slice(1).join(" ") : n;
};
const regNo = (s?: string | null) => {
  const pretty = prettyReg(s ?? "");
  if (pretty.length < 4) throw new AppError("Enter the vehicle's registration number.");
  return { regNo: pretty, regNorm: normRef(pretty)! };
};

// ───────── Slots ─────────

export type SlotInput = { number: string; location: string; type: ParkingType; category: SlotCategory; size?: string | null; capacity: number; state: SlotState; notes?: string | null };
function slotData(i: SlotInput) {
  const number = clean(i.number)?.toUpperCase(), location = clean(i.location);
  if (!number) throw new AppError("Enter the slot number.");
  if (!location) throw new AppError("Enter where the slot is.");
  if (!Number.isInteger(i.capacity) || i.capacity < 1 || i.capacity > 50) throw new AppError("Capacity must be between 1 and 50 vehicles.");
  return { number, location, type: i.type, category: i.category, size: clean(i.size), capacity: i.capacity, state: i.state, notes: clean(i.notes) };
}
/** Creates one slot, or a run of them: "P-1" to "P-20". */
export async function createSlots(ctx: Ctx, input: SlotInput & { count?: number }) {
  need(ctx, "vehicles.manage");
  const first = slotData(input), count = input.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 200) throw new AppError("You can add 1 to 200 slots at a time.");
  const m = first.number.match(/^(.*?)(\d+)$/);
  if (count > 1 && !m) throw new AppError("To add several slots, the first number must end in digits, for example P-01.");
  const numbers = count === 1 ? [first.number] : Array.from({ length: count }, (_, i) => m![1] + String(Number(m![2]) + i).padStart(m![2].length, "0"));
  return locked(ctx, async (tx) => {
    const clash = await tx.parkingSlot.findFirst({ where: { buildingId: ctx.buildingId, number: { in: numbers } } });
    if (clash) throw new AppError(`Slot ${clash.number} already exists.`);
    await tx.parkingSlot.createMany({ data: numbers.map((number) => ({ ...first, number, buildingId: ctx.buildingId })) });
    await audit(tx, ctx, { action: "CREATE", entity: "ParkingSlot", entityId: numbers[0], summary: `Parking slot${count > 1 ? `s ${numbers[0]} to ${numbers.at(-1)}` : ` ${numbers[0]}`} added`, after: { ...first, count } });
    return count;
  });
}
export async function updateSlot(ctx: Ctx, id: string, input: SlotInput) {
  need(ctx, "vehicles.manage");
  const data = slotData(input);
  return locked(ctx, async (tx) => {
    const s = await tx.parkingSlot.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { allocations: { where: { endedOn: null } } } });
    if (s.allocations.length > data.capacity) throw new AppError(`${s.allocations.length} allocations are live in this slot. End some before lowering its capacity.`);
    if (data.state === "OUT_OF_SERVICE" && s.allocations.length) throw new AppError("End the slot's allocation before taking it out of service.");
    if (await tx.parkingSlot.findFirst({ where: { buildingId: ctx.buildingId, number: data.number, id: { not: id } } })) throw new AppError(`Slot ${data.number} already exists.`);
    const d = diff(s as unknown as Record<string, unknown>, data);
    await tx.parkingSlot.update({ where: { id }, data });
    await audit(tx, ctx, { action: "UPDATE", entity: "ParkingSlot", entityId: id, summary: `Slot ${s.number} changed`, before: d.before, after: d.after });
  });
}

export type SlotUse = "AVAILABLE" | "PARTLY" | "OCCUPIED" | "TEMPORARY" | "RESERVED" | "OUT_OF_SERVICE";
export function slotUse(s: { state: SlotState; capacity: number; allocations: { temporary: boolean }[] }): SlotUse {
  if (s.state === "OUT_OF_SERVICE") return "OUT_OF_SERVICE";
  if (!s.allocations.length) return s.state === "RESERVED" ? "RESERVED" : "AVAILABLE";
  if (s.allocations.length < s.capacity) return "PARTLY";
  return s.allocations.every((a) => a.temporary) ? "TEMPORARY" : "OCCUPIED";
}

// ───────── Allocations ─────────

export type AllocInput = {
  slotId: string; flatId: string; vehicleId?: string | null; ownership: SlotOwnership; basis?: string | null; temporary?: boolean; expectedEnd?: string | null; monthlyRent?: string | null; allocationFee?: string | null;
  approvalRef?: string | null; startedOn: string; notes?: string | null; /** End whatever is in the slot first */ replaceExisting?: boolean;
};
const money0 = (v: string | null | undefined, label: string) => (!v || new Dec(v.replace(/[₹,\s]/g, "") || 0).isZero() ? ZERO : parseAmount(v, label));

async function endIn(tx: Tx, ctx: Ctx, id: string, on: string, reason: string) {
  const a = await tx.parkingAllocation.findFirstOrThrow({ where: { id, slot: { buildingId: ctx.buildingId } }, include: { slot: true, flat: true, vehicle: true } });
  if (a.endedOn) throw new AppError("This allocation has already ended.");
  const date = iso(a.startedOn) > on ? iso(a.startedOn) : on;
  await tx.parkingAllocation.update({ where: { id }, data: { endedOn: day(date), endReason: reason } });
  if (a.vehicleId) await tx.vehicleEvent.create({ data: { vehicleId: a.vehicleId, date: day(date), event: "PARKING_ENDED", detail: `Left slot ${a.slot.number}: ${reason}`, createdBy: ctx.userName } });
  return a;
}

async function allocateSlotIn(tx: Tx, ctx: Ctx, input: AllocInput) {
  const on = parseDay(input.startedOn, "Allocation date"), rent = money0(input.monthlyRent, "Monthly rent"), fee = money0(input.allocationFee, "Allocation fee");
  const slot = await tx.parkingSlot.findFirst({ where: { id: input.slotId, buildingId: ctx.buildingId }, include: { allocations: { where: { endedOn: null }, include: { flat: true, vehicle: true } } } });
  if (!slot) throw new AppError("Choose a parking slot.");
  const flat = await tx.flat.findFirst({ where: { id: input.flatId, buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } } } });
  if (!flat) throw new AppError("Choose a flat.");
  if (slot.state === "OUT_OF_SERVICE") throw new AppError(`Slot ${slot.number} is out of service.`);
  if (input.temporary && input.expectedEnd && parseDay(input.expectedEnd, "Until date") < on) throw new AppError("The until date is before the allocation date.");
  const vehicle = input.vehicleId ? await tx.vehicle.findFirst({ where: { id: input.vehicleId, flatId: flat.id, status: "ACTIVE" } }) : null;
  if (input.vehicleId && !vehicle) throw new AppError("Choose an active vehicle of this flat.");
  if (vehicle && slot.category !== "BOTH" && slot.category !== vehicle.category) throw new AppError(`Slot ${slot.number} does not take ${VEHICLE_CATEGORY[vehicle.category].toLowerCase()}s.`);
  let live = slot.allocations;
  if (input.replaceExisting) { for (const a of live) await endIn(tx, ctx, a.id, on, `Reassigned to flat ${flat.number}`); live = []; }
  // The flat's own allocation without a vehicle is taken over by its vehicle.
  const empty = vehicle && live.find((a) => a.flatId === flat.id && !a.vehicleId);
  if (empty) { await endIn(tx, ctx, empty.id, on, `Vehicle ${vehicle.regNo} assigned`); live = live.filter((a) => a.id !== empty.id); }
  if (live.length >= slot.capacity) {
    const who = live.map((a) => a.vehicle?.regNo ?? `flat ${a.flat.number}`).join(", ");
    throw new AppError(`Slot ${slot.number} is already taken by ${who}.${slot.capacity === 1 ? " A slot holds one vehicle unless its capacity is raised." : ""}`);
  }
  if (vehicle) { const old = await tx.parkingAllocation.findFirst({ where: { vehicleId: vehicle.id, endedOn: null } }); if (old) await endIn(tx, ctx, old.id, on, `Moved to slot ${slot.number}`); }
  const keep = empty || undefined;
  const a = await tx.parkingAllocation.create({
    data: {
      slotId: slot.id, flatId: flat.id, vehicleId: vehicle?.id ?? null, ownerName: flat.owners[0]?.name ?? "Owner not recorded", ownership: keep?.ownership ?? input.ownership, basis: clean(input.basis) ?? keep?.basis ?? null,
      temporary: keep?.temporary ?? !!input.temporary, expectedEnd: input.temporary && input.expectedEnd ? day(input.expectedEnd) : keep?.expectedEnd ?? null, monthlyRent: rent.isZero() && keep ? keep.monthlyRent : rent, allocationFee: fee,
      approvalRef: clean(input.approvalRef) ?? keep?.approvalRef ?? null, startedOn: day(on), notes: clean(input.notes), createdBy: ctx.userName,
    },
  });
  if (vehicle) await tx.vehicleEvent.create({ data: { vehicleId: vehicle.id, date: day(on), event: "PARKED", detail: `Slot ${slot.number}, ${slot.location}`, createdBy: ctx.userName } });
  await audit(tx, ctx, { action: "ALLOCATE", entity: "ParkingAllocation", entityId: a.id, summary: `Slot ${slot.number} given to flat ${flat.number}${vehicle ? ` for ${vehicle.regNo}` : ""}`, before: slot.allocations.map((x) => ({ flat: x.flat.number, vehicle: x.vehicle?.regNo })), after: { ownership: a.ownership, rent: a.monthlyRent, fee, approvalRef: a.approvalRef } });
  if (fee.gt(0)) {
    await assertOpen(tx, ctx.buildingId, today());
    await chargeFlats(tx, ctx, { flatIds: [flat.id], type: "PARKING", title: `Parking allocation fee, slot ${slot.number}`, amount: fee, billDate: today(), dueDate: addDays(today(), 10) });
  }
  return a.id;
}
export async function allocateSlot(ctx: Ctx, input: AllocInput) {
  need(ctx, "vehicles.manage");
  if (Number(input.allocationFee || 0) > 0) need(ctx, "bills.generate");
  notFuture(input.startedOn, "Allocation date");
  return locked(ctx, (tx) => allocateSlotIn(tx, ctx, input));
}
export async function endAllocation(ctx: Ctx, id: string, date: string, reasonIn: string) {
  need(ctx, "vehicles.manage");
  const reason = clean(reasonIn), on = notFuture(date);
  if (!reason) throw new AppError("Give a reason.");
  return locked(ctx, async (tx) => {
    const a = await tx.parkingAllocation.findFirstOrThrow({ where: { id, slot: { buildingId: ctx.buildingId } } });
    if (iso(a.startedOn) > on) throw new AppError("The end date is before the allocation started.");
    const e = await endIn(tx, ctx, id, on, reason);
    await audit(tx, ctx, { action: "END", entity: "ParkingAllocation", entityId: id, summary: `Slot ${e.slot.number} taken back from flat ${e.flat.number}`, reason });
  });
}

// ───────── Vehicles ─────────

export type VehicleInput = { flatId: string; category: VehicleCategory; vehicleType: string; makeModel: string; regNo: string; colour?: string | null; ownerName?: string | null; registeredOn: string; notes?: string | null; slotId?: string | null; ownership?: SlotOwnership };

async function addVehicleIn(tx: Tx, ctx: Ctx, input: VehicleInput) {
  const reg = regNo(input.regNo), on = notFuture(input.registeredOn, "Registration date"), makeModel = clean(input.makeModel);
  if (!makeModel) throw new AppError("Enter the make and model.");
  const flat = await tx.flat.findFirst({ where: { id: input.flatId, buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } } } });
  if (!flat) throw new AppError("Choose a flat.");
  const dup = await tx.vehicle.findFirst({ where: { buildingId: ctx.buildingId, regNorm: reg.regNorm, status: "ACTIVE" }, include: { flat: true } });
  if (dup) throw new AppError(`${dup.regNo} is already registered to flat ${dup.flat.number}.`);
  const v = await tx.vehicle.create({ data: { buildingId: ctx.buildingId, flatId: flat.id, category: input.category, vehicleType: clean(input.vehicleType) ?? "Other", makeModel, ...reg, colour: clean(input.colour), ownerName: clean(input.ownerName) ?? flat.owners[0]?.name ?? "Not recorded", registeredOn: day(on), notes: clean(input.notes), createdBy: ctx.userName, events: { create: { date: day(on), event: "REGISTERED", detail: `Registered to flat ${flat.number}`, createdBy: ctx.userName } } } });
  await audit(tx, ctx, { action: "CREATE", entity: "Vehicle", entityId: v.id, summary: `${v.regNo} (${makeModel}) registered to flat ${flat.number}`, after: { category: v.category, colour: v.colour } });
  if (input.slotId) await allocateSlotIn(tx, ctx, { slotId: input.slotId, flatId: flat.id, vehicleId: v.id, ownership: input.ownership ?? "SOCIETY_ALLOCATED", startedOn: on });
  return v;
}
export async function addVehicle(ctx: Ctx, input: VehicleInput) {
  need(ctx, "vehicles.manage");
  return locked(ctx, async (tx) => (await addVehicleIn(tx, ctx, input)).id);
}
export async function editVehicle(ctx: Ctx, id: string, input: Omit<VehicleInput, "flatId" | "slotId" | "ownership">) {
  need(ctx, "vehicles.manage");
  return locked(ctx, async (tx) => {
    const v = await tx.vehicle.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    const reg = regNo(input.regNo), makeModel = clean(input.makeModel);
    if (!makeModel) throw new AppError("Enter the make and model.");
    if (v.status === "ACTIVE" && (await tx.vehicle.findFirst({ where: { buildingId: ctx.buildingId, regNorm: reg.regNorm, status: "ACTIVE", id: { not: id } } }))) throw new AppError(`${reg.regNo} is already registered.`);
    const data = { ...reg, category: input.category, vehicleType: clean(input.vehicleType) ?? "Other", makeModel, colour: clean(input.colour), ownerName: clean(input.ownerName) ?? v.ownerName, registeredOn: day(notFuture(input.registeredOn)), notes: clean(input.notes) };
    const d = diff(v as unknown as Record<string, unknown>, data);
    if (!d.changed) return;
    await tx.vehicle.update({ where: { id }, data });
    await tx.vehicleEvent.create({ data: { vehicleId: id, date: day(today()), event: "EDITED", detail: Object.keys(d.after).filter((k) => k !== "regNorm").map((k) => `${k}: ${d.before[k] ?? "none"} → ${d.after[k] ?? "none"}`).join("; "), createdBy: ctx.userName } });
    await audit(tx, ctx, { action: "UPDATE", entity: "Vehicle", entityId: id, summary: `${v.regNo} details changed`, before: d.before, after: d.after });
  });
}

async function setStatusIn(tx: Tx, ctx: Ctx, id: string, status: VehicleStatus, date: string, note?: string | null) {
  const v = await tx.vehicle.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { allocations: { where: { endedOn: null } }, flat: true } });
  if (v.status === status) throw new AppError(`${v.regNo} is already marked ${VEHICLE_STATUS[status].toLowerCase()}.`);
  if (status === "ACTIVE") {
    if (await tx.vehicle.findFirst({ where: { buildingId: ctx.buildingId, regNorm: v.regNorm, status: "ACTIVE" } })) throw new AppError(`Another active record already uses ${v.regNo}.`);
  } else if (date < iso(v.registeredOn)) throw new AppError("The date is before the vehicle was registered.");
  if (status !== "ACTIVE") for (const a of v.allocations) await endIn(tx, ctx, a.id, date, `Vehicle ${VEHICLE_STATUS[status].toLowerCase()}`);
  await tx.vehicle.update({ where: { id }, data: { status, removedOn: status === "ACTIVE" ? null : day(date) } });
  await tx.vehicleEvent.create({ data: { vehicleId: id, date: day(date), event: status, detail: `${VEHICLE_STATUS[v.status]} → ${VEHICLE_STATUS[status]}${clean(note) ? `: ${note}` : ""}`, createdBy: ctx.userName } });
  await audit(tx, ctx, { action: "STATUS", entity: "Vehicle", entityId: id, summary: `${v.regNo} (flat ${v.flat.number}) marked ${VEHICLE_STATUS[status].toLowerCase()}`, before: { status: v.status }, after: { status, date }, reason: note });
  return v;
}
export async function setVehicleStatus(ctx: Ctx, id: string, status: VehicleStatus, date: string, note?: string | null) {
  need(ctx, "vehicles.manage");
  notFuture(date);
  if (status === "REPLACED") throw new AppError("Use Replace vehicle, so the new vehicle is linked to this one.");
  return locked(ctx, async (tx) => { await setStatusIn(tx, ctx, id, status, date, note); });
}

async function replaceIn(tx: Tx, ctx: Ctx, oldId: string, input: Omit<VehicleInput, "flatId">, keepSlot: boolean) {
  const old = await tx.vehicle.findFirstOrThrow({ where: { id: oldId, buildingId: ctx.buildingId }, include: { allocations: { where: { endedOn: null }, include: { slot: true } } } });
  if (old.status !== "ACTIVE") throw new AppError("Only an active vehicle can be replaced.");
  await setStatusIn(tx, ctx, oldId, "REPLACED", input.registeredOn, `Replaced by ${prettyReg(input.regNo)}`);
  const v = await addVehicleIn(tx, ctx, { ...input, flatId: old.flatId, slotId: null });
  await tx.vehicle.update({ where: { id: oldId }, data: { replacedById: v.id } });
  const a = old.allocations[0];
  if (keepSlot && a && (a.slot.category === "BOTH" || a.slot.category === v.category)) await allocateSlotIn(tx, ctx, { slotId: a.slotId, flatId: old.flatId, vehicleId: v.id, ownership: a.ownership, basis: a.basis, temporary: a.temporary, expectedEnd: a.expectedEnd ? iso(a.expectedEnd) : null, monthlyRent: a.monthlyRent.toFixed(2), approvalRef: a.approvalRef, startedOn: input.registeredOn });
  else if (input.slotId) await allocateSlotIn(tx, ctx, { slotId: input.slotId, flatId: old.flatId, vehicleId: v.id, ownership: input.ownership ?? "SOCIETY_ALLOCATED", startedOn: input.registeredOn });
  return v.id;
}
export async function replaceVehicle(ctx: Ctx, oldId: string, input: Omit<VehicleInput, "flatId">, keepSlot = true) {
  need(ctx, "vehicles.manage");
  return locked(ctx, (tx) => replaceIn(tx, ctx, oldId, input, keepSlot));
}

// ───────── Owner requests ─────────

export type VehicleRequestInput = { flatId: string; type: VehicleRequestType; vehicleId?: string | null; category?: VehicleCategory | null; vehicleType?: string | null; makeModel?: string | null; regNo?: string | null; colour?: string | null; ownerName?: string | null; details?: string | null; docFileId?: string | null };
export async function submitVehicleRequest(ctx: Ctx, input: VehicleRequestInput) {
  return locked(ctx, async (tx) => {
    if (!(await ownsFlat(ctx, input.flatId, tx))) throw new AppError("You can only send requests for your own flat.");
    if (input.type !== "NEW_VEHICLE" && input.vehicleId && !(await tx.vehicle.findFirst({ where: { id: input.vehicleId, flatId: input.flatId, status: "ACTIVE" } }))) throw new AppError("Choose one of your active vehicles.");
    if (input.type === "REPLACE_VEHICLE" && !input.vehicleId) throw new AppError("Choose the vehicle being replaced.");
    if (input.type === "PARKING_CHANGE" && !clean(input.details)) throw new AppError("Say what parking change you need.");
    if (input.type !== "PARKING_CHANGE") {
      if (!input.category) throw new AppError("Choose two-wheeler or four-wheeler.");
      if (!clean(input.makeModel)) throw new AppError("Enter the make and model.");
      const r = regNo(input.regNo), dup = await tx.vehicle.findFirst({ where: { buildingId: ctx.buildingId, regNorm: r.regNorm, status: "ACTIVE" } });
      if (dup) throw new AppError(`${r.regNo} is already registered in this building.`);
    }
    const flat = await tx.flat.findUniqueOrThrow({ where: { id: input.flatId } });
    const r = await tx.vehicleRequest.create({ data: { buildingId: ctx.buildingId, flatId: input.flatId, userId: ctx.userId, type: input.type, vehicleId: input.type === "NEW_VEHICLE" ? null : input.vehicleId || null, category: input.category ?? null, vehicleType: clean(input.vehicleType), makeModel: clean(input.makeModel), regNo: input.regNo ? prettyReg(input.regNo) : null, colour: clean(input.colour), ownerName: clean(input.ownerName), details: clean(input.details), docFileId: input.docFileId || null } });
    await audit(tx, ctx, { action: "SUBMIT", entity: "VehicleRequest", entityId: r.id, summary: `Flat ${flat.number}: ${REQUEST_TYPE[input.type].toLowerCase()} request` });
    await notify(tx, ctx.buildingId, await staffIds(tx, ctx.buildingId, ["SUPER_ADMIN"]), { type: "VEHICLE", title: `Flat ${flat.number}: ${REQUEST_TYPE[input.type].toLowerCase()} request`, body: r.regNo ?? r.details ?? "", link: "/vehicles?tab=requests" });
    return r.id;
  });
}
export async function reviewVehicleRequest(ctx: Ctx, id: string, input: { approve: boolean; note?: string | null; slotId?: string | null }) {
  need(ctx, "vehicles.manage");
  if (!input.approve && !clean(input.note)) throw new AppError("Tell the owner why it was rejected.");
  return locked(ctx, async (tx) => {
    const r = await tx.vehicleRequest.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    if (r.status !== "PENDING") throw new AppError("This request was already reviewed.");
    if (input.approve) {
      const v = { category: r.category!, vehicleType: r.vehicleType ?? "Other", makeModel: r.makeModel ?? "", regNo: r.regNo ?? "", colour: r.colour, ownerName: r.ownerName, registeredOn: today(), slotId: input.slotId || null };
      if (r.type === "NEW_VEHICLE") await addVehicleIn(tx, ctx, { ...v, flatId: r.flatId });
      if (r.type === "REPLACE_VEHICLE") await replaceIn(tx, ctx, r.vehicleId!, v, !input.slotId);
      if (r.type === "PARKING_CHANGE" && input.slotId) await allocateSlotIn(tx, ctx, { slotId: input.slotId, flatId: r.flatId, vehicleId: r.vehicleId, ownership: "SOCIETY_ALLOCATED", basis: "Owner request", startedOn: today() });
    }
    await tx.vehicleRequest.update({ where: { id }, data: { status: input.approve ? "APPROVED" : "REJECTED", adminNote: clean(input.note), reviewedBy: ctx.userName, reviewedAt: new Date() } });
    await audit(tx, ctx, { action: input.approve ? "APPROVE" : "REJECT", entity: "VehicleRequest", entityId: id, summary: `${REQUEST_TYPE[r.type]} request ${input.approve ? "approved" : "rejected"}`, reason: input.note });
    await notify(tx, ctx.buildingId, [r.userId], { type: "VEHICLE", title: `${REQUEST_TYPE[r.type]} request ${input.approve ? "approved" : "not approved"}`, body: clean(input.note) ?? r.regNo ?? "", link: "/my/vehicles" });
  });
}

export async function openDispute(ctx: Ctx, input: { slotId?: string | null; flatId?: string | null; title: string; details: string }) {
  need(ctx, "vehicles.manage");
  if (!clean(input.title) || !clean(input.details)) throw new AppError("Enter a title and the details.");
  return locked(ctx, async (tx) => {
    const d = await tx.parkingDispute.create({ data: { buildingId: ctx.buildingId, slotId: input.slotId || null, flatId: input.flatId || null, title: clean(input.title)!, details: clean(input.details)!, createdBy: ctx.userName } });
    await audit(tx, ctx, { action: "CREATE", entity: "ParkingDispute", entityId: d.id, summary: `Parking dispute recorded: ${d.title}` });
  });
}
export async function resolveDispute(ctx: Ctx, id: string, resolution: string) {
  need(ctx, "vehicles.manage");
  if (!clean(resolution)) throw new AppError("Record how it was resolved.");
  return locked(ctx, async (tx) => {
    await tx.parkingDispute.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    await tx.parkingDispute.update({ where: { id }, data: { status: "RESOLVED", resolution: clean(resolution), resolvedOn: day(today()) } });
    await audit(tx, ctx, { action: "RESOLVE", entity: "ParkingDispute", entityId: id, summary: "Parking dispute resolved", after: { resolution } });
  });
}

export async function vehicleStats(buildingId: string) {
  const [flats, slots] = await Promise.all([
    db.flat.findMany({ where: { buildingId }, select: { number: true, vehicles: { where: { status: "ACTIVE" }, select: { category: true } } }, orderBy: [{ floor: { number: "asc" } }, { position: "asc" }] }),
    db.parkingSlot.findMany({ where: { buildingId }, include: { allocations: { where: { endedOn: null } } } }),
  ]);
  const all = flats.flatMap((f) => f.vehicles), use = slots.map((s) => ({ s, u: slotUse(s) })), n = (u: SlotUse) => use.filter((x) => x.u === u).length;
  const spaces = (c: SlotCategory) => slots.filter((s) => s.category === c).reduce((t, s) => t + s.capacity, 0);
  return {
    four: all.filter((v) => v.category === "FOUR_WHEELER").length, two: all.filter((v) => v.category === "TWO_WHEELER").length, total: all.length,
    slots: slots.length, occupied: n("OCCUPIED") + n("TEMPORARY") + n("PARTLY"), available: n("AVAILABLE"), reserved: n("RESERVED"), temporary: n("TEMPORARY"), outOfService: n("OUT_OF_SERVICE"),
    fourSpaces: spaces("FOUR_WHEELER"), twoSpaces: spaces("TWO_WHEELER"), bothSpaces: spaces("BOTH"),
    noVehicle: flats.filter((f) => !f.vehicles.length).map((f) => f.number), multiple: flats.filter((f) => f.vehicles.length > 1).map((f) => f.number),
    allocatedNoVehicle: slots.filter((s) => s.allocations.some((a) => !a.vehicleId)).map((s) => s.number),
  };
}

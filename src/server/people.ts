import type { FlatAccountStatus, Occupancy } from "@/generated/prisma/client";
import type { RoleName } from "@/lib/permissions";
import { ROLE_LABEL } from "@/lib/permissions";
import { iso } from "@/lib/dates";
import { AppError, audit, clean, day, db, diff, locked, need, notFuture, parseDay, type Ctx, type Tx } from "./core";
import { checkStrength, hashPassword, tempPassword } from "./passwords";
import { discardFile, sniff, storeFile } from "./files";

export const EXPENSE_CATEGORIES = ["Lift Maintenance", "Electricity", "Water", "Security Guards", "Housekeeping", "Plumbing", "Electrical Repairs", "Civil Repairs", "Painting", "Building Maintenance", "Fire Safety", "Insurance", "Administrative Expenses", "Festival and Events", "Emergency Repairs", "Professional Fees", "Miscellaneous"];

/** Creates a building with every floor and flat. Floor 0 gives 001-004, floor 13 gives 1301-1304. */
export async function createBuildingIn(tx: Tx, b: { name: string; code: string; type?: string; address?: string | null; floors: number; flatsPerFloor: number }) {
  if (!Number.isInteger(b.floors) || b.floors < 1 || b.floors > 100) throw new AppError("Floors must be between 1 and 100.");
  if (!Number.isInteger(b.flatsPerFloor) || b.flatsPerFloor < 1 || b.flatsPerFloor > 50) throw new AppError("Flats per floor must be between 1 and 50.");
  const code = b.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,6}$/.test(code)) throw new AppError("The short code must be 1 to 6 letters or digits.");
  if (await tx.building.findFirst({ where: { OR: [{ name: b.name.trim() }, { code }] } })) throw new AppError("A building with that name or code already exists.");
  const building = await tx.building.create({ data: { name: b.name.trim(), code, type: b.type ?? "Residential Apartment", address: clean(b.address), totalFloors: b.floors, flatsPerFloor: b.flatsPerFloor } });
  for (let n = 0; n < b.floors; n++) {
    const floor = await tx.floor.create({ data: { buildingId: building.id, number: n } });
    await tx.flat.createMany({ data: Array.from({ length: b.flatsPerFloor }, (_, i) => ({ buildingId: building.id, floorId: floor.id, position: i + 1, number: `${n}${String(i + 1).padStart(2, "0")}` })) });
  }
  await tx.expenseCategory.createMany({ data: EXPENSE_CATEGORIES.map((name, i) => ({ buildingId: building.id, name, sortOrder: i + 1 })) });
  await tx.bankAccount.create({ data: { buildingId: building.id, name: "Cash in hand", type: "CASH" } });
  return building;
}

export async function createBuilding(ctx: Ctx, b: Parameters<typeof createBuildingIn>[1]) {
  need(ctx, "buildings.manage");
  if (!clean(b.name)) throw new AppError("Enter the building's name.");
  return db.$transaction(async (tx) => {
    const x = await createBuildingIn(tx, b);
    await tx.userRole.create({ data: { userId: ctx.userId, buildingId: x.id, role: "SUPER_ADMIN" } });
    await audit(tx, { ...ctx, buildingId: x.id }, { action: "CREATE", entity: "Building", entityId: x.id, summary: `${x.name} created with ${b.floors * b.flatsPerFloor} flats` });
    return x.id;
  }, { timeout: 60_000 });
}

export type FlatInput = { occupancy: Occupancy; tenantName?: string | null; tenantMobile?: string | null; notes?: string | null; accountStatus: FlatAccountStatus };
export async function updateFlat(ctx: Ctx, id: string, input: FlatInput) {
  need(ctx, "flats.edit");
  return locked(ctx, async (tx) => {
    const f = await tx.flat.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    const rented = input.occupancy === "RENTED";
    const data = { occupancy: input.occupancy, tenantName: rented ? clean(input.tenantName) : null, tenantMobile: rented ? mobile(input.tenantMobile, "Tenant mobile") : null, notes: clean(input.notes), accountStatus: input.accountStatus };
    const d = diff(f as unknown as Record<string, unknown>, data);
    if (!d.changed) return;
    await tx.flat.update({ where: { id }, data });
    await audit(tx, ctx, { action: "UPDATE", entity: "Flat", entityId: id, summary: `Flat ${f.number} details changed`, before: d.before, after: d.after });
  });
}

export function mobile(v?: string | null, label = "Mobile number") {
  let t = clean(v)?.replace(/[\s\-().]/g, "") ?? null;
  if (!t) return null;
  t = t.replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, "");
  if (!/^\d{10}$/.test(t) && !/^\+\d{8,15}$/.test(t)) throw new AppError(`${label} must be a 10-digit number.`);
  return t;
}
function email(v?: string | null) {
  const t = clean(v)?.toLowerCase() ?? null;
  if (t && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) throw new AppError("The email address is not valid.");
  return t;
}

export type OwnerInput = { name: string; coOwnerName?: string | null; mobile?: string | null; email?: string | null; ownedSince?: string | null };

/** Adds or edits the current owner. For a sale use changeOwner, which keeps the previous owner on record. */
export async function saveOwner(ctx: Ctx, flatId: string, input: OwnerInput, txIn?: Tx) {
  need(ctx, "flats.edit");
  const name = clean(input.name);
  if (!name) throw new AppError("Enter the owner's name.");
  const data = { name, coOwnerName: clean(input.coOwnerName), mobile: mobile(input.mobile), email: email(input.email), ownedSince: input.ownedSince ? day(parseDay(input.ownedSince)) : null };
  const run = async (tx: Tx) => {
    const f = await tx.flat.findFirstOrThrow({ where: { id: flatId, buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } } } });
    const cur = f.owners[0];
    if (!cur) {
      const o = await tx.owner.create({ data: { flatId, ...data } });
      await audit(tx, ctx, { action: "CREATE", entity: "Owner", entityId: o.id, summary: `Flat ${f.number}: owner recorded as ${name}`, after: data });
      return;
    }
    const d = diff(cur as unknown as Record<string, unknown>, data);
    if (!d.changed) return;
    await tx.owner.update({ where: { id: cur.id }, data });
    if (cur.userId) await tx.user.update({ where: { id: cur.userId }, data: { name, mobile: data.mobile, email: data.email } });
    await audit(tx, ctx, { action: "UPDATE", entity: "Owner", entityId: cur.id, summary: `Flat ${f.number}: owner details changed`, before: d.before, after: d.after });
  };
  return txIn ? run(txIn) : locked(ctx, run);
}

/** The photo of the flat's current owner. Kept as a stored file; the photo it replaces is removed. */
export async function setOwnerPhoto(ctx: Ctx, flatId: string, file: File) {
  need(ctx, "flats.edit");
  const type = sniff(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!type || type === "application/pdf") throw new AppError("Upload a photo (JPG, PNG or WebP).");
  const old = await locked(ctx, async (tx) => {
    const cur = await tx.owner.findFirst({ where: { flatId, endedOn: null, flat: { buildingId: ctx.buildingId } }, include: { flat: { select: { number: true } } } });
    if (!cur) throw new AppError("Record the owner's name first, then add a photo.");
    const id = await storeFile(ctx, file, "OWNER_PHOTO", flatId);
    if (!id) throw new AppError("Choose a photo.");
    await tx.owner.update({ where: { id: cur.id }, data: { photoFileId: id } });
    await audit(tx, ctx, { action: "UPDATE", entity: "Owner", entityId: cur.id, summary: `Flat ${cur.flat.number}: owner photo changed` });
    return cur.photoFileId;
  });
  if (old) await discardFile(old);
}

export async function changeOwner(ctx: Ctx, flatId: string, input: OwnerInput & { transferDate: string }) {
  need(ctx, "flats.edit");
  const name = clean(input.name), date = notFuture(input.transferDate, "Transfer date");
  if (!name) throw new AppError("Enter the new owner's name.");
  return locked(ctx, async (tx) => {
    const f = await tx.flat.findFirstOrThrow({ where: { id: flatId, buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } } } });
    const cur = f.owners[0];
    if (cur?.ownedSince && iso(cur.ownedSince) > date) throw new AppError("The transfer date is before the current owner's start date.");
    if (cur) {
      await tx.owner.update({ where: { id: cur.id }, data: { endedOn: day(date) } });
      // The previous owner loses access unless they still own another flat or hold a committee role.
      if (cur.userId) {
        const still = await tx.owner.count({ where: { userId: cur.userId, endedOn: null } });
        const staff = await tx.userRole.count({ where: { userId: cur.userId, role: { not: "OWNER" } } });
        if (!still && !staff) { await tx.user.update({ where: { id: cur.userId }, data: { active: false } }); await tx.session.deleteMany({ where: { userId: cur.userId } }); }
      }
    }
    const o = await tx.owner.create({ data: { flatId, name, coOwnerName: clean(input.coOwnerName), mobile: mobile(input.mobile), email: email(input.email), ownedSince: day(date) } });
    const vs = await tx.vehicle.findMany({ where: { flatId, status: "ACTIVE" } });
    if (vs.length) await tx.vehicleEvent.createMany({ data: vs.map((v) => ({ vehicleId: v.id, date: day(date), event: "FLAT_OWNER_CHANGED", detail: `Flat ${f.number} passed from ${cur?.name ?? "unknown"} to ${name}. Vehicle record kept.`, createdBy: ctx.userName })) });
    await audit(tx, ctx, { action: "TRANSFER", entity: "Owner", entityId: o.id, summary: `Flat ${f.number} transferred from ${cur?.name ?? "no recorded owner"} to ${name}`, before: cur && { name: cur.name }, after: { name, from: date } });
    return { activeVehicles: vs.length };
  });
}

// ───────── Logins ─────────

export async function createUser(ctx: Ctx, input: { username: string; name: string; role: RoleName; email?: string | null; mobile?: string | null; flatId?: string | null }, txIn?: Tx) {
  need(ctx, "users.manage");
  const username = clean(input.username)?.toLowerCase(), name = clean(input.name);
  if (!username || !/^[a-z0-9._@-]{3,60}$/.test(username)) throw new AppError("The login name needs 3 or more letters, digits, dots or hyphens.");
  if (!name) throw new AppError("Enter the person's name.");
  const password = tempPassword(), passwordHash = await hashPassword(password);
  const run = async (tx: Tx) => {
    if (await tx.user.findUnique({ where: { username } })) throw new AppError(`The login name ${username} is taken.`);
    const u = await tx.user.create({ data: { username, name, email: email(input.email), mobile: mobile(input.mobile), passwordHash, mustChangePassword: true, roles: { create: { buildingId: ctx.buildingId, role: input.role } } } });
    if (input.flatId) {
      const o = await tx.owner.findFirst({ where: { flatId: input.flatId, endedOn: null, flat: { buildingId: ctx.buildingId } } });
      if (!o) throw new AppError("Record the flat's owner first.");
      if (o.userId) throw new AppError("This owner already has a login.");
      await tx.owner.update({ where: { id: o.id }, data: { userId: u.id } });
    }
    await audit(tx, ctx, { action: "CREATE", entity: "User", entityId: u.id, summary: `Login ${username} created as ${ROLE_LABEL[input.role]}`, after: { username, name, role: input.role } });
    return { id: u.id, username, password };
  };
  return txIn ? run(txIn) : locked(ctx, run);
}

export async function createOwnerLogins(ctx: Ctx, flatId?: string) {
  need(ctx, "users.manage");
  const b = await db.building.findUniqueOrThrow({ where: { id: ctx.buildingId } });
  const owners = await db.owner.findMany({ where: { endedOn: null, userId: null, flat: { buildingId: ctx.buildingId, ...(flatId ? { id: flatId } : {}) } }, include: { flat: true }, orderBy: { flat: { number: "asc" } } });
  if (!owners.length) throw new AppError(flatId ? "Record the owner first, or the login already exists." : "Every recorded owner already has a login.");
  const out: { flat: string; name: string; username: string; password: string }[] = [];
  for (const o of owners) {
    let username = `${b.code}-${o.flat.number}`.toLowerCase();
    for (let i = 2; await db.user.findUnique({ where: { username } }); i++) username = `${b.code}-${o.flat.number}-${i}`.toLowerCase();
    const u = await createUser(ctx, { username, name: o.name, role: "OWNER", email: o.email, mobile: o.mobile, flatId: o.flatId });
    out.push({ flat: o.flat.number, name: o.name, username: u.username, password: u.password });
  }
  return out;
}

/** Lets a committee member or second-flat owner use one login for a flat. */
export async function linkUserToFlat(ctx: Ctx, userId: string, flatId: string | null) {
  need(ctx, "users.manage");
  return locked(ctx, async (tx) => {
    const u = await tx.user.findFirstOrThrow({ where: { id: userId, roles: { some: { buildingId: ctx.buildingId } } } });
    if (!flatId) { await tx.owner.updateMany({ where: { userId, endedOn: null, flat: { buildingId: ctx.buildingId } }, data: { userId: null } }); await audit(tx, ctx, { action: "UPDATE", entity: "User", entityId: userId, summary: `${u.username} unlinked from flats` }); return; }
    const o = await tx.owner.findFirst({ where: { flatId, endedOn: null, flat: { buildingId: ctx.buildingId } }, include: { flat: true } });
    if (!o) throw new AppError("Record the flat's owner first.");
    if (o.userId && o.userId !== userId) throw new AppError("That flat already has a login.");
    await tx.owner.update({ where: { id: o.id }, data: { userId } });
    await audit(tx, ctx, { action: "UPDATE", entity: "User", entityId: userId, summary: `${u.username} linked to flat ${o.flat.number}` });
  });
}

async function guardLastAdmin(tx: Tx, ctx: Ctx, userId: string) {
  const others = await tx.userRole.count({ where: { buildingId: ctx.buildingId, role: "SUPER_ADMIN", userId: { not: userId }, user: { active: true } } });
  if (!others) throw new AppError("This is the only super administrator. Add another one first.");
}
/** A login shared with a building this administrator does not run may not be reset or blocked from here. */
async function guardShared(tx: Tx, ctx: Ctx, userId: string) {
  const mine = (await tx.userRole.findMany({ where: { userId: ctx.userId, role: "SUPER_ADMIN" }, select: { buildingId: true } })).map((r) => r.buildingId);
  if (await tx.userRole.findFirst({ where: { userId, buildingId: { notIn: mine } } })) throw new AppError("This person also uses the system for another building that you do not manage.");
}
export async function updateUser(ctx: Ctx, userId: string, input: { role: RoleName; active: boolean }) {
  need(ctx, "users.manage");
  return locked(ctx, async (tx) => {
    await guardShared(tx, ctx, userId);
    const r = await tx.userRole.findFirstOrThrow({ where: { userId, buildingId: ctx.buildingId }, include: { user: true } });
    if (r.role === "SUPER_ADMIN" && (input.role !== "SUPER_ADMIN" || !input.active)) await guardLastAdmin(tx, ctx, userId);
    await tx.userRole.update({ where: { id: r.id }, data: { role: input.role } });
    await tx.user.update({ where: { id: userId }, data: { active: input.active, failedLogins: 0, lockedUntil: null } });
    if (!input.active || r.role !== input.role) await tx.session.deleteMany({ where: { userId } });
    await audit(tx, ctx, { action: "UPDATE", entity: "User", entityId: userId, summary: `Access changed for ${r.user.username}`, before: { role: r.role, active: r.user.active }, after: input });
  });
}
export async function resetPassword(ctx: Ctx, userId: string) {
  need(ctx, "users.manage");
  const password = tempPassword(), passwordHash = await hashPassword(password);
  return locked(ctx, async (tx) => {
    const u = await tx.user.findFirstOrThrow({ where: { id: userId, roles: { some: { buildingId: ctx.buildingId } } } });
    await guardShared(tx, ctx, userId);
    await tx.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: true, failedLogins: 0, lockedUntil: null } });
    await tx.session.deleteMany({ where: { userId } });
    await audit(tx, ctx, { action: "RESET_PASSWORD", entity: "User", entityId: userId, summary: `Password reset for ${u.username}` });
    return { username: u.username, password };
  });
}

/** First run only: the person installing the system chooses their own login and password. */
export async function firstAdmin(input: { username: string; name: string; password: string }) {
  checkStrength(input.password);
  const username = clean(input.username)?.toLowerCase(), name = clean(input.name);
  if (!username || !/^[a-z0-9._@-]{3,60}$/.test(username)) throw new AppError("The login name needs 3 or more letters, digits, dots or hyphens.");
  if (!name) throw new AppError("Enter your name.");
  const passwordHash = await hashPassword(input.password);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(424242)`;
    if (await tx.user.count()) throw new AppError("The administrator already exists. Sign in instead.");
    const buildings = await tx.building.findMany();
    const u = await tx.user.create({ data: { username, name, passwordHash, roles: { create: buildings.map((b) => ({ buildingId: b.id, role: "SUPER_ADMIN" as const })) } } });
    await audit(tx, { userId: u.id, userName: name, role: "SUPER_ADMIN", buildingId: buildings[0].id }, { action: "CREATE", entity: "User", entityId: u.id, summary: "First administrator created" });
    return u.id;
  });
}

/** Changes the building's name. The short code stays as it is, because bills and receipts already carry it. */
export async function renameBuilding(ctx: Ctx, name: string) {
  need(ctx, "settings.manage");
  const next = clean(name);
  if (!next) throw new AppError("Enter the building's name.");
  return locked(ctx, async (tx) => {
    const b = await tx.building.findUniqueOrThrow({ where: { id: ctx.buildingId } });
    if (await tx.building.findFirst({ where: { name: next, NOT: { id: b.id } } })) throw new AppError("A building with that name already exists.");
    const d = diff(b as unknown as Record<string, unknown>, { name: next });
    if (!d.changed) return;
    await tx.building.update({ where: { id: b.id }, data: { name: next } });
    await audit(tx, ctx, { action: "UPDATE", entity: "Building", entityId: b.id, summary: `Building renamed to ${next}`, before: d.before, after: d.after });
  });
}
export type SettingsInput = { address?: string | null; dueDay: number; lateFeeMode: "NONE" | "FIXED" | "PERCENT"; lateFeeValue: string; lateFeeGraceDays: number; autoAdjustAdvance: boolean; autoGenerateBills: boolean; ownersSeeExpenseBills: boolean; ownersSeeVendorNames: boolean; signatoryName?: string | null; signatoryTitle?: string | null; paymentInstructions?: string | null };
export async function saveSettings(ctx: Ctx, input: SettingsInput) {
  need(ctx, "settings.manage");
  if (!(input.dueDay >= 1 && input.dueDay <= 28)) throw new AppError("The due day must be between 1 and 28.");
  if (!(input.lateFeeGraceDays >= 0 && input.lateFeeGraceDays <= 90)) throw new AppError("Grace days must be between 0 and 90.");
  const v = Number(input.lateFeeValue || 0);
  if (!(v >= 0) || (input.lateFeeMode === "PERCENT" && v > 100)) throw new AppError("The late fee is not valid.");
  return locked(ctx, async (tx) => {
    const b = await tx.building.findUniqueOrThrow({ where: { id: ctx.buildingId } });
    const data = { ...input, lateFeeValue: (input.lateFeeValue || "0").trim(), address: clean(input.address), signatoryName: clean(input.signatoryName), signatoryTitle: clean(input.signatoryTitle), paymentInstructions: clean(input.paymentInstructions) };
    const d = diff(b as unknown as Record<string, unknown>, data);
    await tx.building.update({ where: { id: b.id }, data });
    await audit(tx, ctx, { action: "UPDATE", entity: "Building", entityId: b.id, summary: "Settings changed", before: d.before, after: d.after });
  });
}

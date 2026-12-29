import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { can, type Permission, type RoleName } from "@/lib/permissions";
import { fmtDate, isISODate, iso, toDate, today, type ISODate } from "@/lib/dates";

// While developing, one connection is reused between reloads, unless the data model has changed since it was made.
const g = globalThis as unknown as { __db?: PrismaClient };
if (g.__db && !("otherReceipt" in g.__db)) g.__db = undefined;
export const db = (g.__db ??= new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 8 }) }));

export type Tx = Prisma.TransactionClient;
export const Dec = Prisma.Decimal;
export type Dec = Prisma.Decimal;
export const ZERO = new Dec(0);
export const sum = (xs: Iterable<Dec>) => { let t = ZERO; for (const x of xs) t = t.plus(x); return t; };

/** Who is acting, and in which building. Every service takes one. */
export type Ctx = { userId: string; userName: string; role: RoleName; buildingId: string; ip?: string | null };

/** A problem to show to the user as is. */
export class AppError extends Error {}
/** The action is unusual but allowed: ask, then call again with confirmed = true. */
export class ConfirmError extends Error {}

export function need(ctx: Ctx, p: Permission) {
  if (!can(ctx.role, p)) throw new AppError("Your role does not allow this.");
}

/** Runs a money or allocation change in one transaction, one at a time per building. */
export function locked<T>(ctx: Pick<Ctx, "buildingId">, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ctx.buildingId}))`;
    return fn(tx);
  }, { timeout: 60_000, maxWait: 20_000 });
}

export function parseAmount(v: string | number | Dec, label = "Amount"): Dec {
  let d: Dec;
  try { d = new Dec(typeof v === "string" ? v.replace(/[₹,\s]/g, "") : v); } catch { throw new AppError(`${label} is not a valid number.`); }
  if (!d.isFinite() || d.lte(0)) throw new AppError(`${label} must be more than zero.`);
  if (d.decimalPlaces() > 2) throw new AppError(`${label} can have at most two decimal places.`);
  if (d.gte("1000000000")) throw new AppError(`${label} is too large.`);
  return d;
}

export function parseDay(s: string, label = "Date"): ISODate {
  if (!isISODate(s)) throw new AppError(`${label} is not a valid date.`);
  return s;
}
export function notFuture(s: ISODate, label = "Date") {
  if (parseDay(s, label) > today()) throw new AppError(`${label} cannot be in the future.`);
  return s;
}

/** Refuses entries dated inside a month whose books are closed. */
export async function assertOpen(tx: Tx, buildingId: string, ...dates: ISODate[]) {
  const b = await tx.building.findUniqueOrThrow({ where: { id: buildingId }, select: { booksLockedUpto: true } });
  if (!b.booksLockedUpto) return;
  const lock = iso(b.booksLockedUpto);
  if (dates.some((d) => d <= lock)) throw new AppError(`The books are closed up to ${fmtDate(lock)}. Use a later date, or reopen the month in Reports.`);
}

export async function nextNumber(tx: Tx, buildingId: string, key: string) {
  const c = await tx.counter.upsert({ where: { buildingId_key: { buildingId, key } }, create: { buildingId, key, value: 1 }, update: { value: { increment: 1 } } });
  return c.value;
}

export const plain = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v ?? null, (_k, x) => (typeof x === "string" && /^\d{4}-\d\d-\d\dT00:00:00.000Z$/.test(x) ? x.slice(0, 10) : x)));

type AuditInput = { action: string; entity: string; entityId: string; summary: string; before?: unknown; after?: unknown; reason?: string | null };
export async function audit(tx: Tx, ctx: Ctx, a: AuditInput) {
  await tx.auditLog.create({
    data: {
      buildingId: ctx.buildingId || null, userId: ctx.userId, userName: ctx.userName, ip: ctx.ip ?? null,
      action: a.action, entity: a.entity, entityId: a.entityId, summary: a.summary, reason: a.reason ?? null,
      before: a.before === undefined ? undefined : plain(a.before), after: a.after === undefined ? undefined : plain(a.after),
    },
  });
}

/** Only the fields that changed, for a readable audit entry. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Record<string, unknown> = {}, a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    const x = plain(before[k]), y = plain(after[k]);
    if (JSON.stringify(x) !== JSON.stringify(y)) { b[k] = x; a[k] = y; }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}

export const day = toDate;
export const clean = (s?: string | null) => { const t = s?.trim(); return t ? t : null; };
export const normRef = (s?: string | null) => clean(s)?.toUpperCase().replace(/[^A-Z0-9]/g, "") || null;

/** In-app notifications. This is the single place to add WhatsApp, SMS or email later. */
export async function notify(tx: Tx, buildingId: string, userIds: string[], n: { type: string; title: string; body: string; link?: string }) {
  const ids = [...new Set(userIds)];
  if (ids.length) await tx.notification.createMany({ data: ids.map((userId) => ({ buildingId, userId, ...n })) });
}
export async function ownerUserIds(tx: Tx, flatId: string) {
  const o = await tx.owner.findFirst({ where: { flatId, endedOn: null, userId: { not: null } }, select: { userId: true } });
  return o?.userId ? [o.userId] : [];
}
export async function staffIds(tx: Tx, buildingId: string, roles: RoleName[]) {
  return (await tx.userRole.findMany({ where: { buildingId, role: { in: roles }, user: { active: true } }, select: { userId: true } })).map((r) => r.userId);
}

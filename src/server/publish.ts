import { addDays, fmtMonth, iso, monthEnd, monthStart, today } from "@/lib/dates";
import { AppError, audit, clean, day, db, locked, need, notify, plain, type Ctx } from "./core";
import { monthStatement, integrity } from "./reports/statement";
import { draftBills, generateBills } from "./billing";
import { inr } from "@/lib/money";
import { flatPositions } from "./positions";

/** Freezes a copy of the month's figures, tells the owners and, if asked, closes the books to that month's end. */
export async function publishReport(ctx: Ctx, periodIn: string, o: { notes?: string | null; closeBooks?: boolean }) {
  need(ctx, "reports.publish");
  const period = monthStart(periodIn), end = monthEnd(period);
  if (period > today()) throw new AppError("That month has not started.");
  if (o.closeBooks && end >= today()) throw new AppError("The books can be closed only after the month is over.");
  return locked(ctx, async (tx) => {
    const s = await monthStatement(ctx.buildingId, period), check = await integrity(ctx.buildingId, end < today() ? end : today());
    if (!check.ok) throw new AppError(`The books do not agree: ${check.checks.find((c) => !c.ok)!.name}. The report was not published.`);
    if (o.closeBooks && s.expenses.pendingCount) throw new AppError(`${s.expenses.pendingCount} expense${s.expenses.pendingCount > 1 ? "s" : ""} of this month still need approval. Approve or reject them before closing the books.`);
    const last = await tx.monthlyReport.findFirst({ where: { buildingId: ctx.buildingId, period: day(period) }, orderBy: { version: "desc" } });
    const { flats, ...rest } = s;
    const r = await tx.monthlyReport.create({ data: { buildingId: ctx.buildingId, period: day(period), version: (last?.version ?? 0) + 1, notes: clean(o.notes), publishedBy: ctx.userName, snapshot: plain({ ...rest, flats: flats.map((f) => ({ number: f.number, outstanding: f.outstanding, advance: f.advance })) }) } });
    if (o.closeBooks) await tx.building.update({ where: { id: ctx.buildingId }, data: { booksLockedUpto: day(end) } });
    await audit(tx, ctx, { action: "PUBLISH", entity: "MonthlyReport", entityId: r.id, summary: `${fmtMonth(period)} report published${r.version > 1 ? ` (version ${r.version})` : ""}${o.closeBooks ? ", books closed" : ""}`, after: { received: s.cash.received, paid: s.cash.paid, closing: s.cash.closing, outstanding: s.dues.outstanding } });
    const users = await tx.userRole.findMany({ where: { buildingId: ctx.buildingId, user: { active: true }, userId: { not: ctx.userId } }, select: { userId: true } });
    await notify(tx, ctx.buildingId, users.map((u) => u.userId), { type: "REPORT", title: `${fmtMonth(period)} report is available`, body: `Received ${inr(s.cash.received)}, paid out ${inr(s.cash.paid)}, closing funds ${inr(s.cash.closing)}.`, link: `/society?month=${period.slice(0, 7)}` });
    return r.version;
  });
}

/** Reopens the books back to a month so that a missed entry can be added. */
export async function reopenBooks(ctx: Ctx, fromMonth: string, reason: string) {
  need(ctx, "reports.publish");
  if (!clean(reason)) throw new AppError("Give a reason for reopening the books.");
  return locked(ctx, async (tx) => {
    const b = await tx.building.findUniqueOrThrow({ where: { id: ctx.buildingId } }), upto = addDays(monthStart(fromMonth), -1);
    if (!b.booksLockedUpto || iso(b.booksLockedUpto) <= upto) throw new AppError("That month is already open.");
    await tx.building.update({ where: { id: b.id }, data: { booksLockedUpto: day(upto) } });
    await audit(tx, ctx, { action: "REOPEN", entity: "Building", entityId: b.id, summary: `Books reopened from ${fmtMonth(fromMonth)}`, before: { booksLockedUpto: b.booksLockedUpto }, after: { booksLockedUpto: upto }, reason });
  });
}

/** Run once a day by cron: monthly bills where switched on, and one overdue reminder a week per flat. */
export async function dailyJob() {
  const out: Record<string, unknown>[] = [];
  for (const b of await db.building.findMany()) {
    const admin = await db.userRole.findFirst({ where: { buildingId: b.id, role: "SUPER_ADMIN", user: { active: true } } });
    if (!admin) continue;
    const ctx: Ctx = { userId: admin.userId, userName: "Automatic daily job", role: "SUPER_ADMIN", buildingId: b.id };
    const r: Record<string, unknown> = { building: b.name };
    if (b.autoGenerateBills) {
      const month = monthStart(today()), d = await draftBills(b.id, month);
      if (d.drafts.length && d.drafts.every((x) => !x.problem) && d.total.gt(0)) r.bills = (await generateBills(ctx, month)).created; else r.bills = 0;
    }
    const late = (await flatPositions(b.id, today())).filter((p) => p.overdue.gt(0));
    const owners = await db.owner.findMany({ where: { flatId: { in: late.map((l) => l.flatId) }, endedOn: null, userId: { not: null } } });
    let sent = 0;
    await locked(ctx, async (tx) => {
      for (const o of owners) {
        const p = late.find((l) => l.flatId === o.flatId)!;
        const title = `Overdue: ${inr(p.overdue)} for flat ${p.number}`;
        if (await tx.notification.findFirst({ where: { userId: o.userId!, type: "OVERDUE", title: { endsWith: `flat ${p.number}` }, createdAt: { gt: new Date(Date.now() - 7 * 864e5) } } })) continue;
        await notify(tx, b.id, [o.userId!], { type: "OVERDUE", title, body: "Please pay and record it under Record payment.", link: "/my" }); sent++;
      }
    });
    r.overdueReminders = sent; out.push(r);
  }
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.loginAttempt.deleteMany({ where: { at: { lt: new Date(Date.now() - 864e5) } } });
  return out;
}

import { inr } from "@/lib/money";
import { fmtMonth, monthEnd, monthStart, today } from "@/lib/dates";
import { AppError, audit, db, locked, need, parseAmount, parseDay, type Ctx } from "./core";
import { generateBills, saveRule, setOpeningBalance } from "./billing";
import { createAccount, setAccountOpening } from "./funds";
import { saveOwner } from "./people";

export const BANK_NAME = "Society bank account";
const money = (s: string) => s.replace(/[₹,\s]/g, "");
const none = (s: string) => !money(s) || Number(money(s)) === 0;

/** The first-day questions: the monthly amount, the first month, and the money the society has now. Safe to send again if it stops half way. */
export async function quickStart(ctx: Ctx, i: { amount: string; month: string; bank: string; cash: string }) {
  need(ctx, "settings.manage");
  const amount = parseAmount(i.amount, "The monthly amount"), month = monthStart(parseDay(i.month, "The first month")), now = today();
  for (const [v, l] of [[i.bank, "Money in the bank"], [i.cash, "Cash"]] as const) if (!none(v)) parseAmount(v, l);
  const id = ctx.buildingId, accounts = await db.bankAccount.findMany({ where: { buildingId: id }, include: { txns: { where: { type: "OPENING_BALANCE", reversedBy: null }, take: 1 } } });
  const bank = accounts.find((a) => a.type === "BANK"), cash = accounts.find((a) => a.type === "CASH");
  if (!bank) await createAccount(ctx, { name: BANK_NAME, type: "BANK", openingBalance: none(i.bank) ? null : i.bank, openingDate: now, isDefault: true });
  else if (!none(i.bank) && !bank.txns.length) await setAccountOpening(ctx, bank.id, i.bank, now);
  if (!none(i.cash)) {
    if (!cash) await createAccount(ctx, { name: "Cash in hand", type: "CASH", openingBalance: i.cash, openingDate: now });
    else if (!cash.txns.length) await setAccountOpening(ctx, cash.id, i.cash, now);
  }
  await locked(ctx, async (tx) => {
    await tx.building.update({ where: { id }, data: { autoGenerateBills: true, autoAdjustAdvance: true } });
    await audit(tx, ctx, { action: "UPDATE", entity: "Building", entityId: id, summary: "Monthly bills are now made by themselves on the 1st" });
  });
  await saveRule(ctx, { type: "MAINTENANCE", name: "Maintenance", amount: money(i.amount), fromMonth: month });
  if (month <= monthStart(now)) await generateBills(ctx, monthStart(now));
  return `Ready. Every flat pays ${inr(amount)} a month from ${fmtMonth(month)}.`;
}

export type NameRow = { flatId: string; name: string; mobile: string; dues: string };
/** Saves the names list. Only rows that changed are written; one mistake saves nothing and names the flat. */
export async function saveNames(ctx: Ctx, rows: NameRow[]) {
  need(ctx, "flats.edit");
  return locked(ctx, async (tx) => {
    const flats = await tx.flat.findMany({ where: { buildingId: ctx.buildingId }, include: { owners: { where: { endedOn: null } } } });
    let saved = 0;
    for (const r of rows) {
      const f = flats.find((x) => x.id === r.flatId), o = f?.owners[0], name = r.name.trim(), mobile = r.mobile.trim();
      if (!f) throw new AppError("That flat was not found. Refresh the page.");
      try {
        if (!name) { if (mobile || !none(r.dues)) throw new AppError("write the name too."); if (o) throw new AppError("the name cannot be left empty."); continue; }
        if (!o || o.name !== name || (o.mobile ?? "") !== mobile) { await saveOwner(ctx, f.id, { name, mobile, coOwnerName: o?.coOwnerName, email: o?.email, ownedSince: o?.ownedSince?.toISOString().slice(0, 10) }, tx); saved++; }
        if (!none(r.dues)) { await setOpeningBalance(ctx, { flatId: f.id, kind: "DUES", amount: money(r.dues), date: today() }, tx); if (o) saved++; }
      } catch (e) { if (e instanceof AppError) throw new AppError(`Flat ${f.number}: ${e.message}`); throw e; }
    }
    return saved;
  });
}

/** Every rupee that really moved in a month, for the simple account. Transfers between the society's own accounts are left out. */
export async function monthMoney(buildingId: string, month: string) {
  const t = await db.financialTransaction.findMany({
    where: { buildingId, date: { gte: new Date(month + "T00:00:00Z"), lte: new Date(monthEnd(month) + "T00:00:00Z") }, type: { notIn: ["TRANSFER_IN", "TRANSFER_OUT", "OPENING_BALANCE"] } },
    include: { account: true, payment: { include: { flat: true } }, expensePayment: { include: { expense: { include: { category: true, vendor: true, collection: true } } } } }, orderBy: [{ date: "desc" }, { seq: "desc" }],
  });
  return { in: t.filter((x) => !x.type.startsWith("EXPENSE")), out: t.filter((x) => x.type.startsWith("EXPENSE")) };
}

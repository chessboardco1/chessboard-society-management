import type { LedgerType } from "@/generated/prisma/client";
import { ZERO, db } from "./core";
import { iso } from "@/lib/dates";

/** A flat's entries with a running balance. The balance always counts every earlier entry, even ones a filter hides. */
export async function ledgerRows(flatId: string, f: { from?: string; to?: string; type?: string } = {}) {
  const all = await db.ledgerEntry.findMany({ where: { flatId }, orderBy: [{ date: "asc" }, { seq: "asc" }], include: { bill: { select: { id: true, kind: true, title: true } }, payment: { select: { id: true, receipt: { select: { number: true } } } } } });
  let bal = ZERO;
  const rows = all.map((e) => { bal = bal.plus(e.debit).minus(e.credit); return { ...e, balance: bal }; });
  const group: Record<string, LedgerType[]> = { charges: ["CHARGE", "CHARGE_REVERSAL"], payments: ["PAYMENT", "PAYMENT_REVERSAL"], credits: ["OPENING_ADVANCE", "CREDIT_NOTE", "CREDIT_REVERSAL"] };
  return rows.filter((r) => (!f.from || iso(r.date) >= f.from) && (!f.to || iso(r.date) <= f.to) && (!f.type || !group[f.type] || group[f.type].includes(r.type)));
}

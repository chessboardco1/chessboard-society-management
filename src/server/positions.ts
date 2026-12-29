import { Prisma } from "@/generated/prisma/client";
import { Dec, ZERO, type Tx, db } from "./core";
import type { ISODate } from "@/lib/dates";
import type { FlatStatus } from "@/lib/labels";

export type FlatPosition = {
  flatId: string; number: string; floor: number; owner: string | null; mobile: string | null; photoFileId: string | null; accountStatus: string;
  /** Unpaid part of every live bill */ outstanding: Dec;
  /** Payments and credits not yet used against a bill */ advance: Dec;
  /** Unpaid part of bills past their due date */ overdue: Dec;
  /** Paid towards bills that are still open */ paidOnOpen: Dec;
  /** This month's bills, and what has been settled of them */ monthBilled: Dec; monthSettled: Dec;
  /** Money received from this flat this month, less reversals */ monthReceived: Dec;
  /** Since the start */ totalBilled: Dec; totalPaid: Dec;
  oldestDue: Date | null;
};

/**
 * Every flat's position as it stood at the end of `asOf`, worked out from bills, payments and allocations.
 * outstanding − advance always equals the flat's ledger balance (tests check this).
 */
export async function flatPositions(buildingId: string, asOf: ISODate, opts: { flatId?: string; tx?: Tx } = {}): Promise<FlatPosition[]> {
  const q = opts.tx ?? db;
  const D = Prisma.sql`${asOf}::date`;
  const M = Prisma.sql`date_trunc('month', ${asOf}::date)::date`;
  const rows = await q.$queryRaw<Record<string, unknown>[]>`
    WITH alloc AS (
      SELECT a.* FROM "PaymentAllocation" a JOIN "MaintenanceBill" b ON b.id = a."billId"
      WHERE b."buildingId" = ${buildingId} AND a."effectiveOn" <= ${D} AND (a."releasedOn" IS NULL OR a."releasedOn" > ${D})
    ), bills AS (
      SELECT b.*, COALESCE((SELECT SUM(amount) FROM alloc WHERE "billId" = b.id), 0) AS settled
      FROM "MaintenanceBill" b
      WHERE b."buildingId" = ${buildingId} AND b."billDate" <= ${D} AND (b."cancelledOn" IS NULL OR b."cancelledOn" > ${D})
    ), bs AS (
      SELECT "flatId", SUM(total - settled) AS outstanding,
        SUM(total - settled) FILTER (WHERE "dueDate" < ${D}) AS overdue,
        SUM(settled) FILTER (WHERE settled < total) AS paid_on_open,
        SUM(total) FILTER (WHERE "billDate" >= ${M} AND kind <> 'OPENING') AS month_billed,
        SUM(settled) FILTER (WHERE "billDate" >= ${M} AND kind <> 'OPENING') AS month_settled,
        SUM(total) AS total_billed,
        MIN("dueDate") FILTER (WHERE settled < total) AS oldest_due
      FROM bills GROUP BY "flatId"
    ), pays AS (
      SELECT p.*, COALESCE((SELECT SUM(amount) FROM alloc WHERE "paymentId" = p.id), 0) AS used
      FROM "Payment" p
      WHERE p."buildingId" = ${buildingId} AND p."paymentDate" <= ${D} AND (p."reversedOn" IS NULL OR p."reversedOn" > ${D})
    ), ps AS (
      SELECT "flatId", SUM(amount - used) AS advance, SUM(amount) FILTER (WHERE kind = 'RECEIPT') AS total_paid FROM pays GROUP BY "flatId"
    ), rec AS (
      SELECT p."flatId", SUM(t.amount) AS received FROM "FinancialTransaction" t JOIN "Payment" p ON p.id = t."paymentId"
      WHERE t."buildingId" = ${buildingId} AND t.date BETWEEN ${M} AND ${D} GROUP BY p."flatId"
    )
    SELECT f.id AS "flatId", f.number, fl.number AS floor, f."accountStatus"::text AS "accountStatus", o.name AS owner, o.mobile, o."photoFileId",
      bs.outstanding, ps.advance, bs.overdue, bs.paid_on_open AS "paidOnOpen", bs.month_billed AS "monthBilled", bs.month_settled AS "monthSettled",
      rec.received AS "monthReceived", bs.total_billed AS "totalBilled", ps.total_paid AS "totalPaid", bs.oldest_due AS "oldestDue"
    FROM "Flat" f JOIN "Floor" fl ON fl.id = f."floorId"
      LEFT JOIN "Owner" o ON o."flatId" = f.id AND o."endedOn" IS NULL
      LEFT JOIN bs ON bs."flatId" = f.id LEFT JOIN ps ON ps."flatId" = f.id LEFT JOIN rec ON rec."flatId" = f.id
    WHERE f."buildingId" = ${buildingId} ${opts.flatId ? Prisma.sql`AND f.id = ${opts.flatId}` : Prisma.empty}
    ORDER BY fl.number, f.position`;
  const money = ["outstanding", "advance", "overdue", "paidOnOpen", "monthBilled", "monthSettled", "monthReceived", "totalBilled", "totalPaid"];
  return rows.map((r) => {
    for (const k of money) r[k] = r[k] == null ? ZERO : new Dec(String(r[k]));
    return r as unknown as FlatPosition;
  });
}

export function flatStatus(p: Pick<FlatPosition, "outstanding" | "advance" | "paidOnOpen" | "monthBilled">): FlatStatus {
  if (p.outstanding.gt(0)) return p.paidOnOpen.gt(0) ? "PARTIAL" : "OUTSTANDING";
  if (p.advance.gt(0)) return "ADVANCE";
  return p.monthBilled.gt(0) ? "PAID" : "NO_CHARGE";
}

export type BillView = Awaited<ReturnType<typeof billsWithSettlement>>[number];
export async function billsWithSettlement(where: Prisma.MaintenanceBillWhereInput, asOf: ISODate, take?: number) {
  const bills = await db.maintenanceBill.findMany({
    where, take, orderBy: [{ billDate: "desc" }, { number: "desc" }],
    include: { items: true, flat: { select: { number: true } }, allocations: { where: { releasedOn: null }, include: { payment: { select: { paymentDate: true, receipt: { select: { number: true } } } } } } },
  });
  return bills.map((b) => {
    const settled = b.allocations.reduce((t, a) => t.plus(a.amount), ZERO);
    const due = b.cancelledOn ? ZERO : b.total.minus(settled);
    const status = b.cancelledOn ? "CANCELLED" : due.lte(0) ? "PAID" : b.dueDate.toISOString().slice(0, 10) < asOf ? "OVERDUE" : settled.gt(0) ? "PARTIAL" : "UNPAID";
    return { ...b, settled, due, status: status as "CANCELLED" | "PAID" | "OVERDUE" | "PARTIAL" | "UNPAID" };
  });
}
export const BILL_STATUS = { CANCELLED: "Cancelled", PAID: "Paid", OVERDUE: "Overdue", PARTIAL: "Partly paid", UNPAID: "Unpaid" } as const;

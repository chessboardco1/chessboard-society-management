import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { fmtDate } from "@/lib/dates";
import { METHOD } from "@/lib/labels";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { shortTitle } from "@/server/collections";
import { ActionButton, FormDialog } from "@/components/form";
import { Attachment } from "@/components/history";
import { Rows, Simple } from "@/components/simple";
import { approveExpense, rejectExpense, rejectPayment, verifyPayment } from "@/app/actions";
export const metadata: Metadata = { title: "To check" };
export default async function Page() {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const { ctx } = await requireSession("payment.verify"), where = { buildingId: ctx.buildingId }, may = can(ctx.role, "expense.approve");
  const [subs, exps] = await Promise.all([db.paymentSubmission.findMany({ where: { ...where, status: "PENDING" }, include: { flat: { include: { owners: { where: { endedOn: null } } } } }, orderBy: { createdAt: "asc" } }), db.expense.findMany({ where: { ...where, status: "PENDING_APPROVAL" }, include: { category: true, vendor: true }, orderBy: { createdAt: "asc" } })]);
  const bills = new Map((await db.maintenanceBill.findMany({ where: { ...where, id: { in: subs.flatMap((s) => s.billId ?? []) } }, select: { id: true, title: true } })).map((b) => [b.id, shortTitle(b.title)]));
  const row = "grid gap-3 px-5 py-4", big = "h-12 w-full text-lg";
  return (
    <Simple title={T("To check")}>
      {!subs.length && !exps.length && <p className="panel px-5 py-10 text-center text-xl">{T("Nothing is waiting.")}</p>}
      {subs.length > 0 && <Rows title={T("Owners who say they have paid")}>{subs.map((s) => <div key={s.id} className={row}>
        <div className="flex items-start justify-between gap-4"><p className="text-lg"><b className="num font-semibold">{s.flat.number}</b> {s.flat.owners[0]?.name}<span className="block text-base text-mute">{METHOD[s.method]}, {fmtDate(s.paymentDate)}{s.billId && bills.has(s.billId) ? `, for ${bills.get(s.billId)}` : ""}</span>{s.reference && <span className="num block text-base text-mute">Number {s.reference}</span>}{s.notes && <span className="block text-base">{s.notes}</span>}{s.proofFileId && <Attachment id={s.proofFileId}>{T("See the photo")}</Attachment>}</p><b className="num text-xl font-semibold">{inr(s.amount)}</b></div>
        <div className="grid gap-2 sm:grid-cols-2"><ActionButton variant="primary" className={big} action={verifyPayment} data={{ id: s.id }}>{T("Yes, money has come")}</ActionButton><FormDialog label={T("Not received")} className={big} title={T("Tell the owner it was not received?")} submit={T("Tell the owner")} action={rejectPayment} hidden={{ id: s.id }} fields={[{ name: "reason", label: "What should the owner know?", required: true, value: "This payment is not in the bank yet" }]} /></div>
      </div>)}</Rows>}
      {exps.length > 0 && <Rows title={T("Expenses that need the administrator’s OK")}>{exps.map((e) => <div key={e.id} className={row}>
        <div className="flex items-start justify-between gap-4"><p className="text-lg">{e.description}<span className="block text-base text-mute">{e.category.name}{e.vendor ? `, ${e.vendor.name}` : ""}, {fmtDate(e.expenseDate)}. Added by {e.createdBy}</span>{e.billFileId && <Attachment id={e.billFileId}>{T("See the bill")}</Attachment>}</p><b className="num text-xl font-semibold">{inr(e.amount)}</b></div>
        {may && <div className="grid gap-2 sm:grid-cols-2"><ActionButton variant="primary" className={big} action={approveExpense} data={{ id: e.id }}>{T("OK")}</ActionButton><FormDialog label={T("Not OK")} className={big} title={T("Refuse this expense?")} submit={T("Refuse")} action={rejectExpense} hidden={{ id: e.id }} fields={[{ name: "reason", label: "Reason", required: true }]} /></div>}
      </div>)}</Rows>}
    </Simple>
  );
}

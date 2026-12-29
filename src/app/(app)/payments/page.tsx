import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import Link from "next/link";
import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { fmtDate, fmtDateTime, iso, monthEnd, monthStart, today } from "@/lib/dates";
import { METHOD } from "@/lib/labels";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { day, db, normRef, sum } from "@/server/core";
import { accountOptions, params, type SP } from "@/server/lists";
import { Downloads, Empty, Figures, Filters, Money, Page, Scroll, Section, Status, Tabs } from "@/components/bits";
import { MonthNav } from "@/components/month-nav";
import { AddPayment } from "@/components/quick";
import { FormDialog } from "@/components/form";
import { ReviewForm } from "@/components/review";
import { Attachment } from "@/components/history";
import { ImportPanel } from "@/components/import-panel";
import { rejectPayment, verifyPayment } from "@/app/actions";
export const metadata: Metadata = { title: "Payments" };

export default async function Payments({ searchParams }: { searchParams: SP }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const { ctx } = await requireSession("books.view"), q = await params(searchParams), tab = q.get("tab") || "received", pending = await db.paymentSubmission.count({ where: { buildingId: ctx.buildingId, status: "PENDING" } });
  return (
    <Page title={T("Payments")} sub={T("Money received from flats")} actions={can(ctx.role, "payment.record") && <AddPayment />}>
      <Tabs current={tab} items={[{ key: "received", label: T("Received"), href: "/payments" }, { key: "verify", label: T("To verify"), href: "/payments?tab=verify", count: pending }, ...(can(ctx.role, "import.run") ? [{ key: "import", label: "Add many from Excel", href: "/payments?tab=import" }] : [])]} />
      {tab === "verify" ? <Verify buildingId={ctx.buildingId} may={can(ctx.role, "payment.verify")} /> : tab === "import" && can(ctx.role, "import.run") ? <ImportPanel kind="payments" title={T("Add payments from Excel")} text="Useful for entering a whole month at once. Each row becomes a verified payment with its own receipt. Every row is checked before anything is saved." /> : <Received buildingId={ctx.buildingId} q={q} mark={can(ctx.role, "payment.verify")} />}
    </Page>
  );
}
async function Received({ buildingId, q, mark }: { buildingId: string; q: Awaited<ReturnType<typeof params>>; mark: boolean }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const month = q.month() ?? monthStart(today()), method = q.get("method"), flat = q.get("flat"), flag = q.get("flag"), all = await db.payment.findMany({ where: { buildingId, kind: "RECEIPT", paymentDate: { gte: day(month), lte: day(monthEnd(month)) } }, include: { flat: true, receipt: true, account: true }, orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }] });
  const rows = all.filter((p) => (!method || p.method === method) && (!flat || p.flat.number === flat.padStart(3, "0")) && (!flag || p.reviewFlag)), good = rows.filter((p) => p.status === "VERIFIED");
  return <>
    <div className="flex flex-wrap items-end gap-4"><MonthNav month={month} href={(m) => `/payments?month=${m}`} /><Filters clear={method || flat || flag ? `/payments?month=${month.slice(0, 7)}` : undefined}><input type="hidden" name="month" value={month.slice(0, 7)} /><label>{T("Flat")}<input name="flat" defaultValue={flat} className="field !w-24" inputMode="numeric" /></label><label>{T("Method")}<select name="method" defaultValue={method} className="field"><option value="">{T("All")}</option>{Object.entries(METHOD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label><label>{T("Show")}<select name="flag" defaultValue={flag} className="field"><option value="">{T("All")}</option><option value="1">{T("Marked for review")}</option></select></label></Filters><span className="ml-auto max-sm:ml-0"><Downloads href={`/api/reports/payments?from=${month}&to=${monthEnd(month)}`} /></span></div>
    <Section flush>{rows.length ? <ReviewForm entity="Payment" enabled={mark}><Scroll><table className="tbl"><thead><tr>{mark && <th className="w-8 max-sm:hidden"><span className="sr-only">{T("Select")}</span></th>}<th className="max-sm:hidden">{T("Date")}</th><th>{T("Flat")}</th><th>{T("Receipt")}</th><th className="max-sm:hidden">{T("Method")}</th><th className="max-sm:hidden">{T("Reference")}</th><th className="r">{T("Amount")}</th></tr></thead><tbody>{rows.map((p) => <tr key={p.id}>{mark && <td className="max-sm:hidden"><input type="checkbox" name="ids" value={p.id} aria-label={`Select ${p.receipt?.number}`} className="size-5 accent-navy" /></td>}<td className="whitespace-nowrap max-sm:hidden">{fmtDate(p.paymentDate)}</td><td><Link className="link num font-semibold" href={`/flats/${p.flatId}`}>{p.flat.number}</Link><span className="block text-sm text-mute">{p.payerName}</span></td><td><Link className="link whitespace-nowrap" href={`/payments/${p.id}`}>{p.receipt?.number}</Link><span className="block text-sm text-mute sm:hidden">{fmtDate(p.paymentDate)}, {METHOD[p.method]}</span>{p.reviewFlag && <span className="block text-sm text-part">Review: {p.reviewNote || "marked"}</span>}{p.status === "REVERSED" && <span className="block text-sm text-due">Reversed {fmtDate(p.reversedOn)}</span>}</td><td className="max-sm:hidden">{METHOD[p.method]}<span className="block text-sm text-mute">{p.account?.name}</span></td><td className="max-sm:hidden">{p.reference}</td><td className="r"><Money v={p.amount} className={p.status === "REVERSED" ? "text-mute line-through" : ""} /></td></tr>)}</tbody><tfoot><tr className="max-sm:hidden"><td colSpan={mark ? 6 : 5}>{good.length} payment{good.length === 1 ? "" : "s"}</td><td className="r"><Money v={sum(good.map((p) => p.amount))} /></td></tr><tr className="sm:hidden"><td colSpan={2}>{good.length} payment{good.length === 1 ? "" : "s"}</td><td className="r"><Money v={sum(good.map((p) => p.amount))} /></td></tr></tfoot></table></Scroll></ReviewForm> : <Empty>{T("No payments for this month and these filters.")}</Empty>}</Section>
  </>;
}
async function Verify({ buildingId, may }: { buildingId: string; may: boolean }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const [subs, accounts, done] = await Promise.all([db.paymentSubmission.findMany({ where: { buildingId, status: "PENDING" }, include: { flat: { include: { owners: { where: { endedOn: null } } } }, proof: true }, orderBy: { createdAt: "asc" } }), accountOptions(buildingId), db.paymentSubmission.findMany({ where: { buildingId, status: { not: "PENDING" } }, include: { flat: true, payment: { include: { receipt: true } } }, orderBy: { reviewedAt: "desc" }, take: 30 })]);
  const refs = subs.map((s) => normRef(s.reference)).filter((x): x is string => !!x), dup = new Set((await db.payment.findMany({ where: { buildingId, status: "VERIFIED", referenceNorm: { in: refs } }, select: { referenceNorm: true } })).map((p) => p.referenceNorm));
  return <>
    {subs.length ? <div className="grid gap-4 lg:grid-cols-2">{subs.map((s) => <section key={s.id} className="panel p-4">
      <div className="flex items-baseline justify-between gap-3"><h2>Flat {s.flat.number}</h2><b className="num text-xl font-semibold">{inr(s.amount)}</b></div><p className="text-mute">{s.flat.owners[0]?.name}, sent {fmtDateTime(s.createdAt)}{s.attempt > 1 ? `, attempt ${s.attempt}` : ""}</p>
      <Figures className="my-2" rows={[{ label: "Paid on", value: fmtDate(s.paymentDate) }, { label: "Method", value: METHOD[s.method] }, { label: "Reference", value: s.reference || "Not given" }, { label: "Proof", value: s.proof ? <Attachment id={s.proof.id}>Open {s.proof.mime === "application/pdf" ? "PDF" : "photo"}</Attachment> : "Not attached" }, s.notes ? { label: "Note", value: <span className="whitespace-normal">{s.notes}</span> } : null]} />
      {dup.has(normRef(s.reference)) && <p className="mb-3 text-due">{T("This reference number is already on another verified payment.")}</p>}
      {may && <div className="flex gap-2"><FormDialog label={T("Verify")} variant="primary" title={`Verify ${inr(s.amount)} from flat ${s.flat.number}?`} description={T("Check that the money has reached the account. A receipt is then made and the flat's dues go down.")} action={verifyPayment} submit={T("Verify payment")} hidden={{ id: s.id }} fields={[{ name: "accountId", label: "Received in", type: "select", options: accounts, placeholder: "Usual account for this method" }]} /><FormDialog label={T("Reject")} title={T("Reject this payment?")} danger submit={T("Reject")} action={rejectPayment} hidden={{ id: s.id }} fields={[{ name: "reason", label: "Reason, shown to the owner", required: true, placeholder: "For example, the reference is not in the bank statement" }]} /></div>}
    </section>)}</div> : <section className="panel"><Empty>{T("Nothing to verify. Payments sent by owners appear here.")}</Empty></section>}
    {done.length > 0 && <Section title={T("Recently reviewed")} flush><Scroll><table className="tbl"><tbody>{done.map((s) => <tr key={s.id}><td>Flat {s.flat.number}</td><td className="r">{inr(s.amount)}</td><td><Status tone={s.status === "VERIFIED" ? "paid" : "due"}>{s.status === "VERIFIED" ? "Verified" : "Rejected"}</Status></td><td>{s.payment ? <Link className="link" href={`/payments/${s.payment.id}`}>{s.payment.receipt?.number}</Link> : s.rejectionReason}</td><td className="text-mute">{s.reviewedBy}, {s.reviewedAt && fmtDate(iso(s.reviewedAt))}</td></tr>)}</tbody></table></Scroll></Section>}
  </>;
}

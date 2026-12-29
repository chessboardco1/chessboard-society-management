import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { fmtDate, fmtDateTime, iso, today } from "@/lib/dates";
import { METHOD, opts } from "@/lib/labels";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { db, sum } from "@/server/core";
import { accountOptions, flatOptions } from "@/server/lists";
import { Empty, Figures, Money, Page, Section } from "@/components/bits";
import { FormDialog } from "@/components/form";
import { Attachment, History } from "@/components/history";
import { Button } from "@/components/ui/button";
import { correctPayment, editPayment, reversePayment } from "@/app/actions";
export const metadata: Metadata = { title: "Payment" };

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const { ctx } = await requireSession("books.view"), { id } = await params;
  const p = await db.payment.findFirst({ where: { id, buildingId: ctx.buildingId }, include: { flat: true, receipt: true, account: true, proof: true, submission: true, allocations: { include: { bill: true }, orderBy: { createdAt: "asc" } } } });
  if (!p) notFound();
  const live = p.allocations.filter((a) => !a.releasedOn), used = sum(live.map((a) => a.amount)), ok = p.status === "VERIFIED", rec = p.kind === "RECEIPT", [flats, accounts] = await Promise.all([flatOptions(ctx.buildingId), accountOptions(ctx.buildingId)]);
  const name = p.receipt?.number ?? (p.kind === "CREDIT_NOTE" ? "Credit note" : "Opening advance");
  return (
    <Page title={name} sub={<>{inr(p.amount)} from <Link className="link" href={`/flats/${p.flatId}`}>flat {p.flat.number}</Link>, {p.payerName}</>} actions={<>{p.receipt && <Button asChild><a href={`/api/receipts/${p.id}`} target="_blank" rel="noreferrer">{T("Open receipt PDF")}</a></Button>}
      {ok && rec && can(ctx.role, "payment.record") && <FormDialog label={T("Edit reference or proof")} title={T("Edit details")} description={T("The amount, date and flat are fixed. To change those, use Correct.")} action={editPayment} hidden={{ id }} fields={[{ name: "reference", label: "Reference number", value: p.reference ?? "" }, { name: "notes", label: "Notes", value: p.notes ?? "" }, { name: "proof", label: "New proof", type: "file" }, { name: "reason", label: "Reason for the change", required: true }]} />}
      {ok && rec && can(ctx.role, "payment.reverse") && <FormDialog label={T("Correct")} title={`Correct ${name}`} description={T("The wrong entry is reversed and a new one with its own receipt takes its place. Both stay in the records.")} action={correctPayment} submit={T("Save correction")} hidden={{ id }} fields={[{ name: "flatId", label: "Flat", type: "flat", flats, value: p.flatId, required: true }, { name: "amount", label: "Amount", type: "money", required: true, value: p.amount.toFixed(2).replace(/\.00$/, ""), half: true }, { name: "date", label: "Date", type: "date", required: true, value: iso(p.paymentDate), max: today(), half: true }, { name: "method", label: "Method", type: "select", required: true, value: p.method, options: opts(METHOD), half: true }, { name: "reference", label: "Reference", value: p.reference ?? "", half: true }, { name: "accountId", label: "Received in", type: "select", required: true, value: p.accountId ?? "", options: accounts }, { name: "reason", label: "What was wrong", required: true }]} />}
      {ok && can(ctx.role, "payment.reverse") && <FormDialog label={T("Reverse")} title={`Reverse ${name}?`} description={`${inr(p.amount)} is taken back out of the accounts with today's date and the flat's bills become unpaid again.`} danger submit={T("Reverse")} action={reversePayment} hidden={{ id }} fields={[{ name: "reason", label: "Reason", required: true }]} />}</>}>
      {!ok && <p className="rounded-md bg-due-w/50 px-4 py-3">Reversed on {fmtDate(p.reversedOn)}. {p.reversalReason}</p>}
      {p.reviewFlag && <p className="rounded-md bg-part-w/50 px-4 py-3">Marked for review{p.reviewNote ? `: ${p.reviewNote}` : "."}</p>}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section title={T("Details")}><Figures rows={[{ label: "Amount", value: <Money v={p.amount} />, strong: true }, { label: "Date", value: fmtDate(p.paymentDate) }, ...(rec ? [{ label: "Method", value: METHOD[p.method] }, { label: "Reference", value: p.reference ?? "None" }, { label: "Received in", value: p.account?.name ?? "" }, { label: "Proof", value: p.proof ? <Attachment id={p.proof.id}>{T("Open")}</Attachment> : "Not attached" }] : []), p.notes ? { label: "Notes", value: <span className="whitespace-normal">{p.notes}</span> } : null, { label: "Entered by", value: `${p.createdBy}, ${fmtDateTime(p.createdAt)}` }, p.submission ? { label: "Sent by the owner", value: fmtDateTime(p.submission.createdAt) } : null]} /></Section>
        <Section title={T("Used for")} flush>{live.length || used.lt(p.amount) ? <table className="tbl"><tbody>{live.map((a) => <tr key={a.id}><td>{a.bill.title}<span className="block text-sm text-mute">{a.bill.number}, on {fmtDate(a.effectiveOn)}</span></td><td className="r"><Money v={a.amount} /></td></tr>)}{ok && used.lt(p.amount) && <tr><td>{T("Kept as advance")}</td><td className="r"><Money v={p.amount.minus(used)} tone="adv" /></td></tr>}</tbody></table> : <Empty>{T("Not used against any bill.")}</Empty>}</Section>
      </div>
      <Section title={T("Changes")}><History buildingId={ctx.buildingId} ids={[id, ...(p.submission ? [p.submission.id] : [])]} /></Section>
    </Page>
  );
}

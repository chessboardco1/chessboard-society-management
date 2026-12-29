import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { METHOD, SOURCE } from "@/lib/labels";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { openCollections } from "@/server/received";
import { FormDialog } from "@/components/form";
import { Attachment, History } from "@/components/history";
import { Rows, Simple, WhatsApp } from "@/components/simple";
import { Button } from "@/components/ui/button";
import { cancelOther, giveBack, putInCollection } from "@/app/actions";
export const metadata: Metadata = { title: "Add money" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, building } = await requireSession("books.view"), { id } = await params, ok = (p: Parameters<typeof can>[1]) => can(ctx.role, p);
  const [r, open] = await Promise.all([db.otherReceipt.findFirst({ where: { id, buildingId: ctx.buildingId }, include: { flat: { include: { owners: { where: { endedOn: null } } } }, collection: true, account: true } }), openCollections(ctx.buildingId)]);
  if (!r) notFound();
  const live = !r.cancelledOn && !r.returnedOn, who = `${r.payer}${r.flat ? `, flat ${r.flat.number}` : ""}`, line = "flex flex-wrap items-center justify-between gap-3 px-5 py-4", movable = ok("payment.record") && !r.cancelledOn && !r.collection?.closedOn && (open.length > 0 || r.collection);
  const facts: [string, React.ReactNode][] = [["For", r.purpose], ["Kind", SOURCE[r.source]], ["Date", fmtDate(r.receivedOn)], ["How", `${METHOD[r.method]}${r.reference ? `, ${r.reference}` : ""}`], ["Received in", r.account.name], ...(r.collection ? [["Collection", <Link key="c" className="link" href={`/collections/${r.collection.id}`}>{r.collection.title}</Link>] as [string, React.ReactNode]] : []), ...(r.proofFileId ? [["Photo", <Attachment key="p" id={r.proofFileId}>Open</Attachment>] as [string, React.ReactNode]] : []), ...(r.notes ? [["Note", r.notes] as [string, React.ReactNode]] : []), ["Receipt", r.number], ["Entered by", `${r.createdBy}, ${fmtDateTime(r.createdAt)}`]];
  return (
    <Simple title={inr(r.amount)} sub={<span className="text-xl text-ink">from {who}</span>}>
      {r.cancelledOn && <p className="rounded-md bg-due-w/50 px-4 py-3 text-lg">Cancelled on {fmtDate(r.cancelledOn)}: {r.cancelReason}</p>}
      {r.returnedOn && <p className="rounded-md bg-paid-w/50 px-4 py-3 text-lg">Given back on {fmtDate(r.returnedOn)}</p>}
      <Rows>{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-6 px-5 py-3 text-lg"><span className="shrink-0 text-mute">{k}</span><span className="min-w-0 break-words text-right">{v}</span></div>)}</Rows>
      <div className="grid gap-3 sm:grid-cols-2"><Button asChild variant="outline" className="h-14 text-lg"><a href={`/api/receipts/other/${id}`} target="_blank" rel="noreferrer">Open the receipt</a></Button>{live && <WhatsApp className="!h-14 text-lg" mobile={r.flat?.owners[0]?.mobile} text={`Received ${inr(r.amount)} from ${who}, for ${r.purpose}, on ${fmtDate(r.receivedOn)}. Receipt ${r.number}. Thank you. ${building.name}`}>Send receipt</WhatsApp>}</div>
      {((live && ok("payment.reverse")) || movable) && <Rows title="Change something">
        {live && r.source === "DEPOSIT" && ok("payment.reverse") && <div className={line}><span className="text-lg">Return the deposit</span><FormDialog label="Give back" variant="primary" title={`Give ${inr(r.amount)} back to ${r.payer}?`} description={`The money goes out of ${r.account.name} with today's date.`} action={giveBack} hidden={{ id }} fields={[]} submit="Yes, it is given back" /></div>}
        {movable && <div className={line}><span className="text-lg">{r.collection ? "Move to another collection" : "Show it in a collection"}</span><FormDialog label={r.collection ? "Move" : "Choose"} title="Which collection is it for?" description="No money moves. It is only shown on that page." action={putInCollection} hidden={{ kind: "received", id }} submit="Save" fields={[{ name: "collectionId", label: "Collection", type: "select", value: r.collectionId ?? "", placeholder: "None", options: open.map((c) => ({ value: c.id, label: c.title })) }]} /></div>}
        {live && ok("payment.reverse") && <div className={line}><span className="text-lg">This was entered by mistake</span><FormDialog label="Cancel it" title={`Cancel receipt ${r.number}?`} description={`${inr(r.amount)} is taken back out of the account with today's date. The record stays. Then enter it again correctly.`} danger submit="Cancel this receipt" action={cancelOther} hidden={{ id }} fields={[{ name: "reason", label: "What was wrong?", required: true }]} /></div>}
      </Rows>}
      <section><h2 className="mb-2">Changes</h2><History buildingId={ctx.buildingId} ids={[id]} /></section>
    </Simple>
  );
}

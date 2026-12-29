import Link from "next/link";
import { can } from "@/lib/permissions";
import { fmtDate, today } from "@/lib/dates";
import { METHOD } from "@/lib/labels";
import { inr } from "@/lib/money";
import { db, type Ctx } from "@/server/core";
import { flatPositions } from "@/server/positions";
import { askMessage, owedItems } from "@/server/collections";
import { owedWhat } from "@/lib/lang-message";
import { ActionButton, FormDialog } from "./form";
import { RowLink, Rows, Simple, WhatsApp } from "./simple";
import { Button } from "./ui/button";
import { OwnerPhoto, OwnerPhotoButton } from "./owner-photo";
import { applyAdvance, saveNames } from "@/app/actions";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
export async function FlatSimple({ ctx, id }: { ctx: Ctx; id: string }) {
  const lang = await currentLang(), T = (x: string) => t(lang, x);
  const ok = (x: Parameters<typeof can>[1]) => can(ctx.role, x), [f, [p], owed, pays, b, gave] = await Promise.all([
    db.flat.findUniqueOrThrow({ where: { id }, include: { owners: { where: { endedOn: null } }, submissions: { where: { status: "PENDING" } } } }), flatPositions(ctx.buildingId, today(), { flatId: id }), owedItems(ctx.buildingId, id),
    db.payment.findMany({ where: { flatId: id, kind: "RECEIPT", status: "VERIFIED" }, include: { allocations: { where: { releasedOn: null }, include: { bill: { select: { title: true } } } } }, orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }], take: 12 }), db.building.findUniqueOrThrow({ where: { id: ctx.buildingId } }), db.otherReceipt.findMany({ where: { flatId: id, cancelledOn: null }, orderBy: { receivedOn: "desc" } })]);
  const o = f.owners[0], net = p.outstanding.minus(p.advance), items = owed.get(id) ?? [];
  const edit = ok("flats.edit") && <FormDialog label={o ? T("Change") : T("Add name")} title={`Flat ${f.number}`} action={saveNames} hidden={{ flat: id }} fields={[{ name: `name-${id}`, label: T("Owner's name"), required: true, value: o?.name ?? "" }, { name: `mobile-${id}`, label: T("Mobile number"), type: "tel", value: o?.mobile ?? "" }]} />;
  return (
    <Simple title={`Flat ${f.number}`}>
      <div className="flex flex-wrap items-center justify-between gap-4"><div className="flex min-w-0 items-center gap-4 sm:gap-5"><OwnerPhoto fileId={o?.photoFileId} name={o?.name} /><div className="min-w-0"><p className="text-xl">{o?.name ?? <span className="text-mute">{T("No name yet")}</span>}{o?.mobile && <a href={`tel:${o.mobile}`} className="num block text-lg text-adv">{o.mobile}</a>}</p>{o && ok("flats.edit") && <div className="mt-2"><OwnerPhotoButton flatId={id} name={o.name} hasPhoto={!!o.photoFileId} T={T} /></div>}</div></div>{edit}</div>
      {f.submissions.length > 0 && <Rows><RowLink strong href={ok("payment.verify") ? "/check" : "/payments?tab=verify"} title={T("This flat says it has paid")} note={T("Check the bank, then accept")} /></Rows>}
      <section className="border-y py-5">{net.gt(0) ? <><p className="text-lg text-mute">{T("Has to pay")}</p><p className="num text-[3rem] font-semibold leading-none tracking-[-0.02em] text-due">{inr(net)}</p></> : p.advance.gt(0) ? <><p className="text-lg text-mute">{T("Has paid ahead")}</p><p className="num text-[3rem] font-semibold leading-none tracking-[-0.02em] text-adv">{inr(net.negated())}</p></> : <p className="text-[2.2rem] font-semibold leading-none text-paid">{T("Nothing to pay")}</p>}</section>
      {(ok("payment.record") || net.gt(0)) && <div className="grid gap-3 sm:grid-cols-2">{ok("payment.record") && <Button asChild className="h-16 !text-xl"><Link href={`/receive?flat=${id}`}>{T("Money received")}</Link></Button>}{net.gt(0) && <WhatsApp className="!h-16 !text-xl" mobile={o?.mobile} text={askMessage({ lang, owner: o?.name ?? null, number: f.number, building: b.name, what: owedWhat(lang, items, p.advance.gt(0) ? p.advance : null), due: net.toFixed(2), pay: b.paymentInstructions })}>{T("Remind")}</WhatsApp>}</div>}
      {items.length > 0 && <Rows title={T("Not paid yet")}>{items.map((i) => <div key={i.billId} className="flex justify-between gap-4 px-5 py-3 text-lg"><span>{i.title}</span><span className="num font-semibold">{inr(i.due)}</span></div>)}{p.advance.gt(0) && <div className="flex flex-wrap items-center justify-between gap-3 bg-adv-w/40 px-5 py-3 text-lg"><span>{inr(p.advance)} {T("paid ahead is lying with the society")}</span>{ok("payment.record") && <ActionButton action={applyAdvance} data={{ flatId: id }}>{T("Use it for these")}</ActionButton>}</div>}</Rows>}
      {/* Payments, donations and deposits from this flat, newest first: one list of who paid what. */}
      <Rows title={T("Payments")}>{[
        ...pays.map((x) => ({ key: `p-${x.id}`, date: x.paymentDate, href: `/payments/${x.id}`, what: [...new Set(x.allocations.map((a) => a.bill.title.replace(/ maintenance bill$/, " maintenance")))].join(", ") || METHOD[x.method], note: fmtDate(x.paymentDate), amount: x.amount })),
        ...gave.map((x) => ({ key: `g-${x.id}`, date: x.receivedOn, href: `/received/${x.id}`, what: x.purpose, note: x.returnedOn ? `${fmtDate(x.receivedOn)}. ${T("Given back on")} ${fmtDate(x.returnedOn)}` : fmtDate(x.receivedOn), amount: x.amount })),
      ].sort((a, b) => b.date.getTime() - a.date.getTime()).map((x) => <RowLink key={x.key} href={x.href} title={x.what} note={x.note} value={inr(x.amount)} />)}{pays.length + gave.length === 0 && <p className="px-5 py-6 text-center text-lg text-mute">{T("No payment yet.")}</p>}</Rows>
      <p><Link href={`/flats/${id}?tab=ledger`} className="link text-lg">{T("Full details, vehicles, own rate and new owner")}</Link></p>
    </Simple>
  );
}

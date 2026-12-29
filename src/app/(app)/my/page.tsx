import Link from "next/link";
import type { Metadata } from "next";
import { fmtDate, today } from "@/lib/dates";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { db, type Ctx } from "@/server/core";
import { owedItems } from "@/server/collections";
import { flatPositions } from "@/server/positions";
import { params, type SP } from "@/server/lists";
import { Empty, Page, Section, Tabs } from "@/components/bits";
import { BillsTable, LedgerSummary, LedgerTable } from "@/components/ledger";
import { FlatChoice, chooseFlat } from "@/components/flat-choice";
import { Button } from "@/components/ui/button";
import { RowLink, Rows, Simple } from "@/components/simple";
import { BookOpenText, Megaphone, Plus, Receipt } from "lucide-react";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import { NoticeBoard } from "@/components/notice-board";
import { BuildingBoard } from "@/components/building-board";
import { ClaimsBoard } from "@/components/claims-board";
import { DonationsBoard } from "@/components/donations-board";
export const metadata: Metadata = { title: "My flat" };
export default async function My({ searchParams }: { searchParams: SP }) {
  const { ctx, flats, user } = await requireSession(), q = await params(searchParams), lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  if (!flats.length) return <Page title={`Welcome, ${user.name}`}><BuildingBoard buildingId={ctx.buildingId} T={T} /><section className="panel"><Empty>{T("Your login is not linked to a flat yet. Ask the society administrator to link it.")} {T("You can still read the")} <Link className="link" href="/society">{T("society accounts")}</Link> {T("and")} <Link className="link" href="/notices">{T("notices")}</Link>.</Empty></section></Page>;
  const flat = chooseFlat(flats, q.get("flat")), tab = q.get("tab");
  if (tab || q.get("from") || q.get("page")) return <Full flat={flat} q={q} tab={tab || "ledger"} ctx={ctx} />;
  const [[p], b, subs, notice, owed, pays, gave] = await Promise.all([
    flatPositions(ctx.buildingId, today(), { flatId: flat.id }), db.building.findUniqueOrThrow({ where: { id: ctx.buildingId } }), db.paymentSubmission.findMany({ where: { flatId: flat.id, userId: ctx.userId, status: { not: "VERIFIED" } }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.announcement.findFirst({ where: { buildingId: ctx.buildingId, archived: false }, orderBy: [{ pinned: "desc" }, { createdAt: "desc" }] }), owedItems(ctx.buildingId, flat.id), db.payment.findMany({ where: { flatId: flat.id, kind: "RECEIPT", status: "VERIFIED" }, include: { receipt: true }, orderBy: { paymentDate: "desc" }, take: 6 }), db.otherReceipt.findMany({ where: { flatId: flat.id, cancelledOn: null }, orderBy: { receivedOn: "desc" }, take: 6 })]);
  const net = p.outstanding.minus(p.advance), items = owed.get(flat.id) ?? [];
  return (
    <Simple title={`Flat ${flat.number}`} sub={<span className="text-lg">{p.owner ?? user.name}</span>}>
      <FlatChoice flats={flats} current={flat.id} base="/my" />
      <NoticeBoard buildingId={ctx.buildingId} T={T} />
      <BuildingBoard buildingId={ctx.buildingId} T={T} />
      <ClaimsBoard buildingId={ctx.buildingId} T={T} />
      <DonationsBoard buildingId={ctx.buildingId} T={T} />
      <section className="panel p-5">{net.gt(0) ? <><p className="text-lg text-mute">{T("You have to pay")}</p><p className="num text-[3.2rem] font-semibold leading-none tracking-[-0.02em]">{inr(net)}</p>{p.overdue.gt(0) && <p className="mt-2 text-lg text-due">{T("The last date has passed")}</p>}</> : p.advance.gt(0) ? <><p className="text-lg text-mute">{T("You have paid ahead")}</p><p className="num text-[3.2rem] font-semibold leading-none tracking-[-0.02em] text-adv">{inr(net.negated())}</p></> : <p className="text-[2.4rem] font-semibold leading-none text-paid">{T("Nothing to pay")}</p>}</section>
      {subs.map((s) => <p key={s.id} className={s.status === "PENDING" ? "rounded-md bg-part-w/50 px-4 py-3 text-lg" : "rounded-md bg-due-w/50 px-4 py-3 text-lg"}>{s.status === "PENDING" ? `You told us you paid ${inr(s.amount)} on ${fmtDate(s.paymentDate)}. The treasurer is checking it.` : <>Your payment of {inr(s.amount)} was not accepted: {s.rejectionReason} <Link className="link" href={`/my/pay?flat=${flat.number}&fix=${s.id}`}>{T("Correct it")}</Link></>}</p>)}
      {items.length > 1 || (items.length === 1 && net.gt(0)) ? <Rows title={T("What it is for")}>{items.map((i) => <div key={i.billId} className="flex justify-between gap-4 px-5 py-3 text-lg"><span>{i.title}</span><span className="num font-semibold">{inr(i.due)}</span></div>)}{p.advance.gt(0) && <div className="flex justify-between gap-4 px-5 py-3 text-lg"><span>{T("Less what you paid ahead")}</span><span className="num font-semibold">{inr(p.advance.negated())}</span></div>}</Rows> : null}
      {net.gt(0) && b.paymentInstructions && <section className="panel p-5"><h2>{T("How to pay")}</h2><p className="mt-1 whitespace-pre-line text-lg">{b.paymentInstructions}</p></section>}
      <div className="grid gap-3 sm:grid-cols-2">
      <Button asChild className="h-16 !text-xl" variant={net.gt(0) ? "primary" : "outline"}><Link href={`/my/pay?flat=${flat.number}`}>{T("I have paid")}</Link></Button>
      <Button asChild className="h-16 !text-xl" variant="outline"><Link href="/my/spend/new"><Plus className="!size-6" />{T("Add spend")}</Link></Button>
      </div>
      <Rows><RowLink href="/my/spend" icon={<Receipt />} title={T("My spends")} note={T("Things you paid for, and their claims")} /><RowLink href="/society" icon={<BookOpenText />} title={T("Society account")} note={T("What came in and where it went")} />{notice && <RowLink href="/notices" icon={<Megaphone />} title={notice.title} note={`Notice, ${fmtDate(notice.createdAt)}`} />}</Rows>
      {pays.length > 0 && <Rows title={T("My receipts")}>{pays.map((x) => <a key={x.id} href={`/api/receipts/${x.id}`} target="_blank" rel="noreferrer" className="row"><span className="flex-1 text-lg">{fmtDate(x.paymentDate)}<span className="block text-base text-mute">{T("Receipt")} {x.receipt?.number}</span></span><span className="num text-lg font-semibold">{inr(x.amount)}</span></a>)}</Rows>}
      {gave.length > 0 && <Rows title={T("Deposits and donations")}>{gave.map((x) => <a key={x.id} href={`/api/receipts/other/${x.id}`} target="_blank" rel="noreferrer" className="row"><span className="flex-1 text-lg">{x.purpose}<span className="block text-base text-mute">{x.returnedOn ? `Given back on ${fmtDate(x.returnedOn)}` : `${fmtDate(x.receivedOn)}, receipt ${x.number}`}</span></span><span className="num text-lg font-semibold">{inr(x.amount)}</span></a>)}</Rows>}
      <p><Link href={`/my?flat=${flat.number}&tab=ledger`} className="link text-lg">{T("My full account")}</Link></p>
    </Simple>
  );
}
async function Full({ flat, q, tab, ctx }: { flat: { id: string; number: string }; q: Awaited<ReturnType<typeof params>>; tab: string; ctx: Ctx }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const [p] = await flatPositions(ctx.buildingId, today(), { flatId: flat.id }), base = `/my?flat=${flat.number}`;
  return (
    <Page title={`Flat ${flat.number}, full account`}>
      <Section title={T("Your account so far")}><LedgerSummary flatId={flat.id} p={p} /></Section>
      <Tabs current={tab} items={[{ key: "ledger", label: T("All entries"), href: `${base}&tab=ledger` }, { key: "bills", label: T("Bills"), href: `${base}&tab=bills` }]} />
      {tab === "bills" ? <BillsTable flatId={flat.id} q={q} clear={`${base}&tab=bills`} keep={{ flat: flat.number, tab: "bills" }} /> : <LedgerTable flatId={flat.id} q={q} clear={`${base}&tab=ledger`} keep={{ flat: flat.number, tab: "ledger" }} />}
    </Page>
  );
}

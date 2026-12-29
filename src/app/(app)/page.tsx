import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ArrowDownLeft, ArrowUpRight, BookOpenText, CircleAlert, HandCoins, Plus } from "lucide-react";
import { can } from "@/lib/permissions";
import { fmtDate, fmtMonth, monthStart, today } from "@/lib/dates";
import { billTitleL } from "@/lib/lang-dates";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { db, sum, ZERO } from "@/server/core";
import { accountBalances } from "@/server/funds";
import { collections, maintenanceOf } from "@/server/collections";
import { flatPositions } from "@/server/positions";
import { windowsOf } from "@/server/lists";
import { Money } from "@/components/bits";
import { NoticeBoard } from "@/components/notice-board";
import { ClaimsBoard } from "@/components/claims-board";
import { DonationsBoard } from "@/components/donations-board";
import { Elevation, Key } from "@/components/elevation";
import { ActionButton } from "@/components/form";
import { Progress, RowLink, Rows } from "@/components/simple";
import { Button } from "@/components/ui/button";
import { generateBills } from "@/app/actions";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
export const metadata: Metadata = { title: "Home" };

export default async function Home() {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const { ctx } = await requireSession(), id = ctx.buildingId, now = today(), month = monthStart(now), ok = (p: Parameters<typeof can>[1]) => can(ctx.role, p);
  if (!ok("books.view")) redirect("/my");
  const ready = await db.maintenanceRule.count({ where: { buildingId: id, type: "MAINTENANCE" } });
  if (!ready && ok("settings.manage")) redirect("/start");
  const [accounts, pos, m, open, recent, verify, approve] = await Promise.all([
    accountBalances(id), flatPositions(id, now), maintenanceOf(id, month), collections(id),
    db.financialTransaction.findMany({ where: { buildingId: id, type: { notIn: ["TRANSFER_IN", "TRANSFER_OUT"] } }, include: { expensePayment: { include: { expense: true } } }, orderBy: { seq: "desc" }, take: 8 }),
    ok("payment.verify") ? db.paymentSubmission.count({ where: { buildingId: id, status: "PENDING" } }) : 0, ok("expense.approve") ? db.expense.count({ where: { buildingId: id, status: "PENDING_APPROVAL" } }) : 0,
  ]);
  const bal = (cash: boolean) => sum(accounts.filter((a) => (a.type === "CASH") === cash).map((a) => a.balance)), bank = bal(false), cash = bal(true);
  const money = (c: { received?: typeof ZERO; spent?: typeof ZERO; left?: typeof ZERO }) => c.received && (c.received.gt(0) || c.spent!.gt(0)) ? [T("Received {amount}", { amount: inr(c.received) }), c.spent!.gt(0) ? T("spent {amount}", { amount: inr(c.spent!) }) : "", c.spent!.gt(0) ? (c.left!.isNegative() ? T("short by {amount}", { amount: inr(c.left!.abs()) }) : T("{amount} left", { amount: inr(c.left!) })) : ""].filter(Boolean).join(", ") : null;
  const owing = pos.map((p) => p.outstanding.minus(p.advance)).filter((n) => n.gt(0));
  const line = (c: { got: typeof ZERO; asked: typeof ZERO; flats: number; paidFlats: number; amount?: typeof ZERO | null; received?: typeof ZERO; spent?: typeof ZERO; left?: typeof ZERO; others?: typeof ZERO }) => c.amount === null ? <>{money(c) ?? T("Nothing received yet")}</> : <>{c.received && (c.spent!.gt(0) || c.others!.gt(0)) && <span className="block text-ink">{money(c)}</span>}{T("{paid} of {flats} flats paid", { paid: c.paidFlats, flats: c.flats })}{c.asked.gt(c.got) ? T(", {amount} to come", { amount: inr(c.asked.minus(c.got)) }) : ""}<Progress got={c.got.toNumber()} of={c.asked.toNumber()} label={T("{paid} of {flats} flats paid", { paid: c.paidFlats, flats: c.flats })} /></>;
  return (
    <div className="grid items-stretch gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]">
      <div className="flex min-w-0 flex-col gap-7">
        <NoticeBoard buildingId={ctx.buildingId} T={T} />
        <section className="panel p-5"><p className="text-lg text-mute">{T("The society has")}</p><p className="num text-[3rem] font-semibold leading-none tracking-[-0.02em]">{inr(bank.plus(cash))}</p><p className="mt-2 text-lg">{T("{bank} in the bank, {cash} in cash", { bank: inr(bank), cash: inr(cash) })}</p></section>
        {(verify > 0 || approve > 0) && <Rows>{verify > 0 && <RowLink strong href="/check" icon={<CircleAlert />} title={verify === 1 ? "An owner says they have paid" : `${verify} owners say they have paid`} note="Check the bank, then accept" />}{approve > 0 && <RowLink strong href="/check" icon={<CircleAlert />} title={approve === 1 ? "1 expense needs your OK" : `${approve} expenses need your OK`} />}</Rows>}
        {ok("payment.record") && <div className="grid gap-3 sm:grid-cols-2">
          <Button asChild className="h-20 !text-xl"><Link href="/receive"><ArrowDownLeft className="!size-7" />{T("Add money")}</Link></Button>
          <Button asChild variant="outline" className="h-20 !text-xl"><Link href="/spend"><ArrowUpRight className="!size-7" />{T("Add expense")}</Link></Button>
        </div>}
        <Rows title={T("Collections")}>
          {m.flats > 0 ? <RowLink href="/collections/maintenance" title={billTitleL(lang, `${fmtMonth(month)} maintenance`)} note={line(m)} /> : ready > 0 && <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><span className="text-lg font-medium">{fmtMonth(month)} maintenance<span className="block text-base font-normal text-mute">Not started yet</span></span>{ok("bills.generate") && <ActionButton action={generateBills} data={{ month: month.slice(0, 7) }}>Start it now</ActionButton>}</div>}
          {open.map((c) => <RowLink key={c.id} href={`/collections/${c.id}`} title={c.title} note={line(c)} />)}
          {ok("bills.generate") && <Link href="/collections/new" className="row text-lg font-medium text-adv"><Plus className="size-6" />{T("New collection")}<span className="ml-auto text-base font-normal text-mute max-sm:hidden">Deposit, festival, solar, anything</span></Link>}
        </Rows>
        <Rows>
          <RowLink href="/reminders" icon={<HandCoins />} title={T("Who has not paid")} note={owing.length ? `${owing.length} flat${owing.length > 1 ? "s" : ""}` : "Everyone has paid"} value={owing.length ? inr(sum(owing)) : undefined} />
          <RowLink href="/society" icon={<BookOpenText />} title={T("Monthly account")} note={T("What came in and where it went")} />
        </Rows>
        <ClaimsBoard buildingId={ctx.buildingId} T={T} />
        <DonationsBoard buildingId={ctx.buildingId} T={T} />
      </div>
      <div className="flex min-w-0 flex-col gap-7">
        <section className="flex flex-1 flex-col"><div className="mb-2 flex items-end justify-between gap-3"><h2>{T("Tap a flat to open it")}</h2></div><div className="panel flex flex-1 flex-col justify-center p-5"><Elevation windows={windowsOf(pos)} T={T} /><Key T={T} /></div></section>
        {recent.length > 0 && <Rows title={T("Latest entries")}><div tabIndex={0} className="max-h-[24rem] divide-y overflow-y-auto overscroll-contain">{recent.map((x) => { const e = x.expensePayment?.expense, inside = <><span className="min-w-0 flex-1">{e ? e.description : x.description}<span className="block text-mute">{fmtDate(x.date)}</span></span><Money v={x.amount} tone={x.amount.gt(0) ? "paid" : undefined} className="text-lg font-semibold" /></>, href = x.paymentId ? `/payments/${x.paymentId}` : e ? `/expenses/${e.id}` : x.otherReceiptId ? `/received/${x.otherReceiptId}` : null; return href ? <Link key={x.id} href={href} className="row">{inside}</Link> : <div key={x.id} className="row hover:!bg-paper">{inside}</div>; })}</div></Rows>}
      </div>
    </div>
  );
}

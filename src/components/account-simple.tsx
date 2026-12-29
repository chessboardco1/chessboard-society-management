import Link from "next/link";
import { can } from "@/lib/permissions";
import { fmtDate, fmtDateTime, fmtMonth, monthEnd, monthStart, today } from "@/lib/dates";
import { inr } from "@/lib/money";
import type { Ctx } from "@/server/core";
import { db, day, sum, ZERO } from "@/server/core";
import { monthMoney } from "@/server/start";
import { monthStatement } from "@/server/reports/statement";
import { cameIn, collections } from "@/server/collections";
import { Attachment } from "./history";
import { FormDialog } from "./form";
import { MonthNav } from "./month-nav";
import { RowLink, Rows, Simple, WhatsApp } from "./simple";
import { Button } from "./ui/button";
import { publishReport } from "@/app/actions";
import { currentLang } from "@/server/lang";
import { t as translate } from "@/lib/lang";
import { billTitleL } from "@/lib/lang-dates";

/** The month on one page: had, came in, went out, have now. */
export async function AccountSimple({ ctx, month }: { ctx: Ctx; month: string }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => translate(lang, x, v);
  const id = ctx.buildingId, staff = can(ctx.role, "books.view"), m = month.slice(0, 7), now = month === monthStart(today());
  const [b, s, t, pub, came, open, done] = await Promise.all([
    db.building.findUniqueOrThrow({ where: { id } }), monthStatement(id, month), monthMoney(id, month), db.monthlyReport.findFirst({ where: { buildingId: id, period: day(month) }, orderBy: { version: "desc" } }),
    cameIn(id, month), collections(id), collections(id, true),
  ]);
  for (const [k, v] of came) if (v.isZero()) came.delete(k);
  const owing = sum(s.flats.map((f) => f.outstanding.minus(f.advance)).filter((n) => n.gt(0)));
  const c = s.cash, had = c.opening.plus(c.introduced), names = staff || b.ownersSeeVendorNames, bills = staff || b.ownersSeeExpenseBills;
  const big = (label: string, v: typeof ZERO, sign = "") => <div className="flex items-baseline justify-between gap-4 px-5 py-3.5 text-xl"><span>{label}</span><span className="num font-semibold">{sign}{inr(v)}</span></div>;
  const text = `${b.name}, account of ${fmtMonth(month)}\nHad: ${inr(had)}\nReceived: ${inr(c.received)}\nSpent: ${inr(c.paid)}\n${now ? "Have now" : "Had at the end"}: ${inr(c.closing)}\nStill to come from flats: ${inr(owing)}`;
  return (
    <Simple title={staff ? T("Monthly account") : T("Society account")} sub={pub && !now ? `Shown to owners on ${fmtDateTime(pub.publishedAt)}` : now ? T("This month is still going on") : undefined}>
      <MonthNav month={month} href={(x) => `/society?month=${x}`} />
      <div className="panel divide-y">{big(T("The society had"), had)}{big(T("Money received"), c.received, "+ ")}{big(T("Money spent"), c.paid, "− ")}<div className="flex items-baseline justify-between gap-4 bg-navy px-5 py-4 text-2xl text-white"><span>{now ? T("Has now") : T("Had at the end")}</span><b className="num font-semibold">{inr(c.closing)}</b></div></div>
      <p className="-mt-3 text-mute">{T("{bank} in the bank, {cash} in cash. Flats still have to pay {owing}.", { bank: inr(c.closingBank), cash: inr(c.closingCash), owing: inr(owing) })}{c.introduced.isZero() ? "" : T(" The first figure includes {amount} entered when this app was started.", { amount: inr(c.introduced) })}</p>
      {came.size > 0 && <Rows title={T("What came in")}>{[...came].map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-5 py-3 text-lg"><span>{k}</span><span className="num font-semibold">{inr(v)}</span></div>)}</Rows>}
      <Rows title={T("Where it went")}>{t.out.length ? t.out.map((x) => { const e = x.expensePayment?.expense, main = <span className="min-w-0 flex-1 text-lg">{e?.description ?? x.description}<span className="block text-base text-mute">{fmtDate(x.date)}{e && e.category.name !== e.description ? `, ${e.category.name}` : ""}{names && e?.vendor ? `, ${e.vendor.name}` : ""}{e?.collection ? `, for ${e.collection.title}` : ""}{x.amount.gt(0) ? ". Taken back" : ""}</span></span>; return <div key={x.id} className="flex items-center gap-4 px-5 py-3">{staff && e ? <Link href={`/expenses/${e.id}`} className="flex min-w-0 flex-1 hover:underline">{main}</Link> : main}{bills && e?.billFileId && <Attachment id={e.billFileId}>{T("Bill")}</Attachment>}<span className="num text-lg font-semibold">{inr(x.amount.negated())}</span></div>; }) : <p className="px-5 py-6 text-center text-lg text-mute">{T("Nothing was spent this month.")}</p>}</Rows>
      {open.length + done.length > 0 && <Rows title={T("Collections and events")}>{open.map((c) => <RowLink key={c.id} href={`/collections/${c.id}`} title={billTitleL(lang, c.title)} note={T("Received {amount}, spent {spent}", { amount: inr(c.received), spent: inr(c.spent) })} />)}{done.length > 0 && <RowLink href="/collections" title={T("Finished ones")} note={T("{n} so far", { n: done.length })} />}</Rows>}
      <div className="grid gap-3 sm:grid-cols-2"><Button asChild variant="outline" className="h-14 text-lg"><a href={`/api/reports/monthly?month=${m}&audience=owners&format=pdf`} download>{T("Download as PDF")}</a></Button>{staff && <WhatsApp text={text} className="!h-14 text-lg">{T("Share on WhatsApp")}</WhatsApp>}</div>
      {can(ctx.role, "reports.publish") && !now && !pub && <div className="flex flex-wrap items-center justify-between gap-3 border-y py-4"><span className="text-lg">{T("Is this month complete?")}</span><FormDialog label={T("Yes, tell the owners")} title={`Tell owners that ${fmtMonth(month)} is ready?`} description={T("Everyone with a login gets a message in the app.")} action={publishReport} hidden={{ month: m }} submit={T("Tell them")} fields={[{ name: "notes", label: T("A few words from the committee"), type: "textarea" }, { name: "closeBooks", label: T("Also lock this month"), type: "checkbox", hint: T("Nobody can then add or change entries in it") }]} /></div>}
      {pub?.notes && <p className="whitespace-pre-line border-y py-4 text-lg">{pub.notes}</p>}
      <p><Link href={`/society?month=${m}&more=1`} className="link text-lg">{T("See charts and full details")}</Link></p>
    </Simple>
  );
}

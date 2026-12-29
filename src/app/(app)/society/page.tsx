import { currentLang } from "@/server/lang";
import { t as translate } from "@/lib/lang";
import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { addMonths, finYear, fmtDate, fmtDateTime, fmtMonth, iso, monthEnd, monthStart, today } from "@/lib/dates";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { day, db, sum } from "@/server/core";
import { monthStatement, statement, trend } from "@/server/reports/statement";
import { params, type SP } from "@/server/lists";
import { Downloads, Empty, Figures, Filters, Money, Page, Scroll, Section } from "@/components/bits";
import { MonthNav } from "@/components/month-nav";
import { MoneyChart, RankBars } from "@/components/charts";
import { Attachment } from "@/components/history";
import { AccountSimple } from "@/components/account-simple";
import Link from "next/link";
export const metadata: Metadata = { title: "Society accounts" };

/** What every owner may see: where the society's money came from and where it went. No other flat is named here. */
export default async function Page_({ searchParams }: { searchParams: SP }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => translate(lang, x, v);
  const { ctx } = await requireSession(), q = await params(searchParams);
  return q.get("more") || q.get("category") ? <Full searchParams={searchParams} /> : <AccountSimple ctx={ctx} month={q.month() ?? monthStart(today())} />;
}
async function Full({ searchParams }: { searchParams: SP }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => translate(lang, x, v);
  const { ctx } = await requireSession(), q = await params(searchParams), id = ctx.buildingId, now = today(), month = q.month() ?? monthStart(now), end = monthEnd(month), cat = q.get("category"), yearStart = `${finYear(month).slice(0, 4)}-04-01`;
  const [b, s, t, year, pub, exp] = await Promise.all([db.building.findUniqueOrThrow({ where: { id } }), monthStatement(id, month), trend(id, month, 12), statement(id, yearStart, end), db.monthlyReport.findFirst({ where: { buildingId: id, period: day(month) }, orderBy: { version: "desc" } }),
    db.expense.findMany({ where: { buildingId: id, status: { in: ["APPROVED", "PAID", "REVERSED"] }, OR: [{ expenseDate: { gte: day(month), lte: day(end) } }, { reversedOn: { gte: day(month), lte: day(end) } }] }, include: { category: true, vendor: true, payments: { where: { reversedOn: null } } }, orderBy: { expenseDate: "asc" } })]);
  const staff = can(ctx.role, "books.view"), names = staff || b.ownersSeeVendorNames, bills = staff || b.ownersSeeExpenseBills, c = s.cash, before = t.find((x) => x.month === addMonths(month, -1));
  // An expense counts in its own month; one reversed later is taken off in the month of the reversal.
  const lines = exp.flatMap((e) => { const inMonth = iso(e.expenseDate) >= month && iso(e.expenseDate) <= end, off = !!e.reversedOn && iso(e.reversedOn) >= month && iso(e.reversedOn) <= end; return inMonth && off ? [] : [{ e, amount: inMonth ? e.amount : e.amount.negated(), off: !inMonth }]; }), shown = lines.filter((l) => !cat || l.e.category.name === cat);
  return (
    <Page title={T("Society accounts")} sub={pub ? `Report published ${fmtDateTime(pub.publishedAt)}` : month === monthStart(now) ? "This month is still running, so the figures will change." : "Live figures. The report for this month is not published yet."} actions={<><MonthNav month={month} href={(m) => `/society?more=1&month=${m}`} /><Downloads href={`/api/reports/monthly?month=${month.slice(0, 7)}&audience=owners`} formats={["pdf", "xlsx"]} /></>}>
      <Link href={`/society?month=${month.slice(0, 7)}`} className="link">{T("Back to the short account")}</Link>
      {pub?.notes && <p className="panel max-w-3xl whitespace-pre-line p-5">{pub.notes}</p>}
      <section className="panel p-5 sm:p-7"><h2 className="mb-1">{fmtMonth(month)} at a glance</h2>
        <div className="grid gap-x-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="text-lg"><Figures rows={[{ label: T("The society had"), value: <Money v={c.opening} />, hint: `on 1 ${fmtMonth(month)}` }, c.introduced.isZero() ? null : { label: T("Balances brought into this system"), value: <Money v={c.introduced} /> }, { label: T("Flats paid"), value: <Money v={c.collected} /> }, { label: T("Other money came in"), value: <Money v={c.otherCollected} /> }, { label: T("It paid out"), value: <Money v={c.paid.negated()} /> }, { label: T("It now has"), value: <Money v={c.closing} />, strong: true, hint: `Bank ${inr(c.closingBank)}, cash ${inr(c.closingCash)}` }]} /></div>
          <div><Figures rows={[{ label: T("Income of the month"), value: <Money v={s.income.earned} />, hint: "What was billed, plus other income" }, { label: T("Expenses of the month"), value: <Money v={s.income.expenses} />, hint: "Bills received, paid or not" }, { label: s.income.surplus.isNegative() ? "Spent more than earned" : "Left over", value: <Money v={s.income.surplus} tone="auto" />, strong: true }, { label: T("All flats still owe"), value: <Money v={s.dues.outstanding} /> }, { label: T("Paid ahead by flats"), value: <Money v={s.dues.advance} />, hint: "Held for their coming bills" }, { label: T("Vendors still to be paid"), value: <Money v={s.dues.vendor} /> }]} /></div>
        </div>
      </section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={T("Where the money went")} sub={before ? `${inr(s.expenses.incurred)} this month, ${inr(before.incurred)} the month before` : undefined}>{s.expenses.categories.length ? <RankBars rows={s.expenses.categories.map((x) => ({ name: x.name, total: x.total.toFixed(2) }))} /> : <Empty>{T("No expenses this month.")}</Empty>}</Section>
        <Section title={T("Collected from flats and spent")}>{t.length ? <MoneyChart title={T("Collections and expenses by month")} series={[{ key: "collected", name: "Collected" }, { key: "incurred", name: "Expenses" }]} data={t} /> : <Empty>{T("No entries yet.")}</Empty>}</Section>
      </div>
      <Section title={T("Every expense")} flush actions={s.expenses.categories.length > 1 && <Filters clear={cat ? `/society?more=1&month=${month.slice(0, 7)}` : undefined}><input type="hidden" name="more" value="1" /><input type="hidden" name="month" value={month.slice(0, 7)} /><select name="category" aria-label={T("Category")} defaultValue={cat} className="field"><option value="">{T("All categories")}</option>{s.expenses.categories.map((x) => <option key={x.name}>{x.name}</option>)}</select></Filters>}>
        {shown.length ? <Scroll><table className="tbl"><thead><tr><th>{T("Date")}</th><th>{T("What for")}</th><th>{T("Category")}</th>{bills && <th>{T("Bill")}</th>}<th>{T("Paid")}</th><th className="r">{T("Amount")}</th></tr></thead><tbody>{shown.map(({ e, amount, off }) => <tr key={e.id}><td className="whitespace-nowrap">{fmtDate(off ? e.reversedOn : e.expenseDate)}</td><td className="min-w-44">{off && "Taken back: "}{e.description}{names && e.vendor && <span className="block text-sm text-mute">{e.vendor.name}</span>}</td><td>{e.category.name}</td>{bills && <td>{e.billFileId && !e.reversedOn ? <Attachment id={e.billFileId}>{T("Open")}</Attachment> : <span className="text-mute">{T("None")}</span>}</td>}<td>{off ? "" : e.status === "PAID" ? "Yes" : e.payments.length ? "In part" : e.reversedOn ? "Reversed later" : "Not yet"}</td><td className="r"><Money v={amount} /></td></tr>)}</tbody><tfoot><tr><td colSpan={bills ? 5 : 4}>{T("Total")}</td><td className="r"><Money v={sum(shown.map((l) => l.amount))} /></td></tr></tfoot></table></Scroll> : <Empty>{T("No expenses this month.")}</Empty>}
      </Section>
      {t.length > 0 && <div className="grid gap-6 lg:grid-cols-2"><Section title={T("Money in the bank")} sub={T("Bank and UPI, at each month's end")}><MoneyChart kind="line" title={T("Bank balance by month")} series={[{ key: "bank", name: "Bank balance" }]} data={t} /></Section><Section title={T("Unpaid dues of all flats")} sub={T("At each month's end")}><MoneyChart kind="line" title={T("Outstanding dues by month")} series={[{ key: "outstanding", name: "Outstanding" }]} data={t} /></Section></div>}
      <Section title={`This financial year, ${finYear(month)}`} sub={`1 April to ${fmtDate(end > now ? now : end)}`} actions={<Downloads href={`/api/reports/annual?year=${yearStart.slice(0, 4)}&audience=owners`} formats={["pdf", "xlsx"]} />}><div className="grid gap-x-12 lg:grid-cols-2"><Figures rows={[{ label: T("Income"), value: <Money v={year.income.earned} /> }, { label: T("Expenditure"), value: <Money v={year.income.expenses} /> }, { label: year.income.surplus.isNegative() ? "Deficit" : "Surplus", value: <Money v={year.income.surplus} tone="auto" />, strong: true }]} /><MoneyChart title={T("Income and expenditure by month")} series={[{ key: "earned", name: "Income" }, { key: "incurred", name: "Expenditure" }]} data={t.filter((x) => x.month >= yearStart)} /></div></Section>
    </Page>
  );
}

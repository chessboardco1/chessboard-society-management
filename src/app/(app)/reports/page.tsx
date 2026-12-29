import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { finYear, fmtDate, fmtDateTime, fmtMonth, iso, monthEnd, monthStart, today } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { day, db } from "@/server/core";
import { integrity, monthStatement } from "@/server/reports/statement";
import { LIBRARY } from "@/server/reports/library";
import { params, type SP } from "@/server/lists";
import { Downloads, Empty, Figures, Filters, Money, Page, Section, Status } from "@/components/bits";
import { MonthNav } from "@/components/month-nav";
import { FormDialog } from "@/components/form";
import { publishReport, reopenBooks } from "@/app/actions";
export const metadata: Metadata = { title: "Reports" };
export default async function Reports({ searchParams }: { searchParams: SP }) {
  const { ctx } = await requireSession("books.view"), q = await params(searchParams), id = ctx.buildingId, may = can(ctx.role, "reports.publish"), now = today(), month = q.month() ?? monthStart(now), end = monthEnd(month), from = q.day("from"), to = q.day("to");
  const [s, b, pub, check] = await Promise.all([monthStatement(id, month), db.building.findUniqueOrThrow({ where: { id } }), db.monthlyReport.findMany({ where: { buildingId: id, period: day(month) }, orderBy: { version: "desc" } }), integrity(id, now)]);
  const closed = !!b.booksLockedUpto && iso(b.booksLockedUpto) >= end, over = end < now, m = month.slice(0, 7), y0 = Number(finYear(now).slice(0, 4)), range = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString();
  const list = (g: string) => Object.entries(LIBRARY).filter(([, r]) => r.group === g);
  return (
    <Page title="Reports" sub="Always worked out from the entries, never typed in">
      <Section title="Monthly report" sub={<>{closed ? "Books closed. " : over ? "Books open. " : "The month is still running. "}{pub[0] ? `Published ${fmtDateTime(pub[0].publishedAt)}${pub[0].version > 1 ? `, version ${pub[0].version}` : ""}.` : "Not published yet."}</>} actions={<MonthNav month={month} href={(x) => `/reports?month=${x}`} />}>
        <div className="grid gap-x-10 sm:grid-cols-2"><Figures rows={[{ label: "Opening funds", value: <Money v={s.cash.opening} /> }, s.cash.introduced.isZero() ? null : { label: "Balances brought in", value: <Money v={s.cash.introduced} /> }, { label: "Received", value: <Money v={s.cash.received} /> }, { label: "Paid out", value: <Money v={s.cash.paid} /> }, { label: "Closing funds", value: <Money v={s.cash.closing} />, strong: true }]} className="max-sm:border-b" /><Figures rows={[{ label: "Income", value: <Money v={s.income.earned} /> }, { label: "Expenditure", value: <Money v={s.income.expenses} /> }, { label: s.income.surplus.isNegative() ? "Deficit" : "Surplus", value: <Money v={s.income.surplus} tone="auto" />, strong: true }, { label: "Outstanding from flats", value: <Money v={s.dues.outstanding} tone="due" /> }]} /></div>
        <div className="mt-4 flex flex-wrap items-center gap-3"><b className="font-medium">Generate {fmtMonth(month)} report</b><Downloads href={`/api/reports/monthly?month=${m}`} />{may && month <= now && <FormDialog label={pub.length ? "Publish again" : "Publish to owners"} size="sm" title={`Publish the ${fmtMonth(month)} report?`} description="Everyone with a login is told. A copy of today's figures is kept with the report." action={publishReport} submit="Publish" hidden={{ month: m }} fields={[{ name: "notes", label: "Note to owners", type: "textarea", value: pub[0]?.notes ?? "" }, ...(over && !closed ? [{ name: "closeBooks", label: `Close the books up to ${fmtDate(end)}`, type: "checkbox" as const, hint: "No entry can then be added or changed in that period" }] : [])]} />}{may && closed && <FormDialog label="Reopen books" size="sm" title={`Reopen the books from ${fmtMonth(month)}?`} description="Entries can be added again from this month onwards. Publish again when finished." action={reopenBooks} submit="Reopen" hidden={{ month: m }} fields={[{ name: "reason", label: "Reason", required: true }]} />}</div>
      </Section>
      <Section title="Annual report" sub="April to March"><ul className="divide-y">{[0, 1, 2].map((n) => y0 - n).map((y) => <li key={y} className="flex flex-wrap items-center justify-between gap-3 py-2"><span>{finYear(`${y}-04-01`)}{y === y0 && <span className="text-mute"> up to today</span>}</span><Downloads href={`/api/reports/annual?year=${y}`} /></li>)}</ul></Section>
      <Section title="Registers and lists" sub="Choose dates for the ones that cover a period, or leave them empty for everything."><Filters clear={from || to ? `/reports?month=${m}` : undefined}><input type="hidden" name="month" value={m} /><label>From<input type="date" name="from" defaultValue={from} className="field" /></label><label>To<input type="date" name="to" defaultValue={to} className="field" /></label></Filters>
        <div className="mt-4 grid gap-x-10 gap-y-4 lg:grid-cols-2">{["Money", "Vehicles and parking"].map((g) => <div key={g}><h3 className="border-b border-rule2 pb-1">{g}</h3><ul className="divide-y">{list(g).map(([k, r]) => <li key={k} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{r.title}{r.range && (from || to) && <span className="block text-sm text-mute">{from ? fmtDate(from) : "Start"} to {fmtDate(to ?? now)}</span>}</span><Downloads href={`/api/reports/${k}${r.range && range ? `?${range}` : ""}`} /></li>)}</ul></div>)}</div></Section>
      <Section title="Do the books agree?" sub="Checked just now, from the entries themselves"><ul className="divide-y">{check.checks.map((c) => <li key={c.name} className="flex flex-wrap items-baseline justify-between gap-x-6 py-2"><span>{c.name}</span><span className="flex flex-wrap items-baseline gap-x-3"><span className="text-sm text-mute tabular-nums">{c.detail}</span><Status tone={c.ok ? "paid" : "due"}>{c.ok ? "Agrees" : "Does not agree"}</Status></span></li>)}</ul></Section>
      {!pub.length && !s.cash.received.gt(0) && !s.expenses.incurred.gt(0) && <Empty>There are no entries in {fmtMonth(month)}.</Empty>}
    </Page>
  );
}

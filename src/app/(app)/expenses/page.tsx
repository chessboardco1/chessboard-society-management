import Link from "next/link";
import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { fmtDate, monthEnd, monthStart, today } from "@/lib/dates";
import { EXPENSE_STATUS } from "@/lib/labels";
import { requireSession } from "@/server/auth";
import { day, db, sum } from "@/server/core";
import { params, type SP } from "@/server/lists";
import { Downloads, Empty, EXPENSE_TONE, Filters, Money, Page, Scroll, Section, Status } from "@/components/bits";
import { MonthNav } from "@/components/month-nav";
import { AddExpense } from "@/components/quick";
import { FormDialog } from "@/components/form";
import { ReviewForm } from "@/components/review";
import { Attachment } from "@/components/history";
import { RankBars } from "@/components/charts";
import { addCategory } from "@/app/actions";
export const metadata: Metadata = { title: "Expenses" };

export default async function Expenses({ searchParams }: { searchParams: SP }) {
  const { ctx } = await requireSession("books.view"), q = await params(searchParams), id = ctx.buildingId, status = q.get("status"), cat = q.get("category"), vendor = q.get("vendor"), flag = q.get("flag");
  const waiting = status === "PENDING_APPROVAL" && !q.get("month"), month = q.month() ?? monthStart(today());
  const [all, categories, vendors] = await Promise.all([
    db.expense.findMany({ where: { buildingId: id, ...(waiting ? {} : { expenseDate: { gte: day(month), lte: day(monthEnd(month)) } }), ...(status in EXPENSE_STATUS ? { status: status as "PAID" } : {}), ...(cat ? { categoryId: cat } : {}), ...(vendor ? { vendorId: vendor } : {}), ...(flag ? { reviewFlag: true } : {}) }, include: { category: true, vendor: true, payments: { where: { reversedOn: null } } }, orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }] }),
    db.expenseCategory.findMany({ where: { buildingId: id }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }), db.vendor.findMany({ where: { buildingId: id }, orderBy: { name: "asc" } }),
  ]);
  const live = all.filter((e) => ["APPROVED", "PAID"].includes(e.status)), mark = can(ctx.role, "expense.record"), by = new Map<string, typeof live>();
  for (const e of live) by.set(e.category.name, [...(by.get(e.category.name) ?? []), e]);
  const ranked = [...by].map(([name, l]) => ({ name, total: sum(l.map((e) => e.amount)).toFixed(2) })).sort((a, b) => Number(b.total) - Number(a.total));
  return (
    <Page title="Expenses" sub="An expense counts in the accounts once it is approved." actions={<>{can(ctx.role, "expense.record") && <AddExpense />}{can(ctx.role, "settings.manage") && <FormDialog label="Add category" action={addCategory} fields={[{ name: "name", label: "Category name", required: true }]} />}</>}>
      <div className="flex flex-wrap items-end gap-4">
        {waiting ? <p className="py-2">Waiting for approval, all months. <Link className="link" href="/expenses">Show by month</Link></p> : <MonthNav month={month} href={(m) => `/expenses?month=${m}`} />}
        {!waiting && <Filters clear={status || cat || vendor || flag ? `/expenses?month=${month.slice(0, 7)}` : undefined}><input type="hidden" name="month" value={month.slice(0, 7)} />
          <label>Status<select name="status" defaultValue={status} className="field"><option value="">All</option>{Object.entries(EXPENSE_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Category<select name="category" defaultValue={cat} className="field !max-w-44"><option value="">All</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          {vendors.length > 0 && <label>Vendor<select name="vendor" defaultValue={vendor} className="field !max-w-44"><option value="">All</option>{vendors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
          <label>Show<select name="flag" defaultValue={flag} className="field"><option value="">All</option><option value="1">Marked for review</option></select></label></Filters>}
        {!waiting && <span className="ml-auto max-sm:ml-0"><Downloads href={`/api/reports/expenses?from=${month}&to=${monthEnd(month)}`} /></span>}
      </div>
      <div className={ranked.length > 1 ? "grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]" : ""}>
        <Section flush>{all.length ? <ReviewForm entity="Expense" enabled={mark}><Scroll><table className="tbl"><thead><tr>{mark && <th className="w-8 max-sm:hidden"><span className="sr-only">Select</span></th>}<th className="max-sm:hidden">Date</th><th>Expense</th><th className="max-sm:hidden">Category</th><th className="max-sm:hidden">Status</th><th className="r">Amount</th></tr></thead><tbody>{all.map((e) => { const paid = sum(e.payments.map((p) => p.amount)); return <tr key={e.id}>{mark && <td className="max-sm:hidden"><input type="checkbox" name="ids" value={e.id} aria-label={`Select ${e.number}`} className="size-5 accent-navy" /></td>}<td className="whitespace-nowrap max-sm:hidden">{fmtDate(e.expenseDate)}</td><td className="sm:min-w-48"><Link className="link" href={`/expenses/${e.id}`}>{e.description}</Link><span className="block text-sm text-mute">{[e.vendor?.name, e.number].filter(Boolean).join(", ")}{e.billFileId && <>, <Attachment id={e.billFileId}>bill</Attachment></>}</span><span className="mt-0.5 flex flex-wrap gap-x-3 text-sm sm:hidden">{fmtDate(e.expenseDate)}<Status tone={EXPENSE_TONE[e.status]}>{EXPENSE_STATUS[e.status]}</Status></span>{e.reviewFlag && <span className="block text-sm text-part">Review: {e.reviewNote || "marked"}</span>}</td><td className="max-sm:hidden">{e.category.name}</td><td className="max-sm:hidden"><Status tone={EXPENSE_TONE[e.status]}>{EXPENSE_STATUS[e.status]}</Status>{e.status === "APPROVED" && paid.gt(0) && <span className="block text-sm text-mute"><Money v={paid} /> paid so far</span>}</td><td className="r"><Money v={e.amount} className={["REVERSED", "REJECTED"].includes(e.status) ? "text-mute line-through" : ""} /></td></tr>; })}</tbody><tfoot><tr className="max-sm:hidden"><td colSpan={mark ? 5 : 4}>Approved</td><td className="r"><Money v={sum(live.map((e) => e.amount))} /></td></tr><tr className="sm:hidden"><td>Approved</td><td className="r"><Money v={sum(live.map((e) => e.amount))} /></td></tr></tfoot></table></Scroll></ReviewForm> : <Empty>{waiting ? "Nothing is waiting for approval." : "No expenses for this month and these filters."}</Empty>}</Section>
        {ranked.length > 1 && <Section title="By category"><RankBars rows={ranked} /></Section>}
      </div>
    </Page>
  );
}

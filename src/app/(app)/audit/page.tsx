import Link from "next/link";
import type { Metadata } from "next";
import { addDays, fmtDateTime, monthEnd, monthStart, today } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { params, type SP } from "@/server/lists";
import { Empty, Filters, Page, Scroll, Section } from "@/components/bits";
import { MonthNav } from "@/components/month-nav";
export const metadata: Metadata = { title: "Change history" };
const KIND: Record<string, string> = { Payment: "Payments", PaymentSubmission: "Owner payments", Expense: "Expenses", MaintenanceBill: "Bills", MaintenanceRule: "Rates", FinancialTransaction: "Bank and cash", BankAccount: "Accounts", BankStatementLine: "Bank matching", Flat: "Flats", Owner: "Owners", User: "People and sign-in", Building: "Settings", Vehicle: "Vehicles", ParkingSlot: "Parking slots", ParkingAllocation: "Parking allocation", VehicleRequest: "Vehicle requests", Document: "Documents", Announcement: "Notices", MonthlyReport: "Reports", FinancialQuery: "Questions" };
const show = (v: unknown): string => (v == null || v === "" ? "nothing" : typeof v === "object" ? JSON.stringify(v) : String(v));
export default async function Audit({ searchParams }: { searchParams: SP }) {
  const { ctx } = await requireSession("audit.view"), q = await params(searchParams), month = q.month() ?? monthStart(today()), kind = q.get("kind"), who = q.get("who"), page = Math.max(1, Math.min(500, Number(q.get("page")) || 1)), size = 100;
  const at = { gte: new Date(`${month}T00:00:00+05:30`), lt: new Date(`${addDays(monthEnd(month), 1)}T00:00:00+05:30`) }, where = { buildingId: ctx.buildingId, at, ...(kind ? { entity: kind } : {}), ...(who ? { userName: who } : {}) };
  const [rows, total, people] = await Promise.all([db.auditLog.findMany({ where, orderBy: { seq: "desc" }, skip: (page - 1) * size, take: size }), db.auditLog.count({ where }), db.auditLog.findMany({ where: { buildingId: ctx.buildingId }, distinct: ["userName"], select: { userName: true }, orderBy: { userName: "asc" } })]);
  const link = (p: number) => `/audit?${new URLSearchParams({ month: month.slice(0, 7), ...(kind ? { kind } : {}), ...(who ? { who } : {}), page: String(p) })}`;
  return (
    <Page title="Change history" sub="Every action, who did it and when. Nobody can edit or delete this list.">
      <div className="flex flex-wrap items-end gap-4"><MonthNav month={month} href={(m) => `/audit?month=${m}`} /><Filters clear={kind || who ? `/audit?month=${month.slice(0, 7)}` : undefined}><input type="hidden" name="month" value={month.slice(0, 7)} /><label>About<select name="kind" defaultValue={kind} className="field"><option value="">Everything</option>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label><label>Person<select name="who" defaultValue={who} className="field"><option value="">Everyone</option>{people.map((p) => <option key={p.userName}>{p.userName}</option>)}</select></label></Filters></div>
      <Section flush>{rows.length ? <Scroll><table className="tbl"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>{rows.map((a) => { const b = (a.before ?? {}) as Record<string, unknown>, c = (a.after ?? {}) as Record<string, unknown>, keys = [...new Set([...Object.keys(b), ...Object.keys(c)])]; return <tr key={a.id}><td className="whitespace-nowrap">{fmtDateTime(a.at)}</td><td>{a.userName}</td><td>{a.summary}{a.reason && <span className="block text-mute">Reason: {a.reason}</span>}{keys.length > 0 && <details className="mt-0.5"><summary className="link inline text-sm">Details</summary><dl className="mt-1 text-sm">{keys.map((k) => <div key={k} className="break-words"><dt className="inline text-mute">{k}: </dt><dd className="inline">{k in b && k in c ? <>{show(b[k])} → {show(c[k])}</> : show(k in c ? c[k] : b[k])}</dd></div>)}</dl></details>}</td></tr>; })}</tbody></table></Scroll> : <Empty>No changes in this period.</Empty>}</Section>
      {total > size && <nav className="flex justify-between">{page > 1 ? <Link className="link" href={link(page - 1)}>Newer</Link> : <span />}<span className="text-mute">Page {page} of {Math.ceil(total / size)}</span>{page * size < total ? <Link className="link" href={link(page + 1)}>Older</Link> : <span />}</nav>}
    </Page>
  );
}

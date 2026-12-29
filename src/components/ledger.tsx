import { addMonths, finYear, fmtDate, monthEnd, today } from "@/lib/dates";
import { CHARGE } from "@/lib/labels";
import { db, Dec, ZERO, type Dec as D } from "@/server/core";
import { ledgerRows } from "@/server/ledger";
import { BILL_STATUS, billsWithSettlement, type FlatPosition } from "@/server/positions";
import type { params } from "@/server/lists";
import { inr } from "@/lib/money";
import { BILL_TONE, Downloads, Empty, Figures, Filters, Money, Scroll, Section, Status } from "./bits";

type Q = Awaited<ReturnType<typeof params>>;
/** Billed, paid and owed since the start, with penalties and extra charges shown apart. */
export async function LedgerSummary({ flatId, p }: { flatId: string; p: FlatPosition }) {
  const items = await db.billItem.groupBy({ by: ["type"], where: { bill: { flatId, cancelledOn: null } }, _sum: { amount: true } });
  const of = (...t: string[]) => items.filter((i) => t.includes(i.type)).reduce((s, i) => s.plus(i._sum.amount ?? 0), new Dec(0));
  return <div className="grid gap-x-10 sm:grid-cols-2"><Figures rows={[{ label: "Total billed", value: <Money v={p.totalBilled} /> }, { label: "Maintenance", value: <Money v={of("MAINTENANCE")} /> }, { label: "Additional charges", value: <Money v={items.filter((i) => !["MAINTENANCE", "LATE_FEE", "OPENING_DUES"].includes(i.type)).reduce((s: D, i) => s.plus(i._sum.amount ?? 0), ZERO)} /> }, { label: "Penalties", value: <Money v={of("LATE_FEE")} /> }]} className="max-sm:border-b" /><Figures rows={[{ label: "Total paid", value: <Money v={p.totalPaid} /> }, ...(of("OPENING_DUES").gt(0) ? [{ label: "Dues before this system", value: <Money v={of("OPENING_DUES")} /> }] : []), { label: "Outstanding", value: <Money v={p.outstanding} tone="due" />, strong: true }, { label: "Advance credit", value: <Money v={p.advance} tone="adv" />, strong: true }]} /></div>;
}
function range(q: Q) {
  const m = q.month("m"), y = q.get("y");
  if (m) return { from: m, to: monthEnd(m) };
  if (/^20\d\d$/.test(y)) return { from: `${y}-04-01`, to: `${Number(y) + 1}-03-31` };
  return {};
}
/** The entry's text, with the receipt number opening the receipt. */
function Entry({ e }: { e: Awaited<ReturnType<typeof ledgerRows>>[number] }) {
  const n = e.payment?.receipt?.number;
  if (!n) return <>{e.description}</>;
  const [before, after] = e.description.includes(n) ? e.description.split(n) : [`${e.description} `, ""];
  return <>{before}<a className="link whitespace-nowrap" href={`/api/receipts/${e.payment!.id}`} target="_blank" rel="noreferrer">{n}</a>{after}</>;
}
/** The flat's account book, newest first, with the filters both staff and owners use. */
export async function LedgerTable({ flatId, q, clear, keep }: { flatId: string; q: Q; clear: string; keep?: Record<string, string> }) {
  const type = q.get("type"), r = range(q), rows = (await ledgerRows(flatId, { ...r, type })).reverse(), y0 = Number(finYear(today()).slice(0, 4)), on = !!(r.from || type);
  const u = new URLSearchParams({ flatId, ...(r.from ? r : {}), ...(type ? { type } : {}) });
  return (
    <Section title="Ledger" sub="Charges, payments and the balance after each entry" flush actions={<Downloads href={`/api/reports/ledger?${u}`} formats={["pdf", "xlsx"]} />}>
      <div className="border-b px-4 pb-3"><Filters clear={on ? clear : undefined}>
        {Object.entries(keep ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label>Month<input type="month" name="m" defaultValue={q.month("m")?.slice(0, 7)} max={addMonths(today(), 0).slice(0, 7)} className="field" /></label>
        <label>Year<select name="y" defaultValue={q.get("y")} className="field"><option value="">All years</option>{[0, 1, 2, 3].map((n) => <option key={n} value={y0 - n}>{finYear(`${y0 - n}-04-01`)}</option>)}</select></label>
        <label>Entries<select name="type" defaultValue={type} className="field"><option value="">All</option><option value="charges">Charges</option><option value="payments">Payments</option><option value="credits">Credits and advances</option></select></label>
      </Filters></div>
      {rows.length ? <><ul className="sm:hidden">{rows.map((e) => <li key={e.id} className="border-b px-4 py-3 last:border-b-0"><div className="flex justify-between gap-4"><span><Entry e={e} /></span><span className="num shrink-0 font-medium">{e.credit.gt(0) ? <span className="text-paid">{inr(e.credit)} paid</span> : inr(e.debit)}</span></div><div className="mt-1 flex justify-between gap-4 text-sm text-mute"><span>{fmtDate(e.date)}</span><span className="num">{e.balance.isNegative() ? `Advance ${inr(e.balance.negated())}` : `Balance ${inr(e.balance)}`}</span></div></li>)}</ul><div className="max-sm:hidden"><Scroll><table className="tbl"><thead><tr><th>Date</th><th>Description</th><th className="r">Charged</th><th className="r">Paid</th><th className="r">Balance</th></tr></thead><tbody>{rows.map((e) => <tr key={e.id}><td className="whitespace-nowrap">{fmtDate(e.date)}</td><td><Entry e={e} /></td><td className="r">{e.debit.gt(0) ? <Money v={e.debit} /> : ""}</td><td className="r">{e.credit.gt(0) ? <Money v={e.credit} /> : ""}</td><td className="r font-medium">{e.balance.isNegative() ? <span className="text-adv">{inr(e.balance.negated())} advance</span> : <Money v={e.balance} />}</td></tr>)}</tbody></table></Scroll></div></> : <Empty>{on ? "No entries for these filters." : "No entries yet. The first bill or payment will appear here."}</Empty>}
    </Section>
  );
}
/** A flat's bills with what is left to pay on each. */
export async function BillsTable({ flatId, q, clear, keep, extra }: { flatId: string; q: Q; clear: string; keep?: Record<string, string>; extra?: (b: Awaited<ReturnType<typeof billsWithSettlement>>[number]) => React.ReactNode }) {
  const st = q.get("bills"), all = await billsWithSettlement({ flatId }, today()), rows = all.filter((b) => !st || b.status === st);
  return (
    <Section title="Bills" flush>
      <div className="border-b px-4 pb-3"><Filters clear={st ? clear : undefined}>{Object.entries(keep ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}<label>Payment status<select name="bills" defaultValue={st} className="field"><option value="">All</option>{Object.entries(BILL_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></Filters></div>
      {rows.length ? <><ul className="sm:hidden">{rows.map((b) => <li key={b.id} className="border-b px-4 py-3 last:border-b-0"><div className="flex justify-between gap-4"><a className="link" href={`/api/bills/${b.id}`} target="_blank" rel="noreferrer">{b.title}</a><span className="num shrink-0 font-medium">{inr(b.total)}</span></div><div className="mt-1 flex justify-between gap-4 text-sm"><Status tone={BILL_TONE[b.status]}>{BILL_STATUS[b.status]}</Status><span className="num text-mute">{b.due.gt(0) ? `${inr(b.due)} left, due ${fmtDate(b.dueDate)}` : `Due ${fmtDate(b.dueDate)}`}</span></div>{b.cancelReason && <p className="text-sm text-mute">Cancelled: {b.cancelReason}</p>}{extra && <div className="mt-2">{extra(b)}</div>}</li>)}</ul><div className="max-sm:hidden"><Scroll><table className="tbl"><thead><tr><th>Bill</th><th>Due date</th><th>Status</th><th className="r">Amount</th><th className="r">Left to pay</th>{extra && <th />}</tr></thead><tbody>{rows.map((b) => <tr key={b.id}><td><a className="link" href={`/api/bills/${b.id}`} target="_blank" rel="noreferrer">{b.title}</a><span className="block text-sm text-mute">{b.items.length > 1 ? b.items.map((i) => `${i.label} ${inr(i.amount)}`).join(", ") : `${CHARGE[b.items[0]?.type] ?? ""}, ${b.number}`}</span>{b.cancelReason && <span className="block text-sm text-mute">Cancelled: {b.cancelReason}</span>}</td><td className="whitespace-nowrap">{fmtDate(b.dueDate)}</td><td><Status tone={BILL_TONE[b.status]}>{BILL_STATUS[b.status]}</Status></td><td className="r"><Money v={b.total} /></td><td className="r"><Money v={b.due} tone="due" /></td>{extra && <td className="r">{extra(b)}</td>}</tr>)}</tbody></table></Scroll></div></> : <Empty>{st ? "No bills with this status." : "No bills yet."}</Empty>}
    </Section>
  );
}

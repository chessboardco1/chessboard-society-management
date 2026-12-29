import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { fmtDate, today } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { reconciliation } from "@/server/funds";
import { Empty, Figures, Money, Page, Scroll, Section } from "@/components/bits";
import { ActionButton, FormDialog } from "@/components/form";
import { ImportPanel } from "@/components/import-panel";
import { MatchPick } from "@/components/match";
import * as A from "@/app/actions";
export const metadata: Metadata = { title: "Match with bank statement" };

export default async function Reconcile({ params }: { params: Promise<{ id: string }> }) {
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  const { ctx } = await requireSession("books.view"), { id } = await params, may = can(ctx.role, "funds.reconcile"), now = today();
  if (!(await db.bankAccount.findFirst({ where: { id, buildingId: ctx.buildingId, type: { not: "CASH" } } }))) notFound();
  const r = await reconciliation(ctx.buildingId, id);
  return (
    <Page title={r.account.name} sub={T("Match the books with the bank's own statement")} actions={may && <><FormDialog label={T("Add one line")} title={T("Add a statement line")} action={A.addStatementLine} submit={T("Add line")} hidden={{ accountId: id }} fields={[{ name: "date", label: "Date", type: "date", required: true, value: now, max: now, half: true }, { name: "amount", label: "Amount", type: "money", required: true, half: true }, { name: "direction", label: "Direction", type: "select", required: true, value: "IN", options: [{ value: "IN", label: "Money in" }, { value: "OUT", label: "Money out" }], half: true }, { name: "reference", label: "Reference", half: true }, { name: "description", label: "Description in the statement", required: true }]} />{r.lines.length > 0 && <ActionButton action={A.autoMatch} data={{ accountId: id }}>{T("Match automatically")}</ActionButton>}</>}>
      <Section><div className="pt-3"><Figures rows={[{ label: "Balance in the books", value: <Money v={r.account.balance} /> }, { label: "Less entries the bank has not shown yet", value: <Money v={r.inBooksOnly.negated()} /> }, { label: "Add bank lines that are not in the books", value: <Money v={r.inBankOnly} /> }, { label: "Your bank statement should now show", value: <Money v={r.expectedBank} />, strong: true }]} /></div></Section>
      {may && <ImportPanel kind="statement" accountId={id} title={T("Upload the bank statement")} text="Copy the bank's rows into the template: date, description, reference, money in, money out. The same line is never added twice. Lines with the same reference and amount are matched at once." />}
      <Section title={T("In the bank, not in the books")} sub={T("Record the missing payment or expense, or match the line to an entry.")} flush>{r.lines.length ? <Scroll><table className="tbl"><thead><tr><th>{T("Date")}</th><th>{T("Bank description")}</th><th className="r">{T("Amount")}</th>{may && <th>{T("Book entry")}</th>}{may && <th />}</tr></thead><tbody>{r.lines.map((l) => <tr key={l.id}><td className="whitespace-nowrap">{fmtDate(l.date)}</td><td>{l.description}{l.reference && <span className="block text-sm text-mute">Ref {l.reference}</span>}</td><td className="r"><Money v={l.amount} tone="auto" /></td>{may && <td><MatchPick lineId={l.id} options={r.open.filter((t) => t.amount.eq(l.amount)).map((t) => ({ id: t.id, label: `${fmtDate(t.date)}, ${t.description}` }))} /></td>}{may && <td className="r"><FormDialog label={T("Set aside")} size="sm" variant="ghost" title={T("Set this line aside?")} description={T("Use this only when the line does not belong in the books, for example a bank correction that cancels out.")} action={A.ignoreLine} hidden={{ lineId: l.id }} submit={T("Set aside")} fields={[{ name: "reason", label: "Reason", required: true }]} /></td>}</tr>)}</tbody></table></Scroll> : <Empty>{T("No unmatched bank lines.")}</Empty>}</Section>
      <Section title={T("In the books, not yet in the bank")} flush>{r.open.length ? <Scroll><table className="tbl"><tbody>{r.open.map((t) => <tr key={t.id}><td className="whitespace-nowrap">{fmtDate(t.date)}</td><td>{t.description}{t.reference && <span className="block text-sm text-mute">Ref {t.reference}</span>}</td><td className="r"><Money v={t.amount} tone="auto" /></td></tr>)}</tbody></table></Scroll> : <Empty>{T("Every book entry is in the bank statement.")}</Empty>}</Section>
      {r.matched.length > 0 && <Section title={T("Matched")} flush><Scroll><table className="tbl"><tbody>{r.matched.map((l) => <tr key={l.id}><td className="whitespace-nowrap">{fmtDate(l.date)}</td><td>{l.description}<span className="block text-sm text-mute">Books: {l.txn!.description}. By {l.matchedBy}</span></td><td className="r"><Money v={l.amount} tone="auto" /></td><td className="r">{may && <ActionButton size="sm" variant="ghost" action={A.matchLine} data={{ lineId: l.id }}>{T("Undo")}</ActionButton>}</td></tr>)}</tbody></table></Scroll></Section>}
      {r.ignored.length > 0 && <Section title={T("Set aside")} flush><table className="tbl"><tbody>{r.ignored.map((l) => <tr key={l.id}><td className="whitespace-nowrap">{fmtDate(l.date)}</td><td>{l.description}<span className="block text-sm text-mute">{l.ignoreNote}</span></td><td className="r"><Money v={l.amount} /></td></tr>)}</tbody></table></Section>}
    </Page>
  );
}

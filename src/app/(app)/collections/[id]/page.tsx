import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { can } from "@/lib/permissions";
import { fmtDate } from "@/lib/dates";
import { VISIBILITY, opts } from "@/lib/labels";
import { inr } from "@/lib/money";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { collection, collectionBook } from "@/server/collections";
import { flatOptions, params as query, type SP } from "@/server/lists";
import { Tabs } from "@/components/bits";
import { BookPanel, Entries } from "@/components/collection-book";
import { FlatsPart } from "@/components/collection-view";
import { ActionButton, FormDialog } from "@/components/form";
import { RowLink, Rows, Simple, WhatsApp } from "@/components/simple";
import { Button } from "@/components/ui/button";
import { addDocument, addToCollection, describeCollection, excuseFlat, finishCollection } from "@/app/actions";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";
export const metadata: Metadata = { title: "Collection" };

/** One collection or event on its own page: all its money, its flats, and its details. Owners see the totals and the spending, never another flat's payments. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const s = await requireSession(), { ctx } = s, { id } = await params, q = await query(searchParams), c = await collection(ctx.buildingId, id);
  const lang = await currentLang(), T = (x: string, v?: Record<string, string | number>) => t(lang, x, v);
  if (!c) notFound();
  const ok = (p: Parameters<typeof can>[1]) => can(ctx.role, p), staff = ok("books.view");
  const [b, book, papers] = await Promise.all([db.building.findUniqueOrThrow({ where: { id: ctx.buildingId } }), collectionBook(ctx.buildingId, id), db.document.findMany({ where: { collectionId: id, buildingId: ctx.buildingId, archived: false, ...(ctx.role === "SUPER_ADMIN" ? {} : { visibility: { in: staff ? ["OWNERS", "COMMITTEE"] : ["OWNERS"] } }) }, orderBy: { createdAt: "desc" } })]);
  const sub = <>{c.amount ? `${inr(c.amount)} from each flat` : T("Any amount, from anyone")}{c.dueDate ? `, by ${fmtDate(c.dueDate)}` : ""}{c.closedOn ? `. Finished on ${fmtDate(c.closedOn)}` : ""}{c.type === "DEPOSIT" ? ". A deposit is kept for the flat, so it is not counted as income." : ""}</>;
  const about = c.details && <section><h2>Details</h2><p className="mt-1 whitespace-pre-line text-lg">{c.details}</p></section>;
  const paperRows = papers.map((d) => <a key={d.id} href={`/api/files/${d.fileId}`} target="_blank" rel="noreferrer" className="row text-lg font-medium"><span className="flex-1">{d.title}</span><span className="text-base font-normal text-mute">{fmtDate(d.createdAt)}</span></a>);
  const files = (f: "pdf" | "xlsx") => `/api/reports/collection?id=${id}&format=${f}`, short = book.left.isNegative();

  if (!staff) {
    const mine = c.rows.filter((r) => s.flats.some((f) => f.id === r.flatId)), spent = book.list.filter((e) => e.from === "SPENT").reverse().map((e) => (b.ownersSeeVendorNames ? e : { ...e, vendor: null }));
    return (
      <Simple title={c.title} sub={sub}>
        {mine.map((r) => <p key={r.billId} className={r.due.gt(0) ? "rounded-md bg-part-w/50 px-4 py-3 text-lg" : "rounded-md bg-paid-w/50 px-4 py-3 text-lg"}>{r.due.gt(0) ? <>{T("Your flat")} {r.number} {T("has to pay")} {inr(r.due)}. <Link className="link" href={`/my/pay?flat=${r.number}`}>{T("I have paid")}</Link></> : `${T("Your flat")} ${r.number} ${T("has given")} ${inr(r.paid)}. ${T("Thank you.")}`}</p>)}
        <BookPanel book={book} budget={c.budget} T={T} />{c.amount && <p className="-mt-3 text-lg">{c.paidFlats} {T("of")} {c.flats} {c.flats === 1 ? T("flat") : T("flats")} {c.flats === 1 ? T("has paid") : T("have paid")}.</p>}
        <Entries title={T("Where it went")} list={spent} link={false} bills={b.ownersSeeExpenseBills} T={T} />
        {about}{papers.length > 0 && <Rows title={T("Papers")}>{paperRows}</Rows>}
        <Button asChild variant="outline" className="h-14 text-lg"><a href={files("pdf")} download>{T("Download as PDF")}</a></Button>
      </Simple>
    );
  }

  const tab = ["flats", "details"].includes(q.get("tab")) ? q.get("tab") : "money", href = `/collections/${id}`, newest = [...book.list].reverse(), few = q.get("all") ? newest : newest.slice(0, 15), left = c.rows.filter((r) => r.due.gt(0)), open = !c.closedOn, line = "flex flex-wrap items-center justify-between gap-3 px-5 py-4";
  const text = `${b.name}, ${c.title}\nReceived: ${inr(book.received)}\nSpent: ${inr(book.spent)}${book.back.isZero() ? "" : `\nGiven back: ${inr(book.back)}`}\n${short ? "Short by" : "Left"}: ${inr(book.left.abs())}${c.amount ? `\n${c.paidFlats} of ${c.flats} flats have paid` : ""}`;
  const flats = tab === "details" && c.amount && open ? (await flatOptions(ctx.buildingId)).filter((f) => !c.rows.some((r) => r.flatId === f.id)) : [];
  const describe = [{ name: "budget", label: "Expected cost", type: "money" as const, value: c.budget?.toFixed(2).replace(/\.00$/, "") ?? "" }, { name: "details", label: "Details for members", type: "textarea" as const, rows: 6, value: c.details ?? "", placeholder: "For example, the vendor, the plan, dates, who approved it" }];
  return (
    <Simple title={c.title} sub={sub}>
      <div className="-mt-2 [&_a]:text-lg"><Tabs current={tab} items={[{ key: "money", label: T("Money"), href }, ...(c.amount || c.type === "DEPOSIT" ? [{ key: "flats", label: left.length ? `${T("Flats")} (${left.length} ${T("not paid")})` : T("Flats"), href: `${href}?tab=flats` }] : []), { key: "details", label: T("Details"), href: `${href}?tab=details` }]} /></div>
      {tab === "money" && <>
        <BookPanel book={book} budget={c.budget} T={T} />
        {open && ok("payment.record") && <div className="grid gap-3 sm:grid-cols-2"><Button asChild className="h-16 !text-xl"><Link href={`/receive?for=coll:${id}`}><ArrowDownLeft className="!size-6" />{T("Money received")}</Link></Button><Button asChild variant="outline" className="h-16 !text-xl"><Link href={`/spend?for=${id}`}><ArrowUpRight className="!size-6" />{T("Money spent")}</Link></Button></div>}
        {(book.waiting.length > 0 || book.unpaid.length > 0) && <Rows title={T("Not in the figures yet")}>{book.waiting.map((e) => <RowLink key={e.id} href={`/expenses/${e.id}`} title={e.title} note={T("The administrator has to say OK")} value={inr(e.left)} />)}{book.unpaid.map((e) => <RowLink key={e.id} href={`/expenses/${e.id}`} title={e.title} note={T("Bill still to be paid")} value={inr(e.left)} />)}</Rows>}
        <Entries title={T("All entries")} list={few} T={T} more={newest.length > few.length && <Link href={`${href}?all=1`} scroll={false} className="row justify-center text-lg font-medium text-adv">{T("Show all")} {newest.length} {T("entries")}</Link>} />
        <div className="grid gap-3 sm:grid-cols-3"><WhatsApp text={text} className="!h-14 text-lg">{T("Share")}</WhatsApp><Button asChild variant="outline" className="h-14 text-lg"><a href={files("pdf")} download>PDF</a></Button><Button asChild variant="outline" className="h-14 text-lg"><a href={files("xlsx")} download>Excel</a></Button></div>
      </>}
      {tab === "flats" && <FlatsPart T={T} lang={lang} title={c.title} data={c} building={b.name} pay={b.paymentInstructions} by={c.dueDate} gift={c.amount ? undefined : c.id} deposit={c.type === "DEPOSIT"} may={{ receive: ok("payment.record"), refund: ok("bills.cancel") && ok("payment.reverse") }} />}
      {tab === "details" && <>
        <Rows title={T("About this collection")}>
          {([[T("Expected cost"), c.budget ? inr(c.budget) : T("Not written")], [T("From each flat"), c.amount ? inr(c.amount) : T("Any amount")], [T("Last date"), c.dueDate ? fmtDate(c.dueDate) : T("None")], [T("Started"), `${fmtDate(c.createdAt)}, ${T("by")} ${c.createdBy}`]] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-5 py-3 text-lg"><span className="text-mute">{k}</span><span className="text-right">{v}</span></div>)}
          {c.details && <p className="whitespace-pre-line px-5 py-4 text-lg">{c.details}</p>}
          {ok("bills.generate") && <div className={line}><span>{c.details ? T("Change these details") : T("Write the plan, vendor or anything members should know")}</span><FormDialog label={c.details ? T("Change") : T("Write details")} title={c.title} description={T("Every owner can read this.")} action={describeCollection} hidden={{ id }} submit={T("Save")} fields={describe} /></div>}
        </Rows>
        <Rows title={T("Papers")}>{paperRows}{!papers.length && <p className="px-5 py-4 text-lg text-mute">{T("Quotations, work orders and warranty cards can be kept here.")}</p>}
          {ok("documents.manage") && <div className={line}><span>{T("Add a photo or PDF")}</span><FormDialog label={T("Add a paper")} title={`Add a paper to ${c.title}`} action={addDocument} hidden={{ collectionId: id, category: "Other" }} submit="Add" fields={[{ name: "title", label: "What is it?", required: true, placeholder: "For example, quotation" }, { name: "file", label: "File", type: "file", required: true }, { name: "visibility", label: "Who can see it", type: "select", required: true, value: "OWNERS", options: opts(VISIBILITY) }]} /></div>}</Rows>
        {ok("bills.generate") && <Rows title={T("Change something")}>
          {flats.length > 0 && <div className={line}><span>{T("Ask more flats")}</span><FormDialog label={T("Add flats")} title={`Add flats to ${c.title}`} description={`Each is asked for ${inr(c.amount!)}.`} action={addToCollection} hidden={{ id }} submit="Add these flats" fields={[{ name: "flatIds", label: "Tap the flats", type: "flats", flats }]} /></div>}
          {left.length > 0 && ok("bills.cancel") && <div className={line}><span>{T("A flat need not pay")}</span><FormDialog label={T("Take a flat out")} title="Which flat need not pay?" description="If it paid a part, that money is kept as its advance." action={excuseFlat} submit="Take it out" fields={[{ name: "id", label: "Flat", type: "select", required: true, options: left.map((r) => ({ value: r.billId, label: `${r.number}${r.owner ? `, ${r.owner}` : ""}` })) }, { name: "reason", label: "Why" }]} /></div>}
          <div className={line}><span>{c.closedOn ? T("This is finished") : `When it is over, finish it.${left.length ? " Unpaid flats will still owe it." : ""}${book.left.gt(0) ? ` ${inr(book.left)} is left and stays with the society.` : ""}`}</span><ActionButton action={finishCollection} data={{ id, ...(c.closedOn ? { open: "1" } : {}) }}>{c.closedOn ? T("Open it again") : T("Finish")}</ActionButton></div>
        </Rows>}
      </>}
    </Simple>
  );
}

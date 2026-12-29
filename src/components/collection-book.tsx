import Link from "next/link";
import { fmtDate } from "@/lib/dates";
import { SOURCE } from "@/lib/labels";
import { inr } from "@/lib/money";
import type { Book, BookEntry } from "@/server/collections";
import { cn } from "@/lib/cn";
import { Attachment } from "./history";
import { Rows } from "./simple";

const FROM: Record<string, string> = { ...SOURCE, FLAT: "Flats", DONATION: "Donations", DEPOSIT: "Deposits" };
/** The collection's own small account: received, spent, left. */
type Tr = (x: string) => string;
export function BookPanel({ book, budget, T = (x: string) => x }: { book: Book; budget?: Parameters<typeof inr>[0] | null; T?: Tr }) {
  const big = (label: string, v: Parameters<typeof inr>[0], sign: string) => <div className="flex items-baseline justify-between gap-4 px-5 py-3.5 text-xl"><span>{label}</span><span className="num font-semibold">{sign}{inr(v)}</span></div>, short = book.left.isNegative();
  return (
    <section>
      <div className="panel divide-y">{big(T("Money received"), book.received, "+ ")}{book.parts.length > 1 && <div className="grid gap-1 px-5 py-3">{book.parts.map((p) => <div key={p.from} className="flex justify-between gap-4 text-mute"><span>{T(FROM[p.from])}</span><span className="num">{inr(p.total)}</span></div>)}</div>}{big(T("Money spent"), book.spent, "− ")}{!book.back.isZero() && big(T("Given back"), book.back, "− ")}
        <div className="flex items-baseline justify-between gap-4 bg-navy px-5 py-4 text-2xl text-white"><span>{short ? T("Short by") : T("Left")}</span><b className="num font-semibold">{inr(book.left.abs())}</b></div></div>
      {short && <p className="mt-2 text-lg text-part">{T("More was spent than collected. The rest came from the society’s own money.")}</p>}
      {budget && <p className="mt-2 text-lg">{T("Expected cost")} {inr(budget)}.</p>}
    </section>
  );
}
/** Every rupee in and out, newest first. */
export function Entries({ list, title, more, link = true, bills = true, T = (x: string) => x }: { list: BookEntry[]; title: string; more?: React.ReactNode; link?: boolean; bills?: boolean; T?: Tr }) {
  return (
    <Rows title={title}>
      {list.map((e) => { const out = e.from === "SPENT" || e.from === "BACK", main = <span className="min-w-0 flex-1 text-lg">{e.title}<span className="block text-base text-mute">{[fmtDate(e.date), e.note, e.vendor].filter(Boolean).join(", ")}</span></span>;
        return <div key={e.key} className="flex items-center gap-4 px-5 py-3">{link ? <Link href={e.href} className="flex min-w-0 flex-1 hover:underline">{main}</Link> : main}{bills && e.fileId && <Attachment id={e.fileId}>{e.from === "SPENT" ? T("Bill") : T("Photo")}</Attachment>}<span className={cn("num whitespace-nowrap text-lg font-semibold", !out && "text-paid")}>{out ? "− " : "+ "}{inr(e.amount)}</span></div>; })}
      {!list.length && <p className="px-5 py-8 text-center text-lg text-mute">{T("No money has come in or gone out yet.")}</p>}
      {more}
    </Rows>
  );
}

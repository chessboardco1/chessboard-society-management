import Link from "next/link";
import { fmtDate } from "@/lib/dates";
import { METHOD } from "@/lib/labels";
import { inr } from "@/lib/money";
import { askMessage, type CollectionRow } from "@/server/collections";
import type { Lang } from "@/lib/lang";
import { billTitleL } from "@/lib/lang-dates";
import { FormDialog } from "./form";
import { Progress, Rows, Simple, WhatsApp } from "./simple";
import { Button } from "./ui/button";
import { returnDeposit } from "@/app/actions";
type Num = { toNumber(): number; toFixed(n: number): string };
type Tr = (x: string, v?: Record<string, string | number>) => string;
const who = (r: CollectionRow, T: Tr = (x: string) => x) => <Link href={`/flats/${r.flatId}`} className="min-w-0 flex-1 basis-40 hover:underline"><b className="num text-lg font-semibold">{r.number}</b> <span className="text-lg">{r.owner ?? <span className="text-mute">{T("No name yet")}</span>}</span></Link>;

type P = { title: string; data: { rows: CollectionRow[]; asked: Num; got: Num; flats: number; paidFlats: number; returned?: { billId: string; flatId: string; number: string; amount: Num; on: Date }[] }; building: string; pay?: string | null; may: { receive: boolean; refund: boolean }; /** The id of an "any amount" collection */ gift?: string; deposit?: boolean; by?: Date | null };
/** Monthly maintenance as one page. */
export function CollectionView({ sub, tools, top, ...p }: P & { sub?: React.ReactNode; tools?: React.ReactNode; top?: React.ReactNode; lang?: Lang; T?: Tr }) {
  return <Simple title={p.title} sub={sub}>{top}<FlatsPart {...p} />{tools}</Simple>;
}
/** The flats of a collection: how much has come, who has not paid (with one-tap reminders), and who has. */
export function FlatsPart({ title, data, building, pay, may, gift, deposit, by, T = (x: string) => x, lang = "en" }: P & { T?: Tr; lang?: Lang }) {
  const left = data.rows.filter((r) => r.due.gt(0)), paid = data.rows.filter((r) => r.due.lte(0)), toCome = data.asked.toNumber() - data.got.toNumber();
  return (
    <>
      <section><p className="num text-[2.6rem] font-semibold leading-none tracking-[-0.02em]">{inr(data.got.toFixed(2))}</p>
        {gift ? <p className="mt-2 text-lg">{T(data.flats === 1 ? "from {flats} flat" : "from {flats} flats", { flats: data.flats })}</p> : <><p className="mt-2 text-lg">{T(data.flats === 1 ? "Received out of {asked}. {paid} of {flats} flat paid." : "Received out of {asked}. {paid} of {flats} flats paid.", { asked: inr(data.asked.toFixed(2)), paid: data.paidFlats, flats: data.flats })}</p><Progress got={data.got.toNumber()} of={data.asked.toNumber()} label={`${data.paidFlats} of ${data.flats} flats paid`} /></>}</section>
      {left.length > 0 && <Rows title={T(left.length > 1 ? "Not paid: {n} flats" : "Not paid: {n} flat", { n: left.length })} side={<span className="num text-lg font-semibold">{inr(toCome.toFixed(2))}</span>}>{left.map((r) => <div key={r.billId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">{who(r, T)}<span className="num text-lg font-semibold text-due">{inr(r.due)}{r.paid.gt(0) && <span className="block text-sm font-normal text-mute">{T("{amount} paid", { amount: inr(r.paid) })}</span>}</span><span className="flex gap-2 max-sm:w-full [&>*]:max-sm:flex-1"><WhatsApp mobile={r.mobile} text={askMessage({ lang, owner: r.owner, number: r.number, building, what: billTitleL(lang, title), due: r.due.toFixed(2), by, pay })}>{T("Remind")}</WhatsApp>{may.receive && <Button asChild variant="outline" className="h-12"><Link href={`/receive?flat=${r.flatId}&for=${r.billId}`}>{T("Has paid")}</Link></Button>}</span></div>)}</Rows>}
      {paid.length > 0 && <Rows title={gift ? T("Who gave") : T(paid.length > 1 ? "Paid: {n} flats" : "Paid: {n} flat", { n: paid.length })}>{paid.map((r) => <div key={r.billId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">{who(r, T)}{r.last && <span className="text-mute">{fmtDate(r.last.paymentDate)}, {METHOD[r.last.method]}</span>}<Link href={r.last ? `/payments/${r.last.id}` : `/flats/${r.flatId}`} className="num text-lg font-semibold text-paid hover:underline">{inr(r.paid)}</Link>{deposit && may.refund && <FormDialog label={T("Give back")} title={`Give ${inr(r.total)} back to flat ${r.number}?`} description={T("The money goes out of the account it came into, with today's date.")} action={returnDeposit} hidden={{ id: r.billId }} fields={[]} submit={T("Yes, it is given back")} />}</div>)}</Rows>}
      {!!data.returned?.length && <Rows title="Given back">{data.returned.map((r) => <Link key={r.billId} href={`/flats/${r.flatId}`} className="row flex items-center gap-4 px-5 py-3 text-lg"><b className="num font-semibold">{r.number}</b><span className="flex-1 text-mute">{fmtDate(r.on)}</span><span className="num font-semibold">{inr(r.amount.toFixed(2))}</span></Link>)}</Rows>}
      {!data.rows.length && !data.returned?.length && <p className="panel px-5 py-8 text-center text-lg text-mute">{gift ? T("Nobody has given yet.") : T("No flat is in this collection.")}</p>}
    </>
  );
}

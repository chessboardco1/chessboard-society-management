"use client";
import { newKey } from "@/lib/key";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import { receiveMoney } from "@/app/actions";
import { fmtDate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { Elevation, Key, type Window } from "./elevation";
import { FlatPicker } from "./flat-picker";
import { useT } from "./lang";
import { PROOF, Trouble, useSubmit } from "./form";
import { Amount, digits, HOW, Pick, plain, type How } from "./pick";
import { ReceiveOther, type From, type OpenCollection } from "./receive-other";
import { WhatsApp } from "./simple";
import { Button } from "./ui/button";

export type PayFlat = Window & { mobile: string | null; due: string; items: { billId: string; collectionId: string | null; title: string; due: string }[] };
type Props = { building: string; today: string; flats: PayFlat[]; gifts: { id: string; title: string }[]; /** Every running collection */ open: OpenCollection[]; accounts: { id: string; name: string }[]; flatId?: string; what?: string; /** The collection this was opened from */ coll?: string; from?: From };
/** What the "Saved" screen needs, whoever gave the money. */
export type Saved = { amount: string; who: string; receipt: string; receiptHref: string; mobile?: string | null; noNumber?: { href?: string }; extra?: string; what: string; date: string };

export function Receive(p: Props) {
  const [round, setRound] = useState(0), [done, setDone] = useState<Saved>(), router = useRouter(), from = p.open.find((c) => c.id === p.coll);
  if (done) {
    const text = `Received ${inr(done.amount)} from ${done.who}${done.what ? `, for ${done.what}` : ""}, on ${fmtDate(done.date)}. Receipt ${done.receipt}. Thank you. ${p.building}`;
    return (
      <div className="grid gap-6">
        <div role="status" className="flex items-start gap-4"><span className="grid size-14 shrink-0 place-items-center rounded-md bg-paid text-white"><Check className="size-9" strokeWidth={3} /></span><div><h1>Saved</h1><p className="text-xl">{inr(done.amount)} received from {done.who}</p>{done.what && <p className="text-lg text-mute">For {done.what}</p>}{done.extra && <p className="mt-1 text-lg text-adv">{done.extra}</p>}</div></div>
        <div className="grid gap-3"><WhatsApp text={text} mobile={done.mobile} className="!h-14 text-lg">Send receipt on WhatsApp</WhatsApp>{!done.mobile && <p className="text-mute">{done.noNumber ? "No mobile number is saved for this flat, so WhatsApp will ask you whom to send it to. " : "WhatsApp will ask you whom to send it to."}{done.noNumber?.href && <Link className="link" href={done.noNumber.href}>Add the number</Link>}</p>}<Button asChild variant="outline" className="h-14 text-lg"><a href={done.receiptHref} target="_blank" rel="noreferrer">Open the receipt</a></Button></div>
        <div className="grid grid-cols-2 gap-3 border-t pt-6"><Button variant="outline" className="h-14 text-lg" onClick={() => { setDone(undefined); setRound((r) => r + 1); }}>Next payment</Button><Button className="h-14 text-lg" onClick={() => router.push(from ? `/collections/${from.id}` : "/")}>Finish</Button></div>
      </div>
    );
  }
  return <Form key={round} {...p} flatId={round ? undefined : p.flatId} what={round && !p.what?.startsWith("gift:") ? undefined : p.what} onDone={(d) => { window.scrollTo(0, 0); setDone(d); }} />;
}

function Form(p: Props & { onDone: (d: Saved) => void }) {
  const T = useT();
  const { today, flats, gifts, accounts, flatId, what: what0 = "", onDone } = p, coll = p.open.find((c) => c.id === p.coll), [from, setFrom] = useState<From>(p.from ?? "FLAT");
  const [flat, setFlat] = useState(() => flats.find((f) => f.id === flatId)), key = useMemo(() => newKey(), []), amt = useRef<HTMLInputElement>(null);
  const gift = (w: string) => w.startsWith("gift:"), sumFor = (f: PayFlat | undefined, w: string) => plain(!f || gift(w) ? "" : w ? f.items.find((i) => i.billId === w)?.due ?? "" : Number(f.due) > 0 ? f.due : "");
  const [purpose, setPurpose] = useState(""), [what, setWhat] = useState(() => (gift(what0) || flat?.items.some((i) => i.billId === what0) ? what0 : "")), [amount, setAmount] = useState(() => sumFor(flat, what)), [how, setHow] = useState<How | "">(""), [date, setDate] = useState(today);
  const name = what === "OTHERS" ? purpose : gift(what) ? gifts.find((g) => `gift:${g.id}` === what)?.title : what ? flat?.items.find((i) => i.billId === what)?.title : flat?.items.length === 1 ? flat.items[0].title : "";
  const s = useSubmit(receiveMoney, (r) => { const d = r.data as { id: string; receipt: string; amount: string; advance: string }; onDone({ amount: d.amount, who: `flat ${flat!.number}${flat!.owner ? `, ${flat!.owner}` : ""}`, receipt: d.receipt, receiptHref: (d as { href?: string }).href ?? `/api/receipts/${d.id}`, mobile: flat!.mobile, noNumber: { href: `/flats/${flat!.id}` }, extra: Number(d.advance) > 0 ? `${inr(d.advance)} is extra. It is kept for this flat’s next bills.` : undefined, what: name ?? "", date }); });
  const itemOf = (f: PayFlat) => f.items.find((i) => i.collectionId === coll?.id);
  const choose = (id: string) => { const f = flats.find((x) => x.id === id)!, w = gift(what) ? what : coll ? itemOf(f)?.billId ?? "" : ""; setFlat(f); setWhat(w); setAmount(sumFor(f, w)); window.scrollTo(0, 0); };
  if (!flat) return (
    <div className="grid gap-7"><div><h1>{T("Add money")}</h1>{(coll?.title ?? name) && <p className="mt-1 text-xl">For {coll?.title ?? name}</p>}</div>
      <Pick label={T("Who gave it?")} value={from} onChange={setFrom} options={[{ value: "FLAT", label: T("A flat"), wide: true }, { value: "BUILDER", label: T("Builder office") }, { value: "DONATION", label: T("Donation") }, { value: "DEPOSIT", label: T("Deposit") }, { value: "OTHER", label: T("Something else") }]} />
      {from !== "FLAT" ? <ReceiveOther key={from} source={from} building={p.building} today={today} flats={flats} open={p.open} accounts={accounts} coll={p.coll} onDone={onDone} /> : <><p className="text-lg font-medium">Which flat paid?</p>
      <FlatPicker flats={flats.map((f) => ({ id: f.id, number: f.number, owner: f.owner, dueText: coll && !coll.gift ? (itemOf(f) ? inr(itemOf(f)!.due) : "") : Number(f.due) > 0 ? inr(f.due) : "" }))} onPick={(f) => f && choose(f.id)} />
      <div><p className="mb-3 text-center text-mute">{T("or tap the flat")}</p><Elevation windows={flats} onPick={choose} T={T} /><Key T={T} /></div></>}</div>
  );
  const all = { value: "", label: Number(flat.due) > 0 ? (flat.items.length > 1 ? "Everything pending" : flat.items[0]?.title ?? "Pending amount") : "Paying ahead, for coming bills", note: Number(flat.due) > 0 ? inr(flat.due) : undefined };
  const list = [all, ...(flat.items.length > 1 ? flat.items.map((i) => ({ value: i.billId, label: i.title, note: inr(i.due) })) : []), ...gifts.map((g) => ({ value: `gift:${g.id}`, label: g.title, note: undefined })), { value: "OTHERS", label: "Others", note: undefined }];
  return (
    <form className="grid gap-7" onSubmit={(e) => { e.preventDefault(); if (what === "OTHERS" && !purpose.trim()) return s.setError("Write what the money is for."); if (!how) return s.setError("Tap how the money was paid: cash, UPI, bank transfer or cheque."); s.send(new FormData(e.currentTarget)); }}>
      <input type="hidden" name="key" value={key} /><input type="hidden" name="flatId" value={flat.id} /><input type="hidden" name="for" value={what === "" && flat.items.length === 1 ? flat.items[0].billId : what} /><input type="hidden" name="method" value={how} />
      <div><h1>{T("Add money")}</h1><div className="mt-2 flex items-center justify-between gap-3"><p className="text-xl">Flat <b className="font-semibold">{flat.number}</b>{flat.owner ? `, ${flat.owner}` : ""}</p><Button type="button" variant="outline" onClick={() => setFlat(undefined)}>{T("Change flat")}</Button></div></div>
      {list.length > 1 ? <Pick label={T("What is it for?")} cols={1} options={list.map((o) => ({ ...o, label: T(o.label) }))} value={what} onChange={(w) => { setWhat(w); setAmount(sumFor(flat, w)); if (gift(w)) amt.current?.focus(); }} /> : <p className="flex justify-between gap-4 border-y py-3 text-lg"><span>{T(all.label)}</span><b className="num font-semibold">{all.note}</b></p>}
      {what === "OTHERS" && <label className="block"><span className="mb-2 block text-lg font-medium">What is the money for?</span><input name="purpose" maxLength={120} autoComplete="off" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="For example, fine, form fee, shop rent" className="field !h-14 text-lg" /></label>}
      <Amount label={T("Amount received")} value={amount} onChange={setAmount} inputRef={amt} />
      <Pick label={T("How was it paid?")} options={HOW.map((o) => ({ ...o, label: T(o.label) }))} value={how} onChange={(h) => { setHow(h); s.setError(undefined); }} />
      <label className="block"><span className="mb-2 block text-lg font-medium">Date</span><input name="date" type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} className="field !h-14 text-lg" /></label>
      <details className="border-y py-3"><summary className="text-lg text-adv">Add a photo, number or note</summary><div className="grid gap-4 pt-4">
        <label><span className="mb-1 block font-medium">{how === "CHEQUE" ? "Cheque number" : "UPI or reference number"}</span><input name="reference" autoComplete="off" className="field" /></label>
        <label><span className="mb-1 block font-medium">Photo</span><input name="proof" type="file" accept={PROOF} className="w-full" /></label>
        <label><span className="mb-1 block font-medium">Note</span><input name="notes" className="field" /></label>
        {accounts.length > 2 && <label><span className="mb-1 block font-medium">Received in</span><select name="accountId" className="field" defaultValue=""><option value="">Usual account</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
      </div></details>
      <Trouble {...s} />
      {!s.confirm && <Button className="h-16 !text-xl" disabled={s.pending}>{s.pending ? "Saving…" : Number(digits(amount)) > 0 ? `Save ${inr(digits(amount))}` : "Save"}</Button>}
    </form>
  );
}

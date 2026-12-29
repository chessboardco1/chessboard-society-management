"use client";
import Link from "next/link";
import { useState } from "react";
import { Check } from "lucide-react";
import { submitPayment } from "@/app/actions";
import { inr } from "@/lib/money";
import { PROOF, Trouble, useSubmit } from "./form";
import { Amount, digits, HOW, Pick, plain, type How } from "./pick";
import { Button } from "./ui/button";
type Fix = { id: string; amount: string; date: string; method: string; reference: string };
export function IPaid({ flat, today, due, items, collections, fix }: { flat: { id: string; number: string }; today: string; due: string; items: { billId: string; collectionId?: string | null; title: string; due: string }[]; collections: { id: string; title: string; amount: string | null; closed: boolean }[]; fix?: Fix }) {
  const [amount, setAmount] = useState(plain(fix?.amount ?? (Number(due) > 0 ? due : ""))), [what, setWhat] = useState(items.length === 1 ? items[0].billId : items.length > 1 ? "" : "AHEAD"), [purpose, setPurpose] = useState(""), [how, setHow] = useState<How | "">(HOW.some((h) => h.value === fix?.method) ? (fix!.method as How) : fix ? "BANK_TRANSFER" : ""), [done, setDone] = useState(false);
  const s = useSubmit(async (fd) => { const r = await submitPayment(fd); return r.ok ? { ok: true as const } : r; }, () => { setDone(true); window.scrollTo(0, 0); });
  if (done) return <div className="grid gap-6"><div role="status" className="flex items-start gap-4"><span className="grid size-14 shrink-0 place-items-center rounded-md bg-paid text-white"><Check className="size-9" strokeWidth={3} /></span><div><h1>Thank you</h1><p className="text-xl">We have noted {inr(digits(amount))}. The treasurer will check it, and then your receipt will be ready here.</p></div></div><Button asChild className="h-14 text-lg"><Link href={`/my?flat=${flat.number}`}>Finish</Link></Button></div>;
  return (
    <form className="grid gap-7" onSubmit={(e) => { e.preventDefault(); if (!how) return s.setError("Tap how you paid."); if (what === "OTHERS" && !purpose.trim()) return s.setError("Tell us what it is for."); s.send(new FormData(e.currentTarget)); }}>
      <input type="hidden" name="flatId" value={flat.id} />{fix && <input type="hidden" name="id" value={fix.id} />}<input type="hidden" name="method" value={how} /><input type="hidden" name="for" value={items.some((i) => i.billId === what) ? what : ""} /><input type="hidden" name="purpose" value={what === "OTHERS" ? purpose : what === "AHEAD" ? "Paid ahead for future bills" : what.startsWith("COLL:") ? `Collection: ${collections.find((c) => `COLL:${c.id}` === what)?.title ?? ""}` : ""} />
      <Pick label="What did you pay for?" cols={1} value={what} onChange={(w) => { setWhat(w); const bill = items.find((i) => i.billId === w), c = collections.find((x) => `COLL:${x.id}` === w); if (bill) setAmount(plain(bill.due)); else if (w === "") setAmount(plain(due)); else if (c?.amount) setAmount(plain(c.amount)); s.setError(undefined); }} options={[...(items.length > 1 && Number(due) > 0 ? [{ value: "", label: "Everything pending", note: inr(due) }] : []), ...items.map((i) => ({ value: i.billId, label: i.title, note: inr(i.due) })), ...collections.filter((c) => !items.some((i) => i.collectionId === c.id)).map((c) => ({ value: `COLL:${c.id}`, label: c.title, note: c.closed ? "Closed" : undefined })), { value: "AHEAD", label: "Paid ahead for future bills" }, { value: "OTHERS", label: "Something else" }]} />
      {what === "OTHERS" && <label className="block"><span className="mb-2 block text-lg font-medium">What is it for?</span><input value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={200} placeholder="For example: donation for the festival" className="field !h-14 text-lg" /></label>}
      <Amount label="How much did you pay?" value={amount} onChange={setAmount} />
      <Pick label="How did you pay?" options={[...HOW]} value={how} onChange={(h) => { setHow(h); s.setError(undefined); }} />
      <label className="block"><span className="mb-2 block text-lg font-medium">Date</span><input name="date" type="date" required max={today} defaultValue={fix?.date ?? today} className="field !h-14 text-lg" /></label>
      {how && how !== "CASH" && <div className="grid gap-5"><label className="block"><span className="mb-2 block text-lg font-medium">Screenshot or photo of the payment</span><input name="proof" type="file" accept={PROOF} className="w-full file:mr-3 file:h-12 file:rounded-md file:border file:border-solid file:border-rule2 file:bg-paper file:px-4 file:font-medium" /></label><label className="block"><span className="mb-2 block text-lg font-medium">{how === "CHEQUE" ? "Or the cheque number" : "Or its UPI or reference number"}</span><input name="reference" autoComplete="off" defaultValue={fix?.reference} className="field !h-14 text-lg" /></label></div>}
      <Trouble {...s} />
      <Button className="h-16 !text-xl" disabled={s.pending}>{s.pending ? "Sending…" : "Tell the treasurer"}</Button>
    </form>
  );
}

"use client";
import { newKey } from "@/lib/key";
import { useMemo, useState } from "react";
import { receiveOther } from "@/app/actions";
import { inr } from "@/lib/money";
import { PROOF, Trouble, useSubmit } from "./form";
import { Amount, digits, HOW, Pick, type How } from "./pick";
import type { PayFlat, Saved } from "./receive";
import { Button } from "./ui/button";

export type From = "FLAT" | "BUILDER" | "DONATION" | "DEPOSIT" | "OTHER";
export type OpenCollection = { id: string; title: string; gift: boolean };
const SAY = {
  BUILDER: { note: "Money the builder pays for running the society.", general: "Common maintenance", detail: "Details", hint: "For example, October to December" },
  DONATION: { note: "Someone gives it freely. It is not returned.", general: "The society in general", detail: "Details", hint: "For example, for the garden" },
  DEPOSIT: { note: "The society keeps it and gives it back later. It is not counted as income.", general: "Not for a collection", detail: "What is the deposit for?", hint: "For example, hall booking or shifting" },
  OTHER: { note: "Bank interest, hall rent, scrap sale and the like.", general: "Not for a collection", detail: "What is it?", hint: "For example, bank interest" },
} as const;

/** Money that does not come from a flat's dues. */
export function ReceiveOther({ source, building, today, flats, open, accounts, coll: coll0, onDone }: { source: Exclude<From, "FLAT">; building: string; today: string; flats: PayFlat[]; open: OpenCollection[]; accounts: { id: string; name: string }[]; coll?: string; onDone: (d: Saved) => void }) {
  const say = SAY[source], must = source === "DEPOSIT" || source === "OTHER", key = useMemo(() => newKey(), []);
  const [coll, setColl] = useState(coll0 ?? ""), [amount, setAmount] = useState(""), [how, setHow] = useState<How | "">(""), [date, setDate] = useState(today), [payer, setPayer] = useState(""), [flatId, setFlatId] = useState("");
  const flat = flats.find((f) => f.id === flatId);
  const s = useSubmit(receiveOther, (r) => { const d = r.data as { id: string; receipt: string; amount: string; payer: string; purpose: string }; onDone({ amount: d.amount, who: `${d.payer === "Name not given" ? "a well-wisher" : d.payer}${flat ? `, flat ${flat.number}` : ""}`, receipt: d.receipt, receiptHref: `/api/receipts/other/${d.id}`, mobile: flat?.mobile, noNumber: flat ? { href: `/flats/${flat.id}` } : undefined, extra: source === "DEPOSIT" ? "This is a deposit. It is on the list “To give back” until you return it." : undefined, what: d.purpose, date }); });
  return (
    <form className="grid gap-7" aria-label={`Money received, ${building}`} onSubmit={(e) => { e.preventDefault(); if (source === "DEPOSIT" && !payer.trim() && !flatId) return s.setError("Write who gave the deposit, or choose the flat."); if (!how) return s.setError("Tap how the money was paid: cash, UPI, bank transfer or cheque."); s.send(new FormData(e.currentTarget)); }}>
      <input type="hidden" name="key" value={key} /><input type="hidden" name="source" value={source} /><input type="hidden" name="collectionId" value={coll} /><input type="hidden" name="method" value={how} />
      <p className="-mt-4 text-mute">{say.note}</p>
      <Amount label="Amount received" value={amount} onChange={setAmount} />
      {source !== "BUILDER" && <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <label className="block"><span className="mb-2 block text-lg font-medium">{source === "DONATION" ? "Name of the donor" : "Who gave it?"}{source !== "DEPOSIT" && <span className="font-normal text-mute"> (if you want)</span>}</span><input name="payer" maxLength={80} autoComplete="off" className="field !h-14 text-lg" placeholder={flat?.owner ?? ""} value={payer} onChange={(e) => setPayer(e.target.value)} /></label>
        <label className="block"><span className="mb-2 block text-lg font-medium">Is it a flat?</span><select name="flatId" className="field !h-14 text-lg" value={flatId} onChange={(e) => setFlatId(e.target.value)}><option value="">No</option>{flats.map((f) => <option key={f.id} value={f.id}>{f.number}{f.owner ? `, ${f.owner}` : ""}</option>)}</select></label>
      </div>}
      {open.length > 0 && !coll0 && <Pick label="What is it for?" cols={1} options={[{ value: "", label: say.general }, ...open.map((c) => ({ value: c.id, label: c.title }))]} value={coll} onChange={setColl} />}
      <label className="block"><span className="mb-2 block text-lg font-medium">{say.detail}{!(must && !coll) && <span className="font-normal text-mute"> (if you want)</span>}</span><input name="purpose" required={must && !coll} maxLength={120} autoComplete="off" placeholder={say.hint} className="field !h-14 text-lg" /></label>
      <Pick label="How was it paid?" options={[...HOW]} value={how} onChange={(h) => { setHow(h); s.setError(undefined); }} />
      <label className="block"><span className="mb-2 block text-lg font-medium">Date</span><input name="date" type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} className="field !h-14 text-lg" /></label>
      <details className="border-y py-3"><summary className="text-lg text-adv">Add a photo, number or note</summary><div className="grid gap-4 pt-4">
        {source === "BUILDER" && <label><span className="mb-1 block font-medium">Name on the receipt</span><input name="payer" maxLength={80} autoComplete="off" placeholder="Builder office" className="field" value={payer} onChange={(e) => setPayer(e.target.value)} /></label>}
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

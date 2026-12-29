"use client";
import { newKey } from "@/lib/key";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { IndianRupee, Receipt } from "lucide-react";
import { createExpense, recordPayment } from "@/app/actions";
import { METHOD, opts } from "@/lib/labels";
import { inr } from "@/lib/money";
import { cn } from "@/lib/cn";
import { Button, type ButtonProps } from "./ui/button";
import { Dialog, DialogContent, DialogTrigger } from "./ui/dialog";
import { useT } from "./lang";
import { ActionForm, PROOF, Trouble, useSubmit } from "./form";
import { FlatPicker, type FlatOption } from "./flat-picker";

type Flat = FlatOption & { due: string; advance: string };
export type Quick = { today: string; canApprove: boolean; accounts: { id: string; name: string; type: string; isDefault: boolean }[]; categories: { id: string; name: string }[]; vendors: string[]; flats: Flat[] };
type Btn = Pick<ButtonProps, "variant" | "size" | "className"> & { children?: React.ReactNode };

function useQuick(open: boolean, stamp = 0) {
  const [q, setQ] = useState<Quick>(), [bad, setBad] = useState(false);
  useEffect(() => {
    if (!open) return;
    let on = true; setBad(false);
    fetch("/api/quick").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => on && setQ(d)).catch(() => on && setBad(true));
    return () => { on = false; };
  }, [open, stamp]);
  return { q, bad };
}
const Wait = ({ bad }: { bad: boolean }) => <p className="py-10 text-center text-mute">{bad ? "This could not be loaded. Close and try again." : "Loading…"}</p>;
/** Where money of each method normally lands; the treasurer can still choose another account. */
const landing = (q: Quick, method: string) => { const of = (t: string) => q.accounts.find((a) => a.type === t); return (method === "CASH" ? of("CASH") : (method === "UPI" ? of("UPI") : undefined) ?? of("BANK") ?? of("UPI"))?.id ?? ""; };

export function AddPayment({ flatId, children, ...btn }: { flatId?: string } & Btn) {
  const T = useT();
  const [open, setOpen] = useState(false), [stamp, setStamp] = useState(0), { q, bad } = useQuick(open, stamp);
  const [last, setLast] = useState<{ receipt: string; id: string; text: string }>();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setLast(undefined); }}>
      <DialogTrigger asChild><Button {...btn}>{children ?? <><IndianRupee />{T("Add payment")}</>}</Button></DialogTrigger>
      <DialogContent title={T("Add payment")}>
        {last && <p className="mb-4 rounded-md bg-paid-w/60 px-3 py-2">{last.text} <a className="link" href={`/api/receipts/${last.id}`} target="_blank" rel="noreferrer">Open receipt {last.receipt}</a></p>}
        {q ? <PayForm key={stamp} q={q} flatId={last ? undefined : flatId} onDone={(r, text) => { setLast({ receipt: r.receipt, id: r.id, text }); setStamp((s) => s + 1); }} /> : <Wait bad={bad} />}
      </DialogContent>
    </Dialog>
  );
}
function PayForm({ q, flatId, onDone }: { q: Quick; flatId?: string; onDone: (r: { id: string; receipt: string }, text: string) => void }) {
  const [flat, setFlat] = useState<Flat | null>(() => q.flats.find((f) => f.id === flatId) ?? null), key = useMemo(() => newKey(), []);
  const start = flat && Number(flat.due) > 0 ? flat.due.replace(/\.00$/, "") : "";
  const [amount, setAmount] = useState(start), [method, setMethod] = useState(() => (typeof localStorage === "undefined" ? "UPI" : localStorage.getItem("kimf-method") ?? "UPI")), [account, setAccount] = useState(() => landing(q, method)), amt = useRef<HTMLInputElement>(null);
  const s = useSubmit(recordPayment, (r) => { try { localStorage.setItem("kimf-method", method); } catch {} onDone(r.data as { id: string; receipt: string }, `${inr(amount.replace(/[₹,\s]/g, ""))} saved for flat ${flat?.number}.`); });
  const pick = (m: string) => { setMethod(m); setAccount(landing(q, m)); };
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!flat) return s.setError("Choose a flat."); s.send(new FormData(e.currentTarget)); }}>
      <input type="hidden" name="key" value={key} /><input type="hidden" name="method" value={method} />
      <div>
        <p className="mb-1 font-medium">Flat</p>
        <FlatPicker flats={q.flats} value={flatId} autoFocus={!flatId} onPick={(f) => { const x = f as Flat | null; setFlat(x); if (x) { setAmount(Number(x.due) > 0 ? x.due.replace(/\.00$/, "") : ""); setTimeout(() => amt.current?.select(), 0); } }} />
        {flat && <p className="mt-1 text-mute">{flat.dueText}{Number(flat.due) > 0 ? ". The full amount is filled in; change it for a part or extra payment." : ". Any payment is kept as advance."}</p>}
      </div>
      <label><span className="mb-1 block font-medium">Amount</span><span className="relative block"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-xl text-mute">₹</span><input ref={amt} name="amount" required inputMode="decimal" autoComplete="off" className="field num !h-13 pl-8 !text-2xl font-semibold" value={amount} onChange={(e) => setAmount(e.target.value)} /></span></label>
      <div role="radiogroup" aria-label="Paid by"><p className="mb-1 font-medium">Paid by</p><div className="grid grid-cols-4 overflow-hidden rounded-md border border-rule2 max-[430px]:grid-cols-3">{Object.entries(METHOD).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={method === k} onClick={() => pick(k)} className={cn("-mb-px -mr-px h-10 border-b border-r border-rule px-1 text-[0.95rem]", method === k ? "bg-navy font-medium text-white" : "hover:bg-wash")}>{k === "BANK_TRANSFER" ? "Bank" : l}</button>)}</div></div>
      <div className="grid grid-cols-2 gap-3 max-[430px]:grid-cols-1">
        <label><span className="mb-1 block font-medium">{method === "CHEQUE" ? "Cheque number" : "Reference number"} {method === "CASH" && <span className="font-normal text-mute">(optional)</span>}</span><input name="reference" autoComplete="off" className="field" /></label>
        <label><span className="mb-1 block font-medium">Date</span><input name="date" type="date" required max={q.today} defaultValue={q.today} className="field" /></label>
      </div>
      <details className="rounded-md border px-3 py-2"><summary>Account, proof and notes</summary><div className="grid gap-3 pt-3 pb-1">
        <label><span className="mb-1 block font-medium">Received in</span><select name="accountId" className="field" value={account} onChange={(e) => setAccount(e.target.value)}>{!account && <option value="">Choose</option>}{q.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label><span className="mb-1 block font-medium">Proof <span className="font-normal text-mute">(photo or PDF)</span></span><input name="proof" type="file" accept={PROOF} className="w-full" /></label>
        <label><span className="mb-1 block font-medium">Notes</span><input name="notes" className="field" /></label>
      </div></details>
      <Trouble {...s} />
      {!s.confirm && <Button size="lg" disabled={s.pending}>{s.pending ? "Saving…" : "Save payment"}</Button>}
    </form>
  );
}

export function AddExpense({ children, ...btn }: Btn) {
  const [open, setOpen] = useState(false), { q, bad } = useQuick(open), [last, setLast] = useState<{ id: string; number: string }>();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setLast(undefined); }}>
      <DialogTrigger asChild><Button {...btn}>{children ?? <><Receipt />Add expense</>}</Button></DialogTrigger>
      <DialogContent title="Add expense">
        {last && <p className="mb-4 rounded-md bg-paid-w/60 px-3 py-2">{last.number} saved. <Link className="link" href={`/expenses/${last.id}`} onClick={() => setOpen(false)}>Open it</Link></p>}
        {q ? <ActionForm key={last?.id ?? "new"} action={createExpense} submit="Save expense" onDone={(r) => setLast(r.data as { id: string; number: string })} fields={[
          { name: "amount", label: "Amount", type: "money", required: true, half: true }, { name: "date", label: "Bill date", type: "date", required: true, value: q.today, max: q.today, half: true },
          { name: "categoryId", label: "Category", type: "select", required: true, options: q.categories.map((c) => ({ value: c.id, label: c.name })), half: true }, { name: "vendorName", label: "Vendor", list: q.vendors, half: true },
          { name: "description", label: "What was it for", required: true },
          { name: "bill", label: "Bill or invoice", type: "file", hint: "Photo or PDF, up to 8 MB" },
          ...(q.canApprove ? [{ name: "approveNow", label: "Approve now", type: "checkbox" as const, checked: true }] : []),
          { name: "isPaid", label: "Already paid", type: "checkbox", hint: q.canApprove ? undefined : "The payment is entered in the accounts once an administrator approves it" },
          { name: "method", label: "Paid by", type: "select", required: true, value: "UPI", options: opts(METHOD), half: true, when: { name: "isPaid", is: ["1"] } }, { name: "paidOn", label: "Paid on", type: "date", required: true, value: q.today, max: q.today, half: true, when: { name: "isPaid", is: ["1"] } },
          { name: "accountId", label: "Paid from", type: "select", placeholder: "Usual account", options: q.accounts.map((a) => ({ value: a.id, label: a.name })), half: true, when: { name: "isPaid", is: ["1"] } }, { name: "reference", label: "Payment reference", half: true, when: { name: "isPaid", is: ["1"] } },
          { name: "more", label: "Add invoice number, contact or notes", type: "checkbox" },
          { name: "invoiceNo", label: "Invoice number", half: true, when: { name: "more", is: ["1"] } }, { name: "vendorContact", label: "Vendor contact", half: true, when: { name: "more", is: ["1"] } }, { name: "notes", label: "Notes", type: "textarea", when: { name: "more", is: ["1"] } },
        ]} /> : <Wait bad={bad} />}
      </DialogContent>
    </Dialog>
  );
}

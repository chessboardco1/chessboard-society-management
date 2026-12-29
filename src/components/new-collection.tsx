"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createCollection } from "@/app/actions";
import { inr } from "@/lib/money";
import { cn } from "@/lib/cn";
import { Trouble, useSubmit } from "./form";
import { Amount, digits, Pick } from "./pick";
import { Button } from "./ui/button";
type F = { id: string; number: string; floor: number };
export function NewCollection({ flats, active, today }: { flats: F[]; active: number; today: string }) {
  const [type, setType] = useState(""), [title, setTitle] = useState(""), [how, setHow] = useState<"SAME" | "ANY">("SAME"), [amount, setAmount] = useState(""), [who, setWho] = useState<"ALL" | "SOME">("ALL"), [on, setOn] = useState<string[]>([]), router = useRouter();
  const s = useSubmit(createCollection, (r) => router.push(`/collections/${(r.data as { id: string }).id}`)), n = who === "ALL" ? active : on.length, each = Number(digits(amount)) || 0, year = today.slice(0, 4), hint = { FESTIVAL: `For example, Diwali ${year}`, DEPOSIT: "For example, Renovation deposit", REPAIR_FUND: "For example, Solar installation", OTHER: "For example, Club membership" }[type] ?? "";
  return (
    <form className="mx-auto grid w-full max-w-2xl gap-7" onSubmit={(e) => { e.preventDefault(); if (!type) return s.setError("Tap what you are collecting for."); s.send(new FormData(e.currentTarget)); }}>
      <h1>New collection</h1>
      <input type="hidden" name="type" value={type} /><input type="hidden" name="how" value={how} /><input type="hidden" name="who" value={how === "ANY" ? "ALL" : who} />{who === "SOME" && on.map((id) => <input key={id} type="hidden" name="flatIds" value={id} />)}
      <Pick label="What is it for?" value={type} onChange={(t) => { setType(t); s.setError(undefined); }} options={[{ value: "FESTIVAL", label: "Festival" }, { value: "DEPOSIT", label: "Deposit" }, { value: "REPAIR_FUND", label: "Repair or new work" }, { value: "OTHER", label: "Something else" }]} />
      <label className="block"><span className="mb-2 block text-lg font-medium">Name</span><input name="title" required maxLength={60} autoComplete="off" placeholder={hint} className="field !h-14 text-lg" value={title} onChange={(e) => setTitle(e.target.value)} /><span className="mt-1 block text-mute">Owners see this name on their account and receipt.</span></label>
      <Pick label="How much?" value={how} onChange={setHow} options={[{ value: "SAME", label: "Same from every flat" }, { value: "ANY", label: "Any amount they like" }]} />
      {how === "ANY" && <p className="-mt-4 text-mute">Choose this also when the money will come only from the builder or donations.</p>}
      {how === "SAME" && <>
        <Amount label="Amount for each flat" value={amount} onChange={setAmount} />
        <Pick label="Which flats?" value={who} onChange={setWho} options={[{ value: "ALL", label: `All ${active} flats` }, { value: "SOME", label: "Only some flats" }]} />
        {who === "SOME" && <div className="grid grid-cols-4 gap-1.5">{flats.map((f) => { const x = on.includes(f.id); return <button key={f.id} type="button" aria-pressed={x} onClick={() => setOn((o) => (x ? o.filter((i) => i !== f.id) : [...o, f.id]))} className={cn("num h-12 rounded-md border text-lg", x ? "border-navy bg-navy font-semibold text-white" : "border-rule2 bg-paper hover:border-ink")}>{f.number}</button>; })}</div>}
        <label className="block"><span className="mb-2 block text-lg font-medium">Last date to pay <span className="font-normal text-mute">(if there is one)</span></span><input name="dueDate" type="date" min={today} className="field !h-14 text-lg" /></label>
        {each > 0 && n > 0 && <p className="border-y py-4 text-lg">{n} flat{n > 1 ? "s" : ""} × {inr(each)} = <b className="num font-semibold">{inr(n * each)}</b></p>}
      </>}
      <details className="border-y py-3"><summary className="text-lg text-adv">Add the expected cost or details</summary><div className="grid gap-4 pt-4">
        <label><span className="mb-1 block font-medium">Expected cost</span><input name="budget" inputMode="decimal" autoComplete="off" className="field" /></label>
        <label><span className="mb-1 block font-medium">Details for members</span><textarea name="details" rows={4} className="field" placeholder="For example, the vendor, the plan, who approved it" /></label>
      </div></details>
      <Trouble {...s} />
      <Button className="h-16 !text-xl" disabled={s.pending}>{s.pending ? "Starting…" : "Start this collection"}</Button>
    </form>
  );
}

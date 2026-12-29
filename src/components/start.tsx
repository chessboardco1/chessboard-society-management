"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { quickStart } from "@/app/actions";
import { fmtMonth } from "@/lib/dates";
import { Trouble, useSubmit } from "./form";
import { Amount, Pick } from "./pick";
import { Button } from "./ui/button";
export function Start({ now, next }: { now: string; next: string }) {
  const [amount, setAmount] = useState(""), [month, setMonth] = useState(now), [bank, setBank] = useState(""), [cash, setCash] = useState(""), router = useRouter(), s = useSubmit(quickStart, () => router.push("/names?first=1"));
  return (
    <form className="mx-auto grid w-full max-w-2xl gap-8" onSubmit={(e) => { e.preventDefault(); s.send(new FormData(e.currentTarget)); }}>
      <header><h1>Three questions to begin</h1><p className="mt-1 text-lg text-mute">You answer these only once.</p></header>
      <Amount label="1. How much does each flat pay every month?" value={amount} onChange={setAmount} />
      <div><input type="hidden" name="month" value={month.slice(0, 7)} /><Pick label="2. From which month?" value={month} onChange={setMonth} options={[{ value: now, label: `This month, ${fmtMonth(now)}` }, { value: next, label: `Next month, ${fmtMonth(next)}` }]} /></div>
      <div><p className="mb-3 text-lg font-medium">3. How much money does the society have today?</p><div className="grid gap-4 sm:grid-cols-2">{([["bank", "In the bank", bank, setBank], ["cash", "In cash", cash, setCash]] as const).map(([n, l, v, set]) => <label key={n} className="block"><span className="mb-1 block">{l}</span><span className="relative block"><span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl text-mute">₹</span><input name={n} inputMode="decimal" autoComplete="off" placeholder="0" className="field num !h-14 !pl-10 !text-2xl" value={v} onChange={(e) => set(e.target.value)} /></span></label>)}</div></div>
      <Trouble {...s} />
      <Button className="h-16 !text-xl" disabled={s.pending}>{s.pending ? "Getting ready…" : "Continue"}</Button>
    </form>
  );
}

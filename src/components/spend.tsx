"use client";
import { newKey } from "@/lib/key";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { createExpense } from "@/app/actions";
import { inr } from "@/lib/money";
import { PROOF, Trouble, useSubmit } from "./form";
import { Amount, digits, HOW, Pick, type How } from "./pick";
import { Button } from "./ui/button";
import { useT } from "./lang";

/** The kinds a building pays for most, in everyday words. Everything else is under "Something else". */
const COMMON: [category: string, word: string][] = [["Electricity", "Electricity"], ["Water", "Water"], ["Lift Maintenance", "Lift"], ["Security Guards", "Security guard"], ["Housekeeping", "Cleaning"], ["Plumbing", "Plumber"], ["Building Maintenance", "Repairs"], ["Festival and Events", "Festival"]];
type Coll = { id: string; title: string; type: string };
/** The usual kind of spending for each kind of collection */
const USUAL: Record<string, string> = { FESTIVAL: "Festival and Events", REPAIR_FUND: "Building Maintenance" };
type Props = { /** Running collections, and the one this was opened from */ open: Coll[]; coll?: string; today: string; canApprove: boolean; categories: { id: string; name: string }[]; vendors: string[] };
type Done = { id: string; amount: string; what: string; status: string };

export function Spend(p: Props) {
  const T = useT();
  const [round, setRound] = useState(0), [done, setDone] = useState<Done>(), router = useRouter();
  if (done) return (
    <div className="grid gap-6">
      <div role="status" className="flex items-start gap-4"><span className="grid size-14 shrink-0 place-items-center rounded-md bg-paid text-white"><Check className="size-9" strokeWidth={3} /></span><div><h1>{T("Saved")}</h1><p className="text-xl">{inr(done.amount)} for {done.what}</p>{done.status === "PENDING_APPROVAL" && <p className="mt-1 text-lg text-part">It enters the accounts once the administrator says OK.</p>}{done.status === "APPROVED" && <p className="mt-1 text-lg text-part">Not paid yet. Open it and tap Record payment when you pay.</p>}</div></div>
      <Link href={`/expenses/${done.id}`} className="link text-lg">{T("Open this entry")}</Link>
      <div className="grid grid-cols-2 gap-3 border-t pt-6"><Button variant="outline" className="h-14 text-lg" onClick={() => { setDone(undefined); setRound((r) => r + 1); }}>{T("Add another")}</Button><Button className="h-14 text-lg" onClick={() => router.push(p.open.some((c) => c.id === p.coll) ? `/collections/${p.coll}` : "/")}>{T("Finish")}</Button></div>
    </div>
  );
  return <Form key={round} {...p} onDone={setDone} />;
}
function Form({ today, canApprove, categories, vendors, open, coll: coll0, onDone }: Props & { onDone: (d: Done) => void }) {
  const T = useT();
  const key = useMemo(() => newKey(), []), [amount, setAmount] = useState(""), [coll, setColl] = useState(open.some((c) => c.id === coll0) ? coll0! : ""), usual = (id: string) => categories.find((c) => c.name === USUAL[open.find((o) => o.id === id)?.type ?? ""])?.id ?? "", [cat, setCat] = useState(() => usual(coll)), [other, setOther] = useState(""), [note, setNote] = useState(""), [how, setHow] = useState<How | "LATER" | "">("");
  const common = COMMON.flatMap(([n, label]) => { const c = categories.find((x) => x.name === n); return c ? [{ value: c.id, label }] : []; }), rest = categories.filter((c) => !common.some((x) => x.value === c.id));
  const word = common.find((c) => c.value === cat)?.label ?? categories.find((c) => c.id === other)?.name ?? "", what = note.trim() || word;
  const s = useSubmit(createExpense, (r) => { const d = r.data as { id: string; status: string }; window.scrollTo(0, 0); onDone({ ...d, amount: digits(amount), what }); });
  return (
    <form className="grid gap-7" onSubmit={(e) => { e.preventDefault(); if (!cat) return s.setError(T("Tap what the money was for.")); if (cat === "other" && !other) return s.setError(T("Choose the kind of expense.")); if (!how) return s.setError(T("Tap how it was paid.")); s.send(new FormData(e.currentTarget)); }}>
      <div><h1>{T("Add expense")}</h1>{coll0 && coll === coll0 && <p className="mt-1 text-xl">For {open.find((c) => c.id === coll)?.title}</p>}</div>
      <input type="hidden" name="key" value={key} /><input type="hidden" name="categoryId" value={cat === "other" ? other : cat} /><input type="hidden" name="description" value={what} /><input type="hidden" name="collectionId" value={coll} />{canApprove && <input type="hidden" name="approveNow" value="1" />}{how && how !== "LATER" && <><input type="hidden" name="isPaid" value="1" /><input type="hidden" name="method" value={how} /></>}
      <Amount label={T("How much?")} value={amount} onChange={setAmount} />
      <div className="grid gap-3"><Pick label={T("What was it for?")} cols={3} options={[...common, { value: "other", label: "Something else" }].map((o) => ({ ...o, label: T(o.label) }))} value={cat} onChange={(c) => { setCat(c); s.setError(undefined); }} />
        {cat === "other" && <select aria-label={T("Kind of expense")} className="field !h-14 text-lg" value={other} onChange={(e) => setOther(e.target.value)}><option value="">{T("Choose the kind")}</option>{rest.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        <label className="block"><span className="mb-1 block font-medium">{T("Details")} <span className="font-normal text-mute">{T("(if you want)")}</span></span><input className="field !h-14 text-lg" autoComplete="off" placeholder={T("For example, lift door repair")} value={note} onChange={(e) => setNote(e.target.value)} /></label></div>
      {open.length > 0 && !coll0 && <Pick label={T("Which money is it from?")} cols={1} options={[{ value: "", label: T("Day-to-day society money") }, ...open.map((c) => ({ value: c.id, label: c.title }))]} value={coll} onChange={(c) => { setColl(c); if (!cat && usual(c)) setCat(usual(c)); }} />}
      <Pick label={T("How was it paid?")} options={[...HOW, { value: "LATER" as const, label: T("Not paid yet") }].map((o) => ({ ...o, label: T(o.label) }))} value={how} onChange={(h) => { setHow(h); s.setError(undefined); }} />
      <label className="block"><span className="mb-2 block text-lg font-medium">{T("Date")}</span><input name="date" type="date" required max={today} defaultValue={today} className="field !h-14 text-lg" /></label>
      <label className="block"><span className="mb-2 block text-lg font-medium">{T("Photo of the bill")} <span className="font-normal text-mute">{T("(if you have it)")}</span></span><input name="bill" type="file" accept={PROOF} className="w-full file:mr-3 file:h-12 file:rounded-md file:border file:border-solid file:border-rule2 file:bg-paper file:px-4 file:font-medium" /></label>
      <details className="border-y py-3"><summary className="text-lg text-adv">{T("Add shop or person, and payment number")}</summary><div className="grid gap-4 pt-4"><label><span className="mb-1 block font-medium">{T("Vendor name")}</span><input name="vendorName" list="vendors" autoComplete="off" className="field" /><datalist id="vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist></label><label><span className="mb-1 block font-medium">{T("Vendor phone number")}</span><input name="vendorContact" type="tel" inputMode="tel" autoComplete="off" className="field" /></label><label><span className="mb-1 block font-medium">{how === "CHEQUE" ? T("Cheque number") : T("UPI or reference number")}</span><input name="reference" autoComplete="off" className="field" /></label></div></details>
      <Trouble {...s} />
      {!s.confirm && <Button className="h-16 !text-xl" disabled={s.pending}>{s.pending ? T("Saving…") : Number(digits(amount)) > 0 ? `${T("Save")} ${inr(digits(amount))}` : T("Save")}</Button>}
    </form>
  );
}

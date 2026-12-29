"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { saveNames } from "@/app/actions";
import { inr } from "@/lib/money";
import { Trouble, useSubmit } from "./form";
import { Button } from "./ui/button";
type R = { id: string; number: string; name: string; mobile: string; old: string | null };
/** The whole building on one page, like the register at the gate. */
export function Names({ rows, first }: { rows: R[]; first: boolean }) {
  const router = useRouter(), s = useSubmit(saveNames, () => first && router.push("/")), box = "field !h-12";
  const save = <Button className="h-14 w-full !text-xl" disabled={s.pending}>{s.pending ? "Saving…" : "Save"}</Button>;
  return (
    <form className="mx-auto grid w-full max-w-4xl gap-6" onSubmit={(e) => { e.preventDefault(); s.send(new FormData(e.currentTarget)); }}>
      <header><h1>Names and mobile numbers</h1><p className="mt-1 text-lg text-mute">Fill what you know now and save. You can come back for the rest. “Old dues” is what a flat owed before this app; leave it empty if nothing.</p>{first && <p className="mt-2"><Link href="/" className="link text-lg">Do this later</Link></p>}</header>
      <div className="panel divide-y">{rows.map((r) => <div key={r.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[3.5rem_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.8fr)]">
        <input type="hidden" name="flat" value={r.id} /><b className="num text-lg font-semibold">{r.number}</b>
        <input name={`name-${r.id}`} aria-label={`Flat ${r.number}, name`} placeholder="Name" defaultValue={r.name} autoComplete="off" className={box} />
        <input name={`mobile-${r.id}`} aria-label={`Flat ${r.number}, mobile`} placeholder="Mobile" type="tel" defaultValue={r.mobile} autoComplete="off" className={`${box} max-sm:col-start-2`} />
        {r.old ? <span className="text-mute max-sm:col-start-2">Old dues {inr(r.old)}</span> : <input name={`dues-${r.id}`} aria-label={`Flat ${r.number}, old dues`} placeholder="Old dues ₹" inputMode="decimal" autoComplete="off" className={`${box} num max-sm:col-start-2`} />}
      </div>)}</div>
      <div className="sticky bottom-0 -mx-4 grid gap-3 border-t bg-wash px-4 py-3"><Trouble {...s} />{!s.confirm && save}</div>
      <p className="text-mute">Have a list in Excel? <Link className="link" href="/flats#import">Bring it in from there</Link></p>
    </form>
  );
}

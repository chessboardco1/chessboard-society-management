"use client";
import { useState } from "react";
import { flagEntries } from "@/app/actions";
import { Button } from "./ui/button";
import { Trouble, useSubmit } from "./form";
/** Wraps a table whose rows carry checkboxes named "ids", and marks the ticked ones for review. */
export function ReviewForm({ entity, enabled, children }: { entity: "Payment" | "Expense"; enabled: boolean; children: React.ReactNode }) {
  const [n, setN] = useState(0), [note, setNote] = useState(""), [stamp, setStamp] = useState(0), s = useSubmit(flagEntries, () => { setN(0); setNote(""); setStamp((x) => x + 1); });
  if (!enabled) return <>{children}</>;
  return (
    <form key={stamp} onChange={(e) => setN(new FormData(e.currentTarget).getAll("ids").length)} onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget), b = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null; fd.set("entity", entity); fd.set("on", b?.value ?? "1"); fd.set("note", note); s.send(fd); }}>
      {children}
      {n > 0 && <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-ink bg-paper px-4 py-3 max-lg:bottom-15"><b className="num">{n} selected</b><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should be checked?" aria-label="Review note" className="field !h-9 !w-64 max-sm:!w-full" /><Button size="sm" value="1" disabled={s.pending}>Mark for review</Button><Button size="sm" value="0" variant="outline" disabled={s.pending}>Clear mark</Button><Trouble {...s} /></div>}
    </form>
  );
}

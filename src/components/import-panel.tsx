"use client";
import { useRef, useState } from "react";
import { importFile } from "@/app/actions";
import { Button } from "./ui/button";
import { Trouble, useSubmit } from "./form";

type Data = { headings: string[]; checked: { line: number; values: string[]; problems: string[] }[]; bad: number; good: number; committed: boolean };
/** Download a template, upload it, look at every row, then save. */
export function ImportPanel({ kind, title, text, accountId, openingDate }: { kind: "payments" | "owners" | "statement"; title: string; text: string; accountId?: string; openingDate?: string }) {
  const [data, setData] = useState<Data>(), [name, setName] = useState(""), [asOn, setAsOn] = useState(openingDate), file = useRef<File | null>(null), input = useRef<HTMLInputElement>(null);
  const s = useSubmit(importFile, (r) => { const d = r.data as Data; if (d.committed) { setData(undefined); setName(""); file.current = null; if (input.current) input.current.value = ""; } else setData(d); });
  const go = (commit: boolean) => { if (!file.current) return s.setError("Choose a file."); const fd = new FormData(); fd.set("kind", kind); fd.set("file", file.current); if (commit) fd.set("commit", "1"); if (accountId) fd.set("accountId", accountId); if (asOn) fd.set("openingDate", asOn); s.send(fd); };
  return (
    <section className="panel p-4">
      <h2>{title}</h2><p className="mt-1 max-w-[62ch] text-mute">{text}</p>
      {openingDate && <label className="mt-3 block w-fit text-sm text-mute">Opening dues and advances are as on<input type="date" className="field mt-1 block w-44" value={asOn} max={openingDate} onChange={(e) => { setAsOn(e.target.value); setData(undefined); }} /></label>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button asChild variant="outline"><a href={`/api/templates/${kind}`} download>Download template</a></Button>
        <label className="inline-flex h-11 cursor-pointer items-center rounded-md border border-rule2 px-4 font-medium has-focus-visible:outline-2 hover:border-ink">{name ? "Choose another file" : "Choose filled file"}<input ref={input} type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0] ?? null; file.current = f; setName(f?.name ?? ""); setData(undefined); s.setError(undefined); }} /></label>
        {name && <span className="text-mute">{name}</span>}{name && !data && <Button onClick={() => go(false)} disabled={s.pending}>{s.pending ? "Reading…" : "Check the rows"}</Button>}
      </div>
      <div className="mt-3 empty:hidden"><Trouble {...s} /></div>
      {data && <div className="mt-4 grid gap-3">
        <p><b>{data.good}</b> row{data.good === 1 ? "" : "s"} ready{data.bad ? <>, <b className="text-due">{data.bad} with problems</b>. Fix them in the file and choose it again.</> : ". Check them, then save."}</p>
        <div className="max-h-96 overflow-auto rounded-md border"><table className="tbl"><thead className="sticky top-0 bg-paper"><tr><th>Row</th>{data.headings.map((h) => <th key={h}>{h}</th>)}<th>Check</th></tr></thead><tbody>{data.checked.map((r) => <tr key={r.line}><td className="num text-mute">{r.line}</td>{r.values.map((v, i) => <td key={i}>{v}</td>)}<td className={r.problems.length ? "text-due" : "text-paid"}>{r.problems.join(". ") || "Ready"}</td></tr>)}</tbody></table></div>
        <div className="flex gap-2"><Button disabled={s.pending || !!data.bad || !data.good} onClick={() => go(true)}>{s.pending ? "Saving…" : `Save ${data.good} row${data.good === 1 ? "" : "s"}`}</Button><Button variant="ghost" onClick={() => setData(undefined)}>Cancel</Button></div>
      </div>}
    </section>
  );
}

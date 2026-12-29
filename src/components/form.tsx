"use client";
import { newKey } from "@/lib/key";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import type { Result } from "@/app/actions";
import { cn } from "@/lib/cn";
import { Button, type ButtonProps } from "./ui/button";
import { Dialog, DialogContent, DialogTrigger } from "./ui/dialog";
import { FlatPicker, type FlatOption } from "./flat-picker";
import { useT } from "./lang";

export type Action = (fd: FormData) => Promise<Result>;
export type Field = {
  name: string; label: string; type?: "text" | "money" | "number" | "date" | "month" | "select" | "textarea" | "checkbox" | "file" | "tel" | "email" | "flat" | "flats" | "hidden" | "password";
  options?: { value: string; label: string; group?: string }[]; flats?: FlatOption[]; value?: string; checked?: boolean; required?: boolean; hint?: string; placeholder?: string; half?: boolean; max?: string; min?: string; list?: string[]; autoComplete?: string;
  /** Show only while another field has one of these values ("1" for a ticked box) */ when?: { name: string; is: string[] }; rows?: number; accept?: string;
  /** A select whose choices depend on another field */ optionsBy?: { name: string; map: Record<string, { value: string; label: string }[]> };
};
export const PROOF = "image/jpeg,image/png,image/webp,application/pdf";

/** Shrinks a phone photo before upload, so a proof is about 300 KB instead of 5 MB. */
export async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600_000) return file;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) : file;
  } catch { return file; }
}

/** Sends a form to a server action: loading state, errors in place, and an "are you sure" step when the server asks for one. */
export function useSubmit(action: Action, onDone?: (r: Extract<Result, { ok: true }>) => void) {
  const [pending, start] = useTransition(), [error, setError] = useState<string>(), [confirm, setConfirm] = useState<{ text: string; fd: FormData }>(), router = useRouter(), busy = useRef(false);
  const send = (fd: FormData) => {
    if (busy.current) return;
    busy.current = true; setError(undefined); setConfirm(undefined);
    start(async () => {
      try {
        for (const [k, v] of [...fd.entries()]) if (v instanceof File && v.size) fd.set(k, await shrink(v));
        const r = await action(fd);
        if (r.ok) { const l = (r.data as { logins?: Login[] } | undefined)?.logins; if (l?.length) showLogins(l); if (r.message) toast.success(r.message); onDone?.(r); router.refresh(); }
        else if (r.confirm) setConfirm({ text: r.confirm, fd });
        else setError(r.error);
      } catch (e) {
        if (e && typeof e === "object" && "digest" in e && String(e.digest).startsWith("NEXT_REDIRECT")) throw e;
        setError("The server could not be reached. Check your connection and try again.");
      } finally { busy.current = false; }
    });
  };
  const yes = () => { if (confirm) { confirm.fd.set("confirmed", "1"); send(confirm.fd); } };
  return { pending, error, setError, confirm: confirm?.text, yes, no: () => setConfirm(undefined), send };
}

export function Trouble({ error: raw, confirm: rawConfirm, yes, no, pending }: { error?: string; confirm?: string; yes: () => void; no: () => void; pending: boolean }) {
  const T = useT(), error = raw && T(raw), confirm = rawConfirm && T(rawConfirm);
  if (confirm) return (
    <div role="alertdialog" aria-label="Please confirm" className="rounded-md border border-part/50 bg-part-w/45 p-3">
      <p>{confirm}</p>
      <div className="mt-3 flex gap-2"><Button type="button" size="sm" onClick={yes} disabled={pending}>{T("Yes, continue")}</Button><Button type="button" size="sm" variant="outline" onClick={no}>{T("No, go back")}</Button></div>
    </div>
  );
  return error ? <p role="alert" className="rounded-md bg-due-w/50 px-3 py-2 text-due">{error}</p> : null;
}

export function Control({ f, value, set, id }: { f: Field; value: string; set: (v: string) => void; id: string }) {
  const p = { id, name: f.name, required: f.required, placeholder: f.placeholder, "aria-describedby": f.hint ? `${id}-h` : undefined, autoComplete: f.autoComplete ?? "off" };
  switch (f.type) {
    case "select": {
      const groups = [...new Set(f.options?.map((o) => o.group))];
      const opt = (o: { value: string; label: string }) => <option key={o.value} value={o.value}>{o.label}</option>;
      return <select {...p} className="field" value={value} onChange={(e) => set(e.target.value)}>{!f.required || !value ? <option value="">{f.placeholder ?? "Choose"}</option> : null}{groups.map((g) => (g ? <optgroup key={g} label={g}>{f.options!.filter((o) => o.group === g).map(opt)}</optgroup> : f.options!.filter((o) => !o.group).map(opt)))}</select>;
    }
    case "textarea": return <textarea {...p} rows={f.rows ?? 3} className="field" value={value} onChange={(e) => set(e.target.value)} />;
    case "file": return <input {...p} type="file" accept={f.accept ?? PROOF} className="w-full text-[0.95rem] file:mr-3 file:h-11 file:rounded-md file:border file:border-solid file:border-rule2 file:bg-paper file:px-4 file:font-medium" />;
    case "money": return <div className="relative"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute">₹</span><input {...p} type="text" inputMode="decimal" className="field num pl-7" value={value} onChange={(e) => set(e.target.value)} /></div>;
    default: return <><input {...p} type={f.type ?? "text"} inputMode={f.type === "number" ? "numeric" : undefined} min={f.min} max={f.max} list={f.list ? `${id}-l` : undefined} className="field" value={value} onChange={(e) => set(e.target.value)} />{f.list && <datalist id={`${id}-l`}>{f.list.map((x) => <option key={x} value={x} />)}</datalist>}</>;
  }
}

function FlatsBox({ f }: { f: Field }) {
  const [on, setOn] = useState<Set<string>>(new Set());
  return (
    <div className="grid max-h-56 grid-cols-4 gap-1 overflow-y-auto rounded-md border border-rule2 p-2">
      {f.flats!.map((x) => <label key={x.id} className={cn("num cursor-pointer rounded-md border px-2 py-1.5 text-center has-focus-visible:outline-2", on.has(x.id) ? "border-navy bg-navy text-white" : "border-rule")}><input type="checkbox" name={f.name} value={x.id} className="sr-only" checked={on.has(x.id)} onChange={(e) => setOn((s) => { const n = new Set(s); if (e.target.checked) n.add(x.id); else n.delete(x.id); return n; })} />{x.number}</label>)}
    </div>
  );
}

export function ActionForm({ action, fields, submit = "Save", onDone, onCancel, danger, hidden }: { action: Action; fields: Field[]; submit?: string; onDone?: (r: Extract<Result, { ok: true }>) => void; onCancel?: () => void; danger?: boolean; hidden?: Record<string, string> }) {
  const base = useId(), [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.name, f.type === "checkbox" ? (f.checked ? "1" : "") : f.value ?? ""])));
  const s = useSubmit(action, onDone), key = useMemo(() => newKey(), []);
  const shown = fields.filter((f) => !f.when || (f.when.is.includes(v[f.when.name] ?? "") && fields.some((g) => g.name === f.when!.name && (!g.when || g.when.is.includes(v[g.when.name] ?? "")))));
  return (
    <form className="grid grid-cols-2 gap-x-3 gap-y-4" onSubmit={(e) => { e.preventDefault(); s.send(new FormData(e.currentTarget)); }}>
      <input type="hidden" name="key" value={key} />
      {Object.entries(hidden ?? {}).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />)}
      {shown.map((f0) => {
        const f = f0.optionsBy ? { ...f0, options: f0.optionsBy.map[v[f0.optionsBy.name]] ?? [] } : f0;
        const id = `${base}-${f.name}`, set = (x: string) => setV((o) => { const n = { ...o, [f.name]: x }; for (const g of fields) if (g.optionsBy?.name === f.name) { const l = g.optionsBy.map[x] ?? []; if (!l.some((y) => y.value === n[g.name])) n[g.name] = g.required ? l[0]?.value ?? "" : ""; } return n; });
        if (f.type === "hidden") return <input key={f.name} type="hidden" name={f.name} value={f.value} />;
        if (f.type === "checkbox") return (
          <label key={f.name} className="col-span-2 flex cursor-pointer items-start gap-3 py-0.5"><input type="checkbox" name={f.name} value="1" checked={!!v[f.name]} onChange={(e) => set(e.target.checked ? "1" : "")} className="mt-0.5 size-5 shrink-0 accent-navy" /><span>{f.label}{f.hint && <span className="block text-sm text-mute">{f.hint}</span>}</span></label>
        );
        return (
          <div key={f.name} className={f.half ? "col-span-2 min-[430px]:col-span-1" : "col-span-2"}>
            <label htmlFor={id} className="mb-1 block font-medium">{f.label}{!f.required && f.type !== "select" && f.type !== "flats" && <span className="font-normal text-mute"> (optional)</span>}</label>
            {f.type === "flat" ? <FlatPicker name={f.name} flats={f.flats!} value={f.value} required={f.required} onPick={(x) => set(x?.id ?? "")} /> : f.type === "flats" ? <FlatsBox f={f} /> : <Control f={f} value={v[f.name] ?? ""} set={set} id={id} />}
            {f.hint && <p id={`${id}-h`} className="mt-1 text-sm text-mute">{f.hint}</p>}
          </div>
        );
      })}
      <div className="col-span-2 grid gap-3">
        <Trouble {...s} />
        {!s.confirm && <div className="flex gap-2"><Button type="submit" variant={danger ? "danger" : "primary"} disabled={s.pending}>{s.pending ? "Saving…" : submit}</Button>{onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}</div>}
      </div>
    </form>
  );
}

type Btn = Pick<ButtonProps, "variant" | "size" | "className">;
export function FormDialog({ label, icon, title, description, action, fields, submit, danger, hidden, wide, ...btn }: { label: string; icon?: React.ReactNode; title?: string; description?: string; action: Action; fields: Field[]; submit?: string; danger?: boolean; hidden?: Record<string, string>; wide?: boolean } & Btn) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant={btn.variant ?? "outline"} size={btn.size} className={btn.className}>{icon}{label}</Button></DialogTrigger>
      <DialogContent title={title ?? label} description={description} wide={wide}>
        <ActionForm action={action} fields={fields} submit={submit ?? "Save"} danger={danger} hidden={hidden} onCancel={() => setOpen(false)} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** One-time passwords can never be shown again, so their dialog lives in the page frame, where a refresh of the page below cannot remove it. */
let showLogins: (l: Login[]) => void = () => {};
export function LoginsHost() {
  const [list, setList] = useState<Login[]>();
  useEffect(() => { showLogins = setList; return () => { showLogins = () => {}; }; }, []);
  return <Dialog open={!!list} onOpenChange={(o) => { if (!o) setList(undefined); }}><DialogContent title="Login details" keep>{list && <Logins list={list} />}</DialogContent></Dialog>;
}
type Login = { flat: string; name: string; username: string; password: string };
function Logins({ list }: { list: Login[] }) {
  const csv = () => { const q = (s: string) => `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`, a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFFFlat,Name,Login name,One-time password\r\n" + list.map((l) => [l.flat, l.name, l.username, l.password].map(q).join(",")).join("\r\n")], { type: "text/csv" })); a.download = "logins.csv"; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <div className="grid gap-4">
      <p>These one-time passwords are shown only now. Each person chooses their own password when they first sign in.</p>
      <div className="max-h-80 overflow-auto rounded-md border"><table className="tbl"><thead><tr><th>Login name</th><th>One-time password</th></tr></thead><tbody>{list.map((l) => <tr key={l.username}><td>{l.username}{l.name && <span className="block text-sm text-mute">{l.name}</span>}</td><td className="font-mono">{l.password}</td></tr>)}</tbody></table></div>
      <div><Button variant="outline" onClick={csv}>Download list</Button></div>
    </div>
  );
}

/** One click for a simple action, with no form. */
export function ActionButton({ action, data, children, ...btn }: { action: Action; data?: Record<string, string>; children: React.ReactNode } & Btn) {
  const s = useSubmit(action);
  return (
    <span className="inline-grid gap-2">
      {!s.confirm && <Button variant={btn.variant ?? "outline"} size={btn.size} className={btn.className} disabled={s.pending} onClick={() => { const fd = new FormData(); for (const [k, v] of Object.entries(data ?? {})) fd.set(k, v); s.send(fd); }}>{s.pending ? "Working…" : children}</Button>}
      <Trouble {...s} />
    </span>
  );
}

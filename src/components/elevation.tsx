import Link from "next/link";
import { cn } from "@/lib/cn";
import { inr } from "@/lib/money";
import { FLAT_STATUS, type FlatStatus } from "@/lib/labels";
import { OwnerPhoto } from "./owner-photo";

export type Window = { id: string; number: string; floor: number; owner: string | null; mobile: string | null; photoFileId: string | null; status: FlatStatus; amount: number };
/** Soft pastel windows: the colour says the status softly, and the words on each window say it plainly. */
const FILL: Record<FlatStatus, string> = { PAID: "bg-paid-w text-paid", PARTIAL: "bg-part-w text-part", OUTSTANDING: "bg-due-w text-due", ADVANCE: "bg-adv-w text-adv", NO_CHARGE: "bg-none-w text-mute" };
/** Words on the tiles and in the key. Passed in so that server and phone screens can both translate them. */
export type Tr = (x: string, v?: Record<string, string | number>) => string;
const identity: Tr = (x, v) => (v ? x.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m)) : x);
const NOTE = (s: FlatStatus, n: number, T: Tr): string => s === "PAID" ? T("Paid") : s === "PARTIAL" ? T("{amount} left", { amount: inr(n) }) : s === "OUTSTANDING" ? inr(n) : s === "ADVANCE" ? T("{amount} adv", { amount: inr(n) }) : T("No charge");
/** The same status as a full sentence, for the hover card. */
const STATE = (s: FlatStatus, n: number, T: Tr): string => s === "OUTSTANDING" ? T("Has to pay {amount}", { amount: inr(n) }) : s === "ADVANCE" ? T("{amount} paid ahead", { amount: inr(n) }) : NOTE(s, n, T);

/** The building as it stands: top floor first, ground floor last, one window per flat. Hover or focus a flat to see its owner. */
export function Elevation({ windows, filter, base = "/flats", onPick, readOnly, T = identity }: { windows: Window[]; filter?: FlatStatus; base?: string; /** Choose a flat here instead of opening its page */ onPick?: (id: string) => void; /** Show every flat, but do not open any */ readOnly?: boolean; T?: Tr }) {
  const floors = [...new Set(windows.map((w) => w.floor))].sort((a, b) => b - a), cols = Math.max(...floors.map((f) => windows.filter((w) => w.floor === f).length), 1);
  // The card opens inwards at the edges so that it never runs off the screen.
  const align = (i: number) => (i === 0 ? "left-0" : i === cols - 1 ? "right-0" : "left-1/2 -translate-x-1/2");
  return (
    <div className="mx-auto w-full max-w-xl">
      <div aria-hidden className="mx-auto h-3 w-1/4 rounded-t-[3px] bg-ink/85" />
      <div aria-hidden className="ml-7 h-1.5 rounded-t-[2px] bg-ink" />
      <ol className="ml-7 border-x-2 border-ink/85 bg-ink/[0.045]">
        {floors.map((f) => (
          <li key={f} className="relative grid gap-1.5 border-b border-ink/20 px-1.5 py-1 last:border-0" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            <span aria-hidden className="num absolute -left-7 top-1/2 w-5 -translate-y-1/2 text-right text-sm text-mute">{f === 0 ? "G" : f}</span>
            {windows.filter((w) => w.floor === f).map((w, i) => {
              const look = cn("group relative flex min-h-12 flex-col items-center justify-center rounded-[3px] px-1 py-0.5 leading-tight transition-shadow hover:shadow-[0_0_0_2px_var(--color-ink)] focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--color-ink)]", FILL[w.status], filter && filter !== w.status && "opacity-25");
              const inside = <><b className="num font-semibold text-ink">{w.number}</b><span className="num whitespace-nowrap text-center text-[0.78rem] font-medium tracking-[-0.01em] max-[419px]:whitespace-normal max-[419px]:text-[0.72rem]">{NOTE(w.status, w.amount, T)}</span><OwnerCard w={w} T={T} align={align(i)} /></>;
              if (readOnly) return <span key={w.id} tabIndex={0} className={look}>{inside}</span>;
              return onPick ? <button key={w.id} type="button" onClick={() => onPick(w.id)} className={look}>{inside}</button> : <Link key={w.id} href={`${base}/${w.id}`} prefetch={false} className={look}>{inside}</Link>;
            })}
          </li>
        ))}
      </ol>
      <div aria-hidden className="ml-4 h-1.5 rounded-b-[2px] bg-ink" />
    </div>
  );
}
/** A small card that appears over a flat on hover or keyboard focus: who lives there and what they owe. */
function OwnerCard({ w, T, align }: { w: Window; T: Tr; align: string }) {
  return (
    <span role="tooltip" className={cn("pointer-events-none invisible absolute bottom-full z-30 mb-2 w-72 rounded-[4px] border border-rule bg-paper p-3 text-left font-normal text-ink opacity-0 shadow-[0_14px_30px_-14px_rgb(49_25_78/0.5)] transition-[opacity,visibility] duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100", align,
      // On a phone the card sits at the bottom of the screen, so it can never push the page sideways.
      "max-sm:fixed max-sm:!inset-x-3 max-sm:bottom-3 max-sm:mb-0 max-sm:!w-auto max-sm:!translate-x-0 max-sm:group-focus:visible max-sm:group-focus:opacity-100")}>
      <span className="flex items-center gap-3">
        <OwnerPhoto fileId={w.photoFileId} name={w.owner} size="sm" />
        <span className="min-w-0 leading-snug">
          <span className="block truncate text-lg font-semibold">{w.owner ?? T("No owner recorded")}</span>
          <span className="num block text-sm text-mute">{T("Flat {number}", { number: w.number })}</span>
          {w.mobile && <span className="num block text-base">{w.mobile}</span>}
        </span>
      </span>
      <span className={cn("mt-3 block rounded-[3px] px-2 py-1 text-center text-[0.95rem] font-semibold", FILL[w.status])}>{STATE(w.status, w.amount, T)}</span>
    </span>
  );
}
export function Legend({ counts, current, href, T = identity }: { counts: Record<FlatStatus, number>; current?: FlatStatus; href: (s?: FlatStatus) => string; T?: Tr }) {
  return <ul className="flex flex-wrap gap-x-4 gap-y-1">{(Object.keys(FLAT_STATUS) as FlatStatus[]).map((s) => <li key={s}><Link scroll={false} href={href(current === s ? undefined : s)} aria-pressed={current === s} className={cn("inline-flex items-center gap-1.5 rounded-md py-1 hover:underline", current && current !== s && "text-mute")}><span aria-hidden className={cn("size-3.5 rounded-[2px] border border-current/40", FILL[s])} />{T(FLAT_STATUS[s])} <b className="num font-semibold">{counts[s]}</b></Link></li>)}</ul>;
}
/** What the four colours mean, in one line. */
export function Key({ T = identity }: { T?: Tr } = {}) {
  return <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[0.95rem]">{([["PAID", "Paid"], ["PARTIAL", "Part paid"], ["OUTSTANDING", "Not paid"], ["ADVANCE", "Paid ahead"]] as const).map(([s, l]) => <li key={s} className="inline-flex items-center gap-1.5"><span aria-hidden className={cn("size-4 rounded-[2px] border border-current/40", FILL[s])} />{T(l)}</li>)}</ul>;
}
export function MiniTower({ dark }: { /** Drawn in white on a dark bar */ dark?: boolean }) {
  // The mark: the same elevation at 14 by 4 pixels-per-window.
  return <svg viewBox="0 0 22 34" aria-hidden className="h-9 w-auto shrink-0"><rect x="8" y="0" width="6" height="3" fill="currentColor" /><rect x="0" y="3" width="22" height="31" rx="1" fill="currentColor" />{Array.from({ length: 28 }, (_, i) => <rect key={i} x={2.6 + (i % 4) * 4.5} y={5.6 + Math.floor(i / 4) * 3.9} width="3.2" height="2.3" fill={dark ? (i === 9 ? "#c98a00" : "#17365f") : i === 9 ? "#f9e2a2" : "#fff"} opacity={i === 9 ? 1 : 0.88} />)}</svg>;
}

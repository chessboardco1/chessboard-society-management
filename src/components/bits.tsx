import Link from "next/link";
import { cn } from "@/lib/cn";
import { inr } from "@/lib/money";
import { FLAT_STATUS, type FlatStatus } from "@/lib/labels";
import { currentLang } from "@/server/lang";
import { t } from "@/lib/lang";

type M = { toFixed(n: number): string } | string;
export function Money({ v, tone, className }: { v: M; tone?: "due" | "paid" | "adv" | "auto"; className?: string }) {
  const s = typeof v === "string" ? v : v.toFixed(2), zero = Number(s) === 0;
  const c = tone === "auto" ? (Number(s) < 0 ? "text-due" : "") : zero ? "" : { due: "text-due", paid: "text-paid", adv: "text-adv" }[tone as "due"] ?? "";
  return <span className={cn("num", c, className)}>{inr(s)}</span>;
}
export function Page({ title, sub, actions, children }: { title: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3"><div><h1>{title}</h1>{sub && <p className="mt-1 text-mute">{sub}</p>}</div>{actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}</header>
      {children}
    </div>
  );
}
export function Section({ title, sub, actions, children, flush, className }: { title?: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={cn("panel min-w-0", className)}>
      {title && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-4 pb-2"><div><h2>{title}</h2>{sub && <p className="text-[0.95rem] text-mute">{sub}</p>}</div>{actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}</div>}
      <div className={flush ? "flush" : "px-4 pb-4 pt-1"}>{children}</div>
    </section>
  );
}
/** A ruled list of figures, like the summary page of an account book. */
export function Figures({ rows, className }: { rows: ({ label: React.ReactNode; value: React.ReactNode; strong?: boolean; hint?: string } | null | false)[]; className?: string }) {
  return <dl className={className}>{rows.map((r, i) => r && <div key={i} className={cn("flex items-baseline justify-between gap-4 border-b border-rule py-2 last:border-0", r.strong && "font-semibold")}><dt className={r.strong ? "" : "text-mute"}>{r.label}{r.hint && <span className="block text-sm font-normal text-mute">{r.hint}</span>}</dt><dd className="num max-w-[68%] shrink-0 whitespace-normal break-words text-right">{r.value}</dd></div>)}</dl>;
}
export function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return <div className="px-4 py-8 text-center text-mute"><p>{children}</p>{action && <div className="mt-3 flex justify-center">{action}</div>}</div>;
}
export function Scroll({ children }: { children: React.ReactNode }) { return <div className="overflow-x-auto">{children}</div>; }

const TONE = { paid: "text-paid", part: "text-part", due: "text-due", adv: "text-adv", none: "text-mute" } as const;
export type Tone = keyof typeof TONE;
/** Status as a small square "window" and a word: never colour alone. */
export function Status({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap font-medium", TONE[tone])}><span aria-hidden className="size-2.5 rounded-[2px] bg-current" />{children}</span>;
}
export const FLAT_TONE: Record<FlatStatus, Tone> = { PAID: "paid", PARTIAL: "part", OUTSTANDING: "due", ADVANCE: "adv", NO_CHARGE: "none" };
export const FlatStatusTag = ({ s, T = (x: string) => x }: { s: FlatStatus; T?: (x: string) => string }) => <Status tone={FLAT_TONE[s]}>{T(FLAT_STATUS[s])}</Status>;
export const BILL_TONE = { PAID: "paid", PARTIAL: "part", OVERDUE: "due", UNPAID: "part", CANCELLED: "none" } as const;
export const EXPENSE_TONE = { PENDING_APPROVAL: "part", APPROVED: "adv", REJECTED: "due", PAID: "paid", REVERSED: "none" } as const;
export const REQUEST_TONE = { PENDING: "part", VERIFIED: "paid", APPROVED: "paid", REJECTED: "due" } as const;

export function Tabs({ items, current }: { items: { key: string; label: string; href: string; count?: number }[]; current: string }) {
  return <nav className="no-print -mb-2 flex gap-x-5 border-b border-rule2 max-sm:flex-wrap sm:overflow-x-auto">{items.map((t) => <Link key={t.key} href={t.href} scroll={false} aria-current={t.key === current ? "page" : undefined} className={cn("-mb-px whitespace-nowrap border-b-2 px-0.5 py-2.5 font-medium", t.key === current ? "border-navy text-ink" : "border-transparent text-mute hover:text-ink")}>{t.label}{!!t.count && <span className="num ml-1.5 rounded-md bg-part-w px-1.5 py-0.5 text-sm text-ink">{t.count}</span>}</Link>)}</nav>;
}
export function Downloads({ href, formats = ["pdf", "xlsx", "csv"] }: { href: string; formats?: ("pdf" | "xlsx" | "csv")[] }) {
  const j = href.includes("?") ? "&" : "?", N = { pdf: "PDF", xlsx: "Excel", csv: "CSV" };
  return <span className="inline-flex overflow-hidden rounded-md border border-rule2 bg-paper">{formats.map((f, i) => <a key={f} href={`${href}${j}format=${f}`} download className={cn("inline-flex h-9 items-center px-3 text-[0.95rem] font-medium hover:bg-wash", i && "border-l border-rule2")}>{N[f]}</a>)}</span>;
}
/** A plain GET form: filters live in the address, so a filtered page can be shared or bookmarked. */
export async function Filters({ children, clear }: { children: React.ReactNode; clear?: string }) {
  const lang = await currentLang(), T = (x: string) => t(lang, x);
  return <form className="no-print flex flex-wrap items-end gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-2 [&_.field]:h-10 [&_.field]:w-full sm:[&_.field]:w-auto [&_label]:grid [&_label]:gap-0.5 [&_label]:text-sm [&_label]:text-mute">{children}<button className="h-10 rounded-md border border-rule2 bg-paper px-4 font-medium hover:border-ink">{T("Show")}</button>{clear && <Link href={clear} className="link px-1 py-2">{T("Clear")}</Link>}</form>;
}

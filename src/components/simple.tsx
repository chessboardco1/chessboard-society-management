import Link from "next/link";
import { ChevronRight, MessageCircle } from "lucide-react";
import { cn } from "@/lib/cn";

/** Ten digits get India's code in front, which is what WhatsApp needs. */
const wa = (m: string) => { const d = m.replace(/\D/g, ""); return d.length === 10 ? `91${d}` : d; };
export const waLink = (text: string, mobile?: string | null) => `https://wa.me/${mobile ? wa(mobile) : ""}?text=${encodeURIComponent(text)}`;
export function WhatsApp({ text, mobile, children = "WhatsApp", className }: { text: string; mobile?: string | null; children?: React.ReactNode; className?: string }) {
  return <a href={waLink(text, mobile)} target="_blank" rel="noreferrer" className={cn("inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-paid/50 bg-paper px-4 font-medium text-paid hover:border-paid", className)}><MessageCircle className="size-5" />{children}</a>;
}
/** One narrow column with a plain heading: the frame of every everyday screen. */
export function Simple({ title, sub, children }: { title: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode }) {
  return <div className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-6"><header><h1>{title}</h1>{sub && <p className="mt-1 text-mute">{sub}</p>}</header>{children}</div>;
}
export function Rows({ children, title, side }: { children: React.ReactNode; title?: React.ReactNode; side?: React.ReactNode }) {
  return <section>{title && <div className="mb-2 flex items-end justify-between gap-3"><h2>{title}</h2>{side}</div>}<div className="panel divide-y overflow-hidden">{children}</div></section>;
}
export function RowLink({ href, title, note, value, icon, strong }: { href: string; title: React.ReactNode; note?: React.ReactNode; value?: React.ReactNode; icon?: React.ReactNode; strong?: boolean }) {
  return <Link href={href} className={cn("row", strong && "bg-part-w/50 hover:bg-part-w")}>{icon && <span className="text-navy [&_svg]:size-6">{icon}</span>}<span className="min-w-0 flex-1"><span className="block text-lg font-medium leading-snug">{title}</span>{note && <span className="block text-mute">{note}</span>}</span>{value && <span className="num text-lg font-semibold">{value}</span>}<ChevronRight aria-hidden className="size-5 shrink-0 text-mute" /></Link>;
}
/** How far a collection has come. */
export function Progress({ got, of, label }: { got: number; of: number; label: string }) {
  const w = of ? Math.min(100, Math.round((got / of) * 100)) : 0;
  return <span role="img" aria-label={label} className="mt-1.5 block h-2.5 overflow-hidden rounded-[2px] bg-none-w"><span className="block h-full bg-paid" style={{ width: `${w}%` }} /></span>;
}

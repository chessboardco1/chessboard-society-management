import Link from "next/link";
import { cn } from "@/lib/cn";
/** For someone who owns more than one flat. */
export function FlatChoice({ flats, current, base }: { flats: { id: string; number: string }[]; current: string; base: string }) {
  if (flats.length < 2) return null;
  return <nav aria-label="Flat" className="inline-flex overflow-hidden rounded-md border border-rule2 bg-paper">{flats.map((f) => <Link key={f.id} href={`${base}?flat=${f.number}`} aria-current={f.id === current} className={cn("num px-4 py-2", f.id === current ? "bg-navy font-medium text-white" : "hover:bg-wash")}>{f.number}</Link>)}</nav>;
}
export const chooseFlat = <T extends { number: string }>(flats: T[], n: string) => flats.find((f) => f.number === n) ?? flats[0];

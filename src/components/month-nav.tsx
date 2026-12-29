import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, fmtMonth, monthStart, today } from "@/lib/dates";
/** Previous month, this month's name, next month. */
export function MonthNav({ month, href, future = 0 }: { month: string; href: (m: string) => string; future?: number }) {
  const next = addMonths(month, 1), can = next <= addMonths(monthStart(today()), future), b = "grid size-10 place-items-center hover:bg-wash";
  return <div className="inline-flex w-fit items-center justify-self-start rounded-md border border-rule2 bg-paper"><Link className={b} href={href(addMonths(month, -1).slice(0, 7))} aria-label="Previous month"><ChevronLeft className="size-5" /></Link><b className="min-w-36 text-center font-semibold">{fmtMonth(month)}</b>{can ? <Link className={b} href={href(next.slice(0, 7))} aria-label="Next month"><ChevronRight className="size-5" /></Link> : <span className="grid size-10 place-items-center text-rule2"><ChevronRight className="size-5" /></span>}</div>;
}

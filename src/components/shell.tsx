"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, Menu } from "lucide-react";
import { LoginsHost } from "./form";
import { MiniTower } from "./elevation";
import { useT } from "./lang";
import { PhoneTables } from "./phone-tables";

/** One bar and nothing else: Home on the left, Menu on the right, the same on every screen. */
export function Shell({ building, home, news, children }: { building: string; home: string; news: number; children: React.ReactNode }) {
  const at = usePathname() === home, T = useT();
  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-paper focus:p-2">Skip to content</a>
      <header className="no-print sticky top-0 z-30 bg-navy text-white">
        <div className="mx-auto flex h-12 max-w-[72rem] items-center justify-between gap-2 px-3 sm:px-6">
          {at ? <span className="flex min-w-0 items-center gap-2 sm:gap-3 sm:px-1"><span className="flex max-[419px]:hidden"><MiniTower dark /></span><span className="flex min-w-0 flex-col leading-tight"><b className="truncate text-[1.05rem] font-bold tracking-[-0.01em] sm:text-xl">Chessboard Society</b><span className="truncate text-[0.8rem] text-white/70 sm:text-[0.95rem]">{building}</span></span></span>
            : <Link href={home} className="flex h-12 items-center gap-1 rounded-md pr-4 pl-1 text-xl font-semibold hover:bg-white/10"><ChevronLeft className="size-7" />{T("Home")}</Link>}
          <Link href="/more" className="relative flex h-12 shrink-0 items-center gap-2 rounded-md px-2 text-xl sm:gap-2.5 sm:px-3 font-semibold hover:bg-white/10"><Menu className="size-6" />{T("Menu")}{news > 0 && <span className="num rounded-md bg-part-w px-1.5 text-base text-ink" aria-label={`${news} unread messages`}>{news > 99 ? "99+" : news}</span>}</Link>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-[72rem] px-4 pb-20 pt-6 sm:px-6">{children}</main>
      <LoginsHost />
      <PhoneTables />
    </div>
  );
}

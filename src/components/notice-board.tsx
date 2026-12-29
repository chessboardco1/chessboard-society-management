import Link from "next/link";
import { fmtDate } from "@/lib/dates";
import { db } from "@/server/core";
import type { Tr } from "./elevation";

/** The latest notices, pinned ones first. Everyone with a login sees it. */
export async function NoticeBoard({ buildingId, T = (x: string) => x }: { buildingId: string; T?: Tr }) {
  const list = await db.announcement.findMany({ where: { buildingId, archived: false }, orderBy: [{ pinned: "desc" }, { createdAt: "desc" }], take: 3 });
  return (
    <section>
      <div className="mb-2 flex items-end justify-between gap-3"><h2>{T("Notice board")}</h2><Link href="/notices" className="link text-[0.95rem]">{T("All notices")}</Link></div>
      <div className="panel p-5">{list.length ? <ul className="grid gap-4">{list.map((a) => (
        <li key={a.id}>
          <p className="text-lg font-semibold leading-snug">{a.pinned && <span className="mr-2 align-middle text-[0.72rem] font-semibold uppercase tracking-[0.1em] text-navy">{T("Pinned")}</span>}{a.title}</p>
          <p className="text-sm text-mute">{T(a.category)}, {fmtDate(a.createdAt)}</p>
          <p className="mt-1 line-clamp-3 whitespace-pre-line">{a.body}</p>
        </li>
      ))}</ul> : <p className="text-mute">{T("No notices yet.")}</p>}</div>
    </section>
  );
}

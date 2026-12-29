import Link from "next/link";
import type { Metadata } from "next";
import { fmtDateTime } from "@/lib/dates";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { Empty, Page } from "@/components/bits";
import { ActionButton } from "@/components/form";
import { readNotifications } from "@/app/actions";
export const metadata: Metadata = { title: "Notifications" };
export default async function Notifications() {
  const { ctx } = await requireSession(), list = await db.notification.findMany({ where: { userId: ctx.userId, buildingId: ctx.buildingId }, orderBy: { createdAt: "desc" }, take: 100 }), fresh = list.some((n) => !n.readAt);
  return <Page title="Notifications" actions={fresh && <ActionButton action={readNotifications}>Mark all as read</ActionButton>}><section className="panel max-w-3xl">{list.length ? <ul className="divide-y">{list.map((n) => { const body = <><span className="flex flex-wrap items-baseline justify-between gap-x-4"><span className={n.readAt ? "" : "font-semibold"}>{!n.readAt && <span aria-label="Unread" className="mr-2 inline-block size-2.5 rounded-[2px] bg-due" />}{n.title}</span><span className="text-sm text-mute">{fmtDateTime(n.createdAt)}</span></span><span className="block text-mute">{n.body}</span></>; return <li key={n.id}>{n.link ? <Link href={n.link} className="block px-5 py-3 hover:bg-wash">{body}</Link> : <div className="px-5 py-3">{body}</div>}</li>; })}</ul> : <Empty>Nothing yet.</Empty>}</section></Page>;
}

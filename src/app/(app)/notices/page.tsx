import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { fmtDate } from "@/lib/dates";
import { NOTICE_CATEGORIES } from "@/lib/labels";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { Empty, Page } from "@/components/bits";
import { FormDialog, type Field } from "@/components/form";
import { editNotice, publishNotice } from "@/app/actions";
export const metadata: Metadata = { title: "Notices" };
export default async function Notices() {
  const { ctx } = await requireSession(), may = can(ctx.role, "notices.manage"), list = await db.announcement.findMany({ where: { buildingId: ctx.buildingId, ...(may ? {} : { archived: false }) }, orderBy: [{ archived: "asc" }, { pinned: "desc" }, { createdAt: "desc" }], take: 100 });
  const fields = (a?: (typeof list)[number]): Field[] => [{ name: "title", label: "Title", required: true, value: a?.title }, { name: "category", label: "About", type: "select", required: true, value: a?.category ?? "General", options: NOTICE_CATEGORIES.map((c) => ({ value: c, label: c })) }, { name: "body", label: "Notice", type: "textarea", rows: 7, required: true, value: a?.body }, { name: "pinned", label: "Keep at the top", type: "checkbox", checked: a?.pinned }, ...(a ? [{ name: "archived", label: "Take down", type: "checkbox" as const, checked: a.archived, hint: "Owners no longer see it" }] : [])];
  return <Page title="Notices" actions={may && <FormDialog label="Write a notice" variant="primary" title="New notice" description="Everyone with a login is told in the app." action={publishNotice} submit="Publish" fields={fields()} wide />}>
    {list.length ? <div className="grid max-w-3xl gap-4">{list.map((a) => <article key={a.id} className={a.archived ? "panel p-5 opacity-60" : "panel p-5"}><div className="flex items-start justify-between gap-3"><div><h2 className="text-xl">{a.title}</h2><p className="text-sm text-mute">{a.category}, {fmtDate(a.createdAt)}, {a.createdBy}{a.pinned && !a.archived ? ", kept at the top" : ""}{a.archived ? ", taken down" : ""}</p></div>{may && <FormDialog label="Edit" size="sm" variant="ghost" title="Edit notice" action={editNotice} hidden={{ id: a.id }} fields={fields(a)} wide />}</div><p className="mt-3 max-w-[65ch] whitespace-pre-line">{a.body}</p></article>)}</div> : <section className="panel"><Empty>No notices yet.</Empty></section>}
  </Page>;
}

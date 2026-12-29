import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { fmtDate } from "@/lib/dates";
import { DOC_CATEGORIES, opts, VISIBILITY } from "@/lib/labels";
import { requireSession } from "@/server/auth";
import { documentsFor } from "@/server/comms";
import { Empty, Page, Section } from "@/components/bits";
import { FormDialog } from "@/components/form";
import { Attachment } from "@/components/history";
import { addDocument, editDocument } from "@/app/actions";
export const metadata: Metadata = { title: "Documents" };
export default async function Documents() {
  const { ctx } = await requireSession(), may = can(ctx.role, "documents.manage"), staff = can(ctx.role, "books.view"), docs = await documentsFor(ctx), cats = [...new Set(docs.map((d) => d.category))], cat = DOC_CATEGORIES.map((c) => ({ value: c, label: c }));
  return <Page title="Documents" sub="Rules, minutes, budgets, contracts and statements" actions={may && <FormDialog label="Add document" variant="primary" action={addDocument} submit="Add" fields={[{ name: "title", label: "Title", required: true }, { name: "category", label: "Kind", type: "select", required: true, value: DOC_CATEGORIES[0], options: cat, half: true }, { name: "visibility", label: "Who can see it", type: "select", required: true, value: "OWNERS", options: opts(VISIBILITY), half: true }, { name: "file", label: "File", type: "file", required: true, hint: "PDF or photo, up to 8 MB" }]} />}>
    {docs.length ? cats.map((c) => <Section key={c} title={c} flush><ul className="divide-y border-t">{docs.filter((d) => d.category === c).map((d) => <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"><span><Attachment id={d.file.id}>{d.title}</Attachment><span className="block text-sm text-mute">{fmtDate(d.createdAt)}, {d.file.size > 1e6 ? `${(d.file.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(d.file.size / 1e3))} KB`}{staff && `, ${VISIBILITY[d.visibility].toLowerCase()}`}</span></span>{may && <FormDialog label="Edit" size="sm" variant="ghost" title="Edit document" action={editDocument} hidden={{ id: d.id }} fields={[{ name: "title", label: "Title", required: true, value: d.title }, { name: "category", label: "Kind", type: "select", required: true, value: d.category, options: cat, half: true }, { name: "visibility", label: "Who can see it", type: "select", required: true, value: d.visibility, options: opts(VISIBILITY), half: true }, { name: "archived", label: "Remove from the list", type: "checkbox", hint: "The file is kept in the records" }]} />}</li>)}</ul></Section>) : <section className="panel"><Empty>No documents yet.</Empty></section>}
  </Page>;
}

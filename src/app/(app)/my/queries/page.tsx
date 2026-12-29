import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { Empty, Page } from "@/components/bits";
import { FormDialog } from "@/components/form";
import { Thread } from "@/components/thread";
import { openQuery } from "@/app/actions";
export const metadata: Metadata = { title: "Ask a question" };
export default async function MyQueries() {
  const { ctx, flats } = await requireSession();
  if (!flats.length) redirect("/my");
  const list = await db.financialQuery.findMany({ where: { buildingId: ctx.buildingId, userId: ctx.userId }, include: { flat: true, messages: { orderBy: { createdAt: "asc" } } }, orderBy: { updatedAt: "desc" } });
  return <Page title="Ask a question" sub="About your account or the society's money. The treasurer replies here." actions={<FormDialog label="Write a question" variant="primary" action={openQuery} submit="Send" fields={[...(flats.length > 1 ? [{ name: "flatId", label: "Flat", type: "select" as const, required: true, value: flats[0].id, options: flats.map((f) => ({ value: f.id, label: f.number })) }] : [{ name: "flatId", label: "", type: "hidden" as const, value: flats[0].id }]), { name: "subject", label: "Subject", required: true }, { name: "body", label: "Your question", type: "textarea", rows: 5, required: true }]} />}>{list.length ? <div className="grid gap-3">{list.map((q) => <Thread key={q.id} q={q} staff={false} may />)}</div> : <section className="panel"><Empty>You have not asked anything yet.</Empty></section>}</Page>;
}

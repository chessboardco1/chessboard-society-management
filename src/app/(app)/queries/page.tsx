import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { requireSession } from "@/server/auth";
import { db } from "@/server/core";
import { Empty, Page } from "@/components/bits";
import { Thread } from "@/components/thread";
export const metadata: Metadata = { title: "Owner questions" };
export default async function Queries() {
  const { ctx } = await requireSession("books.view"), list = await db.financialQuery.findMany({ where: { buildingId: ctx.buildingId }, include: { flat: true, messages: { orderBy: { createdAt: "asc" } } }, orderBy: [{ status: "asc" }, { updatedAt: "desc" }], take: 100 });
  return <Page title="Owner questions" sub="Questions about the accounts, and the society's replies">{list.length ? <div className="grid gap-3">{list.map((q) => <Thread key={q.id} q={q} staff may={can(ctx.role, "queries.answer")} />)}</div> : <section className="panel"><Empty>No questions so far.</Empty></section>}</Page>;
}

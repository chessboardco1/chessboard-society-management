import { collectionFor } from "./received";
import type { DocVisibility } from "@/generated/prisma/client";
import { owedItems } from "./collections";
import { owedWhat, payMessage } from "@/lib/lang-message";
import type { Lang } from "@/lib/lang";
import { can } from "@/lib/permissions";
import { fmtMonth, today } from "@/lib/dates";
import { inr } from "@/lib/money";
import { AppError, audit, clean, db, locked, need, notify, staffIds, type Ctx, type Tx } from "./core";
import { ownsFlat } from "./payments";
import { flatPositions } from "./positions";

const everyone = async (tx: Tx, buildingId: string) => (await tx.userRole.findMany({ where: { buildingId, user: { active: true } }, select: { userId: true } })).map((u) => u.userId);

export async function publishNotice(ctx: Ctx, input: { title: string; body: string; category: string; pinned?: boolean }) {
  need(ctx, "notices.manage");
  const title = clean(input.title), body = clean(input.body);
  if (!title || !body) throw new AppError("Enter a title and the notice text.");
  return locked(ctx, async (tx) => {
    const a = await tx.announcement.create({ data: { buildingId: ctx.buildingId, title, body, category: input.category, pinned: !!input.pinned, createdBy: ctx.userName } });
    await audit(tx, ctx, { action: "PUBLISH", entity: "Announcement", entityId: a.id, summary: `Notice published: ${title}` });
    await notify(tx, ctx.buildingId, (await everyone(tx, ctx.buildingId)).filter((u) => u !== ctx.userId), { type: "NOTICE", title, body: body.slice(0, 140), link: "/notices" });
  });
}
export async function editNotice(ctx: Ctx, id: string, input: { title: string; body: string; category: string; pinned?: boolean; archived?: boolean }) {
  need(ctx, "notices.manage");
  return locked(ctx, async (tx) => {
    const a = await tx.announcement.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    await tx.announcement.update({ where: { id }, data: { title: clean(input.title) ?? a.title, body: clean(input.body) ?? a.body, category: input.category, pinned: !!input.pinned, archived: !!input.archived } });
    await audit(tx, ctx, { action: "UPDATE", entity: "Announcement", entityId: id, summary: `Notice ${input.archived ? "taken down" : "changed"}: ${a.title}`, before: { title: a.title, body: a.body, archived: a.archived }, after: input });
  });
}

export async function addDocument(ctx: Ctx, input: { title: string; category: string; visibility: DocVisibility; fileId: string; collectionId?: string | null }) {
  need(ctx, "documents.manage");
  const title = clean(input.title);
  if (!title) throw new AppError("Give the document a title.");
  return locked(ctx, async (tx) => {
    const d = await tx.document.create({ data: { buildingId: ctx.buildingId, title, category: input.category, visibility: input.visibility, fileId: input.fileId, collectionId: (await collectionFor(tx, ctx, input.collectionId, input.collectionId))?.id ?? null, createdBy: ctx.userName } });
    await audit(tx, ctx, { action: "CREATE", entity: "Document", entityId: d.id, summary: `Document added: ${title}`, after: { visibility: input.visibility } });
  });
}
export async function editDocument(ctx: Ctx, id: string, input: { title: string; category: string; visibility: DocVisibility; archived?: boolean }) {
  need(ctx, "documents.manage");
  return locked(ctx, async (tx) => {
    const d = await tx.document.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId } });
    await tx.document.update({ where: { id }, data: { title: clean(input.title) ?? d.title, category: input.category, visibility: input.visibility, archived: !!input.archived } });
    await audit(tx, ctx, { action: "UPDATE", entity: "Document", entityId: id, summary: `Document changed: ${d.title}`, before: { title: d.title, visibility: d.visibility, archived: d.archived }, after: input });
  });
}
export const documentsFor = (ctx: Ctx) => db.document.findMany({
  where: { buildingId: ctx.buildingId, archived: false, ...(ctx.role === "SUPER_ADMIN" ? {} : { visibility: { in: can(ctx.role, "books.view") ? ["OWNERS", "COMMITTEE"] : ["OWNERS"] } }) },
  include: { file: { select: { id: true, name: true, size: true, mime: true } } }, orderBy: [{ category: "asc" }, { createdAt: "desc" }],
});

export async function openQuery(ctx: Ctx, input: { flatId: string; subject: string; body: string }) {
  const subject = clean(input.subject), body = clean(input.body);
  if (!subject || !body) throw new AppError("Enter a subject and your question.");
  return locked(ctx, async (tx) => {
    if (!(await ownsFlat(ctx, input.flatId, tx))) throw new AppError("You can only ask about your own flat.");
    const flat = await tx.flat.findUniqueOrThrow({ where: { id: input.flatId } });
    const q = await tx.financialQuery.create({ data: { buildingId: ctx.buildingId, flatId: input.flatId, userId: ctx.userId, subject, messages: { create: { authorId: ctx.userId, authorName: ctx.userName, fromOwner: true, body } } } });
    await audit(tx, ctx, { action: "CREATE", entity: "FinancialQuery", entityId: q.id, summary: `Flat ${flat.number} asked: ${subject}` });
    await notify(tx, ctx.buildingId, await staffIds(tx, ctx.buildingId, ["SUPER_ADMIN", "TREASURER"]), { type: "QUERY", title: `Flat ${flat.number}: ${subject}`, body: body.slice(0, 140), link: "/queries" });
    return q.id;
  });
}
export async function replyQuery(ctx: Ctx, id: string, input: { body?: string | null; close?: boolean }) {
  const staff = can(ctx.role, "queries.answer"), body = clean(input.body);
  return locked(ctx, async (tx) => {
    const q = await tx.financialQuery.findFirstOrThrow({ where: { id, buildingId: ctx.buildingId }, include: { flat: true } });
    const mine = q.userId === ctx.userId;
    if (!staff && !mine) throw new AppError("You cannot reply to this query.");
    if (!body && !input.close) throw new AppError("Write a reply.");
    if (body) await tx.queryMessage.create({ data: { queryId: id, authorId: ctx.userId, authorName: ctx.userName, fromOwner: mine, body } });
    await tx.financialQuery.update({ where: { id }, data: { status: input.close ? "CLOSED" : mine ? "OPEN" : "ANSWERED" } });
    await audit(tx, ctx, { action: input.close ? "CLOSE" : "REPLY", entity: "FinancialQuery", entityId: id, summary: `Query of flat ${q.flat.number} ${input.close ? "closed" : "answered"}: ${q.subject}` });
    const to = mine ? await staffIds(tx, ctx.buildingId, ["SUPER_ADMIN", "TREASURER"]) : [q.userId];
    await notify(tx, ctx.buildingId, to, { type: "QUERY", title: `${input.close ? "Closed" : "Reply"}: ${q.subject}`, body: body?.slice(0, 140) ?? "", link: mine ? "/queries" : "/my/queries" });
  });
}

/** Everyone with unpaid dues, with a ready message for WhatsApp, SMS or email. */
export async function reminderList(buildingId: string, lang: Lang = "en") {
  const [b, list, owed] = await Promise.all([db.building.findUniqueOrThrow({ where: { id: buildingId } }), flatPositions(buildingId, today()), owedItems(buildingId)]);
  return list.filter((p) => p.outstanding.gt(0)).map((p) => {
    const net = p.outstanding.minus(p.advance), items = owed.get(p.flatId) ?? [];
    return {
      ...p, net, items,
      message: payMessage(lang, { owner: p.owner, number: p.number, building: b.name, what: owedWhat(lang, items, p.advance.gt(0) ? p.advance : null), due: (net.gt(0) ? net : p.outstanding).toFixed(2), pay: b.paymentInstructions }),
    };
  });
}
export async function sendReminders(ctx: Ctx, flatIds: string[], lang: Lang = "en") {
  need(ctx, "reminders.send");
  const list = (await reminderList(ctx.buildingId, lang)).filter((p) => flatIds.includes(p.flatId));
  if (!list.length) throw new AppError("Choose at least one flat with dues.");
  return locked(ctx, async (tx) => {
    const owners = await tx.owner.findMany({ where: { flatId: { in: list.map((l) => l.flatId) }, endedOn: null, userId: { not: null } } });
    for (const o of owners) { const p = list.find((l) => l.flatId === o.flatId)!; await notify(tx, ctx.buildingId, [o.userId!], { type: "REMINDER", title: `${p.overdue.gt(0) ? "Overdue" : "Pending"}: ${inr(p.outstanding)} for flat ${p.number}`, body: p.message, link: "/my" }); }
    await audit(tx, ctx, { action: "REMIND", entity: "Notification", entityId: "reminders", summary: `Payment reminder sent to ${owners.length} of ${list.length} flats in the app`, after: { flats: list.map((l) => l.number) } });
    return { sent: owners.length, withoutLogin: list.length - owners.length };
  });
}

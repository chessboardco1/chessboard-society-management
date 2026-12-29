import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { ActionButton, ActionForm } from "./form";
import { Status } from "./bits";
import { replyQuery } from "@/app/actions";
type Q = { id: string; subject: string; status: "OPEN" | "ANSWERED" | "CLOSED"; flat: { number: string }; messages: { id: string; authorName: string; fromOwner: boolean; body: string; createdAt: Date }[] };
/** One question and its replies, oldest first. */
export function Thread({ q, staff, may }: { q: Q; staff: boolean; may: boolean }) {
  const tone = { OPEN: "part", ANSWERED: "paid", CLOSED: "none" } as const, word = { OPEN: "Waiting for an answer", ANSWERED: "Answered", CLOSED: "Closed" };
  return <details className="panel" open={q.status === "OPEN"}><summary className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3"><b className="font-semibold">{staff && `Flat ${q.flat.number}: `}{q.subject}</b><Status tone={tone[q.status]}>{word[q.status]}</Status></summary>
    <div className="grid gap-4 border-t px-5 py-4">{q.messages.map((m) => <div key={m.id} className={cn("max-w-[65ch] border-l-2 pl-3", m.fromOwner ? "border-rule2" : "border-navy")}><p className="text-sm text-mute">{m.authorName}{m.fromOwner ? "" : ", for the society"}, {fmtDateTime(m.createdAt)}</p><p className="whitespace-pre-line">{m.body}</p></div>)}
      {may && <div className="max-w-xl"><ActionForm key={q.messages.length} action={replyQuery} submit="Send reply" hidden={{ id: q.id }} fields={[{ name: "body", label: q.status === "CLOSED" ? "Write again to reopen" : "Reply", type: "textarea", required: true }]} />{q.status !== "CLOSED" && <div className="mt-2"><ActionButton size="sm" variant="ghost" action={replyQuery} data={{ id: q.id, close: "1" }}>Close this question</ActionButton></div>}</div>}
    </div></details>;
}

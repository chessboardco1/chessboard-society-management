import { timingSafeEqual } from "node:crypto";
import { sha256 } from "@/server/passwords";
import { dailyJob } from "@/server/publish";
export const maxDuration = 300;
/** Called once a day by a scheduler, with the header "Authorization: Bearer <CRON_SECRET>". */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET, given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || !timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(secret)))) return new Response("Not allowed", { status: 401 });
  return Response.json({ ok: true, ran: await dailyJob() });
}

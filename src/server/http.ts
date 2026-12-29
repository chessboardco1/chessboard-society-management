import { can, type Permission } from "@/lib/permissions";
import { getSession } from "./auth";
import { AppError } from "./core";

type S = NonNullable<Awaited<ReturnType<typeof getSession>>>;
export const deny = (status: number, message: string) => new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
/** Runs a route for a signed-in user and turns expected problems into plain messages. */
export async function api(p: Permission | null, fn: (s: S) => Promise<Response>) {
  const s = await getSession();
  if (!s || s.user.mustChangePassword) return deny(401, "Sign in first.");
  if (p && !can(s.ctx.role, p)) return deny(403, "Your role does not allow this.");
  try { return await fn(s); } catch (e) {
    if (e instanceof AppError) return deny(400, e.message);
    if (e && typeof e === "object" && "code" in e && e.code === "P2025") return deny(404, "Not found.");
    console.error(e); return deny(500, "Something went wrong. Try again.");
  }
}
export const MIME = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv; charset=utf-8", zip: "application/zip" };
export const send = (b: Uint8Array, mime: string, name: string, inline = false) => new Response(new Uint8Array(b), { headers: { "content-type": mime, "content-length": String(b.byteLength), "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
export const json = (d: unknown) => Response.json(d, { headers: { "cache-control": "no-store" } });

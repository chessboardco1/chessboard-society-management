import { api, deny, send } from "@/server/http";
import { fileFor, readStored } from "@/server/files";
export const GET = (_: Request, c: { params: Promise<{ id: string }> }) => api(null, async ({ ctx }) => { const f = await fileFor(ctx, (await c.params).id); if (!f) return deny(404, "This file was not found, or you may not open it."); return send(await readStored(f), f.mime, f.name, true); });

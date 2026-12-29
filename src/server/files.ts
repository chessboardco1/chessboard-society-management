import { mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { randomUUID } from "node:crypto";
import { AppError, db, type Ctx } from "./core";
import { sha256 } from "./passwords";
import { can } from "@/lib/permissions";

export const MAX_FILE = 8 * 1024 * 1024;
const at = (key: string) => join(/* turbopackIgnore: true */ dir(), key);
const dir = () => { const d = process.env.STORAGE_DIR || ".data/files"; return isAbsolute(d) ? d : join(/* turbopackIgnore: true */ process.cwd(), d); };
const onDisk = () => (process.env.STORAGE_DRIVER || "disk") !== "database";

/** The real type, read from the file's first bytes. The name and the browser's claim are not trusted. */
export function sniff(b: Uint8Array): string | null {
  const s = Buffer.from(b.subarray(0, 12));
  if (s.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (s[0] === 0xff && s[1] === 0xd8 && s[2] === 0xff) return "image/jpeg";
  if (s.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (s.subarray(0, 4).toString("latin1") === "RIFF" && s.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export type Purpose = "PAYMENT_PROOF" | "EXPENSE_BILL" | "EXPENSE_RECEIPT" | "DOCUMENT" | "VEHICLE_DOC" | "OWNER_PHOTO";

export async function storeFile(ctx: Ctx, file: File | null | undefined, purpose: Purpose, flatId?: string | null) {
  if (!file || typeof file === "string" || !file.size) return null;
  if (file.size > MAX_FILE) throw new AppError("The file is larger than 8 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer()), mime = sniff(bytes);
  if (!mime) throw new AppError("Upload a PDF or a photo (JPG, PNG or WebP).");
  const base = (file.name || "file").replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 80) || "file";
  let diskKey: string | null = null;
  if (onDisk()) { diskKey = `${randomUUID()}.${EXT[mime]}`; await mkdir(dir(), { recursive: true }); await writeFile(at(diskKey), bytes, { mode: 0o600 }); }
  const f = await db.storedFile.create({ data: { buildingId: ctx.buildingId, name: `${base}.${EXT[mime]}`, mime, size: file.size, sha256: sha256(bytes), purpose, flatId: flatId ?? null, diskKey, bytes: diskKey ? null : bytes, uploadedBy: ctx.userId } });
  return f.id;
}

export async function readStored(f: { diskKey: string | null; bytes: Uint8Array | null }) {
  if (f.bytes) return Buffer.from(f.bytes);
  if (!f.diskKey || !/^[\w-]+\.(pdf|jpg|png|webp)$/.test(f.diskKey)) throw new AppError("File not found.");
  return readFile(at(f.diskKey));
}
/** Puts a restored file where this installation keeps files. Returns true when it belongs in the database instead of on disk. */
export async function writeRestored(key: string, bytes: Uint8Array) {
  if (!onDisk()) return true;
  await mkdir(dir(), { recursive: true }); await writeFile(at(key), bytes, { mode: 0o600 });
  return false;
}

/** Decides who may open a file from what the file is attached to. */
export async function fileFor(ctx: Ctx, id: string) {
  const f = await db.storedFile.findFirst({ where: { id, buildingId: ctx.buildingId }, include: { documents: true, expenseBills: { select: { status: true } }, expenseReceipts: { select: { reversedOn: true } }, building: { select: { ownersSeeExpenseBills: true } } } });
  if (!f) return null;
  const staff = can(ctx.role, "books.view");
  let ok = false;
  if (f.purpose === "DOCUMENT") ok = f.documents.some((d) => ctx.role === "SUPER_ADMIN" || (!d.archived && (d.visibility === "OWNERS" || (d.visibility === "COMMITTEE" && staff))));
  else if (staff) ok = true;
  else if (f.purpose === "EXPENSE_BILL" || f.purpose === "EXPENSE_RECEIPT") ok = f.building.ownersSeeExpenseBills && (f.expenseBills.some((e) => e.status === "APPROVED" || e.status === "PAID") || f.expenseReceipts.length > 0);
  else if (f.flatId) ok = f.uploadedBy === ctx.userId || !!(await db.owner.findFirst({ where: { flatId: f.flatId, userId: ctx.userId, endedOn: null } }));
  return ok ? f : null;
}

/** Removes an upload whose form was not saved, so nothing is left behind. */
export async function discardFile(id: string) {
  const f = await db.storedFile.findUnique({ where: { id } });
  if (!f) return;
  try { await db.storedFile.delete({ where: { id } }); if (f.diskKey) await (await import("node:fs/promises")).unlink(at(f.diskKey)); } catch { /* still referenced: keep it */ }
}

import JSZip from "jszip";
import pg from "pg";
import { readStored, writeRestored } from "./files";
import { db } from "./core";

// Parents first, so a restore satisfies every foreign key. Sessions and login attempts are left out.
export const TABLES = ["Building", "Floor", "Flat", "User", "UserRole", "Owner", "MaintenanceRule", "Collection", "MaintenanceBill", "BillItem", "BankAccount", "StoredFile", "OtherReceipt", "Payment", "PaymentAllocation", "PaymentSubmission", "Receipt", "LedgerEntry", "ExpenseCategory", "Vendor", "Expense", "ExpenseApproval", "ExpensePayment", "FinancialTransaction", "BankStatementLine", "Counter", "Document", "Announcement", "Notification", "AuditLog", "MonthlyReport", "FinancialQuery", "QueryMessage", "Vehicle", "VehicleEvent", "ParkingSlot", "ParkingAllocation", "VehicleRequest", "ParkingDispute"] as const;
const ORDER: Record<string, string> = { MaintenanceBill: '"createdAt", ("parentBillId" IS NOT NULL), id', FinancialTransaction: "seq", LedgerEntry: "seq", AuditLog: "seq", Vehicle: '"createdAt" DESC, id' };

/** The whole system in one zip: every table as JSON lines, plus every uploaded file. */
export async function makeBackup(): Promise<Buffer> {
  const zip = new JSZip(), counts: Record<string, number> = {};
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    for (const t of TABLES) {
      const r = await c.query<{ j: string }>(`SELECT row_to_json(x)::text AS j FROM "${t}" x ORDER BY ${ORDER[t] ?? "1"}`);
      counts[t] = r.rows.length;
      zip.file(`data/${t}.jsonl`, r.rows.map((x) => x.j).join("\n"));
    }
    await c.query("COMMIT");
  } finally { await c.end(); }
  for (const f of await db.storedFile.findMany({ where: { diskKey: { not: null } }, select: { diskKey: true, bytes: true } })) zip.file(`files/${f.diskKey}`, await readStored(f));
  zip.file("manifest.json", JSON.stringify({ app: "kim-f-society", format: 1, madeAt: new Date().toISOString(), counts }, null, 2));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/** Loads a backup into an empty, migrated database. Refuses if any login already exists. */
export async function restoreBackup(buf: Buffer) {
  const zip = await JSZip.loadAsync(buf).catch(() => { throw new Error("This file is not a backup zip, or it is damaged."); }), manifest = JSON.parse((await zip.file("manifest.json")?.async("string")) ?? "{}");
  if (manifest.app !== "kim-f-society" || manifest.format !== 1) throw new Error("This is not a Kim F backup file.");
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  let files = 0;
  await c.connect();
  try {
    await c.query("BEGIN");
    for (const t of ["User", "Payment", "MaintenanceBill", "Expense", "FinancialTransaction"]) if ((await c.query(`SELECT 1 FROM "${t}" LIMIT 1`)).rowCount) throw new Error("The database already has data. Restore only into a new, empty database.");
    await c.query(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
    for (const t of TABLES) {
      const text = (await zip.file(`data/${t}.jsonl`)?.async("string")) ?? "", rows = text ? text.split("\n") : [];
      for (const row of rows) await c.query(`INSERT INTO "${t}" SELECT * FROM json_populate_record(NULL::"${t}", $1::json)`, [row]);
      if (rows.length !== (manifest.counts[t] ?? 0)) throw new Error(`${t}: expected ${manifest.counts[t] ?? 0} rows, found ${rows.length}.`);
    }
    for (const t of ["LedgerEntry", "FinancialTransaction", "AuditLog"]) await c.query(`SELECT setval(pg_get_serial_sequence('"${t}"', 'seq'), GREATEST((SELECT COALESCE(MAX(seq), 0) FROM "${t}"), 1))`);
    for (const [name, f] of Object.entries(zip.files)) {
      if (!/^files\/[\w-]+\.(pdf|jpg|png|webp)$/.test(name)) continue;
      const key = name.slice(6), bytes = await f.async("uint8array");
      // A backup made on a computer keeps files beside the records; a hosted copy keeps them inside the database.
      if (await writeRestored(key, bytes)) await c.query(`UPDATE "StoredFile" SET bytes = $1, "diskKey" = NULL WHERE "diskKey" = $2`, [Buffer.from(bytes), key]);
      files++;
    }
    const lost = (await c.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM "StoredFile" WHERE "diskKey" IS NOT NULL`)).rows[0].n;
    if (lost > files) throw new Error(`${lost - files} uploaded files are missing from the backup.`);
    await c.query("COMMIT");
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { await c.end(); }
  return { counts: manifest.counts as Record<string, number>, files };
}

export type RoleName = "SUPER_ADMIN" | "TREASURER" | "AUDITOR" | "OWNER";

const TREASURER = [
  "books.view", "flats.view", "payment.record", "payment.verify", "payment.reverse", "expense.record", "expense.pay", "expense.reverse",
  "funds.transfer", "funds.reconcile", "reports.export", "reminders.send", "queries.answer", "vehicles.view",
] as const;
const AUDITOR = ["books.view", "flats.view", "reports.export", "audit.view", "vehicles.view"] as const;
const ADMIN_ONLY = [
  "flats.edit", "users.manage", "rates.manage", "bills.generate", "bills.cancel", "expense.approve", "accounts.manage",
  "reports.publish", "notices.manage", "documents.manage", "settings.manage", "backup.manage", "buildings.manage",
  "vehicles.manage", "import.run", "audit.view",
] as const;

export type Permission = (typeof TREASURER)[number] | (typeof AUDITOR)[number] | (typeof ADMIN_ONLY)[number];

const MATRIX: Record<RoleName, ReadonlySet<Permission>> = {
  SUPER_ADMIN: new Set<Permission>([...TREASURER, ...AUDITOR, ...ADMIN_ONLY]),
  TREASURER: new Set<Permission>(TREASURER),
  AUDITOR: new Set<Permission>(AUDITOR),
  OWNER: new Set<Permission>(),
};

export const can = (role: RoleName, p: Permission) => MATRIX[role].has(p);

export const ROLE_LABEL: Record<RoleName, string> = {
  SUPER_ADMIN: "Super administrator",
  TREASURER: "Treasurer",
  AUDITOR: "Auditor / committee",
  OWNER: "Flat owner",
};

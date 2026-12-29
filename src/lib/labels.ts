export const METHOD: Record<string, string> = { UPI: "UPI", BANK_TRANSFER: "Bank transfer", NEFT: "NEFT", IMPS: "IMPS", CASH: "Cash", CHEQUE: "Cheque", OTHER: "Other" };
export const CHARGE: Record<string, string> = { MAINTENANCE: "Maintenance", SPECIAL: "Special maintenance", ONE_TIME: "One-time contribution", REPAIR_FUND: "Repair fund", FESTIVAL: "Festival or event", PARKING: "Parking", DEPOSIT: "Deposit", LATE_FEE: "Late fee", OPENING_DUES: "Opening dues", OTHER: "Other" };
export const OCCUPANCY: Record<string, string> = { OWNER_OCCUPIED: "Owner occupied", RENTED: "Rented", VACANT: "Vacant" };
export const EXPENSE_STATUS: Record<string, string> = { PENDING_APPROVAL: "Pending approval", APPROVED: "Approved, not paid", REJECTED: "Rejected", PAID: "Paid", REVERSED: "Reversed" };
export const ACCOUNT_TYPE: Record<string, string> = { BANK: "Bank account", CASH: "Cash", UPI: "UPI collection" };
export const TXN: Record<string, string> = { OPENING_BALANCE: "Opening balance", FLAT_COLLECTION: "Flat payment", FLAT_COLLECTION_REVERSAL: "Flat payment reversed", OTHER_INCOME: "Builder, donation or other money", OTHER_INCOME_REVERSAL: "Other money reversed", EXPENSE_PAYMENT: "Expense paid", EXPENSE_PAYMENT_REVERSAL: "Expense payment reversed", TRANSFER_IN: "Transfer in", TRANSFER_OUT: "Transfer out", DEPOSIT_IN: "Deposit received", DEPOSIT_IN_REVERSAL: "Deposit entry reversed", DEPOSIT_OUT: "Deposit given back" };
/** Who gave money that is not a flat's bill */
export const SOURCE: Record<string, string> = { BUILDER: "Builder office", DONATION: "Donation", DEPOSIT: "Deposit", OTHER: "Other money" };
export const LEDGER: Record<string, string> = { CHARGE: "Charge", CHARGE_REVERSAL: "Charge cancelled", PAYMENT: "Payment", PAYMENT_REVERSAL: "Payment reversed", OPENING_ADVANCE: "Opening advance", CREDIT_NOTE: "Credit note", CREDIT_REVERSAL: "Credit cancelled" };
export const VEHICLE_CATEGORY: Record<string, string> = { FOUR_WHEELER: "Four-wheeler", TWO_WHEELER: "Two-wheeler" };
export const VEHICLE_STATUS: Record<string, string> = { ACTIVE: "Active", SOLD: "Sold", REPLACED: "Replaced", TRANSFERRED: "Transferred", INACTIVE: "Inactive", OWNERSHIP_CHANGED: "Ownership changed" };
export const PARKING_TYPE: Record<string, string> = { COVERED: "Covered", OPEN: "Open", BASEMENT: "Basement", STILT: "Stilt" };
export const SLOT_CATEGORY: Record<string, string> = { FOUR_WHEELER: "Four-wheelers", TWO_WHEELER: "Two-wheelers", BOTH: "Both" };
export const SLOT_OWNERSHIP: Record<string, string> = { OWNED: "Owned by flat", SOCIETY_ALLOCATED: "Allocated by society", RENTED: "Rented" };
export const SLOT_STATE: Record<string, string> = { AVAILABLE: "Available", OCCUPIED: "Occupied", TEMPORARY: "Temporary", RESERVED: "Reserved", OUT_OF_SERVICE: "Out of service", PARTLY: "Partly occupied" };
export const REQUEST_TYPE: Record<string, string> = { NEW_VEHICLE: "New vehicle", REPLACE_VEHICLE: "Replace vehicle", PARKING_CHANGE: "Parking change" };
export const REQUEST_STATUS: Record<string, string> = { PENDING: "Pending", VERIFIED: "Verified", APPROVED: "Approved", REJECTED: "Rejected" };
export const VISIBILITY: Record<string, string> = { OWNERS: "All owners", COMMITTEE: "Committee and treasurer", ADMIN: "Administrators only" };
export const NOTICE_CATEGORIES = ["General", "Maintenance", "Meeting", "Water supply", "Lift", "Emergency", "Festival"];
export const DOC_CATEGORIES = ["Society rules", "Meeting minutes", "Approved budget", "Vendor contract", "Insurance", "Maintenance agreement", "Annual financial statement", "Other"];
export const FOUR_TYPES = ["Car", "SUV", "Jeep", "Van", "Electric car", "Other"];
export const TWO_TYPES = ["Motorcycle", "Scooter", "Electric scooter", "Bicycle", "Other"];
export const opts = (m: Record<string, string>, T: (x: string) => string = (x) => x) => Object.entries(m).map(([value, label]) => ({ value, label: T(label) }));

export type FlatStatus = "PAID" | "PARTIAL" | "OUTSTANDING" | "ADVANCE" | "NO_CHARGE";
export const FLAT_STATUS: Record<FlatStatus, string> = { PAID: "Paid", PARTIAL: "Partly paid", OUTSTANDING: "Outstanding", ADVANCE: "Advance available", NO_CHARGE: "No charge" };

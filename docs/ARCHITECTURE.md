# How it works

Next.js 16 (App Router, server components and server actions), React 19, TypeScript, Tailwind CSS, Radix-based components in the shadcn/ui manner, PostgreSQL with Prisma 7, Recharts, PDFKit and ExcelJS.

| Folder | Holds |
|---|---|
| `prisma/` | Database schema, migrations, first-run seed (building, floors, 56 flats, expense categories) |
| `src/server/` | All rules. Each function takes a context (person, role, building) and checks permission itself |
| `src/server/reports/` | Monthly figures, report library, PDF, Excel and CSV writers |
| `src/app/actions.ts` | The only entry for changes from the browser; reads forms and calls `src/server` |
| `src/app/(app)/`, `src/app/api/` | Screens; downloads, files, search, health and the daily job |
| `src/lib/` | Permissions, India dates, money format |
| `tests/` | Accounting, access and import tests |

## Database

`prisma/schema.prisma` is the full definition. Main groups:

- **Building:** Building, Floor, Flat, Owner (with start and end dates)
- **Access:** User, UserRole, Session, LoginAttempt
- **Billing:** MaintenanceRule, MaintenanceBill, BillItem, Collection (a named collection; each flat's share is a bill)
- **Money in:** Payment, PaymentAllocation, PaymentSubmission, Receipt, OtherReceipt (builder, donation, deposit or other money that is not a flat's dues)
- **Books:** LedgerEntry (per flat), FinancialTransaction (per account), BankAccount, BankStatementLine, Counter
- **Money out:** Expense, ExpenseCategory, Vendor, ExpenseApproval, ExpensePayment
- **Communication:** Announcement, Notification, Document, StoredFile, FinancialQuery, QueryMessage
- **Control:** AuditLog, MonthlyReport
- **Vehicles:** Vehicle, VehicleEvent, ParkingSlot, ParkingAllocation, VehicleRequest, ParkingDispute

## Accounting rules

- Money uses exact decimals, never floating point.
- Balances are always calculated from entries. No total is typed or stored as the truth.
- Ledger and account entries are only added. A mistake is undone by an opposite entry dated today, with a reason.
- Outstanding = live bills less what is allocated to them. Advance = verified payments less allocations. Payments settle the oldest bill first.
- Billed, received, and spent are separate figures. An expense counts when approved; cash moves when it is paid.
- An advance is a liability of the society, not income. So is a deposit, until it is given back.
- An OtherReceipt never touches a flat's ledger, even when a flat gave it. It takes its number from the same receipt series.
- A collection's page adds up payments allocated to its bills (without credit notes), its OtherReceipts and the payments of its expenses. `Expense.collectionId` and `OtherReceipt.collectionId` are labels: moving one changes no account.
- An advance pays later maintenance, never a named collection by itself. Late fees skip collections.
- Every change to money in a building runs in one transaction under a lock for that building, so two people cannot allocate the same rupee or take the same receipt number.
- One monthly bill per flat per month, one receipt per payment and one active vehicle per registration number are enforced.
- A closed month refuses new entries in its period.
- `integrity()` compares flat ledgers, payments, accounts, receipts and the balance of funds. It runs on the Reports page, after a restore, and in the tests.

## Security

- Passwords are hashed with a random salt; sessions are random tokens stored only as hashes. Repeated wrong passwords are slowed down and blocked for a time.
- Roles are in `src/lib/permissions.ts` and are checked on the server for every page, download and change. Hiding a button is never the protection.
- Owners' queries are limited to the flats linked to their login.
- Uploads are checked by content, limited in size, stored under random names and served only after a permission check.
- Security headers and a content policy are set; the first administrator needs the setup code.
- The change history records who, when, before, after and why.

`npm audit` lists warnings in packages pulled in by Prisma's command-line tool and by ExcelJS. They concern MySQL, configuration parsing and a streaming unzip reader, none of which this system calls. Look again when updating.

## Adding to it later

- **WhatsApp, SMS or email:** every notice passes through `notify` in `src/server/core.ts`. Add the sender there.
- **Payment gateway:** a verified callback should call the same function that records a payment, with the gateway's reference.
- **Bank feed:** add rows as statement lines; matching already works on them.
- **New modules** (visitors, complaints, facility booking): tables linked to Building and Flat, a file in `src/server`, permissions in one place, and a screen. Buildings are already separate throughout.

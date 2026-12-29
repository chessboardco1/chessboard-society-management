# Kim F: society accounts and transparency system

Bills, payments, expenses, bank and cash, reports, vehicles and parking for the Kim F apartment building (14 floors, 56 flats). More buildings can be added.

| Guide | For |
|---|---|
| [User manual](docs/USER-MANUAL.md) | Administrator, treasurer, auditor and flat owners |
| [Going online](docs/DEPLOYMENT.md) | Putting it on the internet so owners can sign in |
| [Backup and restore](docs/BACKUP.md) | Keeping the records safe |
| [How it works](docs/ARCHITECTURE.md) | Developers: database, accounting rules, security |
| [Import templates](docs/templates) | Excel files for owners, payments and bank statements |

## Start it on a Mac

1. Install [Node.js](https://nodejs.org) 22 or newer, if it is not there.
2. Double-click **Start Kim F.command**. The first start installs and prepares everything. macOS may ask you to allow the file: right-click it and choose Open.
3. The browser opens a page called **Make your login**. Choose your own login name and a password of 10 or more characters. This page works only once.
4. Answer three questions: how much each flat pays every month, from which month, and how much money the society has today.
5. Fill in the owners' names and mobile numbers. You can also do this later.

That is all. **How to use**, in the Menu, explains every daily job on one page.

Leave the Terminal window open while you use the system. Closing it stops the website and the database; the records stay safe in `.data`.

### On Windows or Linux, or from a terminal

```bash
npm ci
```

```bash
npm start
```

Then open http://localhost:3000. The setup code asked for on the first page is the `SETUP_CODE` line in the `.env` file, which `npm start` creates with fresh random secrets.

No separate database is needed: PostgreSQL 17 comes with the installation and runs only on this computer. To use another PostgreSQL server, put its address in `DATABASE_URL` in `.env` (see `.env.example`). Only the Mac version has been tried; Windows and Linux use the same packages but were not tested.

## Practice copy

A separate copy with invented owners and seven months of records, for learning. It has its own database and never touches the real one.

```bash
npm run demo:reset
```

```bash
npm run demo
```

Open http://localhost:3100. The logins are in `.data/demo-logins.txt`.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Start the real system (database, updates, website, daily job, daily backup) |
| `npm run start:phone`, `npm run demo:phone` | The same, also open to phones on the same Wi-Fi |
| `npm run backup` | Write a backup zip into `backups` |
| `npm run restore -- <file>` | Load a backup into a new, empty installation |
| `npm run demo:reset`, `npm run demo` | Rebuild, then run, the practice copy |
| `npm test` | Automated tests, in their own database |
| `npm run test:access` | Opens every page as every role on the running practice copy |
| `npm run dev`, `npm run build`, `npm run typecheck` | For developers |
| `npm run db:start`, `npm run db:stop` | Start or stop the built-in database |

## What is not connected

- **WhatsApp, SMS and email are not sent automatically.** That needs paid or registered services. Reminders appear inside the system for owners with a login; for everyone else, the reminders page opens WhatsApp or SMS on your own phone or computer with the message already written, and exports an Excel list.
- **No online payment gateway.** Owners pay by UPI, bank or cash as they do now, then record the payment with a screenshot. The treasurer verifies it.
- **Bank statements are uploaded, not fetched.** Banks do not offer direct access without a paid agreement.
- **PDF reports print Latin letters.** Names typed in Gujarati or Hindi show correctly on screen and in Excel, but not in a PDF.

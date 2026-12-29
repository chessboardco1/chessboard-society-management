# Backup and restore

A backup is one zip file with every record of every building and every uploaded bill, proof and document. Logins are included; passwords are stored only in scrambled form. It holds owners' names, mobile numbers and payment details, so keep it private.

## Making backups

- **In the system:** Backup, then **Download backup**. The administrator must manage every building.
- **By itself:** while the system runs on your computer with `Start Kim F.command` or `npm start`, it writes one backup a day into the `backups` folder and keeps the last 14.
- **From a terminal:**

```bash
npm run backup
```

A backup on the same computer does not help if that computer is lost. Copy one to another drive at least once a month, for example after closing the books.

## Checking that a backup works

This loads the file into a throwaway database, checks every uploaded file and every accounting total, then removes the copy. Your records are not touched.

```bash
npm run restore -- backups/kim-f-2027-01-01_090000.zip --check
```

It should end with "The books agree."

## Restoring

A backup goes only into a new, empty installation. If the database already has a login or any money entry, the restore stops and changes nothing.

1. Put a fresh copy of the project in a new folder, or on the new computer. Do not double-click the start file yet.
2. Copy the backup zip into it, then run:

```bash
npm ci
```

```bash
npm run setup
```

```bash
npm run restore -- kim-f-2027-01-01_090000.zip
```

3. Start the system. Everyone signs in with the password they had when the backup was made; there is no setup page.

If the old copy still runs on the same computer, stop it first. Both use the same database port.

To restore into a hosted database, see "Moving the records" in [Going online](DEPLOYMENT.md).

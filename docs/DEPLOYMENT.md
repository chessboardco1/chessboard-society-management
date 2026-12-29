# Going online

On one computer the system is open only to that computer, or to phones on the same Wi-Fi if started with **Start Kim F for phones.command**. For owners to sign in from anywhere it needs a server with a web address. Two ways are described. The production build and the database-file mode were tested on a Mac; neither hosting service was tried from here, because that needs your own accounts.

Before you start:

- Use a private Git repository. `.env`, `.data` and `backups` are already excluded; never add them.
- Make new secrets for the server. Do not copy the ones from your computer.

| Setting | Value |
|---|---|
| `DATABASE_URL` | Connection string of the PostgreSQL database (version 14 or newer) |
| `SETUP_CODE` | Long random text, used once to create the administrator |
| `CRON_SECRET` | Long random text, protects the daily job |
| `STORAGE_DRIVER` | `database` on Vercel, `disk` on your own server |
| `STORAGE_DIR` | Folder for uploads, only with `disk` |

A random value can be made with:

```bash
openssl rand -base64 24
```

## A. Vercel with a hosted database

1. Create a PostgreSQL database, for example at Neon or Supabase. Choose a region in or near India. Take the **direct** or **session pooler** connection string; the updates cannot run through a transaction pooler.
2. In Vercel, import the repository. Set the five settings above, with `STORAGE_DRIVER=database`.
3. In the project's function settings, choose the region nearest the database.
4. Deploy. The build updates the database and creates Kim F with its 56 flats.
5. Open `https://your-address/setup` straight away and create the administrator. Until you do, anyone who has the setup code could.

`vercel.json` runs the daily job at 8:00 am India time. Vercel sends `CRON_SECRET` with it by itself.

Vercel accepts uploads up to about 4.5 MB. Photos are made smaller before upload, so this matters only for large PDF files.

If the database refuses the connection with a certificate message, use the exact string your provider gives for Node.js; some need their own certificate settings.

## B. Your own server (VPS)

For Ubuntu with Node.js 22 or newer, PostgreSQL and Caddy or Nginx.

1. Create a database and a user with a strong password. Keep PostgreSQL closed to the internet.
2. Copy the project to `/opt/kimf`, owned by an ordinary user named `kimf`. Write `.env` with the settings above and `STORAGE_DRIVER=disk`, `STORAGE_DIR=/opt/kimf-files`, then `chmod 600 .env`.
3. Install and build:

```bash
npm ci && npm run build:deploy
```

4. Run it as a service, in `/etc/systemd/system/kimf.service`:

```ini
[Unit]
After=network.target postgresql.service
[Service]
User=kimf
WorkingDirectory=/opt/kimf
ExecStart=/usr/bin/npm run start:server -- -p 3000 -H 127.0.0.1
Restart=always
Environment=NODE_ENV=production
[Install]
WantedBy=multi-user.target
```

5. Put HTTPS in front. With Caddy the whole file is:

```
accounts.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

6. Add the daily job and a daily backup to the `kimf` user's crontab (times in the server's zone). Write the real secret in place of the dots:

```
0 8 * * *  curl -fsS -H "Authorization: Bearer ..." http://127.0.0.1:3000/api/cron/daily
30 1 * * * cd /opt/kimf && npm run -s backup -- /opt/kimf-backups --keep=30
```

HTTPS is required: the login cookie is marked secure when the site is reached over HTTPS.

## Moving the records from your computer

1. On the computer: `npm run backup`.
2. Put the server's `DATABASE_URL` and `STORAGE_DRIVER` in front of the restore command, against the new, empty database and before anyone uses `/setup`:

```bash
DATABASE_URL="..." STORAGE_DRIVER=database npm run restore -- backups/kim-f-....zip
```

Bills and payment proofs move too. With `STORAGE_DRIVER=disk`, run this on the server itself.

3. Everyone signs in with the login they already have. Then stop using the copy on the computer, so there is only one set of books.

## Updating later

Take a backup, bring in the new code, then deploy again (Vercel), or run `npm ci && npm run build:deploy` and restart the service (server). Database updates are applied by the build.

## Check after going online

- The address opens with a padlock, and `/api/health` answers `{"ok":true}`.
- `/setup` now sends you to the sign-in page.
- A test owner can sign in on a phone and sees only their own flat.
- An uploaded photo opens again.
- The first backup has been downloaded and kept somewhere else.

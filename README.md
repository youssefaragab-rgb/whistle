# Whistle

Referee assignment platform. Assignors fill games with referees; referees accept offers and set availability.

**Status:** Phase 1 done. Real accounts, a database, server-side rules and backups. Email sending, import, and pay are next. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Run it

Needs Node 24 or newer. There is nothing to install: the database, password hashing and tests are built into Node.

```bash
npm start
```

Then open http://localhost:3005. The first time, create a league and its first assignor:

```bash
node website/cli.js create-league "My League" assignor@example.com "Assignor Name"
```

That prints a one-time link. Open it to create the assignor's account. From the **Referees** page the assignor invites everyone else.

To look around with sample data instead (a separate database, port 3015):

```bash
npm run demo
```

Sign in at http://localhost:3015/login with `assignor@demo.test` or `youssef@demo.test`, password `whistle-demo-1`.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Run the site |
| `npm test` | Run the automated tests |
| `npm run backup` | Save a copy of the database |
| `node website/cli.js list` | Show leagues, people and games |
| `node website/cli.js add-assignor 1 email "Name"` | One-time link for an extra assignor in league 1 |
| `node website/cli.js transfer-assignor old@email new@email` | Move a league's assignorship (Whistle team only) |
| `node website/cli.js test-email you@example.com` | Check that email sending works |
| `node website/cli.js add-test-data [league#]` | Add made-up rated referees and two weekends of games for trying things out (backs up first) |
| `node website/cli.js add-big-schedule [league#]` | Add about 140 open games across 14 made-up parks, for testing at scale (backs up first) |
| `node website/cli.js unassign-all [league#]` | Put every referee slot back to open, with no emails (backs up first) |
| `node website/cli.js remove-test-data [league#]` | Remove exactly the test data and nothing else (backs up first) |

Assignorship is never changed from the website. A club that wants to move it to another account contacts us, and we confirm with them before running `transfer-assignor`.

## Where things are

- `website/server.js` starts the site; `website/src/` is the server (rules, accounts, API, database)
- `website/public/` the pages, styles and scripts
- `website/tests/` automated tests
- `data/` the database, backups and saved emails (never committed)
- `CLAUDE.md` brand and coding rules; `docs/ROADMAP.md` the plan

## Settings (environment variables)

| Name | Default | Meaning |
|---|---|---|
| `PORT` | 3005 | Port to listen on |
| `HOST` | 127.0.0.1 | Only this computer. Change when moving to a real server |
| `BASE_URL` | http://localhost:PORT | Used in invitation links |
| `SECURE_COOKIES` | off | Set to `1` once the site is served over HTTPS |
| `TRUST_PROXY` | off | Set to `1` behind a host that forwards the visitor's address |
| `WHISTLE_DATA` | `data/` | Where the database and backups live |
| `MAIL_DRIVER` | outbox | `outbox` saves emails to `data/outbox.jsonl`; `resend` delivers them |
| `MAIL_FROM` | none | Sender, e.g. `Whistle <hello@yourdomain.com>`. Needs a verified domain |
| `MAIL_REPLY_TO` | none | Optional address replies go to |
| `RESEND_API_KEY` | none | Secret key from the Resend dashboard. Never commit it |

## Brand

The logo, colors and fonts are fixed. Read [CLAUDE.md](CLAUDE.md) before changing any page.

# Whistle roadmap

## Decisions made

- Whistle is a **real product**, not only a demo.
- **Hosting:** run from the owner's Mac while building. Move to a cloud host before real referees use it.
- **First launch size:** not decided. Build for one league, but keep each league's data separate so more can be added.
- **Referees are invited by email.**
- **Offers reach referees by email**, with Accept and Decline links.
- **Pay:** the goal is real payouts. Build pay *tracking* first, then payouts as a separate project after the pilot.

## Done

- Brand: logo (yellow and red cards), colors, fonts, mobile app icon
- Website: Games, Home, Availability, Pay and Referees pages, working on desktop and phone
- Site runs as a background service at http://localhost:3005

## Phase 1: Foundation (done)

1. SQLite database (built into Node, no packages) replaces browser storage
2. Accounts and roles (assignor, referee); referees join through an emailed invitation link
3. Conflict and availability rules enforced on the server, with 34 automated tests
4. Every record belongs to a league, and leagues cannot see each other
5. Daily database backups (3:00 AM, newest 14 kept in `data/backups`)

**Known gaps from Phase 1**

- Email is not delivered yet. Invitations are saved to `data/outbox.jsonl` and the assignor is shown the link to send by hand. A real email service plugs into `website/src/mail.js`.
- Backups are on the same disk as the database. Add an off-computer copy before going live.
- No password reset yet. No way to deactivate a referee from the site yet.
- Pay page shows only fees for confirmed games. Real pay tracking is Phase 2.
- The first assignor of a league is created from the command line.

## Phase 2: Core workflow

1. Real Referees page and profiles
2. Import schedule from a spreadsheet
3. Email offers and reminders
4. Assign ranking by availability, distance and workload
5. Inbox and Messages
6. Pay tracking (no money moves)

## Phase 3: Go live

1. Cloud hosting with HTTPS, backups and error alerts
2. Privacy policy and terms; check rules if any referees are minors
3. Pilot with one league

## Phase 4: Real payouts (separate project)

1. Choose a payment provider and confirm legal and tax setup with an accountant
2. Referee onboarding handled by the provider
3. Funding, payouts, refunds and statements
4. Tax reporting and a test with small real amounts

## Always

- Test on real phones and with a screen reader
- Keep the Claude Design brand and the mockup in step with the site

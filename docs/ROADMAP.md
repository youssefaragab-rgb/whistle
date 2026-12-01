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
- Website: Games, Home, Availability and Pay pages, working on desktop and phone
- Demo data shared across pages and saved in the browser
- Site runs as a background service at http://localhost:3005

## Phase 1: Foundation

1. Database instead of browser storage
2. Accounts and roles (assignor, referee), with email invites
3. Conflict and availability rules enforced on the server
4. Every record belongs to a league
5. Automated tests for the rules, and database backups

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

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

**Added after Phase 1**

- Each league's assignor sets the game length and the pay per role on the Settings page. A referee's pay is locked when they are offered the game.
- Only the Whistle team can create assignors or move assignorship (`cli.js`). Customers cannot do it from the site, for security.
- Email sending is built (Resend driver) and turns on with three settings. Invitations and game offers are emailed. See "Email setup" below.

- Referees page (Phase 2, step 1): the assignor can edit a referee's name, level and phone, deactivate or reactivate them (blocked while they hold offered or confirmed games), and send a password reset link. Anyone can use "Forgot your password?" on the sign-in page. Reset links work once, for an hour.

- Offer emails have an Accept / Decline link (Phase 2, step 2). It opens a page that needs no sign-in and shows the game; a button press answers. The link works for one offer, once, for 7 days, and stops working if the offer is answered, withdrawn or moved to someone else.
- Schedule import (Phase 2, step 3): the Games page has an Import schedule button. The assignor picks a CSV saved from Excel or Google Sheets, sees every row marked Will add, Skipped (already there or repeated) or Problem (with the reason), and then adds the good ones. Up to 500 games at a time. Real Excel (.xlsx) files are not read directly, because that would need an extra software package.
- Assigning screens: every game has an Edit button (change teams, date, time, venue, field, level, miles; delete a game once no referee is on it). Clicking a referee's name opens their details (email, phone, address) and every upcoming game, with a button to unassign them from that game and checkboxes to unassign several at once.
- Files tab (assignor): saved documents for the league. It starts with the referee rating guide (100 to 400), which the assignor can edit or download. The ratings are a guide only; Whistle does not use them yet.

- Referees are emailed when they are taken off a game (one at a time, in a batch, or replaced by someone else), when a game they hold changes teams, date, time or place, and when an assignor undoes an unassign (a correction email). Changing only the level or miles sends nothing. A failed email never blocks the change.
- Referee ratings (Phase 2, step 4): the assignor sets each referee's rating, 100 to 400, in Manage on the Referees page. The Assign list is ranked (free, then best fit, then better rating, then lighter day). Games has a Suggest assignments button: it fills open slots of upcoming games on paper, biggest games first, and the assignor reviews and offers only what they keep. Referees with no rating are left out of suggestions.
- Game presets: the assignor makes named presets on the Settings page (a game length and pay for Center, AR 1 and AR 2, for example U15 High Level and U15 Base) and picks one when adding or editing a game, or in a Preset column of an imported schedule. A game with no preset uses the league's default length and pay. Pay is still locked when a referee is offered a game. A preset that games use cannot be deleted. Clashes now use each game's own length (two games clash when their times overlap). The preset is the place to add other per-game settings later.
- Referees have a US Soccer license level (Grassroots, Regional, State, National, Pro, FIFA), a US Soccer ID, and a "license checked" mark set by the assignor. The rating selector is now a row of buttons showing only the number.
- Distances (`src/geocode.js`, migration 9): referees (assignor or the referee on Home) and parks (Settings > Parks) get a street address; Whistle finds it once with the US Census lookup (`GEOCODER=census`, no key; home addresses are sent to that service once each) and saves the spot, so distances are calculated locally afterwards. The Assign list and Suggest assignments show miles from the park and, among equally suitable referees, prefer near (0 to 10 mi), then middle (to 25), then far or unknown (`NEAR_MILES` / `FAR_MILES` in `rules.js`). A referee's profile lists their closest parks; each park lists the referees who live closest. Referees' Directions link opens the park's address in Google Maps.
- Referees who work for several leagues (migration 11, `memberships`): one account per person, one membership per league. Name, phone, address, license level and US Soccer ID belong to the person and only the referee can change them (Profile page); assignors see them read-only; the rating, active/inactive and the "license checked" mark belong to each league's membership, so each assignor's rating is private. An assignor invites an existing referee by email; they join with their current password. Availability is entered once and applies to every league (scope 0), or for one club only (scope = that league), which overrides the all-clubs entry for that club; the Availability page has a club selector. A game offered or confirmed in one league makes the referee show as "Marked not available" to the others (no game details). Deactivating removes a referee from one league only; they can sign in while any league still has them active.
- Filters on every list (all in `website/public/filters.js`, tested without a browser). Each filter is a small button that opens a menu: click an option to tick it, click again to untick it; long lists (location, referee) open as a search box. Games (the status chips and search are always shown; a blue Filters button opens a menu with date range and Today / This weekend / Next 7 days, start time, location (search), age, gender, top league or standard, staffing (needs referees, a Center or an assistant, fully staffed, no one assigned), referee on the game, distance: "within N miles" of a chosen referee's home, or of the miles typed on the game when no referee is chosen) with removable chips and a live count; Referees (search, status, rating, license level, US Soccer ID checked, has games; every column header sorts: click once for ascending, again for descending, a third time for no sort); the Assign list (search, available only, fit, rating, license level); Suggest assignments (search, Center or AR, dates; only the shown picks are offered); a referee's upcoming games; Import review (will add, skipped, problems); Files and Presets (search by name); and a referee's own Home and Pay (search, dates, role, status). The Availability calendar is not a list, so it has no filters. Age and gender are read from the game's level text ("U15 Girls").

**Not built yet, noticed while doing the above**

- Whistle cannot check a license from a US Soccer ID. US Soccer has no public lookup that we could find; the grade is visible only inside its own Learning Center login. Doing it automatically would need access from US Soccer, or the referee uploading a screenshot of their license for the assignor to check.

- Distances are straight-line miles, not driving distance or drive time. Driving distance would need a routing service (for example Geoapify) and a key kept in the environment. The free US Census address lookup only finds full US street addresses (no park names, no autocomplete, no uptime promise); `GEOCODER=off` turns lookups off.
- "Top league" and the game's age are read from the level text (for example "U17 ECNL"). A separate Top league checkbox on the game would be less fragile.
- Where the rating guide is silent (a 200 as Center, a 350 as AR) Whistle uses the reading written in the Files guide. Confirm or adjust it in `src/rules.js` (`fitFor`).

**Email setup (what is still needed from the owner)**

1. A Resend account (or another provider; the driver is one small file) and an API key
2. A domain Whistle can send from, with the DNS records Resend gives (SPF, DKIM) added, so mail does not go to spam
3. `MAIL_DRIVER=resend`, `MAIL_FROM` and `RESEND_API_KEY` set in the site's service file, then restart
4. `node website/cli.js test-email you@example.com` to confirm
5. Before real launch: a public `BASE_URL` (links in emails must open on the referee's phone, not localhost) and an unsubscribe/contact line

**Known gaps from Phase 1**

- Until the email settings above are filled in, email is not delivered. Messages are saved to `data/outbox.jsonl` and the assignor is shown the invitation link to send by hand.
- Backups are on the same disk as the database. Add an off-computer copy before going live.
- Pay page shows only fees for confirmed games. Real pay tracking is Phase 2.
- The first assignor of a league is created from the command line.

## Phase 2: Core workflow

1. Real Referees page and profiles
2. Import schedule from a spreadsheet
3. Email offers and reminders
4. Assign ranking by availability and workload (distance is done)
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

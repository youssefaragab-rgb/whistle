# Whistle

## Brand: locked

The official brand is the Whistle design system in Claude Design:
https://claude.ai/artifact/HwRtDSfaH3xPf7H1PjEZwD

**Do not change the logo, colors, fonts, type sizes or layout rules unless the owner asks to change the brand.** Apply the brand to everything new.

- Logo: `website/public/logo.svg`, shown with the `.brand-lockup` markup used in every sidebar. It is the yellow and red referee cards.
- Mobile app icon: `website/public/logo-options/4-cards-app-icon.png` and `.svg` (cards on a square navy block).
- `--logo-yellow` is for the logo only.
- Other files in `logo-options/` are rejected or old drafts. Do not use them.
- Colors, fonts, spacing and corners: use the names in `website/public/brand.css`, such as `var(--accent)`. Do not type new color codes or font names into pages.
- Fonts: Barlow Condensed (logo, headings, times, big numbers) and Public Sans (everything else).
- Main colors: navy = sidebar, red = main action and conflicts, blue = filters, links, offered and pending, teal = confirmed and paid.
- Availability calendar: `--avail-all` (teal), `--avail-partial` (apricot), `--avail-out` (coral). Empty days are plain white. No AM/Mid/PM blocks, no game boxes.
- Desktop web layouts for both assignors and referees, not phone layouts.

If the owner asks for a brand change, update the design system first, then `brand.css`, so the two stay the same.

## Website

Run `npm start`, then open http://localhost:3005. Run the tests with `npm test`. See README.md for all commands.

## Server rules (real accounts and data)

- The server in `website/src/` decides everything: who may see or change what, and the booking rules (`rules.js`). Pages only display; never trust the browser.
- Every query is limited to the signed-in person's league. A new feature that reads or writes data needs a test showing another league cannot reach it.
- No downloaded packages. Node's built-in SQLite, crypto and test runner cover Phase 1. Ask the owner before adding a dependency.
- Database changes go in a new numbered entry at the end of `MIGRATIONS` in `db.js`. Never edit an old one.
- Never commit anything in `data/`, and never print passwords, tokens or invitation links into logs.
- Passwords and tokens are stored only as hashes. Pages may load only their own files and the Google fonts (see the Content-Security-Policy in `http.js`).
- Assignor accounts are created and moved only by the Whistle team (`website/cli.js`). Never add a website feature that lets a customer create an assignor or hand off assignorship.
- Email secrets (`RESEND_API_KEY`) live only in the environment, never in files or logs.
- Run `npm test` before every commit. All tests must pass.

## Website structure and UI rules

- `app.css` holds all layout and component styles. Reuse its classes; do not add inline colors.
- `client.js` talks to the server, `common.js` has icons and formatting, `ui.js` has the signed-in frame (sidebar, side sheet, pop-up messages).
- Each page has one script: `games.js`, `referees.js` (assignor), `home.js`, `availability.js`, `pay.js` (referee), and `login.js` / `invite.js` for signing in and joining.
- Buttons and inputs are at least 44px tall. Pages must work at 375px wide and by keyboard.
- Features that do not exist yet are labelled "Soon", never shown as working.
- Escape anything a person types with `esc()` before showing it.
- `website-before-redesign/` is a backup of the earlier site. Do not edit it.

## Hosting

The site runs as a macOS background service (`~/Library/LaunchAgents/com.whistle.site.plist`, label `com.whistle.site`) on http://localhost:3005. It starts at login and restarts if it stops. After editing `website/server.js`, restart it with `launchctl kickstart -k gui/$(id -u)/com.whistle.site`. Page and script edits show on refresh. Logs: `~/Library/Logs/whistle-site.log`. Do not start a second server on port 3005.

A second service, `com.whistle.backup`, saves a database backup every day at 3:00 AM into `data/backups/`. Logs: `~/Library/Logs/whistle-backup.log`.

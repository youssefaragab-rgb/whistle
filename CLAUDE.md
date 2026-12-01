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

Run `node website/server.js`, then open http://localhost:3005.

## Website structure and UI rules

- `app.css` holds all layout and component styles. Reuse its classes; do not add inline colors.
- `ui.js` has the shared sidebar, icons, side sheet, and pop-up messages. `store.js` has the shared sample data, saved in the browser.
- Each page has one script: `games.js`, `home.js`, `availability.js`, `pay.js` (all in `website/public/`).
- Buttons and inputs are at least 44px tall. Pages must work at 375px wide and by keyboard.
- Features that do not exist yet are labelled "Soon", never shown as working.
- Escape anything a person types with `esc()` before showing it.
- `website-before-redesign/` is a backup of the earlier site. Do not edit it.

## Hosting

The site runs as a macOS background service (`~/Library/LaunchAgents/com.whistle.site.plist`, label `com.whistle.site`) on http://localhost:3005. It starts at login and restarts if it stops. After editing `website/server.js`, restart it with `launchctl kickstart -k gui/$(id -u)/com.whistle.site`. Page and script edits show on refresh. Logs: `~/Library/Logs/whistle-site.log`. Do not start a second server on port 3005.

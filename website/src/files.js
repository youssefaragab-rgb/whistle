// Files: saved documents that belong to a league, shown on the assignor's Files page.
// Every league starts with the files below. Its assignor can edit its own copy; other leagues are not affected.

const REFEREE_RATING_GUIDE = `# Referee rating guide

A way to describe how experienced each referee is, on a scale from 100 (the assignor's most trusted) to 400 (just starting out). It is a reference for the assignor. Whistle does not use these ratings yet.

## The scale

- **100: the assignor's shortlist.** Your best referees. These are the ones you would give a U19 game, the highest level the club contains, without a second thought. The ones you call whenever you need someone you can trust. This group is not capped. It is up to the assignor to decide who belongs on it.
- **150: Center for all ages, all levels.**
- **200: Assistant referee (AR) for all ages, all levels.**
- **250: comfortable as an AR up to U19 at lower levels.** That does not include N1, MLS Next, ECNL, ECNL-RL or any other "top" league. Comfortable as a Center for all ages at lower levels. AR at higher levels up to U15.
- **300: Center up to U15 at lower levels.** Potentially some ARs at higher ages, and potentially some higher levels at younger ages.
- **350: Center for U12.**
- **400: just starting out.** Assigned for the most part to lower levels, up to U15, and only as an Assistant referee.

## How the ratings are meant to be used (planned, not built yet)

1. The highest rated referees who are available, and in an ideal location, are assigned to the highest level games first, starting with the games nearest to them.
2. After that, assignments trickle down to the other referees by rating.

Until this is built, the Assign list on the Games page shows who is free and how many games each person already has that day.
`;

const DEFAULT_FILES = [
  { slug: 'referee-rating-guide', title: 'Referee rating guide (100 to 400)', body: REFEREE_RATING_GUIDE },
];

// Gives a league any default file it does not have yet. Never overwrites a file the assignor has edited.
function ensureDefaultFiles(db, now = Date.now()) {
  const insert = db.prepare('INSERT OR IGNORE INTO files (league_id, slug, title, body, updated_at) VALUES (?, ?, ?, ?, ?)');
  for (const { id } of db.prepare('SELECT id FROM leagues').all()) {
    for (const file of DEFAULT_FILES) insert.run(id, file.slug, file.title, file.body, now);
  }
}

module.exports = { DEFAULT_FILES, ensureDefaultFiles };

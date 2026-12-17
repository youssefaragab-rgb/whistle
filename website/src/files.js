// Files: saved documents that belong to a league, shown on the assignor's Files page.
// Every league starts with the files below. Its assignor can edit its own copy; other leagues are not affected.

const REFEREE_RATING_GUIDE = `# Referee rating guide

A way to describe how experienced each referee is, on a scale from 100 (the assignor's most trusted) to 400 (just starting out). Set each referee's rating on the Referees page (Manage). Whistle uses it to rank the Assign list and to suggest assignments.

## The scale

- **100: the assignor's shortlist.** Your best referees. These are the ones you would give a U19 game, the highest level the club contains, without a second thought. The ones you call whenever you need someone you can trust. This group is not capped. It is up to the assignor to decide who belongs on it.
- **150: Center for all ages, all levels.**
- **200: Assistant referee (AR) for all ages, all levels.**
- **250: comfortable as an AR up to U19 at lower levels.** That does not include N1, MLS Next, ECNL, ECNL-RL or any other "top" league. Comfortable as a Center for all ages at lower levels. AR at higher levels up to U15.
- **300: Center up to U15 at lower levels.** Potentially some ARs at higher ages, and potentially some higher levels at younger ages.
- **350: Center for U12.**
- **400: just starting out.** Assigned for the most part to lower levels, up to U15, and only as an Assistant referee.

## How Whistle uses the ratings

- **Assign list:** free referees come first, then those whose rating suits the game (Good fit, then Stretch), then the better rating, then the lighter day. Anyone who is free can still be offered the game.
- **Suggest assignments** (Games page): fills open slots on paper, biggest games first (top leagues, then the oldest ages). Each slot gets the best-rated free referee whose rating suits it. You review the list and choose what to offer. Nothing is sent until you do. Referees with no rating are left out, and a Stretch pick is used only when nobody is a good fit.
- **Distance is not used yet.** Whistle does not know where referees live relative to the venue.

## How Whistle reads a game

- The **age** is the number after the U in the level, so "U15 Boys" is age 15. With no U-number, Whistle assumes the oldest age to be careful.
- A **top league** is one whose level mentions N1, MLS Next, ECNL, ECNL-RL, "top" or "elite" (for example "U17 ECNL"). Anything else is a lower level.
- Good fit and Stretch follow the scale above. Where the scale does not say (for example a 200 as Center), Whistle treats a 200 like a 250 for Centers at lower levels, and a 350 as an AR up to U15 like a 400. Edit this file to record what you prefer, and tell the Whistle team if the rules should change.
`;

const crypto = require('crypto');
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
// Fingerprints of earlier starter versions. A league's copy is updated to the new text only if it is still exactly one of these,
// so a file the assignor has edited is never overwritten.
const OLD_VERSIONS = ['ab35f13aea8a1c0fdeca5a6af967c429d0931f69f07d72e50c3a74fd167aafb7'];

const DEFAULT_FILES = [
  { slug: 'referee-rating-guide', title: 'Referee rating guide (100 to 400)', body: REFEREE_RATING_GUIDE },
];

// Gives a league any default file it does not have yet. Never overwrites a file the assignor has edited.
function ensureDefaultFiles(db, now = Date.now()) {
  const insert = db.prepare('INSERT OR IGNORE INTO files (league_id, slug, title, body, updated_at) VALUES (?, ?, ?, ?, ?)');
  for (const { id } of db.prepare('SELECT id FROM leagues').all()) {
    for (const file of DEFAULT_FILES) {
      insert.run(id, file.slug, file.title, file.body, now);
      const mine = db.prepare('SELECT body FROM files WHERE league_id = ? AND slug = ?').get(id, file.slug);
      if (OLD_VERSIONS.includes(sha(mine.body))) {
        db.prepare('UPDATE files SET body = ?, updated_at = ? WHERE league_id = ? AND slug = ?').run(file.body, now, id, file.slug);
      }
    }
  }
}

module.exports = { DEFAULT_FILES, ensureDefaultFiles };

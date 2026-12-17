// The database: one SQLite file. Changes to its shape are numbered "migrations" that run once, in order.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const MIGRATIONS = [
  // 1: leagues, people, sign-in, invitations
  `CREATE TABLE leagues (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE users (
     id INTEGER PRIMARY KEY,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     email TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('assignor', 'referee')),
     level TEXT NOT NULL DEFAULT '',
     password_hash TEXT NOT NULL,
     active INTEGER NOT NULL DEFAULT 1,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at INTEGER NOT NULL
   );
   CREATE TABLE invites (
     id INTEGER PRIMARY KEY,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     email TEXT NOT NULL,
     name TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('assignor', 'referee')),
     token_hash TEXT NOT NULL UNIQUE,
     invited_by INTEGER REFERENCES users(id),
     expires_at INTEGER NOT NULL,
     accepted_at TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );`,
  // 2: games, referee slots, availability
  `CREATE TABLE games (
     id INTEGER PRIMARY KEY,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     date TEXT NOT NULL,
     start_min INTEGER NOT NULL,
     home TEXT NOT NULL,
     away TEXT NOT NULL,
     level TEXT NOT NULL DEFAULT '',
     venue TEXT NOT NULL,
     field TEXT NOT NULL DEFAULT '',
     miles INTEGER,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX games_by_league_date ON games (league_id, date);
   CREATE TABLE slots (
     id INTEGER PRIMARY KEY,
     game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
     role TEXT NOT NULL CHECK (role IN ('CR', 'AR1', 'AR2')),
     user_id INTEGER REFERENCES users(id),
     status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'offered', 'confirmed')),
     -- A short-lived snapshot so the person who just changed a slot can undo it.
     undo_user_id INTEGER,
     undo_status TEXT,
     undo_by INTEGER,
     undo_until INTEGER,
     UNIQUE (game_id, role)
   );
   CREATE INDEX slots_by_user ON slots (user_id);
   CREATE TABLE availability (
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     date TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('all', 'partial', 'out')),
     from_min INTEGER,
     to_min INTEGER,
     PRIMARY KEY (user_id, date)
   );`,
  // 3: each league sets its own game length and pay. A slot remembers the fee it was offered at,
  // so changing the pay later does not change what a referee already agreed to.
  `ALTER TABLE leagues ADD COLUMN game_length_min INTEGER NOT NULL DEFAULT 90;
   ALTER TABLE leagues ADD COLUMN fee_cr INTEGER NOT NULL DEFAULT 85;
   ALTER TABLE leagues ADD COLUMN fee_ar1 INTEGER NOT NULL DEFAULT 60;
   ALTER TABLE leagues ADD COLUMN fee_ar2 INTEGER NOT NULL DEFAULT 70;
   ALTER TABLE slots ADD COLUMN fee INTEGER;
   ALTER TABLE slots ADD COLUMN undo_fee INTEGER;`,
  // 4: referee phone number, and password reset links (only a fingerprint of each link is stored, like invitations)
  `ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT '';
   CREATE TABLE password_resets (
     id INTEGER PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     expires_at INTEGER NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );`,
  // 5: the Accept / Decline link in an offer email. One per offer; only a fingerprint of it is stored.
  `CREATE TABLE offer_links (
     id INTEGER PRIMARY KEY,
     slot_id INTEGER NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     expires_at INTEGER NOT NULL
   );
   CREATE INDEX offer_links_by_slot ON offer_links (slot_id);`,
  // 6: a referee's address, and each league's saved files (documents such as the referee rating guide)
  `ALTER TABLE users ADD COLUMN address TEXT NOT NULL DEFAULT '';
   CREATE TABLE files (
     id INTEGER PRIMARY KEY,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     slug TEXT NOT NULL,
     title TEXT NOT NULL,
     body TEXT NOT NULL,
     updated_at INTEGER NOT NULL,
     UNIQUE (league_id, slug)
   );`,
  // 7: a referee's rating from 100 (the assignor's shortlist) to 400 (just starting out). Empty means not rated yet.
  `ALTER TABLE users ADD COLUMN rating INTEGER CHECK (rating IN (100, 150, 200, 250, 300, 350, 400));`,
  // 8: game presets (a named length and pay, for example "U15 High Level") that a game can use, and a referee's US Soccer ID.
  // A game with no preset uses the league's own length and pay.
  `CREATE TABLE presets (
     id INTEGER PRIMARY KEY,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     name TEXT NOT NULL,
     game_length_min INTEGER NOT NULL,
     fee_cr INTEGER NOT NULL,
     fee_ar1 INTEGER NOT NULL,
     fee_ar2 INTEGER NOT NULL
   );
   CREATE UNIQUE INDEX presets_by_name ON presets (league_id, name COLLATE NOCASE);
   ALTER TABLE games ADD COLUMN preset_id INTEGER REFERENCES presets(id);
   ALTER TABLE users ADD COLUMN ussf_id TEXT NOT NULL DEFAULT '';
   ALTER TABLE users ADD COLUMN ussf_checked_at INTEGER;`,
  // 9: where venues and referees are (for distances). geo_address is the address text the saved spot was found for,
  // so a changed address is noticed and looked up again.
  `CREATE TABLE venues (
     id INTEGER PRIMARY KEY,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     name TEXT NOT NULL,
     address TEXT NOT NULL DEFAULT '',
     lat REAL,
     lng REAL,
     geo_address TEXT NOT NULL DEFAULT ''
   );
   CREATE UNIQUE INDEX venues_by_name ON venues (league_id, name COLLATE NOCASE);
   ALTER TABLE users ADD COLUMN lat REAL;
   ALTER TABLE users ADD COLUMN lng REAL;
   ALTER TABLE users ADD COLUMN geo_address TEXT NOT NULL DEFAULT '';`,
  // 10: a league's home area (so a park found by name is the right one), and whether a park's address was found automatically
  // and still needs the assignor's glance (auto), plus when Whistle last tried to find it (so it does not search again and again).
  `ALTER TABLE leagues ADD COLUMN home_area TEXT NOT NULL DEFAULT '';
   ALTER TABLE venues ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE venues ADD COLUMN auto_tried_at INTEGER;`,
  // 11: referees can work for several leagues. A membership holds what is private to ONE league (the assignor's rating, whether the
  // referee is active there, whether that assignor checked the license). Name, contact, address and license level belong to the person.
  // Availability can now be for all of a referee's leagues (scope 0) or for one league only (scope = that league's id).
  `CREATE TABLE memberships (
     id INTEGER PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     rating INTEGER CHECK (rating IN (100, 150, 200, 250, 300, 350, 400)),
     active INTEGER NOT NULL DEFAULT 1,
     ussf_checked_at INTEGER,
     UNIQUE (user_id, league_id)
   );
   CREATE INDEX memberships_by_league ON memberships (league_id);
   INSERT INTO memberships (user_id, league_id, rating, active, ussf_checked_at)
     SELECT id, league_id, rating, active, ussf_checked_at FROM users WHERE role = 'referee';
   CREATE TABLE availability_new (
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     date TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('all', 'partial', 'out')),
     from_min INTEGER,
     to_min INTEGER,
     scope INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, date, scope)
   );
   INSERT INTO availability_new (user_id, date, status, from_min, to_min, scope) SELECT user_id, date, status, from_min, to_min, 0 FROM availability;
   DROP TABLE availability;
   ALTER TABLE availability_new RENAME TO availability;`,
  // 12: referees are expected to arrive some minutes before kickoff. The league sets the usual number; one game can set its own.
  `ALTER TABLE leagues ADD COLUMN arrive_early_min INTEGER NOT NULL DEFAULT 30;
   ALTER TABLE games ADD COLUMN arrive_early_min INTEGER;`,
  // 13: the league or division a game is played in (for example "Sac Valley Premier"). Optional, free text, set by the assignor.
  `ALTER TABLE games ADD COLUMN division TEXT NOT NULL DEFAULT '';`,
  // 14: a game can be marked cancelled. It stays on the schedule but stops counting as open work or as a clash.
  `ALTER TABLE games ADD COLUMN cancelled INTEGER NOT NULL DEFAULT 0;`,
  // 15: assignments waiting to be published (the referee is not told until the assignor publishes), and drafts the assignor saved by name.
  `CREATE TABLE pending_assignments (
     slot_id INTEGER PRIMARY KEY REFERENCES slots(id) ON DELETE CASCADE,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     user_id INTEGER NOT NULL REFERENCES users(id),
     created_by INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX pending_by_league ON pending_assignments (league_id);
   CREATE INDEX pending_by_user ON pending_assignments (user_id);
   CREATE TABLE saved_drafts (
     id INTEGER PRIMARY KEY,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     name TEXT NOT NULL,
     picks TEXT NOT NULL,
     created_by INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX saved_drafts_by_league ON saved_drafts (league_id);`,
  // 16: remembers who turned an offer down, so the assignor sees the spot in red until they offer it again or dismiss it.
  `CREATE TABLE declined_offers (
     slot_id INTEGER PRIMARY KEY REFERENCES slots(id) ON DELETE CASCADE,
     user_id INTEGER NOT NULL REFERENCES users(id),
     created_at INTEGER NOT NULL
   );`,
  // 17: organizations (a club or competition an assignor works for, with its own pay pool) and their divisions: an age, an optional level
  // and an optional gender. A division name is what the assignor calls it, for example "U13 MLS Next".
  `CREATE TABLE organizations (
     id INTEGER PRIMARY KEY,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     name TEXT NOT NULL,
     max_referees INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE UNIQUE INDEX organizations_by_name ON organizations (league_id, name COLLATE NOCASE);
   CREATE TABLE divisions (
     id INTEGER PRIMARY KEY,
     organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     name TEXT NOT NULL,
     age INTEGER NOT NULL,
     level TEXT NOT NULL DEFAULT '',
     gender TEXT NOT NULL DEFAULT '' CHECK (gender IN ('', 'male', 'female', 'coed'))
   );
   CREATE INDEX divisions_by_org ON divisions (organization_id);`,
  // 18: the positions on a game for each crew size. For an organization whose games use up to 4 referees there are 4 rows: row 1 is a one-referee
  // game (one position name), row 2 a two-referee game (two names), and so on. max_referees now means "most referees on one game".
  `CREATE TABLE crew_positions (
     organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     crew_size INTEGER NOT NULL,
     slot INTEGER NOT NULL,
     name TEXT NOT NULL,
     PRIMARY KEY (organization_id, crew_size, slot)
   );`,
  // 19: how a game is played, per division: halves, periods or quarters; how long each one is; and the total minutes the game takes up on
  // the calendar (this includes the break, so the half time can be worked out). Divisions saved before this have 0 and an empty type.
  `ALTER TABLE divisions ADD COLUMN period_type TEXT NOT NULL DEFAULT '' CHECK (period_type IN ('', 'halves', 'periods', 'quarters'));
   ALTER TABLE divisions ADD COLUMN period_minutes INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE divisions ADD COLUMN total_minutes INTEGER NOT NULL DEFAULT 0;`,
  // 20: levels replace divisions for new organizations. A level is a name and a difficulty number from 150 (the hardest games, for the top referees)
  // to 400 (easy games an amateur can center), in steps of 50. Divisions saved earlier are kept as they were.
  `CREATE TABLE levels (
     id INTEGER PRIMARY KEY,
     organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     name TEXT NOT NULL,
     rating INTEGER NOT NULL CHECK (rating BETWEEN 150 AND 400 AND rating % 50 = 0)
   );
   CREATE INDEX levels_by_org ON levels (organization_id);`,
  // 21: what each level pays, per position. A level has pay rows: one for each number of referees on the game (and optionally one for a single
  // gender, where '' means all). cents is what one referee in that position is paid for a game.
  `CREATE TABLE pay_rates (
     level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
     organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     gender TEXT NOT NULL DEFAULT '' CHECK (gender IN ('', 'male', 'female', 'coed')),
     crew_size INTEGER NOT NULL,
     slot INTEGER NOT NULL,
     cents INTEGER NOT NULL CHECK (cents >= 0),
     PRIMARY KEY (level_id, gender, crew_size, slot)
   );`,
  // 22: pay is now set per game: an age, a level and a gender ('' means all), then for each number of referees what each position is paid.
  // Rows saved by the earlier version had no age (0 = not chosen yet); the assignor picks one when editing the organization.
  `CREATE TABLE pay_rates_v2 (
     level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
     organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     age INTEGER NOT NULL DEFAULT 0,
     gender TEXT NOT NULL DEFAULT '' CHECK (gender IN ('', 'male', 'female', 'coed')),
     crew_size INTEGER NOT NULL,
     slot INTEGER NOT NULL,
     cents INTEGER NOT NULL CHECK (cents >= 0),
     PRIMARY KEY (level_id, age, gender, crew_size, slot)
   );
   INSERT INTO pay_rates_v2 (level_id, organization_id, league_id, age, gender, crew_size, slot, cents)
     SELECT level_id, organization_id, league_id, 0, gender, crew_size, slot, cents FROM pay_rates;
   DROP TABLE pay_rates;
   ALTER TABLE pay_rates_v2 RENAME TO pay_rates;`,
  // 23: a position's pay can be left empty (null) until the assignor fills it in; nothing is assumed.
  `CREATE TABLE pay_rates_v3 (
     level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
     organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
     league_id INTEGER NOT NULL REFERENCES leagues(id),
     age INTEGER NOT NULL DEFAULT 0,
     gender TEXT NOT NULL DEFAULT '' CHECK (gender IN ('', 'male', 'female', 'coed')),
     crew_size INTEGER NOT NULL,
     slot INTEGER NOT NULL,
     cents INTEGER CHECK (cents IS NULL OR cents >= 0),
     PRIMARY KEY (level_id, age, gender, crew_size, slot)
   );
   INSERT INTO pay_rates_v3 SELECT level_id, organization_id, league_id, age, gender, crew_size, slot, cents FROM pay_rates;
   DROP TABLE pay_rates;
   ALTER TABLE pay_rates_v3 RENAME TO pay_rates;`,
];

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  if (file !== ':memory:') fs.chmodSync(file, 0o600);
  return db;
}

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_version').get();
  const current = row.v || 0;
  for (let v = current; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v]);
      db.prepare('INSERT INTO schema_version (version) VALUES (?)').run(v + 1);
    });
  }
}

// Runs fn as all-or-nothing: if anything throws, none of its changes are kept.
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

module.exports = { open, transaction, MIGRATIONS };

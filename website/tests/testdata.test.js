// The made-up referees and games: what they contain, that they can be removed cleanly, and that they never touch real data.
const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('../src/db');
const admin = require('../src/admin');
const rules = require('../src/rules');
const { addTestData, removeTestData, hasTestData, addBigSchedule, removeBigSchedule, unassignAll, TEST_DOMAIN } = require('../src/testdata');

const TODAY = new Date(2026, 11, 2); // Wednesday 2 December 2026
const count = (db, sql, ...args) => db.prepare(sql).get(...args).n;

function setup() {
  const db = open(':memory:');
  const leagueId = admin.createLeague(db, 'Real League');
  const boss = admin.createUser(db, { leagueId, email: 'boss@real.test', name: 'Boss', role: 'assignor', password: 'a long test password' });
  const ref = admin.createUser(db, { leagueId, email: 'ref@real.test', name: 'Real Ref', role: 'referee', password: 'a long test password' });
  const gameId = Number(db.prepare(`INSERT INTO games (league_id, date, start_min, home, away, level, venue, field) VALUES (?, '2026-12-05', 600, 'Real A', 'Real B', 'U15', 'Real Park', 'F1')`).run(leagueId).lastInsertRowid);
  for (const role of ['CR', 'AR1', 'AR2']) db.prepare('INSERT INTO slots (game_id, role) VALUES (?, ?)').run(gameId, role);
  return { db, leagueId, boss, ref, gameId };
}

test('adds rated made-up referees and two weekends of games, clearly labelled', () => {
  const { db, leagueId } = setup();
  const made = addTestData(db, leagueId, { today: TODAY });
  assert.deepEqual(made, { referees: 19, games: 23, presets: 2 });
  assert.equal(hasTestData(db, leagueId), true);

  const testers = db.prepare(`SELECT u.*, m.rating, m.league_id AS member_of FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.email LIKE ?`).all(`%@${TEST_DOMAIN}`);
  assert.equal(testers.length, 19);
  assert.ok(testers.every((u) => u.role === 'referee' && u.active === 1 && u.league_id === leagueId && u.member_of === leagueId), 'all active referees in this league, with a membership there');
  assert.ok(testers.every((u) => rules.RATINGS.includes(u.rating)), 'every one has a rating from 100 to 400');
  assert.deepEqual([...new Set(testers.map((u) => u.rating))].sort((a, b) => a - b), rules.RATINGS, 'every rating is used');
  assert.ok(testers.every((u) => u.phone && u.address), 'phone and address are filled in');
  assert.ok(testers.every((u) => u.password_hash.startsWith('scrypt$')), 'passwords are stored hashed');

  const games = db.prepare(`SELECT * FROM games WHERE venue LIKE 'Test %' ORDER BY date, start_min`).all();
  assert.equal(games.length, 23);
  assert.deepEqual([...new Set(games.map((g) => g.date))], ['2026-12-05', '2026-12-06', '2026-12-12', '2026-12-13'], 'the next two weekends');
  assert.ok(games.every((g) => g.home !== g.away), 'no club plays itself');
  assert.ok(games.some((g) => rules.parseLevel(g.level).top) && games.some((g) => rules.parseLevel(g.level).age <= 10), 'a mix of top-league and young games');
  assert.equal(count(db, `SELECT COUNT(*) n FROM slots s JOIN games g ON g.id = s.game_id WHERE g.venue LIKE 'Test %'`), 69, 'three slots per game');
  db.close();
});

test('some slots are staffed so every status can be seen, with the league fees locked in, and nobody is double-booked', () => {
  const { db, leagueId } = setup();
  addTestData(db, leagueId, { today: TODAY });
  const staffed = db.prepare(`SELECT s.*, g.date, g.start_min FROM slots s JOIN games g ON g.id = s.game_id WHERE g.venue LIKE 'Test %' AND s.status <> 'open'`).all();
  assert.ok(staffed.some((s) => s.status === 'confirmed') && staffed.some((s) => s.status === 'offered'));
  const payFor = (slot) => {
    const row = db.prepare(`SELECT COALESCE(p.fee_cr, l.fee_cr) cr, COALESCE(p.fee_ar1, l.fee_ar1) ar1, COALESCE(p.fee_ar2, l.fee_ar2) ar2
      FROM games g JOIN leagues l ON l.id = g.league_id LEFT JOIN presets p ON p.id = g.preset_id WHERE g.id = ?`).get(slot.game_id);
    return { CR: row.cr, AR1: row.ar1, AR2: row.ar2 }[slot.role];
  };
  assert.ok(staffed.every((s) => s.fee === payFor(s)), 'locked pay matches what the game pays (its preset, or the league)');
  const presetGames = db.prepare(`SELECT COUNT(*) n FROM games WHERE venue LIKE 'Test %' AND preset_id IS NOT NULL`).get().n;
  assert.ok(presetGames > 0 && presetGames < 23, 'some games use a preset and some use the default');
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM presets WHERE name LIKE 'Test %'`).get().n, 2);
  const seen = new Set();
  for (const s of staffed) {
    const key = `${s.user_id}|${s.date}`;
    assert.ok(!seen.has(key) || staffed.filter((o) => o.user_id === s.user_id && o.date === s.date && Math.abs(o.start_min - s.start_min) < 90 && o.id !== s.id).length === 0, 'no overlap');
    seen.add(key);
  }
  assert.equal(new Set(staffed.map((s) => `${s.game_id}|${s.user_id}`)).size, staffed.length, 'nobody twice on one game');
  assert.ok(count(db, 'SELECT COUNT(*) n FROM availability') >= 4, 'some referees have days off');
  db.close();
});

test('running it twice is refused, and another league is never touched', () => {
  const { db, leagueId } = setup();
  const other = admin.createLeague(db, 'Other League');
  addTestData(db, leagueId, { today: TODAY });
  assert.throws(() => addTestData(db, leagueId, { today: TODAY }), /already has test data/);
  assert.throws(() => addTestData(db, 999, { today: TODAY }), /no league/);
  assert.equal(count(db, 'SELECT COUNT(*) n FROM users WHERE league_id = ?', other), 0);
  assert.equal(count(db, 'SELECT COUNT(*) n FROM games WHERE league_id = ?', other), 0);
  assert.equal(removeTestData(db, other).referees, 0, 'removing from another league removes nothing');
  assert.equal(count(db, 'SELECT COUNT(*) n FROM users WHERE league_id = ?', leagueId), 21, 'ours is still there');
  db.close();
});

test('removing takes out exactly the test data and leaves real people and games alone', () => {
  const { db, leagueId, boss, ref, gameId } = setup();
  addTestData(db, leagueId, { today: TODAY });
  // a real offer to a real referee, and a real game offered to a made-up referee (as if the assignor tried one)
  db.prepare(`UPDATE slots SET user_id = ?, status = 'offered', fee = 85 WHERE game_id = ? AND role = 'CR'`).run(ref, gameId);
  const tester = db.prepare(`SELECT id FROM users WHERE email LIKE ? LIMIT 1`).get(`%@${TEST_DOMAIN}`).id;
  db.prepare(`UPDATE slots SET user_id = ?, status = 'offered', fee = 60 WHERE game_id = ? AND role = 'AR1'`).run(tester, gameId);

  const gone = removeTestData(db, leagueId);
  assert.deepEqual(gone, { referees: 19, games: 23, presets: 2 });
  assert.equal(count(db, 'SELECT COUNT(*) n FROM presets'), 0, 'the test presets are gone');
  assert.equal(hasTestData(db, leagueId), false);
  assert.equal(count(db, `SELECT COUNT(*) n FROM games WHERE venue LIKE 'Test %'`), 0);
  assert.equal(count(db, 'SELECT COUNT(*) n FROM users'), 2, 'only the real assignor and referee remain');
  assert.ok(db.prepare('SELECT 1 FROM users WHERE id = ?').get(boss) && db.prepare('SELECT 1 FROM users WHERE id = ?').get(ref));
  assert.equal(count(db, 'SELECT COUNT(*) n FROM games'), 1, 'the real game remains');
  const slots = db.prepare('SELECT role, status, user_id, fee FROM slots WHERE game_id = ? ORDER BY id').all(gameId);
  assert.deepEqual(slots.map((s) => [s.role, s.status, s.user_id]), [['CR', 'offered', ref], ['AR1', 'open', null], ['AR2', 'open', null]],
    'the real offer is kept, and the slot offered to a made-up referee is open again');
  assert.equal(count(db, 'SELECT COUNT(*) n FROM slots'), 3, 'no leftover test slots');
  assert.equal(count(db, 'SELECT COUNT(*) n FROM availability'), 0);
  assert.deepEqual(removeTestData(db, leagueId), { referees: 0, games: 0, presets: 0 }, 'removing again is harmless');
  addTestData(db, leagueId, { today: TODAY }); // and it can be added again afterwards
  assert.equal(count(db, 'SELECT COUNT(*) n FROM users'), 21);
  db.close();
});

test('the big schedule adds 100+ open games over many parks, and remove-test-data takes it away; unassign-all clears slots', () => {
  const { db, leagueId, gameId } = setup();
  addTestData(db, leagueId, { today: TODAY });
  const made = addBigSchedule(db, leagueId, { today: TODAY });
  assert.ok(made.games >= 100, `at least 100 games, got ${made.games}`);
  assert.equal(made.parks, 14);
  const parks = db.prepare(`SELECT DISTINCT venue FROM games WHERE venue LIKE 'Test %'`).all();
  assert.ok(parks.length >= 14, 'many different parks');
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM venues WHERE league_id = ? AND lat IS NOT NULL AND name LIKE 'Test %'`, leagueId), 3 + 14, 'every test park is on the map');
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM slots s JOIN games g ON g.id = s.game_id WHERE g.venue NOT IN ('Test Fields North', 'Test Fields South', 'Test Park East') AND g.venue LIKE 'Test %' AND s.status <> 'open'`), 0, 'all new games are open');
  assert.throws(() => addBigSchedule(db, leagueId, { today: TODAY }), /already added/);
  // Games on one field run back to back: each starts 30 minutes after the one before it ends.
  const lengths = { 'Test High Level': 100, 'Test Base': 80 };
  const field = db.prepare(`SELECT g.start_min, g.date, COALESCE(p.game_length_min, 90) AS len, g.venue, g.field FROM games g LEFT JOIN presets p ON p.id = g.preset_id WHERE g.venue = 'Test Riverbend Park' ORDER BY g.date, g.field, g.start_min`).all();
  assert.ok(field.length >= 6);
  for (let i = 1; i < field.length; i++) {
    const before = field[i - 1];
    if (before.date === field[i].date && before.field === field[i].field) assert.equal(field[i].start_min, before.start_min + before.len + 30, 'a 30 minute gap');
  }
  void lengths;
  assert.equal(removeBigSchedule(db, leagueId) > 100, true);
  addBigSchedule(db, leagueId, { today: TODAY });

  assert.ok(unassignAll(db, leagueId) > 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM slots WHERE status <> 'open' OR user_id IS NOT NULL`), 0, 'every slot is open');

  removeTestData(db, leagueId);
  assert.equal(count(db, 'SELECT COUNT(*) AS n FROM games WHERE league_id = ?', leagueId), 1, 'only the real game is left');
  assert.equal(count(db, 'SELECT COUNT(*) AS n FROM venues WHERE league_id = ?', leagueId), 0);
  void gameId;
});

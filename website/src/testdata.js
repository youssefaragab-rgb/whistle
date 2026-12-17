// Made-up referees and games, for trying Whistle out. Everything here is easy to recognise and easy to remove:
//   referees use an @test.whistle.invalid email (".invalid" can never receive mail, so nothing is ever delivered to them)
//   games are played at venues whose names start with "Test ", and the made-up presets are named "Test ..." too
// Run from the command line:  node website/cli.js add-test-data  /  remove-test-data
const auth = require('./auth');
const { transaction } = require('./db');
const rules = require('./rules');

const TEST_DOMAIN = 'test.whistle.invalid';
// A shared password for the made-up referees, so the referee side can be tried too. It only works for these made-up accounts.
const TEST_PASSWORD = 'whistle-test-1';

// name, rating, phone, address (all invented)
const REFEREES = [
  ['Avery Stone', 100], ['Blake Rivera', 100], ['Cameron Hayes', 100],
  ['Dana Whitfield', 150], ['Eli Navarro', 150], ['Faith Okafor', 150],
  ['Gabe Lindqvist', 200], ['Hana Park', 200], ['Isaac Moreau', 200],
  ['Jules Abbott', 250], ['Kai Tanaka', 250], ['Lena Ortiz', 250],
  ['Milo Carter', 300], ['Nora Quinn', 300],
  ['Owen Patel', 350], ['Piper Dunn', 350],
  ['Quinn Alvarez', 400], ['Riley Chen', 400], ['Sam Whitaker', 400],
];
const STREETS = ['Maple Ave', 'Oak Street', 'Cedar Lane', 'Pine Court', 'River Road', 'Hillcrest Dr', 'Lakeview Blvd'];
const CITIES = ['Sacramento', 'Elk Grove', 'Roseville', 'Folsom', 'Davis'];
// The made-up street addresses cannot be found by the address service, so the made-up people and parks are given spots directly.
// Each city's spot is roughly right, and each person is nudged a little so no two live in the same place.
const CITY_SPOTS = { Sacramento: [38.58, -121.49], 'Elk Grove': [38.41, -121.37], Roseville: [38.75, -121.29], Folsom: [38.68, -121.18], Davis: [38.54, -121.74] };
const VENUE_SPOTS = { 'Test Fields North': ['1 Test Fields Way, Roseville, CA', 38.73, -121.31], 'Test Fields South': ['2 Test Fields Way, Elk Grove, CA', 38.43, -121.39], 'Test Park East': ['3 Test Park Road, Folsom, CA', 38.66, -121.16] };

const emailFor = (name) => `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@${TEST_DOMAIN}`;

const pad = (n) => String(n).padStart(2, '0');
const dateText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// The Saturday on or after tomorrow, then the Sunday, then the same again a week later.
function weekendDates(today) {
  const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  first.setDate(first.getDate() + ((6 - first.getDay() + 7) % 7));
  const at = (days) => dateText(new Date(first.getFullYear(), first.getMonth(), first.getDate() + days));
  return { sat1: at(0), sun1: at(1), sat2: at(7), sun2: at(8) };
}

// Presets to try: a longer, better-paid one for top leagues and the oldest ages, and a shorter, lower-paid one for the youngest games.
const PRESETS = [['Test High Level', 100, 110, 80, 80], ['Test Base', 80, 55, 40, 40]];

const CLUBS = ['Lakeview Lions', 'Harbor Hawks', 'Summit Stars', 'Cedar Wolves', 'Oakridge Owls', 'Maple Rapids', 'Riverside Rays', 'Pine Valley FC', 'Granite Bay SC', 'Eastside Comets'];
// day, minutes after midnight, level, venue, field
const SCHEDULE = [
  ['sat1', 480, 'U10 Boys', 'Test Fields North', 'Field 1'], ['sat1', 570, 'U12 Girls', 'Test Fields North', 'Field 2'],
  ['sat1', 660, 'U14 Boys', 'Test Fields North', 'Field 3'], ['sat1', 750, 'U15 Girls', 'Test Fields South', 'Field 1'],
  ['sat1', 840, 'U16 Boys', 'Test Fields South', 'Field 2'], ['sat1', 930, 'U17 ECNL', 'Test Park East', 'Main Field'],
  ['sat1', 1020, 'U19 ECNL-RL', 'Test Park East', 'Main Field'], ['sun1', 540, 'U12 Boys', 'Test Fields North', 'Field 1'],
  ['sun1', 630, 'U13 MLS Next', 'Test Park East', 'Main Field'], ['sun1', 720, 'U14 Girls', 'Test Fields South', 'Field 3'],
  ['sun1', 810, 'U15 Boys', 'Test Fields South', 'Field 1'], ['sun1', 900, 'U19 Girls', 'Test Fields North', 'Field 2'],
  ['sat2', 480, 'U10 Girls', 'Test Fields North', 'Field 1'], ['sat2', 570, 'U12 Boys', 'Test Fields North', 'Field 3'],
  ['sat2', 660, 'U14 Boys', 'Test Fields South', 'Field 2'], ['sat2', 750, 'U16 Girls', 'Test Fields South', 'Field 1'],
  ['sat2', 840, 'U17 Boys', 'Test Fields North', 'Field 2'], ['sat2', 930, 'U19 N1', 'Test Park East', 'Main Field'],
  ['sun2', 540, 'U11 Boys', 'Test Fields South', 'Field 2'], ['sun2', 630, 'U13 Girls', 'Test Fields North', 'Field 1'],
  ['sun2', 720, 'U15 Boys', 'Test Fields South', 'Field 3'], ['sun2', 810, 'U17 ECNL', 'Test Park East', 'Main Field'],
  ['sun2', 900, 'U18 Girls', 'Test Fields North', 'Field 3'],
];

const hasTestData = (db, leagueId) => Boolean(db.prepare('SELECT 1 FROM users WHERE league_id = ? AND email LIKE ?').get(leagueId, `%@${TEST_DOMAIN}`));

function addTestData(db, leagueId, { today = new Date() } = {}) {
  const league = db.prepare('SELECT * FROM leagues WHERE id = ?').get(leagueId);
  if (!league) throw new Error('There is no league with that number. Run "list" to see them.');
  if (hasTestData(db, leagueId)) throw new Error('This league already has test data. Run remove-test-data first if you want a fresh set.');
  const dates = weekendDates(today);
  const fees = { CR: league.fee_cr, AR1: league.fee_ar1, AR2: league.fee_ar2 };

  return transaction(db, () => {
    const hash = auth.hashPassword(TEST_PASSWORD); // one hash is reused, which is fine for made-up accounts
    const ids = REFEREES.map(([name, rating], i) => {
      const address = `${100 + i * 37} ${STREETS[i % STREETS.length]}, ${CITIES[i % CITIES.length]}, CA`;
      const [lat, lng] = CITY_SPOTS[CITIES[i % CITIES.length]];
      const id = Number(db.prepare(
        'INSERT INTO users (league_id, email, name, role, level, phone, address, password_hash, lat, lng, geo_address) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(leagueId, emailFor(name), name, 'referee', '', `(916) 555-01${pad(i)}`, address, hash, lat + ((i * 7) % 9 - 4) * 0.012, lng + ((i * 5) % 9 - 4) * 0.012, address).lastInsertRowid);
      db.prepare('INSERT INTO memberships (user_id, league_id, rating) VALUES (?, ?, ?)').run(id, leagueId, rating);
      return id;
    });
    for (const [venue, [address, lat, lng]] of Object.entries(VENUE_SPOTS)) {
      db.prepare('INSERT INTO venues (league_id, name, address, lat, lng, geo_address) VALUES (?, ?, ?, ?, ?, ?)').run(leagueId, venue, address, lat, lng, address);
    }
    const byName = Object.fromEntries(REFEREES.map(([name], i) => [name, ids[i]]));

    const presetIds = Object.fromEntries(PRESETS.map(([name, length, cr, ar1, ar2]) => [name, Number(db.prepare(
      'INSERT INTO presets (league_id, name, game_length_min, fee_cr, fee_ar1, fee_ar2) VALUES (?, ?, ?, ?, ?, ?)').run(leagueId, name, length, cr, ar1, ar2).lastInsertRowid)]));
    const presetFor = (level) => {
      const { age, top } = rules.parseLevel(level);
      return top || age >= 17 ? presetIds['Test High Level'] : age <= 12 ? presetIds['Test Base'] : null; // U13 to U16 use the league default
    };

    const games = SCHEDULE.map(([day, start, level, venue, field], i) => {
      const home = CLUBS[i % CLUBS.length];
      const away = CLUBS[(i + 3 + (i % 3)) % CLUBS.length]; // always a different club from the home team
      const gameId = Number(db.prepare('INSERT INTO games (league_id, date, start_min, home, away, level, venue, field, miles, preset_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(leagueId, dates[day], start, home, away, level, venue, field, 5 + ((i * 7) % 30), presetFor(level)).lastInsertRowid);
      const slots = ['CR', 'AR1', 'AR2'].map((role) => Number(db.prepare('INSERT INTO slots (game_id, role) VALUES (?, ?)').run(gameId, role).lastInsertRowid));
      return { gameId, slots, date: dates[day] };
    });

    // A few games already staffed, so every status can be seen: two full confirmed crews, some offers waiting for an answer.
    const feeOf = (gameIndex, role) => {
      const preset = db.prepare('SELECT p.* FROM games g JOIN presets p ON p.id = g.preset_id WHERE g.id = ?').get(games[gameIndex].gameId);
      return preset ? { CR: preset.fee_cr, AR1: preset.fee_ar1, AR2: preset.fee_ar2 }[role] : fees[role];
    };
    const place = (gameIndex, slotIndex, name, status) => db.prepare('UPDATE slots SET user_id = ?, status = ?, fee = ? WHERE id = ?')
      .run(byName[name], status, feeOf(gameIndex, ['CR', 'AR1', 'AR2'][slotIndex]), games[gameIndex].slots[slotIndex]);
    [['Avery Stone', 'confirmed'], ['Dana Whitfield', 'confirmed'], ['Gabe Lindqvist', 'confirmed']].forEach(([name, status], s) => place(6, s, name, status)); // U19 ECNL-RL
    [['Jules Abbott', 'confirmed'], ['Kai Tanaka', 'confirmed'], ['Lena Ortiz', 'confirmed']].forEach(([name, status], s) => place(2, s, name, status)); // U14 Boys
    place(4, 0, 'Jules Abbott', 'offered'); place(4, 1, 'Hana Park', 'offered');
    place(1, 0, 'Nora Quinn', 'offered');
    place(9, 0, 'Blake Rivera', 'confirmed');

    // A few days off. Marking Blake out on a day he is already confirmed makes a conflict to look at.
    const markAway = (name, date, status, from = null, to = null) => db.prepare('INSERT INTO availability (user_id, date, status, from_min, to_min) VALUES (?, ?, ?, ?, ?)')
      .run(byName[name], date, status, from, to);
    markAway('Blake Rivera', games[9].date, 'out');
    markAway('Cameron Hayes', dates.sat1, 'out');
    markAway('Eli Navarro', dates.sun1, 'partial', 720, 1200);
    markAway('Hana Park', dates.sat2, 'partial', 480, 840);
    markAway('Owen Patel', dates.sat1, 'all');
    return { referees: ids.length, games: games.length, presets: PRESETS.length };
  });
}

// Removes only what addTestData made: the test referees, and the games at "Test " venues. Anything real is left alone.
// If a test referee was offered a real game, that slot goes back to open.
function removeTestData(db, leagueId) {
  return transaction(db, () => {
    const testers = db.prepare('SELECT id FROM users WHERE league_id = ? AND email LIKE ?').all(leagueId, `%@${TEST_DOMAIN}`).map((u) => u.id);
    for (const id of testers) {
      db.prepare(`UPDATE slots SET user_id = NULL, status = 'open', fee = NULL, undo_user_id = NULL, undo_status = NULL, undo_fee = NULL, undo_by = NULL, undo_until = NULL WHERE user_id = ?`).run(id);
      db.prepare('UPDATE slots SET undo_user_id = NULL, undo_status = NULL, undo_fee = NULL, undo_by = NULL, undo_until = NULL WHERE undo_user_id = ? OR undo_by = ?').run(id, id);
      db.prepare('DELETE FROM invites WHERE invited_by = ?').run(id);
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
    }
    const games = db.prepare(`DELETE FROM games WHERE league_id = ? AND venue LIKE 'Test %'`).run(leagueId).changes;
    db.prepare(`DELETE FROM venues WHERE league_id = ? AND name LIKE 'Test %'`).run(leagueId);
    // The test presets go too, unless a real game has started using one (then it stays, so no real game changes).
    const presets = db.prepare(`DELETE FROM presets WHERE league_id = ? AND name LIKE 'Test %' AND id NOT IN (SELECT preset_id FROM games WHERE preset_id IS NOT NULL)`).run(leagueId).changes;
    return { referees: testers.length, games: Number(games), presets: Number(presets) };
  });
}

/* ---------- a big schedule, for trying Whistle at scale ---------- */
// Fourteen made-up parks (all named "Test ...", so remove-test-data takes them away again), each with one to three fields.
const BIG_PARKS = [
  ['Test Riverbend Park', 'Sacramento', 38.60, -121.52], ['Test Oak Grove Fields', 'Sacramento', 38.55, -121.45], ['Test Sunset Meadows', 'Roseville', 38.77, -121.33],
  ['Test Granite Ridge Complex', 'Folsom', 38.66, -121.22], ['Test Willow Creek Park', 'Elk Grove', 38.40, -121.41], ['Test Heritage Fields', 'Elk Grove', 38.36, -121.35],
  ['Test Davis Commons', 'Davis', 38.55, -121.73], ['Test Lakeside Sports Park', 'Rancho Cordova', 38.58, -121.30], ['Test Cottonwood Park', 'Woodland', 38.68, -121.77],
  ['Test Pioneer Field', 'Lincoln', 38.89, -121.29], ['Test Bayview Soccer Center', 'West Sacramento', 38.58, -121.55], ['Test Eagle Point Park', 'Citrus Heights', 38.71, -121.28],
  ['Test Valley Oaks Fields', 'Galt', 38.25, -121.30], ['Test Maple Hollow Park', 'Orangevale', 38.68, -121.23],
];
const BIG_LEVELS = ['U8 Coed', 'U9 Boys', 'U10 Girls', 'U10 Boys', 'U11 Girls', 'U12 Boys', 'U12 Girls', 'U13 Boys', 'U13 MLS Next', 'U14 Girls', 'U14 Boys', 'U15 Boys',
  'U15 Girls', 'U16 Boys', 'U16 Girls', 'U17 ECNL', 'U17 Boys', 'U18 Girls', 'U19 N1', 'U19 Girls', 'U19 ECNL-RL'];
const BIG_CLUBS = [...CLUBS, 'Foothill FC', 'Delta Storm', 'Capitol City SC', 'Golden State Rush', 'Sierra Strikers', 'Bridge City United', 'Valley Thunder', 'Redwood Rovers',
  'Sutter Sharks', 'American River FC', 'Tahoe Peaks', 'Napa Road SC'];

// Adds about 200 open games over the next two weekends, spread across the parks above. Only games and parks: no referees are added or assigned.
function addBigSchedule(db, leagueId, { today = new Date() } = {}) {
  const league = db.prepare('SELECT * FROM leagues WHERE id = ?').get(leagueId);
  if (!league) throw new Error('There is no league with that number. Run "list" to see them.');
  if (db.prepare(`SELECT 1 FROM venues WHERE league_id = ? AND name = ?`).get(leagueId, BIG_PARKS[0][0])) throw new Error('The big schedule is already added. Run remove-test-data first for a fresh one.');
  const dates = Object.values(weekendDates(today));
  const presets = Object.fromEntries(db.prepare(`SELECT id, name FROM presets WHERE league_id = ? AND name LIKE 'Test %'`).all(leagueId).map((p) => [p.name, p.id]));
  const presetFor = (level) => {
    const { age, top } = rules.parseLevel(level);
    return (top || age >= 17 ? presets['Test High Level'] : age <= 12 ? presets['Test Base'] : null) ?? null;
  };
  const defaultLength = league.game_length_min;
  const lengthOf = (presetId) => (presetId ? db.prepare('SELECT game_length_min AS m FROM presets WHERE id = ?').get(presetId).m : defaultLength);
  return transaction(db, () => {
    BIG_PARKS.forEach(([name, city, lat, lng], i) => db.prepare('INSERT INTO venues (league_id, name, address, lat, lng, geo_address) VALUES (?, ?, ?, ?, ?, ?)')
      .run(leagueId, name, `${10 + i} Test Park Way, ${city}, CA`, lat, lng, `${10 + i} Test Park Way, ${city}, CA`));
    let n = 0;
    dates.forEach((date, d) => BIG_PARKS.forEach(([venue], p) => {
      if ((p + d) % 2) return; // each park hosts games on every other day, so each day has seven busy parks
      const fields = 1 + (p % 3);
      for (let f = 1; f <= fields; f++) {
        // Back to back on one field: each game starts 30 minutes after the one before it ends. Parks open at 8, 9 or 10.
        const games = 3 + ((p + f + d) % 3);
        let start = 480 + 60 * (p % 3);
        for (let k = 0; k < games; k++) {
          const level = BIG_LEVELS[(n * 5 + p) % BIG_LEVELS.length];
          const home = BIG_CLUBS[(n * 3) % BIG_CLUBS.length];
          const away = BIG_CLUBS[(n * 3 + 5 + (n % 4)) % BIG_CLUBS.length];
          const presetId = presetFor(level);
          const id = Number(db.prepare('INSERT INTO games (league_id, date, start_min, home, away, level, venue, field, preset_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(leagueId, date, start, home, away, level, venue, `Field ${f}`, presetId).lastInsertRowid);
          for (const role of ['CR', 'AR1', 'AR2']) db.prepare('INSERT INTO slots (game_id, role) VALUES (?, ?)').run(id, role);
          start += lengthOf(presetId) + 30;
          n += 1;
        }
      }
    }));
    return { games: n, parks: BIG_PARKS.length };
  });
}

// Takes the big schedule's 14 parks and every game at them away again (any referee offered on those games is released with them).
function removeBigSchedule(db, leagueId) {
  return transaction(db, () => {
    const names = BIG_PARKS.map((p) => p[0]);
    const marks = names.map(() => '?').join(',');
    const games = db.prepare(`DELETE FROM games WHERE league_id = ? AND venue IN (${marks})`).run(leagueId, ...names).changes;
    db.prepare(`DELETE FROM venues WHERE league_id = ? AND name IN (${marks})`).run(leagueId, ...names);
    return Number(games);
  });
}

// Puts every slot of every game in the league back to open, quietly (no emails). Used to start a test over.
function unassignAll(db, leagueId) {
  return transaction(db, () => {
    const slots = db.prepare(`SELECT s.id FROM slots s JOIN games g ON g.id = s.game_id WHERE g.league_id = ? AND s.status <> 'open'`).all(leagueId);
    for (const { id } of slots) {
      db.prepare(`UPDATE slots SET user_id = NULL, status = 'open', fee = NULL, undo_user_id = NULL, undo_status = NULL, undo_fee = NULL, undo_by = NULL, undo_until = NULL WHERE id = ?`).run(id);
      db.prepare('DELETE FROM offer_links WHERE slot_id = ?').run(id);
    }
    return slots.length;
  });
}

module.exports = { addTestData, removeTestData, hasTestData, addBigSchedule, removeBigSchedule, unassignAll, TEST_DOMAIN, TEST_PASSWORD };

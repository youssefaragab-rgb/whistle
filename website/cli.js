#!/usr/bin/env node
// Admin commands. Run from the project folder:  node website/cli.js <command>
const path = require('path');
const config = require('./src/config');
const { open } = require('./src/db');
const admin = require('./src/admin');
const { backup } = require('./src/backup');

const HELP = `Whistle admin commands

  node website/cli.js create-league "League name" assignor@email.com "Assignor Name"
      Makes a league and prints a one-time link for its first assignor to create their account.

  node website/cli.js backup
      Saves a copy of the database in the data/backups folder (keeps the newest 14).

  node website/cli.js list
      Shows each league with its people and games.

  node website/cli.js demo
      Fills an EMPTY database with a demo league and sample accounts. For testing only.
`;

const db = open(path.join(config.dataDir, 'whistle.db'));
const [command, ...args] = process.argv.slice(2);

function demo() {
  if (config.production) throw new Error('The demo is for testing only and will not run in production.');
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n) throw new Error('The database already has people in it. The demo only fills an empty database.');
  const password = 'whistle-demo-1';
  const leagueId = admin.createLeague(db, 'Demo League');
  const person = (email, name, role, level = '') => admin.createUser(db, { leagueId, email, name, role, level, password });
  person('assignor@demo.test', 'Demo Assignor', 'assignor');
  const youssef = person('youssef@demo.test', 'Youssef R', 'referee', 'Regional');
  const people = { 'Youssef R': youssef, 'Maya T': person('maya@demo.test', 'Maya T', 'referee', 'Regional'),
    'Jon K': person('jon@demo.test', 'Jon K', 'referee', 'State'), 'Sam P': person('sam@demo.test', 'Sam P', 'referee', 'Grassroots'),
    'Priya N': person('priya@demo.test', 'Priya N', 'referee', 'Regional') };
  person('alex@demo.test', 'Alex M', 'referee', 'Regional');
  person('dana@demo.test', 'Dana L', 'referee', 'State');

  const games = [
    ['2026-12-05', 540, 'Elk Grove Ravens', 'Davis Storm', 'U12 Boys', 'Laguna Park', 'Field 2', null, [['Maya T', 'confirmed'], ['Jon K', 'confirmed'], ['Sam P', 'confirmed']]],
    ['2026-12-05', 990, 'Elk Grove Surf', 'Davis Legacy', 'U19 Homegrown', 'Cal Expo', 'Field 3', 22, [['Youssef R', 'confirmed'], ['Maya T', 'offered'], [null]]],
    ['2026-12-05', 1080, 'Sac Republic', 'Placer United', 'U17 Next', 'Cal Expo', 'Field 1', null, [[null], [null], [null]]],
    ['2026-12-06', 540, 'Roseville SC', 'Lodi United', 'U15 Boys', 'Granite Park', 'Field 2', null, [['Priya N', 'offered'], ['Youssef R', 'offered'], [null]]],
    ['2026-12-06', 660, 'Natomas FC', 'Folsom FC', 'U17 Boys', 'Granite Park', 'Field 2', null, [['Sam P', 'confirmed'], [null], ['Youssef R', 'offered']]],
  ];
  const roles = ['CR', 'AR1', 'AR2'];
  for (const [date, start, home, away, level, venue, field, miles, slots] of games) {
    const gameId = Number(db.prepare('INSERT INTO games (league_id, date, start_min, home, away, level, venue, field, miles) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(leagueId, date, start, home, away, level, venue, field, miles).lastInsertRowid);
    slots.forEach(([name, status], i) => db.prepare('INSERT INTO slots (game_id, role, user_id, status) VALUES (?, ?, ?, ?)')
      .run(gameId, roles[i], name ? people[name] : null, name ? status : 'open'));
  }
  const availability = [['2026-12-01', 'out'], ['2026-12-02', 'all'], ['2026-12-03', 'partial', 1020, 1260], ['2026-12-04', 'partial', 660, 1260],
    ['2026-12-05', 'partial', 720, 1260], ['2026-12-06', 'partial', 480, 960]];
  for (const [date, status, from, to] of availability) {
    db.prepare('INSERT INTO availability (user_id, date, status, from_min, to_min) VALUES (?, ?, ?, ?, ?)').run(youssef, date, status, from ?? null, to ?? null);
  }
  console.log(`Demo ready. Sign in at ${config.baseUrl}/login with password "${password}" as:\n  assignor@demo.test (assignor)\n  youssef@demo.test (referee)\n  and maya, jon, sam, priya, alex, dana @demo.test`);
}

try {
  if (command === 'create-league') {
    const [leagueName, email, name] = args;
    if (!leagueName || !email || !name) throw new Error('Give a league name, the assignor\'s email and the assignor\'s name. Run with no command for help.');
    const leagueId = admin.createLeague(db, leagueName);
    console.log(`Created "${leagueName}". Send this one-time link to ${name} (valid 7 days):\n${admin.inviteFirstAssignor(db, config, { leagueId, email, name })}`);
  } else if (command === 'backup') {
    console.log(`Backup saved: ${backup(db, config.dataDir)}`);
  } else if (command === 'list') {
    for (const league of db.prepare('SELECT * FROM leagues ORDER BY id').all()) {
      const count = (sql) => db.prepare(sql).get(league.id).n;
      console.log(`${league.id}. ${league.name}: ${count(`SELECT COUNT(*) n FROM users WHERE league_id = ? AND role = 'assignor'`)} assignors, ${count(`SELECT COUNT(*) n FROM users WHERE league_id = ? AND role = 'referee'`)} referees, ${count('SELECT COUNT(*) n FROM games WHERE league_id = ?')} games`);
    }
  } else if (command === 'demo') {
    demo();
  } else {
    console.log(HELP);
  }
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
} finally {
  db.close();
}

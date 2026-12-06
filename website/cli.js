#!/usr/bin/env node
// Admin commands. Run from the project folder:  node website/cli.js <command>
const path = require('path');
const config = require('./src/config');
const { open } = require('./src/db');
const admin = require('./src/admin');
const { backup } = require('./src/backup');
const { createMailer } = require('./src/mail');
const testdata = require('./src/testdata');

const HELP = `Whistle admin commands

  node website/cli.js create-league "League name" assignor@email.com "Assignor Name"
      Makes a league and prints a one-time link for its first assignor to create their account.

  node website/cli.js add-assignor <league number> assignor@email.com "Assignor Name"
      Prints a one-time link that lets one more person join a league as an assignor.

  node website/cli.js transfer-assignor current@email.com new@email.com
      Moves a league's assignorship to another person in the same league (the old assignor becomes a referee).
      Customers cannot do this themselves. Only run it after confirming with the club.

  node website/cli.js test-email you@example.com
      Sends a test message with the current email settings, to check that email works.

  node website/cli.js backup
      Saves a copy of the database in the data/backups folder (keeps the newest 14).

  node website/cli.js list
      Shows each league with its people and games.

  node website/cli.js add-test-data [league number]
      Adds made-up referees (rated 100 to 400) and two weekends of games to a league, for trying Whistle out.
      Saves a backup first. Test referees use @test.whistle.invalid emails and games use "Test ..." venues.

  node website/cli.js remove-test-data [league number]
      Removes exactly what add-test-data added, and nothing else. Saves a backup first.

  node website/cli.js add-big-schedule [league number]
      Adds about 200 open games across 14 made-up parks over the next two weekends, for testing at scale.
      Games at a park run back to back, 30 minutes from one ending to the next starting. Replaces an earlier big schedule.
      Saves a backup first. Parks are named "Test ...", so remove-test-data takes them away again.

  node website/cli.js unassign-all [league number]
      Puts every referee slot in the league back to open, quietly (no emails). Saves a backup first.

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

(async () => {
try {
  if (command === 'create-league') {
    const [leagueName, email, name] = args;
    if (!leagueName || !email || !name) throw new Error('Give a league name, the assignor\'s email and the assignor\'s name. Run with no command for help.');
    const leagueId = admin.createLeague(db, leagueName);
    console.log(`Created "${leagueName}". Send this one-time link to ${name} (valid 7 days):\n${admin.inviteFirstAssignor(db, config, { leagueId, email, name })}`);
  } else if (command === 'add-assignor') {
    const [leagueId, email, name] = args;
    if (!leagueId || !email || !name) throw new Error('Give the league number, the assignor\'s email and their name.');
    const league = db.prepare('SELECT * FROM leagues WHERE id = ?').get(Number(leagueId));
    if (!league) throw new Error('There is no league with that number. Run "list" to see them.');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email.trim().toLowerCase())) throw new Error('That email already has an account.');
    console.log(`Send this one-time link to ${name} (valid 7 days):\n${admin.inviteFirstAssignor(db, config, { leagueId: league.id, email, name })}`);
  } else if (command === 'transfer-assignor') {
    const [fromEmail, toEmail] = args;
    const result = admin.transferAssignor(db, { fromEmail, toEmail });
    console.log(`Done. ${result.to} is now the assignor and ${result.from} is now a referee. Both must sign in again.`);
  } else if (command === 'test-email') {
    if (!args[0]) throw new Error('Give the address to send the test to.');
    const mail = createMailer({ driver: config.mailDriver, dataDir: config.dataDir, apiKey: config.resendApiKey, from: config.mailFrom, replyTo: config.mailReplyTo });
    await mail.send({ to: args[0], subject: 'Whistle test email', text: 'If you can read this, Whistle can send email.\n' });
    console.log(mail.delivers ? `Sent through ${mail.driver}. Check the inbox (and the spam folder) of ${args[0]}.` : 'The driver is "outbox", so nothing was delivered. It was saved in data/outbox.jsonl. Set MAIL_DRIVER=resend to deliver.');
  } else if (command === 'backup') {
    console.log(`Backup saved: ${backup(db, config.dataDir)}`);
  } else if (command === 'list') {
    for (const league of db.prepare('SELECT * FROM leagues ORDER BY id').all()) {
      const count = (sql) => db.prepare(sql).get(league.id).n;
      console.log(`${league.id}. ${league.name}: ${count(`SELECT COUNT(*) n FROM users WHERE league_id = ? AND role = 'assignor'`)} assignors, ${count(`SELECT COUNT(*) n FROM users WHERE league_id = ? AND role = 'referee'`)} referees, ${count('SELECT COUNT(*) n FROM games WHERE league_id = ?')} games`);
    }
  } else if (command === 'add-test-data' || command === 'remove-test-data') {
    const leagueId = Number(args[0] || 1);
    if (config.production) throw new Error('Test data is for testing only and will not run in production.');
    if (!db.prepare('SELECT 1 FROM leagues WHERE id = ?').get(leagueId)) throw new Error('There is no league with that number. Run "list" to see them.');
    console.log(`Backup saved first: ${backup(db, config.dataDir)}`);
    if (command === 'add-test-data') {
      const made = testdata.addTestData(db, leagueId);
      console.log(`Added ${made.referees} test referees and ${made.games} games to league ${leagueId}.\nTest referees sign in with their @${testdata.TEST_DOMAIN} email; the shared password is TEST_PASSWORD in website/src/testdata.js.\nRemove it all with: node website/cli.js remove-test-data ${leagueId}`);
    } else {
      const gone = testdata.removeTestData(db, leagueId);
      console.log(`Removed ${gone.referees} test referees and ${gone.games} test games from league ${leagueId}.`);
    }
  } else if (command === 'add-big-schedule' || command === 'unassign-all') {
    const leagueId = Number(args[0] || 1);
    if (config.production) throw new Error('This is for testing only and will not run in production.');
    if (!db.prepare('SELECT 1 FROM leagues WHERE id = ?').get(leagueId)) throw new Error('There is no league with that number. Run "list" to see them.');
    console.log(`Backup saved first: ${backup(db, config.dataDir)}`);
    if (command === 'unassign-all') console.log(`Put ${testdata.unassignAll(db, leagueId)} slots back to open in league ${leagueId}.`);
    else { const removed = testdata.removeBigSchedule(db, leagueId); if (removed) console.log(`Replaced the ${removed} games of the earlier big schedule.`); const made = testdata.addBigSchedule(db, leagueId); console.log(`Added ${made.games} open games across ${made.parks} parks to league ${leagueId}.`); }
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
})();

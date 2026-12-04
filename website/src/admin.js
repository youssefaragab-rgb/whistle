// Setup actions that are done from the command line (or in tests), not from the website.
const auth = require('./auth');
const { transaction } = require('./db');
const { ensureDefaultFiles } = require('./files');

function createLeague(db, name) {
  const clean = String(name || '').trim();
  if (!clean || clean.length > 80) throw new Error('A league name of 1 to 80 characters is required.');
  const id = Number(db.prepare('INSERT INTO leagues (name) VALUES (?)').run(clean).lastInsertRowid);
  ensureDefaultFiles(db);
  return id;
}

// Creates a person directly. Used for the demo data and for tests; real people join through an invitation.
function createUser(db, { leagueId, email, name, role, password, level = '' }) {
  const problem = auth.checkPassword(password, email);
  if (problem) throw new Error(problem);
  const result = db.prepare('INSERT INTO users (league_id, email, name, role, level, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
    .run(leagueId, email.trim().toLowerCase(), name, role, level, auth.hashPassword(password));
  const userId = Number(result.lastInsertRowid);
  if (role === 'referee') db.prepare('INSERT INTO memberships (user_id, league_id) VALUES (?, ?)').run(userId, leagueId);
  return userId;
}

// The first assignor of a new league has no one to invite them, so the server makes the invitation.
function inviteFirstAssignor(db, config, { leagueId, email, name, now = Date.now() }) {
  const token = auth.newToken();
  db.prepare(`INSERT INTO invites (league_id, email, name, role, token_hash, invited_by, expires_at) VALUES (?, ?, ?, 'assignor', ?, NULL, ?)`)
    .run(leagueId, email.trim().toLowerCase(), name, auth.fingerprint(token), now + 7 * 86400000);
  return `${config.baseUrl}/invite/${token}`;
}

// Moves a league's assignorship from one account to another. Only the Whistle team can do this (from the command
// line), after confirming with the club. Customers cannot do it from the website, on purpose, for security.
// The new assignor must already be a person in the same league; the old one becomes a referee.
function transferAssignor(db, { fromEmail, toEmail }) {
  const find = (address) => db.prepare('SELECT * FROM users WHERE email = ?').get(String(address || '').trim().toLowerCase());
  const from = find(fromEmail);
  const to = find(toEmail);
  if (!from || from.role !== 'assignor') throw new Error('The first email must belong to a current assignor.');
  if (!to) throw new Error('The new assignor needs an account first. Invite them as a referee, let them join, then transfer.');
  if (to.id === from.id) throw new Error('Those are the same account.');
  if (to.league_id !== from.league_id) throw new Error('Both accounts must be in the same league.');
  if (to.role === 'assignor') throw new Error('The second account is already an assignor.');
  if (!to.active) throw new Error('The second account is inactive.');
  if (db.prepare(`SELECT 1 FROM slots WHERE user_id = ? AND status <> 'open'`).get(to.id)) {
    throw new Error('The new assignor still has offered or confirmed games as a referee. Move those to someone else first.');
  }
  transaction(db, () => {
    db.prepare(`UPDATE users SET role = 'assignor' WHERE id = ?`).run(to.id);
    db.prepare(`UPDATE users SET role = 'referee' WHERE id = ?`).run(from.id);
    // The old assignor now works in the league as a referee, so they get a membership there (the new assignor keeps theirs).
    db.prepare('INSERT OR IGNORE INTO memberships (user_id, league_id) VALUES (?, ?)').run(from.id, from.league_id);
    // Everyone involved has to sign in again, so no old page keeps the old powers.
    db.prepare('DELETE FROM sessions WHERE user_id IN (?, ?)').run(from.id, to.id);
  });
  return { from: from.email, to: to.email };
}

module.exports = { createLeague, createUser, inviteFirstAssignor, transferAssignor };

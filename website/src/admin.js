// Setup actions that are done from the command line (or in tests), not from the website.
const auth = require('./auth');

function createLeague(db, name) {
  const clean = String(name || '').trim();
  if (!clean || clean.length > 80) throw new Error('A league name of 1 to 80 characters is required.');
  return Number(db.prepare('INSERT INTO leagues (name) VALUES (?)').run(clean).lastInsertRowid);
}

// Creates a person directly. Used for the demo data and for tests; real people join through an invitation.
function createUser(db, { leagueId, email, name, role, password, level = '' }) {
  const problem = auth.checkPassword(password, email);
  if (problem) throw new Error(problem);
  const result = db.prepare('INSERT INTO users (league_id, email, name, role, level, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
    .run(leagueId, email.trim().toLowerCase(), name, role, level, auth.hashPassword(password));
  return Number(result.lastInsertRowid);
}

// The first assignor of a new league has no one to invite them, so the server makes the invitation.
function inviteFirstAssignor(db, config, { leagueId, email, name, now = Date.now() }) {
  const token = auth.newToken();
  db.prepare(`INSERT INTO invites (league_id, email, name, role, token_hash, invited_by, expires_at) VALUES (?, ?, ?, 'assignor', ?, NULL, ?)`)
    .run(leagueId, email.trim().toLowerCase(), name, auth.fingerprint(token), now + 7 * 86400000);
  return `${config.baseUrl}/invite/${token}`;
}

module.exports = { createLeague, createUser, inviteFirstAssignor };

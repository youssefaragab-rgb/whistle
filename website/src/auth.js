// Passwords, login sessions, and protection against guessing.
const crypto = require('crypto');

const SESSION_DAYS = 30;
const SESSION_COOKIE = 'whistle_session';

// Passwords are stored as a salted scrypt hash, never as text. Format: scrypt$salt$hash
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  const [kind, salt, hash] = String(stored).split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(salt, 'base64'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Used when an email is unknown, so a wrong email takes as long to answer as a wrong password.
const DUMMY_HASH = hashPassword('not-a-real-password');

// Returns an error message, or '' if the password is acceptable.
function checkPassword(password, email = '') {
  if (typeof password !== 'string') return 'Enter a password.';
  if (password.length < 10) return 'Use at least 10 characters.';
  if (password.length > 200) return 'Use 200 characters or fewer.';
  if (password.toLowerCase() === String(email).toLowerCase()) return 'The password cannot be your email.';
  return '';
}

// Random tokens are handed to the person; only a one-way fingerprint (hash) is stored.
const newToken = () => crypto.randomBytes(32).toString('base64url');
const fingerprint = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function createSession(db, userId, now = Date.now()) {
  const token = newToken();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(fingerprint(token), userId, now + SESSION_DAYS * 86400000);
  return token;
}

// The signed-in person for this token, or null. Inactive people cannot sign in.
function userForSession(db, token, now = Date.now()) {
  if (!token) return null;
  const user = db.prepare(`SELECT u.id, u.league_id, u.email, u.name, u.role, u.level, l.name AS league_name
    FROM sessions s JOIN users u ON u.id = s.user_id JOIN leagues l ON l.id = u.league_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`).get(fingerprint(token), now) || null;
  return user && withClubs(db, user);
}

// The leagues a referee currently works for (an active membership in each). A referee with none cannot sign in.
// league_id is a league they work for (the first one if their original league no longer counts), and leagues lists all of them.
function withClubs(db, user) {
  if (user.role !== 'referee') return { ...user, leagues: [{ id: user.league_id, name: user.league_name }] };
  const leagues = db.prepare(`SELECT l.id, l.name FROM memberships m JOIN leagues l ON l.id = m.league_id
    WHERE m.user_id = ? AND m.active = 1 ORDER BY l.name`).all(user.id);
  if (!leagues.length) return null;
  const home = leagues.find((l) => l.id === user.league_id) || leagues[0];
  return { ...user, league_id: home.id, league_name: leagues.map((l) => l.name).join(', '), leagues };
}

const endSession = (db, token) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(fingerprint(token));
const purgeExpired = (db, now = Date.now()) => {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  db.prepare('DELETE FROM password_resets WHERE expires_at <= ?').run(now);
  db.prepare('DELETE FROM offer_links WHERE expires_at <= ?').run(now);
  db.prepare('DELETE FROM invites WHERE accepted_at IS NULL AND expires_at <= ?').run(now - 30 * 86400000);
};

function parseCookies(header = '') {
  const jar = {};
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at > 0) jar[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim());
  }
  return jar;
}

// HttpOnly keeps scripts from reading the cookie; SameSite=Lax stops other sites from using it.
function sessionCookie(token, { secure }) {
  const parts = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${SESSION_DAYS * 86400}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
const clearCookie = ({ secure }) => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;

// Allows `limit` tries per `windowMs` for each key, then answers with how long to wait.
function createLimiter({ limit, windowMs }) {
  const hits = new Map();
  return {
    // Returns 0 if allowed, otherwise the seconds to wait.
    hit(key, now = Date.now()) {
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs });
        return 0;
      }
      entry.count += 1;
      return entry.count > limit ? Math.ceil((entry.resetAt - now) / 1000) : 0;
    },
    clear(key) { hits.delete(key); },
    sweep(now = Date.now()) { for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key); },
  };
}

module.exports = {
  SESSION_COOKIE, hashPassword, verifyPassword, DUMMY_HASH, checkPassword, newToken, fingerprint,
  createSession, userForSession, withClubs, endSession, purgeExpired, parseCookies, sessionCookie, clearCookie, createLimiter,
};

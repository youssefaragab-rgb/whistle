// The server's answers to the website: sign in, invitations, games, offers and availability.
// Every route says who may use it. People only ever reach data from their own league.
const auth = require('./auth');
const rules = require('./rules');
const schedule = require('./schedule');
const { HttpError, sendJson, readJson } = require('./http');
const { transaction } = require('./db');
const { offGeocoder, milesBetween } = require('./geocode');
const { inviteEmail, offerEmail, resetEmail, unassignedEmail, gameChangedEmail, stillAssignedEmail, cancelledEmail, restoredEmail } = require('./mail');

const INVITE_DAYS = 7;
const OFFER_LINK_DAYS = 7;
const UNDO_SECONDS = 60;
const ROLE_ORDER = "CASE s.role WHEN 'CR' THEN 1 WHEN 'AR1' THEN 2 ELSE 3 END";

function createApi({ db, config, mail, geocoder = offGeocoder(), now = () => Date.now() }) {
  const loginLimiter = auth.createLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });
  const loginIpLimiter = auth.createLimiter({ limit: 40, windowMs: 15 * 60 * 1000 });
  const inviteLimiter = auth.createLimiter({ limit: 30, windowMs: 15 * 60 * 1000 });
  const resetLimiter = auth.createLimiter({ limit: 20, windowMs: 15 * 60 * 1000 });
  const resetEmailLimiter = auth.createLimiter({ limit: 3, windowMs: 60 * 60 * 1000 });
  const routes = [];

  function route(method, pattern, access, handler) {
    const keys = [];
    const regex = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, key) => { keys.push(key); return '([^/]+)'; })}$`);
    routes.push({ method, regex, keys, access, handler });
  }

  /* ---------- input checks ---------- */
  const text = (value, label, { max, min = 1, optional = false } = {}) => {
    if (value === undefined || value === null || value === '') {
      if (optional) return '';
      throw new HttpError(400, `${label} is required.`);
    }
    if (typeof value !== 'string') throw new HttpError(400, `${label} must be text.`);
    const clean = value.trim();
    if (clean.length < min) throw new HttpError(400, `${label} is required.`);
    if (clean.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer.`);
    return clean;
  };
  const whole = (value, label, { min, max }) => {
    if (!Number.isInteger(value) || value < min || value > max) throw new HttpError(400, `${label} is not valid.`);
    return value;
  };
  const email = (value) => {
    const clean = text(value, 'Email', { max: 254 }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new HttpError(400, 'Enter a valid email address.');
    return clean;
  };
  const id = (value) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'Not found.');
    return n;
  };

  /* ---------- shared lookups ---------- */
  // Referees can work for several leagues. What is private to one league (rating, active, license checked) lives in `memberships`;
  // name, contact, address and license level belong to the person. `active` here means active in that league.
  const REF_COLS = '(m.active AND u.active) AS active, u.id, u.name, u.email, u.level, u.phone, u.address, u.ussf_id, u.lat, u.lng, u.geo_address, m.rating, m.ussf_checked_at, m.league_id AS member_league';
  const REF_FROM = 'users u JOIN memberships m ON m.user_id = u.id';
  const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email, role: user.role, level: user.level, league: user.league_name });

  // Games a person already holds (offered or confirmed), used to find clashes.
  // A game's length and pay come from its preset if it has one, otherwise from the league's own settings.
  // Every game read here carries length_min, fee_cr, fee_ar1, fee_ar2 and preset_name.
  const GAME_COLUMNS = `g.*, COALESCE(p.game_length_min, l.game_length_min) AS length_min, COALESCE(p.fee_cr, l.fee_cr) AS fee_cr,
    COALESCE(p.fee_ar1, l.fee_ar1) AS fee_ar1, COALESCE(p.fee_ar2, l.fee_ar2) AS fee_ar2, p.name AS preset_name,
    COALESCE(g.arrive_early_min, l.arrive_early_min) AS early_min`;
  const GAME_JOINS = 'JOIN leagues l ON l.id = g.league_id LEFT JOIN presets p ON p.id = g.preset_id';
  const gameById = (gameId) => db.prepare(`SELECT ${GAME_COLUMNS} FROM games g ${GAME_JOINS} WHERE g.id = ?`).get(gameId);
  const feesOf = (game) => ({ CR: game.fee_cr, AR1: game.fee_ar1, AR2: game.fee_ar2 });
  // Assignments waiting to be published count too: the referee is already spoken for, even though they have not been told yet.
  const heldGames = (userId) => db.prepare(`SELECT ${GAME_COLUMNS} FROM slots s JOIN games g ON g.id = s.game_id ${GAME_JOINS}
    WHERE s.user_id = ? AND s.status IN ('offered', 'confirmed') AND g.cancelled = 0`).all(userId)
    .concat(db.prepare(`SELECT ${GAME_COLUMNS} FROM pending_assignments pa JOIN slots s ON s.id = pa.slot_id JOIN games g ON g.id = s.game_id ${GAME_JOINS}
    WHERE pa.user_id = ? AND g.cancelled = 0`).all(userId));
  // The league's own game length and pay (used by games with no preset), set by its assignor.
  const settingsFor = (leagueId) => {
    const row = db.prepare('SELECT game_length_min, fee_cr, fee_ar1, fee_ar2, arrive_early_min FROM leagues WHERE id = ?').get(leagueId);
    return { gameLength: row.game_length_min, arriveEarly: row.arrive_early_min, fees: { CR: row.fee_cr, AR1: row.fee_ar1, AR2: row.fee_ar2 } };
  };
  // A referee's availability for a day, as one league sees it: their entry for that league alone if they made one, otherwise
  // the entry that applies to all their leagues (scope 0), otherwise none.
  const availabilityFor = (userId, date, leagueId) => {
    const rows = db.prepare('SELECT * FROM availability WHERE user_id = ? AND date = ? AND scope IN (0, ?)').all(userId, date, leagueId ?? 0);
    return rows.find((r) => r.scope !== 0) || rows[0] || null;
  };
  // Estimated drive minutes from a referee's home to a game's park (straight-line miles run through the travel formula), or null if either spot is unknown.
  const travelFor = (userId, game) => {
    const home = db.prepare('SELECT address, lat, lng, geo_address FROM users WHERE id = ?').get(userId);
    return rules.travelMinutes(milesBetween(venueSpot(game.league_id, game.venue), home && spotOf(home)));
  };
  // The one place the booking rules are asked "can this referee work this game?". `held` is the games they already hold.
  // The drive is only worked out when it matters (the referee is free from a set time on that day).
  const blockerFor = (userId, game, held = heldGames(userId)) => {
    const availability = availabilityFor(userId, game.date, game.league_id);
    const needsTravel = availability && availability.status === 'partial';
    return rules.blocker({ game, otherGames: held, availability, travelMin: needsTravel ? travelFor(userId, game) : null, earlyMin: game.early_min ?? 0 });
  };
  const whyBlocked = (userId, game) => blockerFor(userId, game);

  function slotForLeague(slotId, leagueId) {
    const slot = db.prepare(`SELECT s.*, g.league_id, g.date, g.start_min FROM slots s JOIN games g ON g.id = s.game_id
      WHERE s.id = ? AND g.league_id = ?`).get(slotId, leagueId);
    if (!slot) throw new HttpError(404, 'That slot was not found.');
    return slot;
  }

  // A slot a signed-in person may act on: an assignor's own league, or one of the leagues a referee works for.
  function slotForUser(slotId, user) {
    if (user.role === 'assignor') return slotForLeague(slotId, user.league_id);
    const slot = db.prepare(`SELECT s.*, g.league_id, g.date, g.start_min FROM slots s JOIN games g ON g.id = s.game_id WHERE s.id = ?`).get(slotId);
    if (!slot || !user.leagues.some((l) => l.id === slot.league_id)) throw new HttpError(404, 'That slot was not found.');
    return slot;
  }

  // Records who held a slot before this change, so the person who made it can undo within a minute.
  // The fee is fixed when a slot is offered, and cleared when it goes back to open.
  function changeSlot(slot, actorId, userId, status) {
    // Any change to a slot makes its old email link useless.
    db.prepare('DELETE FROM offer_links WHERE slot_id = ?').run(slot.id);
    const fee = status === 'open' ? null : (slot.fee ?? feesOf(gameById(slot.game_id))[slot.role]);
    db.prepare(`UPDATE slots SET user_id = ?, status = ?, fee = ?, undo_user_id = ?, undo_status = ?, undo_fee = ?, undo_by = ?, undo_until = ? WHERE id = ?`)
      .run(userId, status, fee, slot.user_id, slot.status, slot.fee, actorId, now() + UNDO_SECONDS * 1000, slot.id);
  }

  // Emails to referees about changes the assignor makes. They are sent after the change is saved, and a failed email
  // never undoes or blocks the change (the referee will still see it when they sign in).
  const sendUpdate = (to, message) => Promise.resolve().then(() => mail.send({ to, ...message }))
    .catch((error) => console.error(`[mail] could not send an update email: ${error.message}`));
  const personById = (userId) => db.prepare('SELECT name, email FROM users WHERE id = ? AND active = 1').get(userId);
  // `slot` is the slot as it was BEFORE it was cleared.
  function tellUnassigned(slot, actor) {
    if (!slot.user_id || slot.status === 'open') return;
    const person = personById(slot.user_id);
    if (!person) return;
    const game = gameById(slot.game_id);
    sendUpdate(person.email, unassignedEmail({ name: person.name, assignorName: actor.name, leagueName: actor.league_name, game, role: slot.role, status: slot.status }));
  }

  // Builds the games a person is allowed to see, with each slot's referee and any clash.
  function gamesView(leagueId, { onlyUserId = null } = {}) {
    const games = db.prepare(`SELECT ${GAME_COLUMNS} FROM games g ${GAME_JOINS} WHERE g.league_id = ? ORDER BY g.date, g.start_min, g.id`).all(leagueId);
    const slots = db.prepare(`SELECT s.*, u.name AS ref_name, pa.user_id AS draft_user_id, pu.name AS draft_name, dc.user_id AS declined_user_id, du.name AS declined_name FROM slots s JOIN games g ON g.id = s.game_id
      LEFT JOIN users u ON u.id = s.user_id LEFT JOIN pending_assignments pa ON pa.slot_id = s.id LEFT JOIN users pu ON pu.id = pa.user_id
      LEFT JOIN declined_offers dc ON dc.slot_id = s.id AND s.status = 'open' LEFT JOIN users du ON du.id = dc.user_id
      WHERE g.league_id = ? ORDER BY s.game_id, ${ROLE_ORDER}`).all(leagueId);
    const held = new Map();
    const open = (userId) => {
      if (!held.has(userId)) held.set(userId, heldGames(userId));
      return held.get(userId);
    };
    const venueAddress = new Map(db.prepare(`SELECT name, address FROM venues WHERE league_id = ? AND address <> ''`).all(leagueId).map((v) => [v.name.toLowerCase(), v.address]));
    const view = [];
    for (const game of games) {
      const mine = slots.filter((s) => s.game_id === game.id);
      if (onlyUserId && !mine.some((s) => s.user_id === onlyUserId && s.status !== 'open')) continue;
      view.push({
        id: game.id, date: game.date, start: game.start_min, home: game.home, away: game.away, level: game.level,
        venue: game.venue, venueAddress: venueAddress.get(game.venue.toLowerCase()) || '', field: game.field, miles: game.miles, length: game.length_min,
        arriveEarly: game.arrive_early_min, earlyMin: game.early_min, division: game.division, cancelled: Boolean(game.cancelled),
        preset: game.preset_id ? { id: game.preset_id, name: game.preset_name } : null,
        slots: mine.filter((s) => !onlyUserId || s.user_id === onlyUserId).map((s) => {
          const conflict = s.user_id && s.status !== 'open' && !game.cancelled
            ? blockerFor(s.user_id, game, open(s.user_id)) : '';
          const fees = feesOf(game);
          return { id: s.id, role: s.role, status: s.status, fee: s.status === 'open' ? fees[s.role] : (s.fee ?? fees[s.role]), conflict,
            ref: s.user_id ? { id: s.user_id, name: s.ref_name } : null,
            // Waiting to be published: only the assignor ever sees this.
            draft: s.draft_user_id && !onlyUserId ? { ref: { id: s.draft_user_id, name: s.draft_name } } : null,
            // Turned down by this referee and not offered again yet: only the assignor sees this.
            declined: s.declined_user_id && !onlyUserId ? { ref: { id: s.declined_user_id, name: s.declined_name } } : null };
        }),
      });
    }
    return view;
  }

  /* ---------- sign in and out ---------- */
  function startSession(res, userId) {
    const token = auth.createSession(db, userId, now());
    res.setHeader('Set-Cookie', auth.sessionCookie(token, { secure: config.secureCookies }));
  }

  route('POST', '/api/login', 'none', async ({ body, ip, res }) => {
    const address = email(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const wait = Math.max(loginLimiter.hit(`${ip}|${address}`, now()), loginIpLimiter.hit(ip, now()));
    if (wait) throw new HttpError(429, `Too many tries. Wait ${Math.ceil(wait / 60)} minute${wait > 60 ? 's' : ''} and try again.`);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(address);
    const ok = auth.verifyPassword(password.slice(0, 200), user ? user.password_hash : auth.DUMMY_HASH);
    if (!user || !user.active || !ok) throw new HttpError(401, 'Wrong email or password.');
    const league = db.prepare('SELECT name FROM leagues WHERE id = ?').get(user.league_id);
    const person = auth.withClubs(db, { ...user, league_name: league.name }); // a referee with no active league cannot sign in
    if (!person) throw new HttpError(401, 'Wrong email or password.');
    loginLimiter.clear(`${ip}|${address}`);
    startSession(res, user.id);
    return { user: publicUser(person) };
  });

  route('POST', '/api/logout', 'none', async ({ token, res }) => {
    if (token) auth.endSession(db, token);
    res.setHeader('Set-Cookie', auth.clearCookie({ secure: config.secureCookies }));
    return { ok: true };
  });

  route('GET', '/api/me', 'any', async ({ user }) => ({ user: publicUser(user) }));

  route('GET', '/api/summary', 'any', async ({ user }) => (user.role === 'assignor'
    ? { openSlots: db.prepare(`SELECT COUNT(*) AS n FROM slots s JOIN games g ON g.id = s.game_id WHERE g.league_id = ? AND s.status = 'open' AND g.cancelled = 0`).get(user.league_id).n }
    : { offers: db.prepare(`SELECT COUNT(*) AS n FROM slots s JOIN games g ON g.id = s.game_id WHERE s.user_id = ? AND s.status = 'offered' AND g.cancelled = 0`).get(user.id).n }));

  /* ---------- invitations ---------- */
  const inviteLink = (token) => `${config.baseUrl}/invite/${token}`;
  const pendingInvite = (token) => db.prepare(`SELECT i.*, l.name AS league_name, u.name AS inviter_name FROM invites i
    JOIN leagues l ON l.id = i.league_id LEFT JOIN users u ON u.id = i.invited_by
    WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > ?`).get(auth.fingerprint(token), now());

  async function issueInvite({ inviter, address, name, role }) {
    // An existing referee can be invited to another league: they accept with the password they already have.
    const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(address);
    if (existing) {
      if (role !== 'referee' || existing.role !== 'referee') throw new HttpError(409, 'That email already has an account.');
      if (db.prepare('SELECT 1 FROM memberships WHERE user_id = ? AND league_id = ? AND active = 1').get(existing.id, inviter.league_id)) throw new HttpError(409, 'That person is already one of your referees.');
    }
    const token = auth.newToken();
    const expiresAt = now() + INVITE_DAYS * 86400000;
    const invite = transaction(db, () => {
      // A new invitation replaces any earlier unused one for the same email.
      db.prepare('DELETE FROM invites WHERE league_id = ? AND email = ? AND accepted_at IS NULL').run(inviter.league_id, address);
      const result = db.prepare(`INSERT INTO invites (league_id, email, name, role, token_hash, invited_by, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(inviter.league_id, address, name, role, auth.fingerprint(token), inviter.id, expiresAt);
      return { id: Number(result.lastInsertRowid), email: address, name, role, expiresAt };
    });
    const link = inviteLink(token);
    let delivered = false;
    try {
      await mail.send({ to: address, ...inviteEmail({ name, inviterName: inviter.name, leagueName: inviter.league_name, link, role }) });
      delivered = mail.delivers;
    } catch (error) {
      console.error(`[mail] could not send an invitation: ${error.message}`);
    }
    // If the email could not be delivered (no email service connected, or it failed), the link is shown to the assignor so they can pass it on.
    return { invite, emailSent: delivered, ...(delivered ? {} : { devLink: link }) };
  }

  route('POST', '/api/invites', 'assignor', async ({ body, user }) => {
    // Assignors cannot create other assignors, and cannot hand their league to someone else.
    // Assignor accounts are set up by the Whistle team only (see the admin commands in cli.js).
    if (body.role !== undefined && body.role !== 'referee') throw new HttpError(403, 'Assignor accounts are set up by the Whistle team. Contact us to add or change one.');
    return { status: 201, data: await issueInvite({ inviter: user, address: email(body.email), name: text(body.name, 'Name', { max: 80 }), role: 'referee' }) };
  });

  route('POST', '/api/invites/:id/resend', 'assignor', async ({ params, user }) => {
    const old = db.prepare('SELECT * FROM invites WHERE id = ? AND league_id = ? AND accepted_at IS NULL').get(id(params.id), user.league_id);
    if (!old) throw new HttpError(404, 'That invitation was not found.');
    return issueInvite({ inviter: user, address: old.email, name: old.name, role: old.role });
  });

  route('DELETE', '/api/invites/:id', 'assignor', async ({ params, user }) => {
    const result = db.prepare('DELETE FROM invites WHERE id = ? AND league_id = ? AND accepted_at IS NULL').run(id(params.id), user.league_id);
    if (!result.changes) throw new HttpError(404, 'That invitation was not found.');
    return { ok: true };
  });

  route('GET', '/api/invites/:token', 'none', async ({ params, ip }) => {
    if (inviteLimiter.hit(ip, now())) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
    const invite = pendingInvite(params.token);
    if (!invite) throw new HttpError(404, 'This invitation is not valid or has expired.');
    const existing = db.prepare(`SELECT 1 FROM users WHERE email = ? AND role = 'referee'`).get(invite.email);
    return { invite: { email: invite.email, name: invite.name, role: invite.role, league: invite.league_name, invitedBy: invite.inviter_name, existingAccount: Boolean(existing) } };
  });

  route('POST', '/api/invites/:token/accept', 'none', async ({ params, body, ip, res }) => {
    if (inviteLimiter.hit(ip, now())) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
    const invite = pendingInvite(params.token);
    if (!invite) throw new HttpError(404, 'This invitation is not valid or has expired.');
    const existingUser = db.prepare('SELECT * FROM users WHERE email = ?').get(invite.email);
    if (existingUser) {
      // A referee who already has Whistle joins another league by proving who they are with their current password.
      if (invite.role !== 'referee' || existingUser.role !== 'referee' || !existingUser.active) throw new HttpError(409, 'That email already has an account.');
      if (!auth.verifyPassword(String(body.password || '').slice(0, 200), existingUser.password_hash)) throw new HttpError(401, 'That is not your Whistle password. Use the one you already have.');
      transaction(db, () => {
        db.prepare(`INSERT INTO memberships (user_id, league_id) VALUES (?, ?) ON CONFLICT (user_id, league_id) DO UPDATE SET active = 1`).run(existingUser.id, invite.league_id);
        db.prepare(`UPDATE invites SET accepted_at = datetime('now') WHERE id = ?`).run(invite.id);
      });
      startSession(res, existingUser.id);
      return { status: 201, data: { user: { id: existingUser.id, name: existingUser.name, email: existingUser.email, role: 'referee', league: invite.league_name } } };
    }
    const name = body.name === undefined ? invite.name : text(body.name, 'Name', { max: 80 });
    const problem = auth.checkPassword(body.password, invite.email);
    if (problem) throw new HttpError(400, problem);
    const address = invite.role === 'referee' ? text(body.address, 'Address', { max: 200, optional: true }) : ''; // optional; referees can add it later on Home
    const userId = transaction(db, () => {
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(invite.email)) throw new HttpError(409, 'That email already has an account.');
      const result = db.prepare('INSERT INTO users (league_id, email, name, role, password_hash, address) VALUES (?, ?, ?, ?, ?, ?)')
        .run(invite.league_id, invite.email, name, invite.role, auth.hashPassword(body.password), address);
      db.prepare(`UPDATE invites SET accepted_at = datetime('now') WHERE id = ?`).run(invite.id);
      if (invite.role === 'referee') db.prepare('INSERT INTO memberships (user_id, league_id) VALUES (?, ?)').run(Number(result.lastInsertRowid), invite.league_id);
      return Number(result.lastInsertRowid);
    });
    if (address) await locateUser(userId); // a new referee's home is found on the map now, so distances to every park are ready
    startSession(res, userId);
    return { status: 201, data: { user: { id: userId, name, email: invite.email, role: invite.role, league: invite.league_name } } };
  });

  /* ---------- password reset ---------- */
  // A reset link works once, for an hour. Only its fingerprint is stored.
  const RESET_MINUTES = 60;
  async function issueReset(person) {
    const token = auth.newToken();
    transaction(db, () => {
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(person.id);
      db.prepare('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)')
        .run(person.id, auth.fingerprint(token), now() + RESET_MINUTES * 60000);
    });
    const link = `${config.baseUrl}/reset/${token}`;
    let delivered = false;
    try {
      await mail.send({ to: person.email, ...resetEmail({ name: person.name, link }) });
      delivered = mail.delivers;
    } catch (error) {
      console.error(`[mail] could not send a password reset: ${error.message}`);
    }
    return { delivered, link };
  }

  // "Forgot password" from the sign-in page. The answer is always the same, so it never reveals who has an account.
  route('POST', '/api/password-reset', 'none', async ({ body, ip }) => {
    const address = email(body.email);
    const wait = Math.max(resetLimiter.hit(`ip|${ip}`, now()), resetEmailLimiter.hit(address, now()));
    if (wait) throw new HttpError(429, `Too many tries. Wait ${Math.ceil(wait / 60)} minute${wait > 60 ? 's' : ''} and try again.`);
    const found = db.prepare('SELECT id, name, email, role FROM users WHERE email = ? AND active = 1').get(address);
    // A referee who is not active in any league is treated like an inactive account: no email.
    const person = found && (found.role !== 'referee' || db.prepare('SELECT 1 FROM memberships WHERE user_id = ? AND active = 1').get(found.id)) ? found : null;
    if (person) issueReset(person).catch((error) => console.error(`[mail] reset failed: ${error.message}`));
    return { ok: true };
  });

  const pendingReset = (token) => db.prepare(`SELECT r.id, r.user_id, u.email FROM password_resets r JOIN users u ON u.id = r.user_id
    WHERE r.token_hash = ? AND r.expires_at > ? AND u.active = 1`).get(auth.fingerprint(token), now());

  route('GET', '/api/password-reset/:token', 'none', async ({ params, ip }) => {
    if (inviteLimiter.hit(ip, now())) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
    const reset = pendingReset(params.token);
    if (!reset) throw new HttpError(404, 'This link is not valid or has expired.');
    return { email: reset.email };
  });

  route('POST', '/api/password-reset/:token', 'none', async ({ params, body, ip }) => {
    if (inviteLimiter.hit(ip, now())) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
    const reset = pendingReset(params.token);
    if (!reset) throw new HttpError(404, 'This link is not valid or has expired.');
    const problem = auth.checkPassword(body.password, reset.email);
    if (problem) throw new HttpError(400, problem);
    transaction(db, () => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(body.password), reset.user_id);
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(reset.user_id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(reset.user_id); // anyone signed in with the old password is signed out
    });
    return { ok: true };
  });

  /* ---------- referees (assignor) ---------- */
  const refereeInLeague = (refId, leagueId) => {
    const person = db.prepare(`SELECT ${REF_COLS} FROM ${REF_FROM} WHERE u.id = ? AND m.league_id = ? AND u.role = 'referee'`).get(id(refId), leagueId);
    if (!person) throw new HttpError(404, 'That referee was not found.');
    return person;
  };
  const refereeView = (person) => ({
    id: person.id, name: person.name, email: person.email, level: person.level, phone: person.phone, address: person.address, spot: spotStatus(person), rating: person.rating, ussfId: person.ussf_id, ussfCheckedAt: person.ussf_checked_at, active: Boolean(person.active),
    holds: db.prepare(`SELECT COUNT(*) AS n FROM slots s JOIN games g ON g.id = s.game_id WHERE s.user_id = ? AND s.status <> 'open' AND g.league_id = ? AND g.cancelled = 0`).get(person.id, person.member_league).n,
  });

  /* ---------- where people and parks are (distances) ---------- */
  // 'none' = no address yet, 'ok' = the address has been found on the map, 'unlocated' = an address that could not be found (yet).
  const spotStatus = (row) => (!row.address ? 'none' : row.lat !== null && row.lat !== undefined && row.geo_address === row.address ? 'ok' : 'unlocated');
  const spotOf = (row) => (row && spotStatus(row) === 'ok' ? { lat: row.lat, lng: row.lng } : null);
  const tryLookup = async (address, options) => {
    try { return await geocoder.lookup(address, options); } catch (error) { console.error(`[geocode] a lookup failed: ${error.message}`); return null; }
  };
  async function locateUser(userId) {
    const row = db.prepare('SELECT address, lat, lng, geo_address FROM users WHERE id = ?').get(userId);
    if (!row.address) { db.prepare(`UPDATE users SET lat = NULL, lng = NULL, geo_address = '' WHERE id = ?`).run(userId); return 'none'; }
    if (spotStatus(row) === 'ok') return 'ok';
    const spot = await tryLookup(row.address);
    db.prepare('UPDATE users SET lat = ?, lng = ?, geo_address = ? WHERE id = ? AND address = ?').run(spot ? spot.lat : null, spot ? spot.lng : null, spot ? row.address : '', userId, row.address);
    return spot ? 'ok' : 'unlocated';
  }
  async function locateVenue(venueId) {
    const row = db.prepare('SELECT address, lat, lng, geo_address FROM venues WHERE id = ?').get(venueId);
    if (!row.address) { db.prepare(`UPDATE venues SET lat = NULL, lng = NULL, geo_address = '' WHERE id = ?`).run(venueId); return 'none'; }
    if (spotStatus(row) === 'ok') return 'ok';
    const spot = await tryLookup(row.address, { publicPlace: true });
    db.prepare('UPDATE venues SET lat = ?, lng = ?, geo_address = ? WHERE id = ? AND address = ?').run(spot ? spot.lat : null, spot ? spot.lng : null, spot ? row.address : '', venueId, row.address);
    return spot ? 'ok' : 'unlocated';
  }
  const venueRow = (leagueId, name) => db.prepare('SELECT * FROM venues WHERE league_id = ? AND name = ? COLLATE NOCASE').get(leagueId, name);
  const venueSpot = (leagueId, name) => spotOf(venueRow(leagueId, name));

  // Every venue the league has: the ones with a saved address, plus any venue named on a game that has no address yet.
  function venueList(leagueId) {
    const found = new Map();
    for (const v of db.prepare('SELECT * FROM venues WHERE league_id = ?').all(leagueId)) found.set(v.name.toLowerCase(), { name: v.name, address: v.address, status: spotStatus(v), auto: Boolean(v.auto), spot: spotOf(v), upcoming: 0, games: 0 });
    const today = todayText();
    for (const g of db.prepare('SELECT venue, date FROM games WHERE league_id = ?').all(leagueId)) {
      const key = g.venue.toLowerCase();
      if (!found.has(key)) found.set(key, { name: g.venue, address: '', status: 'none', auto: false, spot: null, upcoming: 0, games: 0 });
      const entry = found.get(key);
      entry.games += 1;
      if (g.date >= today) entry.upcoming += 1;
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  route('GET', '/api/venues', 'assignor', async ({ user }) => ({ venues: venueList(user.league_id).map(({ spot, ...v }) => v) }));

  // Saves a venue's street address (creating the venue if it is only named on games so far) and finds it on the map.
  route('PUT', '/api/venues', 'assignor', async ({ body, user }) => {
    const name = text(body.venue ?? body.name, 'Venue', { max: 60 });
    const address = text(body.address, 'Address', { max: 200, optional: true });
    const existing = venueRow(user.league_id, name);
    if (existing) db.prepare('UPDATE venues SET address = ?, auto = 0 WHERE id = ?').run(address, existing.id);
    else db.prepare('INSERT INTO venues (league_id, name, address) VALUES (?, ?, ?)').run(user.league_id, name, address);
    const row = venueRow(user.league_id, name);
    const status = await locateVenue(row.id);
    return { venue: { name: row.name, address, status } };
  });

  /* ---------- finding a new park's address automatically ---------- */
  // When a game names a park Whistle has no address for, Whistle searches "<park name> <the league's home area>", takes the first result
  // whose name fits, saves it as the park's address (marked "auto" so the assignor can check it) and finds it on the map.
  // It tries each park at most once a day, and never overwrites an address someone typed.
  const AUTO_RETRY_MS = 24 * 3600 * 1000;
  const GENERIC_WORDS = new Set(['park', 'parks', 'sports', 'sport', 'field', 'fields', 'family', 'the', 'complex', 'and']);
  const looseWords = (value) => String(value).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w));
  const nameFits = (wanted, found) => {
    const need = looseWords(wanted);
    const have = new Set(looseWords(found));
    return !need.length || need.some((w) => have.has(w)); // a wrong park far away rarely shares the park's own name
  };
  const pendingAuto = new Set();
  async function autoFindVenues(leagueId, names) {
    const area = db.prepare('SELECT home_area FROM leagues WHERE id = ?').get(leagueId).home_area;
    if (!area || !geocoder.search) return 0;
    let filled = 0;
    for (const name of [...new Set(names)].slice(0, 20)) {
      let row = venueRow(leagueId, name);
      if (row && row.address) continue;
      if (row && row.auto_tried_at && row.auto_tried_at > now() - AUTO_RETRY_MS) continue;
      if (!row) { db.prepare('INSERT INTO venues (league_id, name, address) VALUES (?, ?, ?)').run(leagueId, name, ''); row = venueRow(leagueId, name); }
      db.prepare('UPDATE venues SET auto_tried_at = ? WHERE id = ?').run(now(), row.id);
      let results;
      try { results = await geocoder.search(`${name} ${area}`); } catch (error) { console.error(`[geocode] an automatic park search failed: ${error.message}`); continue; }
      const pick = results.find((r) => nameFits(name, r.name));
      if (!pick) continue;
      db.prepare(`UPDATE venues SET address = ?, auto = 1 WHERE id = ? AND address = ''`).run(pick.address, row.id);
      await locateVenue(row.id);
      filled += 1;
    }
    return filled;
  }
  function autoFindLater(leagueId, names) {
    const job = autoFindVenues(leagueId, names)
      .catch((error) => console.error(`[geocode] automatic park lookup failed: ${error.message}`))
      .finally(() => pendingAuto.delete(job));
    pendingAuto.add(job);
  }
  const missingParkNames = (leagueId) => venueList(leagueId).filter((v) => !v.address).map((v) => v.name);
  // Every league: look for parks that still have no address (run hourly by the server; each park is only tried once a day).
  async function findMissingParks() {
    let filled = 0;
    for (const league of db.prepare(`SELECT id FROM leagues WHERE home_area <> ''`).all()) filled += await autoFindVenues(league.id, missingParkNames(league.id));
    return filled;
  }

  route('GET', '/api/area', 'assignor', async ({ user }) => ({ area: db.prepare('SELECT home_area FROM leagues WHERE id = ?').get(user.league_id).home_area }));
  route('PUT', '/api/area', 'assignor', async ({ body, user }) => {
    const area = text(body.area, 'Area', { max: 80, optional: true });
    db.prepare('UPDATE leagues SET home_area = ? WHERE id = ?').run(area, user.league_id);
    if (area) autoFindLater(user.league_id, missingParkNames(user.league_id));
    return { area };
  });
  // "This address is right": clears the "please check" mark on an automatically found address.
  route('POST', '/api/venues/confirm', 'assignor', async ({ body, user }) => {
    const row = venueRow(user.league_id, text(body.venue, 'Venue', { max: 60 }));
    if (!row) throw new HttpError(404, 'That park was not found.');
    db.prepare('UPDATE venues SET auto = 0 WHERE id = ?').run(row.id);
    return { ok: true };
  });

  // Suggests street addresses for a park from its name, so the assignor does not have to look them up. Nothing is saved here.
  const searchLimiter = auth.createLimiter({ limit: 60, windowMs: 60 * 60 * 1000 });
  route('POST', '/api/venues/search', 'assignor', async ({ body, user }) => {
    const query = text(body.query, 'Search', { max: 120 });
    if (searchLimiter.hit(`u${user.id}`, now())) throw new HttpError(429, 'Too many searches. Try again in a little while.');
    if (!geocoder.search) return { results: [], source: 'none' };
    try { return { results: await geocoder.search(query), source: geocoder.placeSearch }; } catch (error) {
      console.error(`[geocode] a park search failed: ${error.message}`);
      throw new HttpError(502, 'The map search is not available right now. Type the address instead, or try again in a minute.');
    }
  });

  // Tries again for every address that could not be found (a typo that was fixed, or the lookup service was down).
  route('POST', '/api/geocode/retry', 'assignor', async ({ user }) => {
    const people = db.prepare(`SELECT u.id FROM ${REF_FROM} WHERE m.league_id = ? AND u.role = 'referee' AND m.active = 1 AND u.active = 1 AND u.address <> '' AND (u.lat IS NULL OR u.geo_address <> u.address) LIMIT 100`).all(user.league_id);
    const venues = db.prepare(`SELECT id FROM venues WHERE league_id = ? AND address <> '' AND (lat IS NULL OR geo_address <> address) LIMIT 100`).all(user.league_id);
    let found = 0;
    for (const p of people) if (await locateUser(p.id) === 'ok') found += 1;
    for (const v of venues) if (await locateVenue(v.id) === 'ok') found += 1;
    return { tried: people.length + venues.length, found };
  });

  // The parks closest to one referee, nearest first, with the straight-line miles from their home.
  route('GET', '/api/referees/:id/venues', 'assignor', async ({ params, user }) => {
    const person = refereeInLeague(params.id, user.league_id);
    const home = spotOf(person);
    const all = venueList(user.league_id);
    const venues = home ? all.filter((v) => v.spot).map((v) => ({ name: v.name, address: v.address, upcoming: v.upcoming, miles: milesBetween(home, v.spot) }))
      .sort((a, b) => a.miles - b.miles || a.name.localeCompare(b.name)) : [];
    return { spot: spotStatus(person), venues, withoutAddress: all.filter((v) => !v.spot).length };
  });

  // The referees living closest to one park, nearest first.
  route('POST', '/api/venues/referees', 'assignor', async ({ body, user }) => {
    const name = text(body.venue, 'Venue', { max: 60 });
    const venue = venueRow(user.league_id, name);
    const spot = spotOf(venue);
    const people = db.prepare(`SELECT u.id, u.name, u.level, m.rating, u.address, u.lat, u.lng, u.geo_address FROM ${REF_FROM} WHERE m.league_id = ? AND u.role = 'referee' AND m.active = 1 AND u.active = 1`).all(user.league_id);
    const referees = people.map((p) => ({ id: p.id, name: p.name, level: p.level, rating: p.rating, miles: milesBetween(spot, spotOf(p)) }));
    return { spot: venue ? spotStatus(venue) : 'none', address: venue ? venue.address : '',
      referees: referees.filter((r) => r.miles !== null).sort((a, b) => a.miles - b.miles || a.name.localeCompare(b.name)),
      withoutAddress: referees.filter((r) => r.miles === null).length };
  });

  // A referee's own address (they can enter it themselves; the assignor can too).
  route('GET', '/api/my/address', 'referee', async ({ user }) => {
    const row = db.prepare('SELECT address, lat, geo_address FROM users WHERE id = ?').get(user.id);
    return { address: row.address, spot: spotStatus(row) };
  });
  route('PUT', '/api/my/address', 'referee', async ({ body, user }) => {
    const address = text(body.address, 'Address', { max: 200, optional: true });
    db.prepare('UPDATE users SET address = ? WHERE id = ?').run(address, user.id);
    return { address, spot: await locateUser(user.id) };
  });

  // An assignor can change only what belongs to their own league: the rating and the "license checked" mark. A referee's name,
  // phone, address, license level and US Soccer ID are theirs alone (see /api/my/profile), because a referee can work for several
  // leagues. Sending one of those with a different value is refused, so an old page cannot change them by accident.
  route('PUT', '/api/referees/:id', 'assignor', async ({ params, body, user }) => {
    const person = refereeInLeague(params.id, user.league_id);
    const own = { name: person.name, level: person.level, phone: person.phone, address: person.address, ussfId: person.ussf_id };
    for (const [field, current] of Object.entries(own)) {
      if (body[field] !== undefined && String(body[field]).trim() !== String(current ?? '')) {
        throw new HttpError(403, 'Only the referee can change their own name, phone, address, license level and US Soccer ID.');
      }
    }
    let checkedAt = person.ussf_checked_at;
    if (body.ussfChecked === true) {
      if (!person.ussf_id) throw new HttpError(400, 'The referee has not entered a US Soccer ID yet.');
      checkedAt = checkedAt ?? now();
    } else if (body.ussfChecked === false) {
      checkedAt = null;
    }
    // The rating is chosen by the assignor only: one of 100, 150, ... 400, or empty for "not rated".
    const rating = body.rating === undefined ? person.rating : (body.rating === null || body.rating === '' ? null : Number(body.rating));
    if (rating !== null && !rules.RATINGS.includes(rating)) throw new HttpError(400, 'Choose a rating from 100 to 400, or leave it empty.');
    // The rating and the license check are this league's own, private to this assignor.
    db.prepare('UPDATE memberships SET rating = ?, ussf_checked_at = ? WHERE user_id = ? AND league_id = ?').run(rating, checkedAt, person.id, user.league_id);
    return { referee: refereeView(refereeInLeague(person.id, user.league_id)) };
  });

  /* ---------- a referee's own details (only the referee can change these) ---------- */
  const profileView = (row) => ({ name: row.name, email: row.email, phone: row.phone, address: row.address, level: row.level, ussfId: row.ussf_id, spot: spotStatus(row) });
  const profileRow = (userId) => db.prepare('SELECT name, email, phone, address, level, ussf_id, lat, lng, geo_address FROM users WHERE id = ?').get(userId);
  route('GET', '/api/my/profile', 'referee', async ({ user }) => ({ profile: profileView(profileRow(user.id)) }));

  route('PUT', '/api/my/profile', 'referee', async ({ body, user }) => {
    const row = profileRow(user.id);
    const name = body.name === undefined ? row.name : text(body.name, 'Name', { max: 80 });
    const phone = body.phone === undefined ? row.phone : text(body.phone, 'Phone', { max: 30, optional: true });
    if (!/^[0-9+().\-\s]*$/.test(phone)) throw new HttpError(400, 'A phone number can only have digits, spaces and + ( ) - .');
    const address = body.address === undefined ? row.address : text(body.address, 'Address', { max: 200, optional: true });
    // The US Soccer license level is one of a fixed list. Whistle cannot look a license up from its ID, so the referee enters both
    // and each assignor marks the license as checked for their own league once they have seen it on US Soccer's own system.
    const level = body.level === undefined ? row.level : text(body.level, 'Level', { max: 40, optional: true });
    if (level && !rules.REF_LEVELS.includes(level)) throw new HttpError(400, `Choose a level from: ${rules.REF_LEVELS.join(', ')}.`);
    let ussfId = row.ussf_id;
    if (body.ussfId !== undefined) {
      const typed = text(body.ussfId, 'US Soccer ID', { max: 40, optional: true });
      ussfId = typed ? rules.cleanUssfId(typed) : '';
      if (ussfId === null) throw new HttpError(400, 'A US Soccer ID is 8 to 20 digits. Dashes and spaces are fine.');
    }
    transaction(db, () => {
      db.prepare('UPDATE users SET name = ?, phone = ?, address = ?, level = ?, ussf_id = ? WHERE id = ?').run(name, phone, address, level, ussfId, user.id);
      // A new ID has not been checked by anyone yet, in any league.
      if (ussfId !== row.ussf_id) db.prepare('UPDATE memberships SET ussf_checked_at = NULL WHERE user_id = ?').run(user.id);
    });
    await locateUser(user.id); // a new or changed address is found on the map now; if that fails the details are still saved
    return { profile: profileView(profileRow(user.id)) };
  });

  // Deactivating keeps the person and their history but stops them signing in or being offered games.
  route('POST', '/api/referees/:id/deactivate', 'assignor', async ({ params, user }) => {
    const person = refereeInLeague(params.id, user.league_id);
    const held = db.prepare(`SELECT COUNT(*) AS n FROM slots s JOIN games g ON g.id = s.game_id WHERE s.user_id = ? AND s.status <> 'open' AND g.league_id = ? AND g.cancelled = 0`).get(person.id, user.league_id).n;
    if (held) {
      throw new HttpError(409, `${person.name} still has ${held} offered or confirmed game${held === 1 ? '' : 's'}. Take ${held === 1 ? 'it' : 'them'} off them first (Games page), then deactivate.`);
    }
    transaction(db, () => {
      db.prepare('UPDATE memberships SET active = 0 WHERE user_id = ? AND league_id = ?').run(person.id, user.league_id);
      db.prepare('DELETE FROM pending_assignments WHERE user_id = ? AND league_id = ?').run(person.id, user.league_id);
      // Only when no other league still works with them are they signed out.
      if (!db.prepare('SELECT 1 FROM memberships WHERE user_id = ? AND active = 1').get(person.id)) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(person.id);
        db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(person.id);
      }
    });
    return { referee: refereeView(refereeInLeague(person.id, user.league_id)) };
  });

  route('POST', '/api/referees/:id/reactivate', 'assignor', async ({ params, user }) => {
    const person = refereeInLeague(params.id, user.league_id);
    db.prepare('UPDATE memberships SET active = 1 WHERE user_id = ? AND league_id = ?').run(person.id, user.league_id);
    db.prepare('UPDATE users SET active = 1 WHERE id = ?').run(person.id);
    return { referee: refereeView(refereeInLeague(person.id, user.league_id)) };
  });

  // The assignor can send a referee a password reset link (emailed, or shown to pass on by hand if email is not connected).
  route('POST', '/api/referees/:id/reset-link', 'assignor', async ({ params, user }) => {
    const person = refereeInLeague(params.id, user.league_id);
    if (!person.active) throw new HttpError(409, `${person.name} is inactive. Reactivate them first.`);
    const result = await issueReset(person);
    return { emailSent: result.delivered, ...(result.delivered ? {} : { devLink: result.link }) };
  });

  route('GET', '/api/referees', 'assignor', async ({ user }) => ({
    referees: db.prepare(`SELECT ${REF_COLS} FROM ${REF_FROM} WHERE m.league_id = ? AND u.role = 'referee' ORDER BY (m.active AND u.active) DESC, u.name`).all(user.league_id)
      .map(refereeView),
    invites: db.prepare(`SELECT id, name, email, role, expires_at AS expiresAt FROM invites
      WHERE league_id = ? AND accepted_at IS NULL AND expires_at > ? ORDER BY created_at DESC, id DESC`).all(user.league_id, now()),
  }));

  /* ---------- league settings: game length and pay ---------- */
  // Everyone in the league can read them (referees need the game length); only the assignor can change them.
  route('GET', '/api/settings', 'any', async ({ user }) => ({ settings: settingsFor(user.league_id) }));

  route('PUT', '/api/settings', 'assignor', async ({ body, user }) => {
    const fees = body.fees && typeof body.fees === 'object' ? body.fees : {};
    const next = { gameLength: body.gameLength, fees: { CR: fees.CR, AR1: fees.AR1, AR2: fees.AR2 }, arriveEarly: body.arriveEarly ?? settingsFor(user.league_id).arriveEarly };
    const problem = rules.checkSettings(next);
    if (problem) throw new HttpError(400, problem);
    db.prepare('UPDATE leagues SET game_length_min = ?, fee_cr = ?, fee_ar1 = ?, fee_ar2 = ?, arrive_early_min = ? WHERE id = ?')
      .run(next.gameLength, next.fees.CR, next.fees.AR1, next.fees.AR2, next.arriveEarly, user.league_id);
    return { settings: settingsFor(user.league_id) };
  });

  /* ---------- game presets (assignor) ---------- */
  // A preset is a named length and pay, such as "U15 High Level". A game can use one; a game with none uses the league settings above.
  // A referee's pay is still locked in when they are offered a game, so editing a preset never changes what someone already agreed to.
  const presetView = (p) => ({ id: p.id, name: p.name, gameLength: p.game_length_min, fees: { CR: p.fee_cr, AR1: p.fee_ar1, AR2: p.fee_ar2 }, games: p.games ?? 0 });
  const presetsFor = (leagueId) => db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM games g WHERE g.preset_id = p.id) AS games FROM presets p
    WHERE p.league_id = ? ORDER BY p.name COLLATE NOCASE`).all(leagueId).map(presetView);
  const presetInLeague = (presetId, leagueId) => {
    const preset = db.prepare('SELECT * FROM presets WHERE id = ? AND league_id = ?').get(id(presetId), leagueId);
    if (!preset) throw new HttpError(404, 'That preset was not found.');
    return preset;
  };
  function presetFields(body, leagueId, ignoreId = 0) {
    const name = text(body.name, 'Name', { max: 40 });
    const fees = body.fees && typeof body.fees === 'object' ? body.fees : {};
    const next = { gameLength: body.gameLength, fees: { CR: fees.CR, AR1: fees.AR1, AR2: fees.AR2 } };
    const problem = rules.checkSettings(next);
    if (problem) throw new HttpError(400, problem);
    if (db.prepare('SELECT 1 FROM presets WHERE league_id = ? AND name = ? COLLATE NOCASE AND id <> ?').get(leagueId, name, ignoreId)) {
      throw new HttpError(409, `You already have a preset called "${name}".`);
    }
    return { name, ...next };
  }

  route('GET', '/api/presets', 'assignor', async ({ user }) => ({ presets: presetsFor(user.league_id) }));

  route('POST', '/api/presets', 'assignor', async ({ body, user }) => {
    const p = presetFields(body, user.league_id);
    if (db.prepare('SELECT COUNT(*) AS n FROM presets WHERE league_id = ?').get(user.league_id).n >= 60) throw new HttpError(409, 'That is the most presets a league can have (60).');
    db.prepare('INSERT INTO presets (league_id, name, game_length_min, fee_cr, fee_ar1, fee_ar2) VALUES (?, ?, ?, ?, ?, ?)')
      .run(user.league_id, p.name, p.gameLength, p.fees.CR, p.fees.AR1, p.fees.AR2);
    return { status: 201, data: { presets: presetsFor(user.league_id) } };
  });

  route('PUT', '/api/presets/:id', 'assignor', async ({ params, body, user }) => {
    const existing = presetInLeague(params.id, user.league_id);
    const p = presetFields(body, user.league_id, existing.id);
    db.prepare('UPDATE presets SET name = ?, game_length_min = ?, fee_cr = ?, fee_ar1 = ?, fee_ar2 = ? WHERE id = ?')
      .run(p.name, p.gameLength, p.fees.CR, p.fees.AR1, p.fees.AR2, existing.id);
    return { presets: presetsFor(user.league_id) };
  });

  // A preset that games still use cannot be deleted, so no game quietly changes its pay.
  route('DELETE', '/api/presets/:id', 'assignor', async ({ params, user }) => {
    const existing = presetInLeague(params.id, user.league_id);
    const used = db.prepare('SELECT COUNT(*) AS n FROM games WHERE preset_id = ?').get(existing.id).n;
    if (used) throw new HttpError(409, `${used} game${used === 1 ? ' uses' : 's use'} "${existing.name}". Change ${used === 1 ? 'that game' : 'those games'} to another preset first.`);
    db.prepare('DELETE FROM presets WHERE id = ?').run(existing.id);
    return { presets: presetsFor(user.league_id) };
  });

  /* ---------- games (assignor) ---------- */
  route('GET', '/api/games', 'assignor', async ({ user }) => ({ games: gamesView(user.league_id) }));

  // Checks the details of a game sent by the assignor (used when adding and when editing).
  function gameFields(body, leagueId) {
    if (!rules.isDate(body.date)) throw new HttpError(400, 'Date is not valid.');
    // A preset is optional. It must be one of this league's presets.
    let presetId = null;
    if (body.presetId !== undefined && body.presetId !== null && body.presetId !== '') {
      presetId = whole(body.presetId, 'Preset', { min: 1, max: 1e12 });
      if (!db.prepare('SELECT 1 FROM presets WHERE id = ? AND league_id = ?').get(presetId, leagueId)) throw new HttpError(400, 'That preset was not found.');
    }
    // Arrive-early is optional on a game: blank means "use the league's number".
    const early = body.arriveEarly === undefined || body.arriveEarly === null || body.arriveEarly === '' ? null : body.arriveEarly;
    if (early !== null && rules.checkEarly(early)) throw new HttpError(400, rules.checkEarly(early));
    return {
      date: body.date, presetId, arriveEarly: early, cancelled: body.cancelled === true ? 1 : 0, division: text(body.division, 'League', { max: 40, optional: true }),
      home: text(body.home, 'Home team', { max: 60 }), away: text(body.away, 'Away team', { max: 60 }),
      level: text(body.level, 'Age group and level', { max: 40, optional: true }), venue: text(body.venue, 'Venue', { max: 60 }),
      field: text(body.field, 'Field', { max: 20, optional: true }), start: whole(body.start, 'Start time', { min: 0, max: 1439 }),
      miles: body.miles === undefined || body.miles === null || body.miles === '' ? null : whole(body.miles, 'Miles', { min: 0, max: 1000 }),
    };
  }
  const gameInLeague = (gameId, leagueId) => {
    const game = db.prepare('SELECT * FROM games WHERE id = ? AND league_id = ?').get(id(gameId), leagueId);
    if (!game) throw new HttpError(404, 'That game was not found.');
    return game;
  };

  route('POST', '/api/games', 'assignor', async ({ body, user }) => {
    const game = gameFields(body, user.league_id);
    const gameId = transaction(db, () => {
      const result = db.prepare(`INSERT INTO games (league_id, date, start_min, home, away, level, venue, field, miles, preset_id, arrive_early_min, division, cancelled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(user.league_id, game.date, game.start, game.home, game.away, game.level, game.venue, game.field, game.miles, game.presetId, game.arriveEarly, game.division, game.cancelled);
      const gameRow = Number(result.lastInsertRowid);
      for (const role of ['CR', 'AR1', 'AR2']) db.prepare('INSERT INTO slots (game_id, role) VALUES (?, ?)').run(gameRow, role);
      return gameRow;
    });
    autoFindLater(user.league_id, [game.venue]);
    return { status: 201, data: { game: gamesView(user.league_id).find((g) => g.id === gameId) } };
  });

  // Editing a game keeps its referees. If the new date or time clashes with someone's other games or availability,
  // the Games page shows that as a conflict, the same as any other.
  route('PUT', '/api/games/:id', 'assignor', async ({ params, body, user }) => {
    const existing = gameInLeague(params.id, user.league_id);
    const game = gameFields(body, user.league_id);
    db.prepare('UPDATE games SET date = ?, start_min = ?, home = ?, away = ?, level = ?, venue = ?, field = ?, miles = ?, preset_id = ?, arrive_early_min = ?, division = ?, cancelled = ? WHERE id = ?')
      .run(game.date, game.start, game.home, game.away, game.level, game.venue, game.field, game.miles, game.presetId, game.arriveEarly, game.division, game.cancelled, existing.id);
    // Referees on the game are told when it is cancelled or put back on, or when the teams, date, time or place changed.
    // Changing only the level or miles is not worth an email, and neither is editing a game that stays cancelled.
    const after = { ...existing, date: game.date, start_min: game.start, home: game.home, away: game.away, venue: game.venue, field: game.field };
    const moved = ['date', 'start_min', 'home', 'away', 'venue', 'field'].some((key) => existing[key] !== after[key]);
    const cancelling = !existing.cancelled && game.cancelled;
    const restoring = existing.cancelled && !game.cancelled;
    if (cancelling || restoring || (moved && !game.cancelled)) {
      const holders = db.prepare(`SELECT s.role, s.status, u.name, u.email FROM slots s JOIN users u ON u.id = s.user_id
        WHERE s.game_id = ? AND s.status <> 'open' AND u.active = 1`).all(existing.id);
      for (const holder of holders) {
        const about = { name: holder.name, assignorName: user.name, leagueName: user.league_name, role: holder.role, status: holder.status, link: `${config.baseUrl}/home` };
        sendUpdate(holder.email, cancelling ? cancelledEmail({ ...about, game: existing })
          : restoring ? restoredEmail({ ...about, game: after })
            : gameChangedEmail({ ...about, before: existing, after }));
      }
    }
    autoFindLater(user.league_id, [game.venue]);
    return { game: gamesView(user.league_id).find((g) => g.id === existing.id) };
  });

  // Changing several games at once: move them earlier or later (by any number of minutes) and/or send them all to one venue.
  // With preview: true nothing is saved; the answer lists every game as it is now and as it would be, so the page can show the assignor first.
  // Everything is checked before anything is saved, so either every game changes or none does. Referees on a game that moved are emailed.
  const movedBy = (date, start, minutes) => {
    const [y, m, d] = date.split('-').map(Number);
    const total = Date.UTC(y, m - 1, d) / 60000 + start + minutes;
    const day = Math.floor(total / 1440);
    return { date: new Date(day * 86400000).toISOString().slice(0, 10), start: total - day * 1440 };
  };
  route('POST', '/api/games/batch', 'assignor', async ({ body, user }) => {
    const ids = body.gameIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 300) throw new HttpError(400, 'Choose between 1 and 300 games.');
    const unique = [...new Set(ids.map((i) => whole(i, 'Game', { min: 1, max: 1e12 })))];
    const games = unique.map((gameId) => gameInLeague(gameId, user.league_id));
    const shift = body.shiftMinutes === undefined || body.shiftMinutes === null ? 0 : whole(body.shiftMinutes, 'Time change', { min: -527040, max: 527040 });
    const typedVenue = text(body.venue, 'Venue', { max: 60, optional: true });
    const typedField = text(body.field, 'Field', { max: 20, optional: true });
    // "Set everything to this date / this time": applied first, then any move by an amount on top.
    const setDate = body.setDate === undefined || body.setDate === null || body.setDate === '' ? null : body.setDate;
    if (setDate !== null && !rules.isDate(setDate)) throw new HttpError(400, 'The date to set is not valid.');
    const setStart = body.setStart === undefined || body.setStart === null || body.setStart === '' ? null : whole(body.setStart, 'The time to set', { min: 0, max: 1439 });
    if (!shift && !typedVenue && !typedField && setDate === null && setStart === null) throw new HttpError(400, 'Choose a change: a new date or time, a new venue, or a new field.');
    const venue = typedVenue ? (venueRow(user.league_id, typedVenue) || { name: typedVenue }).name : '';
    const changes = games.map((g) => {
      const when = movedBy(setDate ?? g.date, setStart ?? g.start_min, shift);
      if (!rules.isDate(when.date)) throw new HttpError(400, 'That change moves a game to a date that is not valid.');
      return { id: g.id, home: g.home, away: g.away, before: { date: g.date, start: g.start_min, venue: g.venue, field: g.field },
        after: { date: when.date, start: when.start, venue: venue || g.venue, field: typedField || g.field } };
    });
    const moved = (c) => ['date', 'start', 'venue', 'field'].some((key) => c.before[key] !== c.after[key]);
    const holders = (c) => (games.find((g) => g.id === c.id).cancelled || !moved(c) ? [] : db.prepare(`SELECT s.role, s.status, u.name, u.email FROM slots s JOIN users u ON u.id = s.user_id
      WHERE s.game_id = ? AND s.status <> 'open' AND u.active = 1`).all(c.id));
    if (body.preview === true) return { changes, emails: changes.reduce((n, c) => n + holders(c).length, 0) };
    transaction(db, () => {
      for (const c of changes) db.prepare('UPDATE games SET date = ?, start_min = ?, venue = ?, field = ? WHERE id = ?').run(c.after.date, c.after.start, c.after.venue, c.after.field, c.id);
    });
    for (const c of changes) {
      const before = games.find((g) => g.id === c.id);
      const after = { ...before, date: c.after.date, start_min: c.after.start, venue: c.after.venue, field: c.after.field };
      for (const holder of holders(c)) {
        sendUpdate(holder.email, gameChangedEmail({ name: holder.name, assignorName: user.name, leagueName: user.league_name, before, after,
          role: holder.role, status: holder.status, link: `${config.baseUrl}/home` }));
      }
    }
    if (venue) autoFindLater(user.league_id, [venue]);
    return { changed: changes.filter(moved).length };
  });

  // A game can only be deleted once no referee is offered or confirmed on it, so nobody is dropped silently.
  route('DELETE', '/api/games/:id', 'assignor', async ({ params, user }) => {
    const game = gameInLeague(params.id, user.league_id);
    const held = db.prepare(`SELECT COUNT(*) AS n FROM slots WHERE game_id = ? AND status <> 'open'`).get(game.id).n;
    // A cancelled game can be deleted as it stands: its referees were already told.
    if (held && !game.cancelled) throw new HttpError(409, `${held} referee${held === 1 ? ' is' : 's are'} still offered or confirmed on this game. Unassign them first.`);
    db.prepare('DELETE FROM games WHERE id = ?').run(game.id);
    return { ok: true };
  });

  /* ---------- schedule import (assignor) ---------- */
  // The browser sends the file's text. The server reads and checks every row itself, and imports only into the assignor's league.
  const gameKey = (g) => [g.date, g.start, g.home.toLowerCase(), g.away.toLowerCase(), g.venue.toLowerCase()].join('|');
  function planImport(leagueId, csv) {
    if (typeof csv !== 'string') throw new HttpError(400, 'Choose a file to import.');
    const parsed = schedule.parseSchedule(csv);
    if (parsed.problem) throw new HttpError(400, parsed.problem);
    const known = new Set(db.prepare('SELECT date, start_min AS start, home, away, venue FROM games WHERE league_id = ?').all(leagueId).map(gameKey));
    const inFile = new Set();
    const presets = new Map(db.prepare('SELECT id, name FROM presets WHERE league_id = ?').all(leagueId).map((p) => [p.name.toLowerCase(), p.id]));
    return parsed.rows.map((row) => {
      if (row.error) return { ...row, status: 'error' };
      if (row.game.preset) {
        if (!presets.has(row.game.preset.toLowerCase())) return { ...row, status: 'error', error: `There is no preset called "${row.game.preset}". Add it under Settings first.` };
        row.game.presetId = presets.get(row.game.preset.toLowerCase());
      }
      const key = gameKey(row.game);
      if (known.has(key)) return { ...row, status: 'duplicate', error: 'Already in your schedule.' };
      if (inFile.has(key)) return { ...row, status: 'duplicate', error: 'Listed twice in this file.' };
      inFile.add(key);
      return { ...row, status: 'ok' };
    });
  }
  const importSummary = (rows) => ({ ok: rows.filter((r) => r.status === 'ok').length, duplicates: rows.filter((r) => r.status === 'duplicate').length,
    errors: rows.filter((r) => r.status === 'error').length });

  route('POST', '/api/games/import/preview', 'assignor', async ({ body, user }) => {
    const rows = planImport(user.league_id, body.csv);
    return { rows: rows.map((r) => ({ line: r.line, status: r.status, error: r.error, game: r.game })), summary: importSummary(rows) };
  });

  route('POST', '/api/games/import', 'assignor', async ({ body, user }) => {
    const rows = planImport(user.league_id, body.csv);
    const fresh = rows.filter((r) => r.status === 'ok');
    transaction(db, () => {
      for (const { game } of fresh) {
        const result = db.prepare(`INSERT INTO games (league_id, date, start_min, home, away, level, venue, field, miles, preset_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(user.league_id, game.date, game.start, game.home, game.away, game.level, game.venue, game.field, game.miles, game.presetId ?? null);
        for (const role of ['CR', 'AR1', 'AR2']) db.prepare('INSERT INTO slots (game_id, role) VALUES (?, ?)').run(Number(result.lastInsertRowid), role);
      }
    });
    autoFindLater(user.league_id, fresh.map((r) => r.game.venue));
    return { status: 201, data: { imported: fresh.length, summary: importSummary(rows) } };
  });

  // Everything about one referee for the assignor: contact details and every game from today on.
  const todayText = () => { const d = new Date(now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  route('GET', '/api/referees/:id', 'assignor', async ({ params, user }) => {
    const person = refereeInLeague(params.id, user.league_id);
    const assignments = db.prepare(`SELECT s.id AS slotId, s.role, s.status, s.fee, g.id AS gameId, g.date, g.start_min AS start, g.home, g.away, g.level, g.venue, g.field
      FROM slots s JOIN games g ON g.id = s.game_id WHERE s.user_id = ? AND s.status <> 'open' AND g.league_id = ? AND g.date >= ? AND g.cancelled = 0
      ORDER BY g.date, g.start_min, g.id`).all(person.id, user.league_id, todayText());
    return { referee: refereeView(person), assignments };
  });

  // Takes several referees off several slots at once (the batch unassign). Slots from another league are refused, not skipped.
  route('POST', '/api/slots/clear-many', 'assignor', async ({ body, user }) => {
    const ids = body.slotIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 200) throw new HttpError(400, 'Choose between 1 and 200 games.');
    const unique = [...new Set(ids.map((value) => whole(value, 'Slot', { min: 1, max: 1e12 })))];
    const taken = transaction(db, () => {
      const list = [];
      for (const slotId of unique) {
        const slot = slotForLeague(slotId, user.league_id);
        if (slot.status === 'open') continue;
        changeSlot(slot, user.id, null, 'open');
        list.push(slot);
      }
      return list;
    });
    taken.forEach((slot) => tellUnassigned(slot, user)); // one email per game, after everything is saved
    return { cleared: taken.length };
  });

  // Referees who could take a slot, best first: free people before clashing ones, then how well their rating suits the game,
  // then how close they live to the park (near, middle, far or unknown), then the better rating (lower number), then the lighter day. The assignor can still offer to anyone who is free.
  route('GET', '/api/slots/:id/candidates', 'assignor', async ({ params, user }) => {
    const slot = slotForLeague(id(params.id), user.league_id);
    const game = gameById(slot.game_id);
    const level = rules.parseLevel(game.level);
    const people = db.prepare(`SELECT u.id, u.name, u.level, m.rating, u.address, u.lat, u.lng, u.geo_address FROM ${REF_FROM} WHERE m.league_id = ? AND u.role = 'referee' AND m.active = 1 AND u.active = 1
      AND u.id NOT IN (SELECT user_id FROM slots WHERE game_id = ? AND user_id IS NOT NULL AND id <> ?)
      AND u.id NOT IN (SELECT pa.user_id FROM pending_assignments pa JOIN slots ps ON ps.id = pa.slot_id WHERE ps.game_id = ? AND pa.slot_id <> ?)`).all(user.league_id, game.id, slot.id, game.id, slot.id);
    const park = venueSpot(user.league_id, game.venue);
    const candidates = people.map(({ address, lat, lng, geo_address: geoAddress, ...person }) => {
      const held = heldGames(person.id);
      return { ...person, miles: milesBetween(park, spotOf({ address, lat, lng, geo_address: geoAddress })), fit: person.rating ? rules.fitFor(person.rating, slot.role, level) : 'unrated',
        reason: blockerFor(person.id, game, held),
        travel: rules.travelMinutes(milesBetween(park, spotOf({ address, lat, lng, geo_address: geoAddress }))),
        gamesThatDay: held.filter((g) => g.date === game.date).length };
    }).sort((a, b) => Boolean(a.reason) - Boolean(b.reason) || rules.FIT_ORDER[a.fit] - rules.FIT_ORDER[b.fit]
      || rules.distanceBand(a.miles) - rules.distanceBand(b.miles)
      || (a.rating ?? 999) - (b.rating ?? 999) || (a.miles ?? 1e9) - (b.miles ?? 1e9) || a.gamesThatDay - b.gamesThatDay || a.name.localeCompare(b.name));
    return { slot: { id: slot.id, role: slot.role, fee: feesOf(game)[slot.role] }, game: { level: game.level, age: level.age, top: level.top }, candidates };
  });

  /* ---------- Bolt assigning (assignor) ---------- */
  // Bolt: pick one referee, then offer them the open slots they can take on a day's games, one tap each. The server decides which slots
  // they may take (the same rules as any offer), so the page only draws what it is told.
  const dayOf = (query) => {
    const date = query.get('date');
    if (!rules.isDate(date)) throw new HttpError(400, 'Choose a day.');
    return date;
  };

  // The league's active referees with how each one's day looks: their availability and how many games they already hold that day.
  route('GET', '/api/bolt/referees', 'assignor', async ({ query, user }) => {
    const date = dayOf(query);
    const people = db.prepare(`SELECT ${REF_COLS} FROM ${REF_FROM} WHERE m.league_id = ? AND u.role = 'referee' AND m.active = 1 AND u.active = 1 ORDER BY u.name`).all(user.league_id);
    return { date, referees: people.map((p) => {
      const free = availabilityFor(p.id, date, user.league_id);
      return { id: p.id, name: p.name, rating: p.rating, level: p.level,
        day: !free || free.status === 'all' ? { status: 'free' } : free.status === 'out' ? { status: 'out' } : { status: 'partial', from: free.from_min, to: free.to_min },
        gamesThatDay: heldGames(p.id).filter((g) => g.date === date).length };
    }) };
  });

  // Every open slot on that day's games, and whether this referee can take it: { slotId, gameId, role, fit, reason, miles, travel }.
  // fit is how well their rating suits the role ('fit', 'stretch', 'no' or 'unrated'); reason is why they cannot take it, or ''.
  route('GET', '/api/referees/:id/bolt', 'assignor', async ({ params, query, user }) => {
    const date = dayOf(query);
    const person = refereeInLeague(params.id, user.league_id);
    if (!person.active) throw new HttpError(409, `${person.name} is inactive.`);
    const held = heldGames(person.id);
    const home = spotOf(person);
    const games = db.prepare(`SELECT ${GAME_COLUMNS} FROM games g ${GAME_JOINS} WHERE g.league_id = ? AND g.date = ? AND g.cancelled = 0 ORDER BY g.start_min, g.id`).all(user.league_id, date);
    const slots = [];
    for (const game of games) {
      const rows = db.prepare('SELECT s.id, s.role, s.status, s.user_id, pa.user_id AS draft_user_id FROM slots s LEFT JOIN pending_assignments pa ON pa.slot_id = s.id WHERE s.game_id = ? ORDER BY ' + ROLE_ORDER).all(game.id);
      const alreadyHere = rows.some((r) => r.user_id === person.id || r.draft_user_id === person.id);
      const level = rules.parseLevel(game.level);
      const miles = milesBetween(venueSpot(user.league_id, game.venue), home);
      const clash = alreadyHere ? 'Already on this game' : blockerFor(person.id, game, held);
      for (const row of rows.filter((r) => r.status === 'open' && !r.draft_user_id)) {
        slots.push({ slotId: row.id, gameId: game.id, role: row.role, fit: person.rating ? rules.fitFor(person.rating, row.role, level) : 'unrated',
          reason: clash, miles, travel: rules.travelMinutes(miles) });
      }
    }
    return { referee: { id: person.id, name: person.name, rating: person.rating }, date, slots };
  });

  // Offers a slot to a referee (used by the Assign list and by Suggest assignments). Throws a clear error if the rules say no.
  function makeOffer(slotId, refereeId, actor) {
    const slot = slotForLeague(slotId, actor.league_id);
    const game = gameById(slot.game_id);
    if (game.cancelled) throw new HttpError(409, 'This game is cancelled. Uncancel it before offering it to anyone.');
    const target = db.prepare(`SELECT u.id, u.name, u.email FROM ${REF_FROM} WHERE u.id = ? AND m.league_id = ? AND u.role = 'referee' AND m.active = 1 AND u.active = 1`).get(refereeId, actor.league_id);
    if (!target) throw new HttpError(404, 'That referee was not found.');
    if (db.prepare('SELECT 1 FROM slots WHERE game_id = ? AND user_id = ? AND id <> ?').get(game.id, target.id, slot.id)) {
      throw new HttpError(409, `${target.name} is already on this game.`);
    }
    const reason = whyBlocked(target.id, game);
    if (reason) throw new HttpError(409, `${target.name} cannot take this game: ${reason}.`);
    db.prepare('DELETE FROM pending_assignments WHERE slot_id = ?').run(slot.id); // no longer waiting: it is going out now
    db.prepare('DELETE FROM declined_offers WHERE slot_id = ?').run(slot.id);
    changeSlot(slot, actor.id, target.id, 'offered');
    if (slot.user_id && slot.user_id !== target.id) tellUnassigned(slot, actor); // replacing someone: the previous referee is told
    // Tell the referee by email. A failed email never stops the offer, and the offer is also waiting on their Home page.
    const fee = db.prepare('SELECT fee FROM slots WHERE id = ?').get(slot.id).fee;
    const answerToken = auth.newToken();
    db.prepare('INSERT INTO offer_links (slot_id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
      .run(slot.id, target.id, auth.fingerprint(answerToken), now() + OFFER_LINK_DAYS * 86400000);
    Promise.resolve().then(() => mail.send({ to: target.email, ...offerEmail({ name: target.name, assignorName: actor.name, leagueName: actor.league_name,
      game, role: slot.role, fee, link: `${config.baseUrl}/home`, answerLink: `${config.baseUrl}/offer/${answerToken}` }) }))
      .catch((error) => console.error(`[mail] could not send an offer email: ${error.message}`));
    return { slot: { id: slot.id, status: 'offered', ref: { id: target.id, name: target.name } } };
  }

  route('POST', '/api/slots/:id/offer', 'assignor', async ({ params, body, user }) =>
    makeOffer(id(params.id), whole(body.userId, 'Referee', { min: 1, max: 1e9 }), user));

  /* ---------- suggest assignments (assignor) ---------- */
  // Fills the open slots of upcoming games on paper only, following the rating guide. It works park by park: for each park and day it
  // goes through the games in time order and tries to keep the same referees at that park for back-to-back games (up to MAX_STACK
  // in a row, games starting within BACK_TO_BACK_GAP minutes of the last one ending), so nobody is chasing games around town.
  // Within that, a referee must suit the game (rating guide); then someone not already at a different park that day, then someone
  // continuing a run or able to do the next games too, then the closer one and the better rating. Nothing is offered until the assignor says so.
  // Referees with no rating are left out, and a "stretch" pick is only used when nobody fits.
  const MAX_STACK = 4;
  const BACK_TO_BACK_GAP = 60;
  route('POST', '/api/assign/suggest', 'assignor', async ({ user }) => {
    const parkKey = (g) => `${g.date}|${g.venue.toLowerCase()}`;
    const end = (g) => g.start_min + (g.length_min ?? rules.GAME_LENGTH);
    const upcoming = db.prepare(`SELECT ${GAME_COLUMNS} FROM games g ${GAME_JOINS} WHERE g.league_id = ? AND g.date >= ? AND g.cancelled = 0`).all(user.league_id, todayText())
      .map((game) => ({ game, level: rules.parseLevel(game.level) }));
    // One group per park and day. Days go in date order; on a day the park with the biggest game goes first, so it gets first pick of referees.
    const groups = new Map();
    for (const item of upcoming) {
      const key = parkKey(item.game);
      if (!groups.has(key)) groups.set(key, { date: item.game.date, items: [], top: 0 });
      const group = groups.get(key);
      group.items.push(item);
      group.top = Math.max(group.top, rules.gamePriority(item.level));
    }
    const ordered = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || b.top - a.top || a.items[0].game.venue.localeCompare(b.items[0].game.venue));
    for (const group of ordered) group.items.sort((a, b) => a.game.start_min - b.game.start_min || a.game.id - b.game.id);

    const referees = db.prepare(`SELECT u.id, u.name, m.rating, u.address, u.lat, u.lng, u.geo_address FROM ${REF_FROM} WHERE m.league_id = ? AND u.role = 'referee' AND m.active = 1 AND u.active = 1 AND m.rating IS NOT NULL`).all(user.league_id)
      .map(({ address, lat, lng, geo_address: geoAddress, ...r }) => ({ ...r, spot: spotOf({ address, lat, lng, geo_address: geoAddress }) }));
    const unrated = db.prepare(`SELECT COUNT(*) AS n FROM ${REF_FROM} WHERE m.league_id = ? AND u.role = 'referee' AND m.active = 1 AND u.active = 1 AND m.rating IS NULL`).get(user.league_id).n;
    const held = new Map(referees.map((r) => [r.id, heldGames(r.id)])); // grows as suggestions are made, so one person is not double-booked
    // How many games in a row, at this park, the referee has just finished before `game` starts.
    const runBefore = (mine, game) => {
      let run = 0;
      let cursor = game.start_min;
      const here = mine.filter((g) => parkKey(g) === parkKey(game) && g.id !== game.id);
      for (;;) {
        const previous = here.filter((g) => end(g) <= cursor && cursor - end(g) <= BACK_TO_BACK_GAP).sort((a, b) => b.start_min - a.start_min)[0];
        if (!previous) return run;
        run += 1;
        cursor = previous.start_min;
      }
    };
    // How many of the next games at this park the referee could also work after `game`, one straight after another (capped).
    const reachAfter = (r, game, groupItems, mine) => {
      let count = 0;
      let cursor = end(game);
      for (const { game: next } of groupItems) {
        if (next.id === game.id || next.start_min < cursor || next.start_min - cursor > BACK_TO_BACK_GAP) continue;
        if (blockerFor(r.id, next, mine)) continue;
        count += 1;
        cursor = end(next);
        if (count >= MAX_STACK - 1) break;
      }
      return count;
    };
    const roleOrder = { CR: 0, AR1: 1, AR2: 2 };
    const picks = [];
    const unfilled = [];
    for (const group of ordered) {
      for (const { game, level } of group.items) {
        const slots = db.prepare(`SELECT * FROM slots WHERE game_id = ? AND status = 'open' AND id NOT IN (SELECT slot_id FROM pending_assignments)`).all(game.id).sort((a, b) => roleOrder[a.role] - roleOrder[b.role]);
        const onGame = new Set(db.prepare('SELECT user_id FROM slots WHERE game_id = ? AND user_id IS NOT NULL').all(game.id).map((r) => r.user_id)
          .concat(db.prepare('SELECT pa.user_id FROM pending_assignments pa JOIN slots s ON s.id = pa.slot_id WHERE s.game_id = ?').all(game.id).map((r) => r.user_id)));
        const park = venueSpot(user.league_id, game.venue);
        for (const slot of slots) {
          const options = referees.filter((r) => !onGame.has(r.id))
            .map((r) => ({ r, fit: rules.fitFor(r.rating, slot.role, level), mine: held.get(r.id), miles: milesBetween(park, r.spot) }))
            .filter((o) => o.fit === 'fit' || o.fit === 'stretch')
            .filter((o) => !blockerFor(o.r.id, game, o.mine))
            .map((o) => {
              const run = runBefore(o.mine, game);
              return { ...o, run, elsewhere: o.mine.some((g) => g.date === game.date && g.venue.toLowerCase() !== game.venue.toLowerCase()),
                reach: reachAfter(o.r, game, group.items, o.mine) };
            })
            .sort((a, b) => rules.FIT_ORDER[a.fit] - rules.FIT_ORDER[b.fit]
              || (a.run >= MAX_STACK) - (b.run >= MAX_STACK) // someone already at four in a row goes last
              || a.elsewhere - b.elsewhere // keep people at one park for the day
              || (b.run > 0) - (a.run > 0) // carry on a run
              || b.reach - a.reach // otherwise start someone who can do the next games too
              || rules.distanceBand(a.miles) - rules.distanceBand(b.miles) || a.r.rating - b.r.rating
              || (a.miles ?? 1e9) - (b.miles ?? 1e9) || a.mine.filter((g) => g.date === game.date).length - b.mine.filter((g) => g.date === game.date).length || a.mine.length - b.mine.length || a.r.name.localeCompare(b.r.name));
          const best = options[0];
          if (!best) { unfilled.push({ slotId: slot.id, gameId: game.id, role: slot.role }); continue; }
          picks.push({ slotId: slot.id, gameId: game.id, role: slot.role, userId: best.r.id, name: best.r.name, rating: best.r.rating, fit: best.fit, miles: best.miles,
            inARow: best.run + 1, home: game.home, away: game.away, date: game.date, start: game.start_min, level: game.level, venue: game.venue, field: game.field });
          best.mine.push(game);
          onGame.add(best.r.id);
        }
      }
    }
    return { picks, unfilled: unfilled.length, unrated };
  });

  /* ---------- assignments waiting to be published, and saved drafts (assignor) ---------- */
  // Choosing a referee for a slot does not tell them. It is saved as "to be published" until the assignor publishes everything at once.
  // The same rules as an offer apply, and a referee waiting to be published already counts as busy, so nobody is double-booked.
  function makeDraft(slotId, refereeId, actor) {
    const slot = slotForLeague(slotId, actor.league_id);
    const game = gameById(slot.game_id);
    if (game.cancelled) throw new HttpError(409, 'This game is cancelled. Uncancel it before assigning anyone.');
    const target = db.prepare(`SELECT u.id, u.name FROM ${REF_FROM} WHERE u.id = ? AND m.league_id = ? AND u.role = 'referee' AND m.active = 1 AND u.active = 1`).get(refereeId, actor.league_id);
    if (!target) throw new HttpError(404, 'That referee was not found.');
    const onGame = db.prepare('SELECT 1 FROM slots WHERE game_id = ? AND user_id = ? AND id <> ?').get(game.id, target.id, slot.id)
      || db.prepare('SELECT 1 FROM pending_assignments pa JOIN slots s ON s.id = pa.slot_id WHERE s.game_id = ? AND pa.user_id = ? AND s.id <> ?').get(game.id, target.id, slot.id);
    if (onGame || slot.user_id === target.id) throw new HttpError(409, `${target.name} is already on this game.`);
    const reason = whyBlocked(target.id, game);
    if (reason) throw new HttpError(409, `${target.name} cannot take this game: ${reason}.`);
    db.prepare(`INSERT INTO pending_assignments (slot_id, league_id, user_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(slot_id) DO UPDATE SET user_id = excluded.user_id, created_by = excluded.created_by, created_at = excluded.created_at`)
      .run(slot.id, actor.league_id, target.id, actor.id, now());
    return { slot: { id: slot.id, draft: { ref: { id: target.id, name: target.name } } } };
  }
  const pendingCount = (leagueId) => db.prepare('SELECT COUNT(*) AS n FROM pending_assignments WHERE league_id = ?').get(leagueId).n;

  route('POST', '/api/slots/:id/draft', 'assignor', async ({ params, body, user }) =>
    makeDraft(id(params.id), whole(body.userId, 'Referee', { min: 1, max: 1e9 }), user));

  // Saves what the Suggest assignments list kept as "to be published". Each pick goes through the same rules as a normal assignment,
  // so one that is no longer possible is reported and the rest still go through.
  route('POST', '/api/assign/apply', 'assignor', async ({ body, user }) => {
    const picks = body.picks;
    if (!Array.isArray(picks) || !picks.length || picks.length > 300) throw new HttpError(400, 'Choose between 1 and 300 assignments.');
    const drafted = [];
    const failed = [];
    for (const pick of picks) {
      const slotId = whole(pick && pick.slotId, 'Slot', { min: 1, max: 1e12 });
      const userId = whole(pick && pick.userId, 'Referee', { min: 1, max: 1e12 });
      try {
        const slot = slotForLeague(slotId, user.league_id);
        if (slot.status !== 'open') throw new HttpError(409, 'That slot is no longer open.');
        makeDraft(slotId, userId, user);
        drafted.push(slotId);
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        failed.push({ slotId, error: error.message });
      }
    }
    return { drafted: drafted.length, failed };
  });

  // Sends every waiting assignment out at once: each referee gets their offer (and email) now. One that is no longer possible
  // (someone's availability changed since) is dropped and reported; the rest still go out.
  route('POST', '/api/drafts/publish', 'assignor', async ({ user }) => {
    const rows = db.prepare(`SELECT pa.slot_id, pa.user_id, u.name FROM pending_assignments pa JOIN users u ON u.id = pa.user_id
      WHERE pa.league_id = ? ORDER BY pa.created_at, pa.slot_id`).all(user.league_id);
    if (!rows.length) throw new HttpError(409, 'There are no assignments waiting to be published.');
    let published = 0;
    const failed = [];
    for (const row of rows) {
      db.prepare('DELETE FROM pending_assignments WHERE slot_id = ?').run(row.slot_id);
      try {
        makeOffer(row.slot_id, row.user_id, user);
        published += 1;
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        failed.push({ slotId: row.slot_id, name: row.name, error: error.message });
      }
    }
    return { published, failed };
  });

  const draftView = (d) => ({ id: d.id, name: d.name, createdAt: d.created_at, count: JSON.parse(d.picks).length });
  route('GET', '/api/drafts', 'assignor', async ({ user }) => ({
    pending: pendingCount(user.league_id),
    drafts: db.prepare('SELECT * FROM saved_drafts WHERE league_id = ? ORDER BY created_at DESC, id DESC').all(user.league_id).map(draftView),
  }));

  // Puts the waiting assignments away under a name (the calendar is then clear), with the date and time it was saved.
  route('POST', '/api/drafts', 'assignor', async ({ body, user }) => {
    const name = text(body.name, 'Name', { max: 80 });
    const picks = db.prepare('SELECT slot_id AS slotId, user_id AS userId FROM pending_assignments WHERE league_id = ? ORDER BY created_at, slot_id').all(user.league_id);
    if (!picks.length) throw new HttpError(409, 'There are no assignments waiting to be published.');
    let saved;
    transaction(db, () => {
      const info = db.prepare('INSERT INTO saved_drafts (league_id, name, picks, created_by, created_at) VALUES (?, ?, ?, ?, ?)').run(user.league_id, name, JSON.stringify(picks), user.id, now());
      db.prepare('DELETE FROM pending_assignments WHERE league_id = ?').run(user.league_id);
      saved = db.prepare('SELECT * FROM saved_drafts WHERE id = ?').get(Number(info.lastInsertRowid));
    });
    return { status: 201, data: { draft: draftView(saved) } };
  });

  const draftInLeague = (draftId, leagueId) => {
    const row = db.prepare('SELECT * FROM saved_drafts WHERE id = ? AND league_id = ?').get(id(draftId), leagueId);
    if (!row) throw new HttpError(404, 'That draft was not found.');
    return row;
  };
  // Brings a saved draft back onto the calendar as waiting assignments (and takes it off the saved list). Anything waiting already
  // is only replaced if the page says so. A pick that is no longer possible is skipped and counted.
  route('POST', '/api/drafts/:id/open', 'assignor', async ({ params, body, user }) => {
    const draft = draftInLeague(params.id, user.league_id);
    if (pendingCount(user.league_id) && body.replace !== true) throw new HttpError(409, 'Assignments are already waiting to be published. Publish or save them first, or replace them.');
    let loaded = 0;
    let skipped = 0;
    transaction(db, () => {
      db.prepare('DELETE FROM pending_assignments WHERE league_id = ?').run(user.league_id);
      for (const pick of JSON.parse(draft.picks)) {
        try {
          makeDraft(pick.slotId, pick.userId, user);
          loaded += 1;
        } catch (error) {
          if (!(error instanceof HttpError)) throw error;
          skipped += 1;
        }
      }
      db.prepare('DELETE FROM saved_drafts WHERE id = ?').run(draft.id);
    });
    return { loaded, skipped, name: draft.name };
  });

  route('DELETE', '/api/drafts/:id', 'assignor', async ({ params, user }) => {
    const draft = draftInLeague(params.id, user.league_id);
    db.prepare('DELETE FROM saved_drafts WHERE id = ?').run(draft.id);
    return { deleted: true };
  });

  route('POST', '/api/slots/:id/clear', 'assignor', async ({ params, user }) => {
    const slot = slotForLeague(id(params.id), user.league_id);
    // A referee who is only waiting to be published is simply taken off the list; nobody was told, so nobody is emailed.
    if (db.prepare('DELETE FROM pending_assignments WHERE slot_id = ?').run(slot.id).changes) {
      return { slot: { id: slot.id, status: slot.status, ref: null, draft: null }, draftRemoved: true };
    }
    db.prepare('DELETE FROM declined_offers WHERE slot_id = ?').run(slot.id); // also dismisses a red "declined" spot
    changeSlot(slot, user.id, null, 'open');
    tellUnassigned(slot, user);
    return { slot: { id: slot.id, status: 'open', ref: null } };
  });

  /* ---------- referee side ---------- */
  // A referee sees their games from every league they work for, each labelled with its club.
  route('GET', '/api/my/games', 'referee', async ({ user }) => ({
    games: user.leagues.flatMap((league) => gamesView(league.id, { onlyUserId: user.id }).map((g) => ({ ...g, club: league.name })))
      .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start || a.id - b.id),
    clubs: user.leagues.map((l) => l.name),
  }));

  // Accepting or declining an offer. Used by the signed-in Home page and by the link in the offer email.
  function answerOffer(slot, person, answer) {
    if (slot.user_id !== person.id) throw new HttpError(404, 'That slot was not found.');
    if (!['accept', 'decline'].includes(answer)) throw new HttpError(400, 'Answer must be accept or decline.');
    if (slot.status !== 'offered') {
      throw new HttpError(409, slot.status === 'confirmed' ? 'You already accepted this game. Ask your assignor to remove you.' : 'That offer is no longer open.');
    }
    if (answer === 'accept') {
      const game = gameById(slot.game_id);
      if (game.cancelled) throw new HttpError(409, 'This game was cancelled.');
      const reason = whyBlocked(person.id, game);
      if (reason) throw new HttpError(409, `You cannot accept this game: ${reason}. Update your availability first.`);
      changeSlot(slot, person.id, person.id, 'confirmed');
      return { slot: { id: slot.id, status: 'confirmed' } };
    }
    changeSlot(slot, person.id, null, 'open');
    db.prepare('INSERT OR REPLACE INTO declined_offers (slot_id, user_id, created_at) VALUES (?, ?, ?)').run(slot.id, person.id, now());
    return { slot: { id: slot.id, status: 'open' } };
  }

  route('POST', '/api/slots/:id/respond', 'referee', async ({ params, body, user }) => answerOffer(slotForUser(id(params.id), user), user, body.answer));

  /* ---------- answering an offer from the email link (no sign-in) ---------- */
  // The link is the proof of who is answering, so it works for one offer only: it dies when the offer is answered,
  // withdrawn or moved, or after 7 days. Opening the link only shows the game; answering needs a button press (a POST),
  // so mail scanners that open links cannot answer by accident.
  const offerByLink = (token) => {
    const link = db.prepare(`SELECT l.slot_id, l.user_id FROM offer_links l JOIN users u ON u.id = l.user_id
      WHERE l.token_hash = ? AND l.expires_at > ? AND u.active = 1`).get(auth.fingerprint(token), now());
    if (!link) throw new HttpError(404, 'This link is no longer valid. The offer may have been answered, withdrawn or expired.');
    const slot = db.prepare(`SELECT s.*, g.league_id, g.date, g.start_min, lg.name AS league_name FROM slots s JOIN games g ON g.id = s.game_id JOIN leagues lg ON lg.id = g.league_id WHERE s.id = ?`).get(link.slot_id);
    const person = db.prepare('SELECT u.id, u.name FROM users u WHERE u.id = ?').get(link.user_id);
    const member = slot && db.prepare('SELECT 1 FROM memberships WHERE user_id = ? AND league_id = ? AND active = 1').get(person.id, slot.league_id);
    if (!slot || !member || slot.user_id !== person.id || slot.status !== 'offered') throw new HttpError(404, 'This link is no longer valid. The offer may have been answered, withdrawn or expired.');
    if (gameById(slot.game_id).cancelled) throw new HttpError(409, 'This game was cancelled. There is nothing to answer.');
    return { person: { ...person, league_name: slot.league_name }, slot };
  };

  route('GET', '/api/offer-links/:token', 'none', async ({ params, ip }) => {
    if (inviteLimiter.hit(ip, now())) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
    const { person, slot } = offerByLink(params.token);
    const game = gameById(slot.game_id);
    return { offer: { name: person.name, league: person.league_name, role: slot.role, fee: slot.fee, game: {
      date: game.date, start: game.start_min, home: game.home, away: game.away, level: game.level, venue: game.venue, field: game.field },
      conflict: whyBlocked(person.id, game) } };
  });

  route('POST', '/api/offer-links/:token', 'none', async ({ params, body, ip }) => {
    if (inviteLimiter.hit(ip, now())) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
    const { person, slot } = offerByLink(params.token);
    return answerOffer(slot, person, body.answer);
  });

  // Anyone who just changed a slot can put it back, for a minute.
  route('POST', '/api/slots/:id/undo', 'any', async ({ params, user }) => {
    const slot = slotForUser(id(params.id), user);
    if (slot.undo_by !== user.id || !slot.undo_until || slot.undo_until < now()) throw new HttpError(409, 'It is too late to undo that.');
    db.prepare(`UPDATE slots SET user_id = ?, status = ?, fee = ?, undo_user_id = NULL, undo_status = NULL, undo_fee = NULL, undo_by = NULL, undo_until = NULL WHERE id = ?`)
      .run(slot.undo_user_id, slot.undo_status, slot.undo_fee, slot.id);
    db.prepare('DELETE FROM declined_offers WHERE slot_id = ?').run(slot.id); // put back: the decline no longer stands
    // If an assignor just put a referee back on a game they had taken them off, tell the referee so the earlier email is not left standing.
    if (user.role === 'assignor' && slot.undo_user_id && slot.undo_status !== 'open' && slot.status === 'open') {
      const person = personById(slot.undo_user_id);
      const game = gameById(slot.game_id);
      if (person) sendUpdate(person.email, stillAssignedEmail({ name: person.name, assignorName: user.name, leagueName: user.league_name, game, role: slot.role, link: `${config.baseUrl}/home` }));
    }
    return { slot: { id: slot.id, status: slot.undo_status } };
  });

  // Availability is saved once and shows to every league the referee works for (scope 0, "all my clubs"). A referee can instead set a day
  // for one club only (scope = that league's id); that club then uses it in place of the all-clubs entry for the day.
  const availabilityScope = (raw, user) => {
    const scope = raw === undefined || raw === null || raw === '' ? 0 : Number(raw);
    if (scope !== 0 && !user.leagues.some((l) => l.id === scope)) throw new HttpError(400, 'Choose all your clubs, or one of your own clubs.');
    return scope;
  };
  route('GET', '/api/availability', 'referee', async ({ query, user }) => {
    const from = query.get('from') || '0000-01-01';
    const to = query.get('to') || '9999-12-31';
    if (!rules.isDate(from) || !rules.isDate(to)) throw new HttpError(400, 'Dates are not valid.');
    const scope = availabilityScope(query.get('scope'), user);
    const rows = (s) => db.prepare(`SELECT date, status, from_min AS "from", to_min AS "to" FROM availability WHERE user_id = ? AND scope = ? AND date BETWEEN ? AND ? ORDER BY date`).all(user.id, s, from, to);
    // `base` is what the all-clubs calendar says, shown behind a single club's calendar so it is clear what that club inherits.
    return { scope, days: rows(scope), base: scope ? rows(0) : [], clubs: user.leagues };
  });

  route('PUT', '/api/availability/:date', 'referee', async ({ params, body, user }) => {
    if (!rules.isDate(params.date)) throw new HttpError(400, 'Date is not valid.');
    const problem = rules.checkAvailability(body);
    if (problem) throw new HttpError(400, problem);
    const scope = availabilityScope(body.scope, user);
    const partial = body.status === 'partial';
    db.prepare(`INSERT INTO availability (user_id, date, scope, status, from_min, to_min) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, date, scope) DO UPDATE SET status = excluded.status, from_min = excluded.from_min, to_min = excluded.to_min`)
      .run(user.id, params.date, scope, body.status, partial ? body.from : null, partial ? body.to : null);
    return { day: { date: params.date, scope, status: body.status, from: partial ? body.from : null, to: partial ? body.to : null } };
  });

  route('DELETE', '/api/availability/:date', 'referee', async ({ params, query, user }) => {
    if (!rules.isDate(params.date)) throw new HttpError(400, 'Date is not valid.');
    db.prepare('DELETE FROM availability WHERE user_id = ? AND date = ? AND scope = ?').run(user.id, params.date, availabilityScope(query.get('scope'), user));
    return { ok: true };
  });

  /* ---------- organizations: crews, levels and pay (assignor) ---------- */
  const GENDERS = ['male', 'female', 'coed'];
  const organizationsFor = (leagueId) => {
    const divisions = db.prepare('SELECT id, organization_id, name, age, level, gender, period_type AS periodType, period_minutes AS periodMinutes, total_minutes AS totalMinutes FROM divisions WHERE league_id = ? ORDER BY age, name COLLATE NOCASE, id').all(leagueId);
    const levels = db.prepare('SELECT id, organization_id, name, rating FROM levels WHERE league_id = ? ORDER BY rating, name COLLATE NOCASE, id').all(leagueId);
    const positions = db.prepare('SELECT organization_id, crew_size, name FROM crew_positions WHERE league_id = ? ORDER BY crew_size, slot').all(leagueId);
    const rates = db.prepare('SELECT level_id, organization_id, age, gender, crew_size, cents FROM pay_rates WHERE league_id = ? ORDER BY age, gender, crew_size, slot').all(leagueId);
    // The games an organization pays for: [{ age, levelId, level, gender: '' | male | female | coed, pay: [{ referees: 2, amounts: [cents for position 1, cents for position 2] }] }]
    const gamesFor = (orgId, orgLevels) => {
      const games = [];
      for (const r of rates.filter((x) => x.organization_id === orgId)) {
        let game = games.find((g) => g.age === r.age && g.levelId === r.level_id && g.gender === r.gender);
        if (!game) games.push(game = { age: r.age, levelId: r.level_id, level: orgLevels.find((l) => l.id === r.level_id)?.name || '', gender: r.gender, pay: [] });
        let row = game.pay.find((x) => x.referees === r.crew_size);
        if (!row) game.pay.push(row = { referees: r.crew_size, amounts: [] });
        row.amounts.push(r.cents);
      }
      const rank = (g) => orgLevels.find((l) => l.id === g.levelId)?.rating || 0;
      for (const g of games) g.pay.sort((a, b) => a.referees - b.referees);
      return games.sort((a, b) => a.age - b.age || rank(a) - rank(b) || GENDERS.indexOf(a.gender) - GENDERS.indexOf(b.gender));
    };
    return db.prepare('SELECT id, name, max_referees AS maxReferees, created_at AS createdAt FROM organizations WHERE league_id = ? ORDER BY name COLLATE NOCASE').all(leagueId)
      .map((o) => ({ ...o,
        // crews[0] is the one-referee game, crews[1] the two-referee game, and so on (empty for organizations saved before positions existed)
        crews: Array.from({ length: positions.filter((p) => p.organization_id === o.id).at(-1)?.crew_size || 0 }, (_, i) => positions.filter((p) => p.organization_id === o.id && p.crew_size === i + 1).map((p) => p.name)),
        levels: levels.filter((l) => l.organization_id === o.id).map(({ organization_id, ...l }) => l),
        games: gamesFor(o.id, levels.filter((l) => l.organization_id === o.id)),
        divisions: divisions.filter((d) => d.organization_id === o.id).map(({ organization_id, ...d }) => d) }));
  };
  // Checks everything an organization is saved with, and returns it cleaned up.
  const organizationFields = (body) => {
    const name = text(body.name, 'Name', { max: 60 });
    const maxReferees = whole(body.maxReferees, 'Most referees on a game', { min: 1, max: 10 });
    // One row per crew size: row 1 has one position name, row 2 has two, up to the most referees on a game.
    if (!Array.isArray(body.crews) || body.crews.length !== maxReferees) throw new HttpError(400, `Name the positions for each crew size, 1 to ${maxReferees}.`);
    const crews = body.crews.map((row, i) => {
      if (!Array.isArray(row) || row.length !== i + 1) throw new HttpError(400, `Row ${i + 1} needs ${i + 1} position ${i ? 'names' : 'name'}.`);
      const names = row.map((n) => text(n, `A position name in row ${i + 1}`, { max: 40 }));
      if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new HttpError(400, `Row ${i + 1} has the same position name twice.`);
      return names;
    });
    if (!Array.isArray(body.levels) || !body.levels.length) throw new HttpError(400, 'Add at least one level.');
    if (body.levels.length > 40) throw new HttpError(400, 'An organization can have at most 40 levels.');
    const levels = body.levels.map((raw) => {
      if (!raw || typeof raw !== 'object') throw new HttpError(400, 'Each level needs a name and a number.');
      const rating = whole(raw.rating, 'Level number', { min: 150, max: 400 });
      if (rating % 50) throw new HttpError(400, 'A level number goes up in steps of 50: 150, 200, 250, 300, 350 or 400.');
      const idValue = raw.id === undefined || raw.id === null ? null : whole(raw.id, 'Level', { min: 1, max: 1e12 });
      return { id: idValue, name: text(raw.name, 'Level name', { max: 60 }), rating };
    });
    if (new Set(levels.map((l) => l.name.toLowerCase())).size !== levels.length) throw new HttpError(400, 'Two levels have the same name.');
    // The games that are paid: an age, a level (by name) and a gender, each with pay rows for the number of referees on the game.
    if (!Array.isArray(body.games) || !body.games.length) throw new HttpError(400, 'Set the pay for at least one game.');
    if (body.games.length > 200) throw new HttpError(400, 'An organization can have at most 200 games with pay.');
    const seenGames = new Set();
    const games = body.games.map((raw) => {
      if (!raw || typeof raw !== 'object') throw new HttpError(400, 'A game with pay is not valid.');
      const age = whole(raw.age, 'Age', { min: 4, max: 23 });
      const level = levels.find((l) => l.name.toLowerCase() === String(raw.level || '').trim().toLowerCase());
      if (!level) throw new HttpError(400, `Choose one of the levels for the U${age} game.`);
      const gender = raw.gender === undefined || raw.gender === null ? '' : raw.gender;
      if (gender !== '' && !GENDERS.includes(gender)) throw new HttpError(400, 'Gender must be all, male, female or coed.');
      const label = `U${age} ${level.name}${gender ? ` (${gender})` : ''}`;
      const key = `${age}|${level.name.toLowerCase()}|${gender}`;
      if (seenGames.has(key)) throw new HttpError(400, `${label} is listed twice.`);
      seenGames.add(key);
      if (!Array.isArray(raw.pay) || !raw.pay.length) throw new HttpError(400, `Add at least one pay row for ${label}.`);
      if (raw.pay.length > maxReferees) throw new HttpError(400, `${label} has more pay rows than the most referees on a game.`);
      const seen = new Set();
      const pay = raw.pay.map((row) => {
        if (!row || typeof row !== 'object') throw new HttpError(400, `A pay row for ${label} is not valid.`);
        const referees = whole(row.referees, `Referees in a ${label} pay row`, { min: 1, max: maxReferees });
        if (seen.has(referees)) throw new HttpError(400, `${label} has two pay rows for ${referees} ${referees === 1 ? 'referee' : 'referees'}.`);
        seen.add(referees);
        if (!Array.isArray(row.amounts) || row.amounts.length !== referees) throw new HttpError(400, `A ${label} pay row for ${referees} ${referees === 1 ? 'referee needs 1 amount' : `referees needs ${referees} amounts`}.`);
        return { referees, amounts: row.amounts.map((c) => (c === null || c === '' ? null : whole(c, `A pay amount for ${label}`, { min: 0, max: 100000 }))) };
      });
      return { age, level: level.name.toLowerCase(), gender, pay };
    });
    return { name, maxReferees, crews, levels, games };
  };
  // Writes crews, levels and pay for an organization. Levels that already exist keep their id so anything pointing at them keeps working.
  const writeOrganization = (orgId, leagueId, f) => {
    db.prepare('DELETE FROM crew_positions WHERE organization_id = ?').run(orgId);
    const place = db.prepare('INSERT INTO crew_positions (organization_id, league_id, crew_size, slot, name) VALUES (?, ?, ?, ?, ?)');
    f.crews.forEach((names, i) => names.forEach((n, slot) => place.run(orgId, leagueId, i + 1, slot + 1, n)));
    const keep = new Set(f.levels.map((l) => l.id).filter(Boolean));
    for (const old of db.prepare('SELECT id FROM levels WHERE organization_id = ?').all(orgId)) if (!keep.has(old.id)) db.prepare('DELETE FROM levels WHERE id = ?').run(old.id);
    const levelIds = new Map();
    for (const l of f.levels) {
      let levelId = l.id;
      if (levelId) db.prepare('UPDATE levels SET name = ?, rating = ? WHERE id = ?').run(l.name, l.rating, levelId);
      else levelId = Number(db.prepare('INSERT INTO levels (organization_id, league_id, name, rating) VALUES (?, ?, ?, ?)').run(orgId, leagueId, l.name, l.rating).lastInsertRowid);
      levelIds.set(l.name.toLowerCase(), levelId);
    }
    db.prepare('DELETE FROM pay_rates WHERE organization_id = ?').run(orgId);
    const pay = db.prepare('INSERT INTO pay_rates (level_id, organization_id, league_id, age, gender, crew_size, slot, cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const g of f.games) for (const row of g.pay) row.amounts.forEach((cents, slot) => pay.run(levelIds.get(g.level), orgId, leagueId, g.age, g.gender, row.referees, slot + 1, cents));
  };
  const organizationInLeague = (orgId, leagueId) => {
    const found = db.prepare('SELECT id FROM organizations WHERE id = ? AND league_id = ?').get(id(orgId), leagueId);
    if (!found) throw new HttpError(404, 'That organization was not found.');
    return found;
  };
  route('GET', '/api/organizations', 'assignor', async ({ user }) => ({ organizations: organizationsFor(user.league_id) }));
  route('POST', '/api/organizations', 'assignor', async ({ body, user }) => {
    const f = organizationFields(body);
    if (f.levels.some((l) => l.id)) throw new HttpError(400, 'A new organization cannot reuse existing levels.');
    if (db.prepare('SELECT COUNT(*) AS n FROM organizations WHERE league_id = ?').get(user.league_id).n >= 20) throw new HttpError(409, 'That is the most organizations an account can have (20).');
    if (db.prepare('SELECT 1 FROM organizations WHERE league_id = ? AND name = ? COLLATE NOCASE').get(user.league_id, f.name)) throw new HttpError(409, `You already have an organization called "${f.name}".`);
    transaction(db, () => {
      const orgId = Number(db.prepare('INSERT INTO organizations (league_id, name, max_referees, created_at) VALUES (?, ?, ?, ?)').run(user.league_id, f.name, f.maxReferees, now()).lastInsertRowid);
      writeOrganization(orgId, user.league_id, f);
    });
    return { status: 201, data: { organizations: organizationsFor(user.league_id) } };
  });
  route('PUT', '/api/organizations/:id', 'assignor', async ({ params, body, user }) => {
    const org = organizationInLeague(params.id, user.league_id);
    const f = organizationFields(body);
    const mine = new Set(db.prepare('SELECT id FROM levels WHERE organization_id = ?').all(org.id).map((l) => l.id));
    if (f.levels.some((l) => l.id && !mine.has(l.id))) throw new HttpError(400, 'One of those levels does not belong to this organization.');
    if (db.prepare('SELECT 1 FROM organizations WHERE league_id = ? AND name = ? COLLATE NOCASE AND id <> ?').get(user.league_id, f.name, org.id)) throw new HttpError(409, `You already have an organization called "${f.name}".`);
    transaction(db, () => {
      db.prepare('UPDATE organizations SET name = ?, max_referees = ? WHERE id = ?').run(f.name, f.maxReferees, org.id);
      writeOrganization(org.id, user.league_id, f);
    });
    return { organizations: organizationsFor(user.league_id) };
  });
  route('DELETE', '/api/organizations/:id', 'assignor', async ({ params, user }) => {
    const found = organizationInLeague(params.id, user.league_id);
    db.prepare('DELETE FROM organizations WHERE id = ?').run(found.id);
    return { organizations: organizationsFor(user.league_id) };
  });

  /* ---------- files (assignor) ---------- */
  // Saved documents, kept per league. An assignor sees and edits only their own league's copies.
  const fileInLeague = (slug, leagueId) => {
    const file = db.prepare('SELECT slug, title, body, updated_at AS updatedAt FROM files WHERE slug = ? AND league_id = ?').get(String(slug), leagueId);
    if (!file) throw new HttpError(404, 'That file was not found.');
    return file;
  };
  route('GET', '/api/files', 'assignor', async ({ user }) => ({
    files: db.prepare('SELECT slug, title, updated_at AS updatedAt FROM files WHERE league_id = ? ORDER BY title').all(user.league_id),
  }));
  route('GET', '/api/files/:slug', 'assignor', async ({ params, user }) => ({ file: fileInLeague(params.slug, user.league_id) }));
  route('PUT', '/api/files/:slug', 'assignor', async ({ params, body, user }) => {
    const file = fileInLeague(params.slug, user.league_id);
    const content = text(body.body, 'The file', { max: 30000 });
    db.prepare('UPDATE files SET body = ?, updated_at = ? WHERE slug = ? AND league_id = ?').run(content, now(), file.slug, user.league_id);
    return { file: fileInLeague(file.slug, user.league_id) };
  });

  /* ---------- dispatch ---------- */
  const clientAddress = (req) => (config.trustProxy && req.headers['x-forwarded-for']
    ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress) || 'unknown';

  async function handle(req, res, url) {
    try {
      const matches = routes.filter((r) => r.regex.test(url.pathname));
      if (!matches.length) throw new HttpError(404, 'Not found.');
      const found = matches.find((r) => r.method === req.method);
      if (!found) throw new HttpError(405, 'That method is not allowed here.');
      // Browsers cannot add this header to requests sent from another website, which blocks forged requests.
      if (req.method !== 'GET' && req.headers['x-whistle'] !== '1') throw new HttpError(403, 'Request blocked.');
      const token = auth.parseCookies(req.headers.cookie)[auth.SESSION_COOKIE];
      const user = found.access === 'none' ? null : auth.userForSession(db, token, now());
      if (found.access !== 'none') {
        if (!user) throw new HttpError(401, 'Please sign in.');
        if (found.access !== 'any' && user.role !== found.access) throw new HttpError(403, 'You do not have access to that.');
      }
      const params = Object.fromEntries(found.keys.map((key, i) => [key, decodeURIComponent(found.regex.exec(url.pathname)[i + 1])]));
      const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readJson(req);
      const result = await found.handler({ req, res, params, query: url.searchParams, body, user, token, ip: clientAddress(req) });
      if (result && result.status) sendJson(res, result.status, result.data);
      else sendJson(res, 200, result);
    } catch (error) {
      if (error instanceof HttpError) return sendJson(res, error.status, { error: error.message, ...error.extra });
      console.error('Unexpected error:', error);
      sendJson(res, 500, { error: 'Something went wrong on our side. Try again.' });
    }
  }

  // Tries again for every address that could not be found (a typo fixed later, or the lookup service was down). Run hourly by the server.
  async function retryLocations() {
    const people = db.prepare(`SELECT id FROM users WHERE role = 'referee' AND active = 1 AND address <> '' AND (lat IS NULL OR geo_address <> address) LIMIT 100`).all();
    const venues = db.prepare(`SELECT id FROM venues WHERE address <> '' AND (lat IS NULL OR geo_address <> address) LIMIT 100`).all();
    let found = 0;
    for (const p of people) if (await locateUser(p.id) === 'ok') found += 1;
    for (const v of venues) if (await locateVenue(v.id) === 'ok') found += 1;
    return { tried: people.length + venues.length, found };
  }

  return { handle, retryLocations, findMissingParks, idle: () => Promise.all([...pendingAuto]), sweep: () => { auth.purgeExpired(db, now()); loginLimiter.sweep(now()); loginIpLimiter.sweep(now()); inviteLimiter.sweep(now()); resetLimiter.sweep(now()); resetEmailLimiter.sweep(now()); } };
}

module.exports = { createApi };

// End-to-end tests: a real server on a free port, an in-memory database, and real HTTP requests.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { open } = require('../src/db');
const { createApp } = require('../src/app');
const admin = require('../src/admin');
const { createMailer, offerEmail } = require('../src/mail');

const PASSWORD = 'a long test password';
const publicDir = path.resolve(process.env.WHISTLE_PUBLIC || path.join(__dirname, '..', 'public'));

async function start({ geocoder } = {}) {
  const clock = { t: Date.parse('2026-12-01T12:00:00Z') };
  const db = open(':memory:');
  const sent = [];
  const mail = { driver: 'outbox', delivers: false, async send(message) { sent.push(message); } };
  const config = { baseUrl: 'http://test', secureCookies: false, trustProxy: false, publicDir };
  const app = createApp({ db, config, mail, geocoder, now: () => clock.t });
  const server = http.createServer(app.onRequest);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, sent, clock, base, config, api: app.api, close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }) };
}

// A pretend browser: remembers its login cookie between requests.
function browser(base) {
  let cookie = '';
  return {
    async call(method, url, body, { header = true, rawBody } = {}) {
      const headers = {};
      if (cookie) headers.Cookie = cookie;
      if (header) headers['X-Whistle'] = '1';
      if (body !== undefined || rawBody !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(base + url, { method, headers, body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: 'manual' });
      const set = response.headers.getSetCookie()[0];
      if (set) cookie = set.startsWith('whistle_session=;') || /Max-Age=0/.test(set) ? '' : set.split(';')[0];
      const data = response.headers.get('content-type')?.includes('json') ? await response.json() : await response.text();
      return { status: response.status, data, headers: response.headers, cookie: set };
    },
  };
}
const api = (b) => ({
  get: (url) => b.call('GET', url),
  post: (url, body = {}) => b.call('POST', url, body),
  put: (url, body = {}) => b.call('PUT', url, body),
  del: (url) => b.call('DELETE', url),
});

// A league with one assignor, two referees and a game on 2026-12-05 at 4:30 PM.
async function world(options) {
  const s = await start(options);
  const leagueId = admin.createLeague(s.db, 'Capital League');
  const people = {
    assignor: admin.createUser(s.db, { leagueId, email: 'boss@example.com', name: 'Boss', role: 'assignor', password: PASSWORD }),
    alex: admin.createUser(s.db, { leagueId, email: 'alex@example.com', name: 'Alex M', role: 'referee', password: PASSWORD }),
    dana: admin.createUser(s.db, { leagueId, email: 'dana@example.com', name: 'Dana L', role: 'referee', password: PASSWORD }),
  };
  const login = async (email) => {
    const b = browser(s.base);
    const r = await b.call('POST', '/api/login', { email, password: PASSWORD });
    assert.equal(r.status, 200, `login for ${email}`);
    return api(b);
  };
  const boss = await login('boss@example.com');
  const made = await boss.post('/api/games', { home: 'Surf', away: 'Legacy', date: '2026-12-05', start: 990, venue: 'Cal Expo', field: 'Field 3', level: 'U19' });
  assert.equal(made.status, 201);
  return { ...s, leagueId, people, login, boss, game: made.data.game, slot: (n) => made.data.game.slots[n] };
}

test('signed-out visitors cannot use the API, and forged requests are blocked', async () => {
  const s = await start();
  const b = browser(s.base);
  assert.equal((await b.call('GET', '/api/me')).status, 401);
  assert.equal((await b.call('GET', '/api/games')).status, 401);
  assert.equal((await b.call('POST', '/api/login', { email: 'a@b.co', password: 'x' }, { header: false })).status, 403);
  assert.equal((await b.call('GET', '/api/nope')).status, 404);
  assert.equal((await b.call('DELETE', '/api/me')).status, 405);
  await s.close();
});

test('pages are protected and files cannot be read from outside the public folder', async () => {
  const w = await world();
  const anon = browser(w.base);
  const page = await anon.call('GET', '/');
  assert.equal(page.status, 302);
  assert.equal(page.headers.get('location'), '/login');
  assert.equal((await anon.call('GET', '/login')).status, 200);
  assert.equal((await anon.call('GET', '/..%2F..%2Fsrc%2Fauth.js')).status, 404);
  assert.equal((await anon.call('GET', '/../src/auth.js')).status, 404);
  assert.equal((await anon.call('GET', '/index.html')).status, 404, 'page files are only reached by their address');
  const ref = browser(w.base);
  await ref.call('POST', '/api/login', { email: 'alex@example.com', password: PASSWORD });
  assert.equal((await ref.call('GET', '/')).headers.get('location'), '/home', 'a referee is sent to the referee home');
  assert.equal((await ref.call('GET', '/assign')).headers.get('location'), '/home', 'the Assign page is for assignors');
  assert.equal((await anon.call('GET', '/assign')).headers.get('location'), '/login');
  const boss = browser(w.base);
  await boss.call('POST', '/api/login', { email: 'boss@example.com', password: PASSWORD });
  assert.equal((await boss.call('GET', '/home')).headers.get('location'), '/', 'an assignor is sent to the assignor home');
  await w.close();
});

test('login: right password works, wrong ones all get the same answer', async () => {
  const w = await world();
  const b = browser(w.base);
  const wrongPassword = await b.call('POST', '/api/login', { email: 'alex@example.com', password: 'nope nope nope' });
  const wrongEmail = await b.call('POST', '/api/login', { email: 'ghost@example.com', password: PASSWORD });
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(wrongPassword.data, wrongEmail.data, 'no hint about which part was wrong');
  const ok = await b.call('POST', '/api/login', { email: 'ALEX@example.com', password: PASSWORD });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.role, 'referee');
  assert.ok(!JSON.stringify(ok.data).includes('hash'), 'the password hash is never sent');
  assert.match(ok.cookie, /HttpOnly/);
  assert.match(ok.cookie, /SameSite=Lax/);
  const out = await b.call('POST', '/api/logout');
  assert.equal(out.status, 200);
  assert.equal((await b.call('GET', '/api/me')).status, 401, 'logging out ends the session');
  await w.close();
});

test('too many wrong passwords are slowed down', async () => {
  const w = await world();
  const b = browser(w.base);
  let last;
  for (let i = 0; i < 11; i++) last = await b.call('POST', '/api/login', { email: 'alex@example.com', password: `wrong password ${i}` });
  assert.equal(last.status, 429);
  await w.close();
});

test('an inactive person cannot sign in', async () => {
  const w = await world();
  w.db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(w.people.alex);
  const r = await browser(w.base).call('POST', '/api/login', { email: 'alex@example.com', password: PASSWORD });
  assert.equal(r.status, 401);
  await w.close();
});

test('inviting a referee by email, and joining through the link', async () => {
  const w = await world();
  const refs = await w.boss.get('/api/referees');
  assert.equal(refs.data.referees.length, 2);

  const invited = await w.boss.post('/api/invites', { email: 'New.Ref@Example.com ', name: 'Nia Ref' });
  assert.equal(invited.status, 201);
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].to, 'new.ref@example.com');
  assert.match(w.sent[0].text, /http:\/\/test\/invite\//);
  assert.match(invited.data.devLink, /^http:\/\/test\/invite\//, 'with no real email service the link is shown to the assignor');
  const token = invited.data.devLink.split('/invite/')[1];
  assert.ok(!JSON.stringify(w.db.prepare('SELECT token_hash FROM invites').all()).includes(token), 'only a fingerprint of the token is stored');

  const guest = browser(w.base);
  const details = await guest.call('GET', `/api/invites/${token}`);
  assert.equal(details.status, 200);
  assert.equal(details.data.invite.league, 'Capital League');
  assert.equal((await guest.call('POST', `/api/invites/${token}/accept`, { password: 'short' })).status, 400);
  const joined = await guest.call('POST', `/api/invites/${token}/accept`, { password: 'my new long password' });
  assert.equal(joined.status, 201);
  assert.equal(joined.data.user.role, 'referee');
  assert.equal((await guest.call('GET', '/api/me')).data.user.email, 'new.ref@example.com', 'joining also signs them in');
  assert.equal((await browser(w.base).call('GET', `/api/invites/${token}`)).status, 404, 'a link works only once');
  assert.equal((await browser(w.base).call('POST', '/api/login', { email: 'new.ref@example.com', password: 'my new long password' })).status, 200);
  await w.close();
});

test('invitations expire, can be re-sent, revoked, and cannot reuse an existing email', async () => {
  const w = await world();
  const first = await w.boss.post('/api/invites', { email: 'late@example.com', name: 'Late' });
  const token = first.data.devLink.split('/invite/')[1];
  w.clock.t += 8 * 86400000;
  assert.equal((await browser(w.base).call('GET', `/api/invites/${token}`)).status, 404, 'expired after 7 days');
  w.clock.t -= 8 * 86400000;

  const again = await w.boss.post(`/api/invites/${first.data.invite.id}/resend`);
  assert.equal(again.status, 200);
  assert.notEqual(again.data.devLink, first.data.devLink, 'a new link replaces the old one');
  assert.equal((await browser(w.base).call('GET', `/api/invites/${token}`)).status, 404);

  assert.equal((await w.boss.post('/api/invites', { email: 'alex@example.com', name: 'Alex' })).status, 409);
  assert.equal((await w.boss.post('/api/invites', { email: 'not-an-email', name: 'X' })).status, 400);
  assert.equal((await w.boss.post('/api/invites', { email: 'x@example.com', name: 'X', role: 'admin' })).status, 403);

  const list = await w.boss.get('/api/referees');
  assert.equal(list.data.invites.length, 1);
  assert.equal((await w.boss.del(`/api/invites/${list.data.invites[0].id}`)).status, 200);
  assert.equal((await w.boss.get('/api/referees')).data.invites.length, 0);
  await w.close();
});

test('roles: referees cannot do assignor things and assignors cannot do referee things', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.post('/api/games', {})).status, 403);
  assert.equal((await alex.get('/api/games')).status, 403);
  assert.equal((await alex.post('/api/invites', { email: 'a@b.co', name: 'A' })).status, 403);
  assert.equal((await alex.get(`/api/slots/${w.slot(0).id}/candidates`)).status, 403);
  assert.equal((await alex.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex })).status, 403);
  assert.equal((await w.boss.get('/api/my/games')).status, 403);
  assert.equal((await w.boss.put('/api/availability/2026-12-05', { status: 'all' })).status, 403);
  await w.close();
});

test('creating a game checks every field and makes three open slots', async () => {
  const w = await world();
  assert.deepEqual(w.game.slots.map((s) => [s.role, s.status]), [['CR', 'open'], ['AR1', 'open'], ['AR2', 'open']]);
  const bad = (patch) => w.boss.post('/api/games', { home: 'A', away: 'B', date: '2026-12-06', start: 600, venue: 'V', ...patch });
  assert.equal((await bad({ home: '' })).status, 400);
  assert.equal((await bad({ date: '2026-13-40' })).status, 400);
  assert.equal((await bad({ start: '10:00' })).status, 400);
  assert.equal((await bad({ start: 2000 })).status, 400);
  assert.equal((await bad({ venue: 'x'.repeat(61) })).status, 400);
  assert.equal((await bad({ home: 42 })).status, 400);
  assert.equal((await w.boss.post('/api/games', { rawBody: 1 })).status, 400);
  assert.equal((await w.boss.get('/api/games')).data.games.length, 1);
  await w.close();
});

test('the offer flow: candidates, offer, accept, and undo', async () => {
  const w = await world();
  const slot = w.slot(0);
  const list = await w.boss.get(`/api/slots/${slot.id}/candidates`);
  assert.deepEqual(list.data.candidates.map((c) => c.name).sort(), ['Alex M', 'Dana L']);
  assert.equal(list.data.slot.fee, 85);

  assert.equal((await w.boss.post(`/api/slots/${slot.id}/offer`, { userId: w.people.alex })).status, 200);
  const alex = await w.login('alex@example.com');
  let mine = await alex.get('/api/my/games');
  assert.equal(mine.data.games.length, 1);
  assert.equal(mine.data.games[0].slots[0].status, 'offered');
  assert.equal(mine.data.games[0].slots.length, 1, 'a referee sees only their own slot');
  assert.equal((await alex.get('/api/summary')).data.offers, 1);

  assert.equal((await alex.post(`/api/slots/${slot.id}/respond`, { answer: 'maybe' })).status, 400);
  assert.equal((await alex.post(`/api/slots/${slot.id}/respond`, { answer: 'accept' })).status, 200);
  assert.equal((await alex.post(`/api/slots/${slot.id}/respond`, { answer: 'accept' })).status, 409, 'cannot accept twice');
  assert.equal((await alex.post(`/api/slots/${slot.id}/respond`, { answer: 'decline' })).status, 409, 'a confirmed game needs the assignor');

  const view = (await w.boss.get('/api/games')).data.games[0].slots[0];
  assert.equal(view.status, 'confirmed');
  assert.equal(view.ref.name, 'Alex M');
  assert.equal((await w.boss.get('/api/summary')).data.openSlots, 2);
  await w.close();
});

test('declining opens the slot again, and undo puts the offer back for a minute only', async () => {
  const w = await world();
  const slot = w.slot(1);
  await w.boss.post(`/api/slots/${slot.id}/offer`, { userId: w.people.dana });
  const dana = await w.login('dana@example.com');
  assert.equal((await dana.post(`/api/slots/${slot.id}/respond`, { answer: 'decline' })).status, 200);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[1].status, 'open');
  assert.equal((await w.boss.post(`/api/slots/${slot.id}/undo`)).status, 409, 'only the person who made the change can undo it');
  assert.equal((await dana.post(`/api/slots/${slot.id}/undo`)).status, 200);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[1].status, 'offered');

  assert.equal((await dana.post(`/api/slots/${slot.id}/respond`, { answer: 'accept' })).status, 200);
  w.clock.t += 61000;
  assert.equal((await dana.post(`/api/slots/${slot.id}/undo`)).status, 409, 'too late after a minute');
  await w.close();
});

test('the assignor can take back an offer and undo that', async () => {
  const w = await world();
  const slot = w.slot(0);
  await w.boss.post(`/api/slots/${slot.id}/offer`, { userId: w.people.alex });
  assert.equal((await w.boss.post(`/api/slots/${slot.id}/clear`)).status, 200);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].ref, null);
  assert.equal((await w.boss.post(`/api/slots/${slot.id}/undo`)).status, 200);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].ref.name, 'Alex M');
  await w.close();
});

test('a referee cannot answer someone else\'s offer', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  const dana = await w.login('dana@example.com');
  assert.equal((await dana.post(`/api/slots/${w.slot(0).id}/respond`, { answer: 'accept' })).status, 404);
  await w.close();
});

test('one referee cannot hold two slots in the same game', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  const second = await w.boss.post(`/api/slots/${w.slot(1).id}/offer`, { userId: w.people.alex });
  assert.equal(second.status, 409);
  const candidates = await w.boss.get(`/api/slots/${w.slot(1).id}/candidates`);
  assert.deepEqual(candidates.data.candidates.map((c) => c.name), ['Dana L'], 'Alex is not listed for another slot of the same game');
  await w.close();
});

test('availability is checked when offering, shown in candidates, and re-checked on accept', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.put('/api/availability/2026-12-05', { status: 'out' })).status, 200);

  const list = await w.boss.get(`/api/slots/${w.slot(0).id}/candidates`);
  assert.equal(list.data.candidates[0].name, 'Dana L', 'available referees come first');
  assert.equal(list.data.candidates[1].reason, 'Marked not available');
  const blocked = await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  assert.equal(blocked.status, 409);
  assert.match(blocked.data.error, /Marked not available/);

  await alex.put('/api/availability/2026-12-05', { status: 'partial', from: 720, to: 1260 });
  assert.equal((await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex })).status, 200);

  await alex.put('/api/availability/2026-12-05', { status: 'out' });
  const accept = await alex.post(`/api/slots/${w.slot(0).id}/respond`, { answer: 'accept' });
  assert.equal(accept.status, 409);
  assert.match(accept.data.error, /Update your availability/);
  const flagged = (await w.boss.get('/api/games')).data.games[0].slots[0];
  assert.equal(flagged.status, 'offered');
  assert.equal(flagged.conflict, 'Marked not available', 'the assignor is shown the clash');
  await w.close();
});

test('overlapping games are blocked', async () => {
  const w = await world();
  const second = await w.boss.post('/api/games', { home: 'A', away: 'B', date: '2026-12-05', start: 1020, venue: 'Cal Expo' }); // 5:00 PM
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  const clash = await w.boss.post(`/api/slots/${second.data.game.slots[0].id}/offer`, { userId: w.people.alex });
  assert.equal(clash.status, 409);
  assert.match(clash.data.error, /Already on the 4:30 PM game/);
  await w.close();
});

test('availability can be saved, listed, replaced and cleared, and bad entries are refused', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.put('/api/availability/2026-12-03', { status: 'partial', from: 1020, to: 1260 })).status, 200);
  assert.equal((await alex.put('/api/availability/2026-12-03', { status: 'all' })).status, 200);
  assert.equal((await alex.put('/api/availability/2026-12-04', { status: 'out' })).status, 200);
  const days = (await alex.get('/api/availability?from=2026-12-01&to=2026-12-31')).data.days;
  assert.deepEqual(days.map((d) => [d.date, d.status]), [['2026-12-03', 'all'], ['2026-12-04', 'out']]);
  assert.equal((await alex.put('/api/availability/2026-12-05', { status: 'partial', from: 1260, to: 600 })).status, 400);
  assert.equal((await alex.put('/api/availability/not-a-date', { status: 'all' })).status, 400);
  assert.equal((await alex.del('/api/availability/2026-12-04')).status, 200);
  assert.equal((await alex.get('/api/availability')).data.days.length, 1);
  const dana = await w.login('dana@example.com');
  assert.equal((await dana.get('/api/availability')).data.days.length, 0, 'people only see their own availability');
  await w.close();
});

test('leagues are kept completely separate', async () => {
  const w = await world();
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const outsider = admin.createUser(w.db, { leagueId: otherLeague, email: 'zed@example.com', name: 'Zed', role: 'referee', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');

  assert.equal((await boss2.get('/api/games')).data.games.length, 0, 'cannot see another league\'s games');
  assert.equal((await boss2.get('/api/referees')).data.referees.length, 1);
  assert.equal((await boss2.get(`/api/slots/${w.slot(0).id}/candidates`)).status, 404);
  assert.equal((await boss2.post(`/api/slots/${w.slot(0).id}/offer`, { userId: outsider })).status, 404);
  assert.equal((await boss2.post(`/api/slots/${w.slot(0).id}/clear`)).status, 404);
  assert.equal((await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: outsider })).status, 404, 'cannot offer to someone in another league');
  await w.close();
});

test('responses to bad input are clear errors, never crashes', async () => {
  const w = await world();
  assert.equal((await w.boss.post('/api/slots/abc/offer', {})).status, 404);
  assert.equal((await w.boss.post('/api/slots/9999/offer', { userId: 1 })).status, 404);
  assert.equal((await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: 'one' })).status, 400);
  const b = browser(w.base);
  await b.call('POST', '/api/login', { email: 'boss@example.com', password: PASSWORD });
  assert.equal((await b.call('POST', '/api/games', undefined, { rawBody: '{not json' })).status, 400);
  assert.equal((await b.call('POST', '/api/games', undefined, { rawBody: '[]' })).status, 400);
  assert.equal((await b.call('POST', '/api/games', undefined, { rawBody: 'x'.repeat(200000) })).status, 413);
  const wrongType = await fetch(`${w.base}/api/games`, { method: 'POST', headers: { 'X-Whistle': '1', 'Content-Type': 'text/plain' }, body: 'hi' });
  assert.equal(wrongType.status, 401, 'signed-out check comes first');
  await w.close();
});

test('security headers are sent', async () => {
  const w = await world();
  const r = await browser(w.base).call('GET', '/login');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  await w.close();
});

/* ---------- league settings: game length and pay ---------- */

test('each league sets its own game length and pay, and only its assignor can change them', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  const before = (await w.boss.get('/api/settings')).data.settings;
  assert.deepEqual(before, { gameLength: 90, arriveEarly: 30, fees: { CR: 85, AR1: 60, AR2: 70 } }, 'new leagues start with the defaults');
  assert.equal((await alex.get('/api/settings')).status, 200, 'referees can read them');
  assert.equal((await alex.put('/api/settings', { gameLength: 60, fees: { CR: 1, AR1: 1, AR2: 1 } })).status, 403, 'referees cannot change them');

  for (const bad of [
    { gameLength: 10, fees: { CR: 85, AR1: 60, AR2: 70 } },
    { gameLength: 93, fees: { CR: 85, AR1: 60, AR2: 70 } },
    { gameLength: 90, fees: { CR: -1, AR1: 60, AR2: 70 } },
    { gameLength: 90, fees: { CR: 85.5, AR1: 60, AR2: 70 } },
    { gameLength: 90, fees: { CR: 5000, AR1: 60, AR2: 70 } },
    { gameLength: 90, fees: { CR: 85 } },
    { gameLength: '90', fees: { CR: 85, AR1: 60, AR2: 70 } },
    { gameLength: 90 },
  ]) assert.equal((await w.boss.put('/api/settings', bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual((await w.boss.get('/api/settings')).data.settings, before, 'bad input changes nothing');

  const saved = await w.boss.put('/api/settings', { gameLength: 60, arriveEarly: 30, fees: { CR: 100, AR1: 75, AR2: 80 } });
  assert.equal(saved.status, 200);
  assert.deepEqual((await alex.get('/api/settings')).data.settings, { gameLength: 60, arriveEarly: 30, fees: { CR: 100, AR1: 75, AR2: 80 } });
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].fee, 100, 'open slots show the new pay');
  assert.equal((await w.boss.get(`/api/slots/${w.slot(0).id}/candidates`)).data.slot.fee, 100);
  await w.close();
});

test('a referee keeps the pay they were offered, even if the league changes pay later', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await w.boss.put('/api/settings', { gameLength: 90, fees: { CR: 120, AR1: 60, AR2: 70 } });
  assert.equal((await alex.get('/api/my/games')).data.games[0].slots[0].fee, 85, 'offered at 85, still 85');
  await alex.post(`/api/slots/${w.slot(0).id}/respond`, { answer: 'accept' });
  assert.equal((await alex.get('/api/my/games')).data.games[0].slots[0].fee, 85, 'confirmed at 85');
  await w.boss.post(`/api/slots/${w.slot(0).id}/clear`);
  const undo = await w.boss.post(`/api/slots/${w.slot(0).id}/undo`);
  assert.equal(undo.status, 200);
  assert.equal((await alex.get('/api/my/games')).data.games[0].slots[0].fee, 85, 'undoing a removal restores the original pay');
  await w.boss.post(`/api/slots/${w.slot(0).id}/clear`);
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.dana });
  const dana = await w.login('dana@example.com');
  assert.equal((await dana.get('/api/my/games')).data.games[0].slots[0].fee, 120, 'a new offer uses the new pay');
  await w.close();
});

test('game length changes which games clash', async () => {
  const w = await world();
  const second = await w.boss.post('/api/games', { home: 'A', away: 'B', date: '2026-12-05', start: 1040, venue: 'Cal Expo' }); // 50 minutes after the first
  const slotId = second.data.game.slots[0].id;
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  assert.equal((await w.boss.post(`/api/slots/${slotId}/offer`, { userId: w.people.alex })).status, 409, 'clash with 90-minute games');
  await w.boss.put('/api/settings', { gameLength: 45, fees: { CR: 85, AR1: 60, AR2: 70 } });
  assert.equal((await w.boss.post(`/api/slots/${slotId}/offer`, { userId: w.people.alex })).status, 200, 'no clash with 45-minute games');
  await w.boss.put('/api/settings', { gameLength: 120, fees: { CR: 85, AR1: 60, AR2: 70 } });
  const flagged = (await w.boss.get('/api/games')).data.games.flatMap((g) => g.slots).filter((s) => s.conflict);
  assert.ok(flagged.length >= 1, 'a longer game length shows clashes that were not there before');
  await w.close();
});

test('league settings are separate for each league', async () => {
  const w = await world();
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  await boss2.put('/api/settings', { gameLength: 40, fees: { CR: 10, AR1: 10, AR2: 10 } });
  assert.deepEqual((await w.boss.get('/api/settings')).data.settings, { gameLength: 90, arriveEarly: 30, fees: { CR: 85, AR1: 60, AR2: 70 } }, 'the other league cannot change ours');
  assert.equal((await boss2.get('/api/settings')).data.settings.gameLength, 40);
  await w.close();
});

/* ---------- assignorship can only be moved by the Whistle team ---------- */

test('customers cannot create assignors or change roles from the website', async () => {
  const w = await world();
  for (const role of ['assignor', 'admin']) {
    assert.equal((await w.boss.post('/api/invites', { email: 'new@example.com', name: 'New', role })).status, 403);
  }
  assert.equal(w.db.prepare('SELECT COUNT(*) n FROM invites').get().n, 0);
  for (const [method, url] of [['PUT', '/api/users/1'], ['POST', '/api/transfer'], ['POST', '/api/assignor'], ['PUT', '/api/me']]) {
    const b = browser(w.base);
    await b.call('POST', '/api/login', { email: 'boss@example.com', password: PASSWORD });
    assert.ok([404, 405].includes((await b.call(method, url, {})).status), `${method} ${url} does not exist`);
  }
  await w.close();
});

test('the Whistle team can transfer assignorship from the command line', async () => {
  const w = await world();
  const bossOld = browser(w.base);
  await bossOld.call('POST', '/api/login', { email: 'boss@example.com', password: PASSWORD });
  const result = admin.transferAssignor(w.db, { fromEmail: 'boss@example.com', toEmail: 'ALEX@example.com' });
  assert.deepEqual(result, { from: 'boss@example.com', to: 'alex@example.com' });
  assert.equal((await bossOld.call('GET', '/api/me')).status, 401, 'everyone involved is signed out');
  const newBoss = await w.login('alex@example.com');
  assert.equal((await newBoss.get('/api/games')).status, 200, 'the new assignor has assignor powers');
  const oldBoss = await w.login('boss@example.com');
  assert.equal((await oldBoss.get('/api/games')).status, 403, 'the old assignor no longer does');
  assert.equal((await oldBoss.get('/api/my/games')).status, 200, 'and is now a referee');
  await w.close();
});

test('a transfer is refused when it would break the rules', async () => {
  const w = await world();
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'zed@example.com', name: 'Zed', role: 'referee', password: PASSWORD });
  const t = (fromEmail, toEmail) => admin.transferAssignor(w.db, { fromEmail, toEmail });
  assert.throws(() => t('boss@example.com', 'zed@example.com'), /same league/, 'never across leagues');
  assert.throws(() => t('boss@example.com', 'nobody@example.com'), /needs an account/);
  assert.throws(() => t('alex@example.com', 'dana@example.com'), /current assignor/, 'the sender must be the assignor');
  assert.throws(() => t('boss@example.com', 'boss@example.com'), /same account/);
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  assert.throws(() => t('boss@example.com', 'alex@example.com'), /offered or confirmed/, 'a referee with games must hand them off first');
  assert.equal(w.db.prepare(`SELECT role FROM users WHERE email = 'boss@example.com'`).get().role, 'assignor', 'a refused transfer changes nothing');
  await w.close();
});

/* ---------- email ---------- */

test('offers are emailed to the referee, and a broken email service never blocks the offer', async () => {
  const w = await world();
  assert.equal((await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex })).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const email = w.sent.find((m) => m.to === 'alex@example.com');
  assert.ok(email, 'the referee got an email');
  assert.match(email.subject, /Game offer: Surf vs Legacy/);
  assert.match(email.text, /Pay: \$85/);
  assert.match(email.text, /http:\/\/test\/home/);
  assert.match(email.text, /http:\/\/test\/offer\/[A-Za-z0-9_-]+/, 'the email has an Accept / Decline link');

  const realLog = console.error;
  console.error = () => {};
  const originalSend = w.sent.push;
  w.sent.push = () => { throw new Error('email service down'); }; // makes the pretend mailer fail
  const offer = await w.boss.post(`/api/slots/${w.slot(1).id}/offer`, { userId: w.people.dana });
  const invite = await w.boss.post('/api/invites', { email: 'newbie@example.com', name: 'Newbie' });
  w.sent.push = originalSend;
  console.error = realLog;
  assert.equal(offer.status, 200, 'the offer still goes through');
  assert.equal(invite.status, 201, 'the invitation is still created');
  assert.equal(invite.data.emailSent, false);
  assert.match(invite.data.devLink, /\/invite\//, 'the assignor is shown the link to pass on by hand');
  await w.close();
});

test('the email service driver sends the right request and reports failures', async () => {
  const calls = [];
  const fetchFn = async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, json: async () => ({}) }; };
  const mailer = createMailer({ driver: 'resend', apiKey: 'test-key', from: 'Whistle <hello@example.com>', replyTo: 'help@example.com', fetchFn });
  assert.equal(mailer.delivers, true);
  const realLog = console.log;
  console.log = () => {};
  await mailer.send({ to: 'a@example.com', subject: 'Hello\r\nBcc: evil@example.com', text: 'Body' });
  console.log = realLog;
  const sentBody = JSON.parse(calls[0].options.body);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-key');
  assert.deepEqual(sentBody.to, ['a@example.com']);
  assert.equal(sentBody.from, 'Whistle <hello@example.com>');
  assert.equal(sentBody.reply_to, 'help@example.com');
  assert.ok(!/[\r\n]/.test(sentBody.subject), 'a subject can never smuggle in extra email headers');

  const refusing = createMailer({ driver: 'resend', apiKey: 'k', from: 'x@example.com', fetchFn: async () => ({ ok: false, status: 403, json: async () => ({ message: 'domain not verified' }) }) });
  await assert.rejects(refusing.send({ to: 'a@example.com', subject: 's', text: 't' }), /403: domain not verified/);
  assert.throws(() => createMailer({ driver: 'resend', from: 'x@example.com' }), /RESEND_API_KEY/);
  assert.throws(() => createMailer({ driver: 'resend', apiKey: 'k' }), /MAIL_FROM/);
  assert.throws(() => createMailer({ driver: 'carrier-pigeon' }), /Unknown mail driver/);
  assert.match(offerEmail({ name: 'A', assignorName: 'B', leagueName: 'L', game: { date: '2026-12-05', start_min: 990, home: 'H', away: 'W', venue: 'V', field: '' }, role: 'CR', fee: 85, link: 'x' }).text, /4:30 PM/);
});

/* ---------- referees page: edit, deactivate, password reset ---------- */
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));
const resetToken = (message) => message.text.match(/\/reset\/(\S+)/)[1];

test('a referee\'s personal details are theirs alone; the assignor can only rate and mark the license checked', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  const mine = await alex.put('/api/my/profile', { name: 'Alex Morgan', level: 'State', phone: '(916) 555-0100', address: '12 Oak St, Sacramento' });
  assert.equal(mine.status, 200);
  assert.deepEqual([mine.data.profile.name, mine.data.profile.level, mine.data.profile.phone], ['Alex Morgan', 'State', '(916) 555-0100']);
  const row = (await w.boss.get('/api/referees')).data.referees.find((r) => r.id === w.people.alex);
  assert.deepEqual([row.name, row.level, row.phone, row.address], ['Alex Morgan', 'State', '(916) 555-0100', '12 Oak St, Sacramento'], 'the assignor sees what the referee entered');
  assert.equal((await alex.put('/api/my/profile', { name: '' })).status, 400, 'a name is required');
  assert.equal((await alex.put('/api/my/profile', { phone: '<script>' })).status, 400, 'phone numbers are checked');
  assert.equal((await alex.put('/api/my/profile', { level: 'Super' })).status, 400);
  assert.equal((await alex.put('/api/my/profile', { ussfId: '12ab' })).status, 400);

  // the assignor cannot change any of it, however it is sent
  const edit = (body) => w.boss.put(`/api/referees/${w.people.alex}`, body);
  for (const body of [{ name: 'Alex M' }, { phone: '1' }, { address: 'Elsewhere' }, { level: 'FIFA' }, { ussfId: '20001234567890' }, { name: 'Alex Morgan', phone: '555' }]) {
    assert.equal((await edit(body)).status, 403, JSON.stringify(body));
  }
  const after = (await w.boss.get('/api/referees')).data.referees.find((r) => r.id === w.people.alex);
  assert.deepEqual([after.name, after.level, after.phone, after.address], [row.name, row.level, row.phone, row.address], 'nothing changed');
  assert.equal((await edit({ name: 'Alex Morgan', level: 'State', phone: '(916) 555-0100', address: '12 Oak St, Sacramento', rating: 200 })).status, 200, 'resending the same values is harmless');
  assert.equal((await edit({ rating: 250 })).data.referee.rating, 250, 'the rating is the assignor\'s');
  assert.equal((await w.boss.put(`/api/referees/${w.people.assignor}`, { rating: 100 })).status, 404, 'an assignor is not edited here');
  assert.equal((await alex.put(`/api/referees/${w.people.dana}`, { rating: 100 })).status, 403, 'referees cannot rate anyone');
  assert.equal((await w.boss.get('/api/my/profile')).status, 403, 'assignors have no referee profile');
  await w.close();
});

test('deactivating a referee: blocked while they hold games, then signs them out and keeps them from being offered games', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  const refused = await w.boss.post(`/api/referees/${w.people.alex}/deactivate`);
  assert.equal(refused.status, 409);
  assert.match(refused.data.error, /1 offered or confirmed game/);
  assert.equal((await w.boss.get('/api/referees')).data.referees.find((r) => r.id === w.people.alex).holds, 1);
  await w.boss.post(`/api/slots/${w.slot(0).id}/clear`);

  assert.equal((await w.boss.post(`/api/referees/${w.people.alex}/deactivate`)).status, 200);
  assert.equal((await alex.get('/api/me')).status, 401, 'their open session is ended');
  const again = browser(w.base);
  assert.equal((await again.call('POST', '/api/login', { email: 'alex@example.com', password: PASSWORD })).status, 401, 'they cannot sign in');
  const candidates = (await w.boss.get(`/api/slots/${w.slot(0).id}/candidates`)).data.candidates;
  assert.ok(!candidates.some((c) => c.id === w.people.alex), 'not offered games');
  assert.equal((await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex })).status, 404);
  assert.equal((await w.boss.post(`/api/referees/${w.people.alex}/reset-link`)).status, 409, 'no reset link for an inactive referee');

  assert.equal((await w.boss.post(`/api/referees/${w.people.alex}/reactivate`)).data.referee.active, true);
  assert.equal((await w.login('alex@example.com')) !== undefined, true, 'they can sign in again');
  await w.close();
});

test('the assignor can send a reset link; it works once, signs old sessions out and expires', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  const sent = await w.boss.post(`/api/referees/${w.people.alex}/reset-link`);
  assert.equal(sent.status, 200);
  assert.equal(sent.data.emailSent, false, 'the test mailer does not deliver, so the link is shown to the assignor');
  assert.match(sent.data.devLink, /^http:\/\/test\/reset\//);
  const message = w.sent.at(-1);
  assert.equal(message.to, 'alex@example.com');
  const token = resetToken(message);
  assert.equal(sent.data.devLink, `http://test/reset/${token}`);

  const anon = api(browser(w.base));
  assert.equal((await anon.get(`/api/password-reset/${token}`)).data.email, 'alex@example.com');
  assert.equal((await anon.post(`/api/password-reset/${token}`, { password: 'short' })).status, 400, 'weak passwords are refused');
  assert.equal((await anon.post(`/api/password-reset/${token}`, { password: 'a brand new password' })).status, 200);
  assert.equal((await anon.post(`/api/password-reset/${token}`, { password: 'another new password' })).status, 404, 'a link works once');
  assert.equal((await alex.get('/api/me')).status, 401, 'old sessions are signed out');
  const old = browser(w.base);
  assert.equal((await old.call('POST', '/api/login', { email: 'alex@example.com', password: PASSWORD })).status, 401, 'the old password stops working');
  assert.equal((await old.call('POST', '/api/login', { email: 'alex@example.com', password: 'a brand new password' })).status, 200);

  await w.boss.post(`/api/referees/${w.people.dana}/reset-link`);
  const late = resetToken(w.sent.at(-1));
  w.clock.t += 61 * 60000;
  assert.equal((await anon.get(`/api/password-reset/${late}`)).status, 404, 'links expire after an hour');
  assert.equal((await anon.get('/api/password-reset/not-a-real-token')).status, 404);
  assert.equal((await w.boss.post(`/api/referees/${w.people.dana}/reset-link`)).status, 200);
  assert.notEqual(resetToken(w.sent.at(-1)), late, 'a new link replaces the old one');
  assert.equal((await anon.get(`/api/password-reset/${late}`)).status, 404);
  await w.close();
});

test('forgot password: same answer for everyone, email only to active accounts, and it is rate limited', async () => {
  const w = await world();
  const anon = api(browser(w.base));
  const known = await anon.post('/api/password-reset', { email: 'dana@example.com' });
  const unknown = await anon.post('/api/password-reset', { email: 'nobody@example.com' });
  assert.deepEqual([known.status, known.data], [unknown.status, unknown.data], 'no hint about who has an account');
  assert.ok(!JSON.stringify(known.data).includes('reset/'), 'the link is never in the answer');
  await tick();
  assert.deepEqual(w.sent.map((m) => m.to), ['dana@example.com'], 'only the real account is emailed');
  assert.match(w.sent[0].subject, /Reset your Whistle password/);

  await w.boss.post(`/api/referees/${w.people.alex}/deactivate`);
  const before = w.sent.length;
  await anon.post('/api/password-reset', { email: 'alex@example.com' });
  await tick();
  assert.equal(w.sent.length, before, 'inactive accounts get nothing');

  assert.equal((await anon.post('/api/password-reset', { email: 'dana@example.com' })).status, 200);
  assert.equal((await anon.post('/api/password-reset', { email: 'dana@example.com' })).status, 200);
  assert.equal((await anon.post('/api/password-reset', { email: 'dana@example.com' })).status, 429, 'at most 3 per hour for one email');
  const bad = await anon.post('/api/password-reset', { email: 'not an email' });
  assert.equal(bad.status, 400);
  await w.close();
});

test('the forgot and reset pages are reachable when signed out', async () => {
  const w = await world();
  const anon = browser(w.base);
  assert.equal((await anon.call('GET', '/forgot')).status, 200);
  assert.equal((await anon.call('GET', '/reset/abc_DEF-123')).status, 200);
  assert.equal((await anon.call('GET', '/reset/has%20space')).status, 404);
  await w.close();
});

/* ---------- Accept / Decline from the email link ---------- */
const offerToken = (message) => message.text.match(/\/offer\/([A-Za-z0-9_-]+)/)[1];

test('a referee can accept an offer from the email link, once, without signing in', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await tick();
  const token = offerToken(w.sent.find((m) => m.to === 'alex@example.com'));
  const anon = api(browser(w.base));

  assert.equal((await browser(w.base).call('GET', `/offer/${token}`)).status, 200, 'the page opens when signed out');
  const shown = await anon.get(`/api/offer-links/${token}`);
  assert.equal(shown.status, 200);
  assert.deepEqual([shown.data.offer.game.home, shown.data.offer.role, shown.data.offer.fee, shown.data.offer.conflict], ['Surf', 'CR', 85, '']);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].status, 'offered', 'just opening the link answers nothing');

  assert.equal((await anon.post(`/api/offer-links/${token}`, { answer: 'maybe' })).status, 400);
  assert.equal((await anon.post(`/api/offer-links/${token}`, { answer: 'accept' })).data.slot.status, 'confirmed');
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].status, 'confirmed');
  assert.equal((await anon.post(`/api/offer-links/${token}`, { answer: 'decline' })).status, 404, 'the link works once');
  assert.equal((await anon.get(`/api/offer-links/${token}`)).status, 404);
  await w.close();
});

test('declining from the email link frees the slot; a withdrawn, moved or expired offer link stops working', async () => {
  const w = await world();
  const anon = api(browser(w.base));
  const send = async (n, who, address) => {
    await w.boss.post(`/api/slots/${w.slot(n).id}/offer`, { userId: who });
    await tick();
    return offerToken(w.sent.filter((m) => m.to === address).at(-1));
  };
  const declined = await send(0, w.people.alex, 'alex@example.com');
  assert.equal((await anon.post(`/api/offer-links/${declined}`, { answer: 'decline' })).data.slot.status, 'open');
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].ref, null);

  const withdrawn = await send(1, w.people.dana, 'dana@example.com');
  await w.boss.post(`/api/slots/${w.slot(1).id}/clear`);
  assert.equal((await anon.get(`/api/offer-links/${withdrawn}`)).status, 404, 'withdrawing the offer kills the link');

  const first = await send(0, w.people.alex, 'alex@example.com');
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.dana });
  assert.equal((await anon.get(`/api/offer-links/${first}`)).status, 404, 'moving the offer to someone else kills the old link');

  const late = await send(2, w.people.alex, 'alex@example.com');
  w.clock.t += 8 * 86400000;
  assert.equal((await anon.get(`/api/offer-links/${late}`)).status, 404, 'links expire after 7 days');
  assert.equal((await anon.get('/api/offer-links/not-a-token')).status, 404);
  await w.close();
});

test('an email link cannot accept a clashing game, and stops working for a deactivated referee', async () => {
  const w = await world();
  const anon = api(browser(w.base));
  const alex = await w.login('alex@example.com');
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await tick();
  const token = offerToken(w.sent.find((m) => m.to === 'alex@example.com'));
  await alex.put('/api/availability/2026-12-05', { status: 'out' });
  const shown = await anon.get(`/api/offer-links/${token}`);
  assert.ok(shown.data.offer.conflict, 'the page warns about the clash');
  assert.equal((await anon.post(`/api/offer-links/${token}`, { answer: 'accept' })).status, 409);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].status, 'offered', 'nothing changed');

  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  assert.equal((await boss2.get('/api/games')).data.games.length, 0, 'the other league sees nothing of it');
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM offer_links').get().n, 1, 'one link, for one offer');

  w.db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(w.people.alex);
  assert.equal((await anon.get(`/api/offer-links/${token}`)).status, 404);
  await w.close();
});

/* ---------- schedule import ---------- */
const SCHEDULE = [
  'Date,Time,Home team,Away team,Venue,Field,Age group',
  '12/12/2026,9:00 AM,Harbor FC,Summit,Cal Expo,Field 1,U12',
  '12/12/2026,10:30 AM,Oak,Pine,Cal Expo,Field 2,U14',
  '12/5/2026,4:30 PM,Surf,Legacy,Cal Expo,Field 3,U19',
  'not a date,10:30 AM,Oak,Pine,Cal Expo,,',
  '12/12/2026,9:00 AM,harbor fc,SUMMIT,cal expo,Field 1,U12',
].join('\n');

test('importing a schedule previews every row first, then adds only the good ones, each with three open slots', async () => {
  const w = await world();
  const preview = await w.boss.post('/api/games/import/preview', { csv: SCHEDULE });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data.rows.map((r) => r.status), ['ok', 'ok', 'duplicate', 'error', 'duplicate']);
  assert.match(preview.data.rows[2].error, /Already in your schedule/, 'the game made by the test setup is already there');
  assert.match(preview.data.rows[4].error, /twice in this file/, 'case does not hide a repeat');
  assert.deepEqual(preview.data.summary, { ok: 2, duplicates: 2, errors: 1 });
  assert.equal((await w.boss.get('/api/games')).data.games.length, 1, 'a preview adds nothing');

  const done = await w.boss.post('/api/games/import', { csv: SCHEDULE });
  assert.equal(done.status, 201);
  assert.equal(done.data.imported, 2);
  const games = (await w.boss.get('/api/games')).data.games;
  assert.equal(games.length, 3);
  const added = games.find((g) => g.home === 'Harbor FC');
  assert.deepEqual([added.date, added.start, added.venue, added.level], ['2026-12-12', 540, 'Cal Expo', 'U12']);
  assert.deepEqual(added.slots.map((s) => [s.role, s.status, s.fee]), [['CR', 'open', 85], ['AR1', 'open', 60], ['AR2', 'open', 70]]);
  assert.equal((await w.boss.post('/api/games/import', { csv: SCHEDULE })).data.imported, 0, 'importing the same file again adds nothing');
  assert.equal((await w.boss.get('/api/games')).data.games.length, 3);
  await w.close();
});

test('importing is for assignors only, rejects unusable files, and never reaches another league', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.post('/api/games/import', { csv: SCHEDULE })).status, 403, 'referees cannot import');
  assert.equal((await alex.post('/api/games/import/preview', { csv: SCHEDULE })).status, 403);
  assert.equal((await api(browser(w.base)).post('/api/games/import', { csv: SCHEDULE })).status, 401);
  assert.equal((await w.boss.post('/api/games/import', {})).status, 400, 'no file');
  assert.equal((await w.boss.post('/api/games/import', { csv: 'Date,Time\n1,2' })).status, 400, 'missing columns');
  assert.equal((await w.boss.post('/api/games/import/preview', { csv: 42 })).status, 400);

  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  const theirs = await boss2.post('/api/games/import', { csv: SCHEDULE });
  assert.equal(theirs.data.imported, 3, 'the same games are new to them: our games do not count as theirs');
  assert.equal((await w.boss.get('/api/games')).data.games.length, 1, 'their import did not touch our league');
  assert.equal((await boss2.get('/api/games')).data.games.length, 3);
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM games WHERE league_id = ?').get(w.leagueId).n, 1);
  await w.close();
});

/* ---------- editing games, referee details, batch unassign, files ---------- */
const GAME = { home: 'Surf', away: 'Legacy', date: '2026-12-05', start: 990, venue: 'Cal Expo', field: 'Field 3', level: 'U19' };
const second = async (w, extra = {}) => (await w.boss.post('/api/games', { ...GAME, home: 'Oak', away: 'Pine', date: '2026-12-12', start: 540, ...extra })).data.game;

test('an assignor can edit a game and keep its referees; bad edits are refused; referees cannot edit', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  const edited = await w.boss.put(`/api/games/${w.game.id}`, { ...GAME, home: 'Surf FC', venue: 'River Park', field: 'Field 9', start: 600, miles: 12, date: '2026-12-06' });
  assert.equal(edited.status, 200);
  const g = edited.data.game;
  assert.deepEqual([g.home, g.venue, g.field, g.start, g.miles, g.date], ['Surf FC', 'River Park', 'Field 9', 600, 12, '2026-12-06']);
  assert.equal(g.slots[0].ref.name, 'Alex M', 'the referee stays on the game');
  assert.equal(g.slots.length, 3);
  assert.equal((await w.boss.put(`/api/games/${w.game.id}`, { ...GAME, date: 'soon' })).status, 400);
  assert.equal((await w.boss.put(`/api/games/${w.game.id}`, { ...GAME, home: '' })).status, 400);
  assert.equal((await w.boss.put(`/api/games/${w.game.id}`, { ...GAME, start: 2000 })).status, 400);
  assert.equal((await w.boss.put('/api/games/999999', GAME)).status, 404);
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.put(`/api/games/${w.game.id}`, GAME)).status, 403);

  // moving it onto a time that clashes with another of Alex's games shows up as a conflict
  const other = await second(w, { date: '2026-12-12', start: 540 });
  assert.equal((await w.boss.post(`/api/slots/${other.slots[0].id}/offer`, { userId: w.people.alex })).status, 200);
  assert.equal((await w.boss.put(`/api/games/${w.game.id}`, { ...GAME, date: '2026-12-12', start: 570 })).status, 200, 'the edit is allowed');
  const games = (await w.boss.get('/api/games')).data.games;
  assert.ok(games.flatMap((x) => x.slots).some((s) => s.conflict), 'a clash is reported, not hidden');
  await w.close();
});

test('a game can be deleted only when no referee is on it, and only in its own league', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  const refused = await w.boss.del(`/api/games/${w.game.id}`);
  assert.equal(refused.status, 409);
  assert.match(refused.data.error, /Unassign/);
  await w.boss.post(`/api/slots/${w.slot(0).id}/clear`);

  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  assert.equal((await boss2.del(`/api/games/${w.game.id}`)).status, 404, 'another league cannot delete our game');
  assert.equal((await boss2.put(`/api/games/${w.game.id}`, GAME)).status, 404, 'or edit it');
  assert.equal((await w.boss.del(`/api/games/${w.game.id}`)).status, 200);
  assert.equal((await w.boss.get('/api/games')).data.games.length, 0);
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM slots').get().n, 0, 'its slots go with it');
  await w.close();
});

test('the assignor sees a referee\'s details and upcoming games, and can unassign one game or several', async () => {
  const w = await world();
  await (await w.login('alex@example.com')).put('/api/my/profile', { level: 'State', phone: '916 555 0100', address: '12 Oak St, Sacramento' });
  const later = await second(w);
  const past = await second(w, { date: '2026-11-20', start: 600 }); // before the pretend "today" of 2026-12-01
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await w.boss.post(`/api/slots/${later.slots[1].id}/offer`, { userId: w.people.alex });
  await w.boss.post(`/api/slots/${past.slots[0].id}/offer`, { userId: w.people.alex });
  await w.boss.post(`/api/slots/${later.slots[0].id}/offer`, { userId: w.people.dana });

  const detail = await w.boss.get(`/api/referees/${w.people.alex}`);
  assert.equal(detail.status, 200);
  assert.deepEqual([detail.data.referee.address, detail.data.referee.phone, detail.data.referee.email], ['12 Oak St, Sacramento', '916 555 0100', 'alex@example.com']);
  assert.deepEqual(detail.data.assignments.map((a) => [a.date, a.role, a.status]), [['2026-12-05', 'CR', 'offered'], ['2026-12-12', 'AR1', 'offered']],
    'future games only, in date order, only this referee\'s');

  const ids = detail.data.assignments.map((a) => a.slotId);
  assert.equal((await w.boss.post('/api/slots/clear-many', { slotIds: [] })).status, 400);
  assert.equal((await w.boss.post('/api/slots/clear-many', { slotIds: ['x'] })).status, 400);
  const done = await w.boss.post('/api/slots/clear-many', { slotIds: ids });
  assert.equal(done.data.cleared, 2);
  assert.equal((await w.boss.get(`/api/referees/${w.people.alex}`)).data.assignments.length, 0);
  const games = (await w.boss.get('/api/games')).data.games;
  const dana = games.flatMap((g) => g.slots).find((s) => s.ref && s.ref.name === 'Dana L');
  assert.ok(dana, 'someone else\'s assignment is untouched');
  assert.ok(games.flatMap((g) => g.slots).filter((s) => ids.includes(s.id)).every((s) => s.status === 'open' && !s.ref && s.fee > 0), 'cleared slots are open again');
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM offer_links WHERE slot_id IN (?, ?)').get(...ids).n, 0, 'their email links stop working');
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.get(`/api/referees/${w.people.dana}`)).status, 403, 'referees cannot read each other');
  assert.equal((await alex.post('/api/slots/clear-many', { slotIds: [dana.id] })).status, 403, 'or unassign anyone');
  await w.close();
});

test('referee details and batch unassign never reach another league', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const zed = admin.createUser(w.db, { leagueId: otherLeague, email: 'zed@example.com', name: 'Zed', role: 'referee', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  assert.equal((await boss2.get(`/api/referees/${w.people.alex}`)).status, 404, 'cannot read our referee');
  assert.equal((await w.boss.get(`/api/referees/${zed}`)).status, 404, 'we cannot read theirs');
  const attempt = await boss2.post('/api/slots/clear-many', { slotIds: [w.slot(0).id] });
  assert.equal(attempt.status, 404, 'cannot unassign our slot');
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].status, 'offered', 'nothing changed');
  // a batch with one foreign slot changes nothing at all
  const mine = await w.boss.post('/api/slots/clear-many', { slotIds: [w.slot(0).id] });
  assert.equal(mine.data.cleared, 1);
  await w.boss.post(`/api/slots/${w.slot(1).id}/offer`, { userId: w.people.dana });
  const theirs = await boss2.post('/api/games', GAME);
  const mixed = await w.boss.post('/api/slots/clear-many', { slotIds: [w.slot(1).id, theirs.data.game.slots[0].id] });
  assert.equal(mixed.status, 404);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[1].status, 'offered', 'the all-or-nothing batch left our slot alone');
  await w.close();
});

test('Files: every league gets the referee rating guide, assignors can read and edit their own copy, others cannot', async () => {
  const w = await world();
  const list = (await w.boss.get('/api/files')).data.files;
  assert.deepEqual(list.map((f) => f.slug), ['referee-rating-guide']);
  const file = (await w.boss.get('/api/files/referee-rating-guide')).data.file;
  for (const part of ['100', '150', '200', '250', '300', '350', '400', 'shortlist', 'ECNL-RL', 'U12']) assert.ok(file.body.includes(part), part);

  const saved = await w.boss.put('/api/files/referee-rating-guide', { body: '# My version\n\n- 100: my best' });
  assert.equal(saved.status, 200);
  assert.match((await w.boss.get('/api/files/referee-rating-guide')).data.file.body, /My version/);
  assert.equal((await w.boss.put('/api/files/referee-rating-guide', { body: '  ' })).status, 400);
  assert.equal((await w.boss.get('/api/files/nope')).status, 404);

  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  const theirs = (await boss2.get('/api/files/referee-rating-guide')).data.file;
  assert.ok(theirs.body.includes('Referee rating guide'), 'their copy is the original');
  assert.ok(!theirs.body.includes('My version'), 'our edit did not reach them');
  await boss2.put('/api/files/referee-rating-guide', { body: 'Their notes' });
  assert.match((await w.boss.get('/api/files/referee-rating-guide')).data.file.body, /My version/, 'and theirs did not reach us');

  const alex = await w.login('alex@example.com');
  assert.equal((await alex.get('/api/files')).status, 403, 'referees cannot open files');
  assert.equal((await alex.put('/api/files/referee-rating-guide', { body: 'x' })).status, 403);
  assert.equal((await browser(w.base).call('GET', '/files')).headers.get('location'), '/login', 'the page needs sign-in');
  await w.close();
});

/* ---------- emails about unassigning and changed games ---------- */
const mailTo = (w, address) => w.sent.filter((m) => m.to === address);

test('a referee is emailed when they are taken off a game, and only them', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await w.boss.post(`/api/slots/${w.slot(1).id}/offer`, { userId: w.people.dana });
  await tick();
  w.sent.length = 0;

  await w.boss.post(`/api/slots/${w.slot(0).id}/clear`);
  await tick();
  assert.equal(w.sent.length, 1);
  const note = w.sent[0];
  assert.equal(note.to, 'alex@example.com');
  assert.match(note.subject, /taken off a game: Surf vs Legacy/);
  assert.match(note.text, /withdrew the offer/, 'an offer that was not accepted yet is described as withdrawn');
  assert.match(note.text, /Saturday, December 5 at 4:30 PM/);
  assert.match(note.text, /Cal Expo, Field 3/);

  // a confirmed referee is "taken off"
  const dana = await w.login('dana@example.com');
  await dana.post(`/api/slots/${w.slot(1).id}/respond`, { answer: 'accept' });
  w.sent.length = 0;
  await w.boss.post(`/api/slots/${w.slot(1).id}/clear`);
  await tick();
  assert.match(w.sent[0].text, /took you off/);

  // clearing an empty slot, or a referee declining by themselves, sends nothing
  w.sent.length = 0;
  await w.boss.post(`/api/slots/${w.slot(2).id}/clear`);
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  const alex = await w.login('alex@example.com');
  await tick();
  w.sent.length = 0;
  await alex.post(`/api/slots/${w.slot(0).id}/respond`, { answer: 'decline' });
  await tick();
  assert.equal(w.sent.length, 0, 'no email when the referee did it themselves');
  await w.close();
});

test('batch unassign emails each referee once per game, after the change is saved', async () => {
  const w = await world();
  const later = await second(w);
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await w.boss.post(`/api/slots/${later.slots[0].id}/offer`, { userId: w.people.alex });
  await tick();
  w.sent.length = 0;
  const done = await w.boss.post('/api/slots/clear-many', { slotIds: [w.slot(0).id, later.slots[0].id, w.slot(2).id] });
  assert.equal(done.data.cleared, 2);
  await tick();
  assert.equal(mailTo(w, 'alex@example.com').length, 2, 'one email for each game');
  assert.equal(w.sent.length, 2, 'nothing for the empty slot');

  // a batch that fails (a slot from another league) changes nothing and sends nothing
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  const theirs = (await boss2.post('/api/games', GAME)).data.game;
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await tick();
  w.sent.length = 0;
  assert.equal((await w.boss.post('/api/slots/clear-many', { slotIds: [w.slot(0).id, theirs.slots[0].id] })).status, 404);
  await tick();
  assert.equal(w.sent.length, 0);
  await w.close();
});

test('referees on a game are emailed when its teams, date, time or place change, but not for small edits', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await w.boss.post(`/api/slots/${w.slot(1).id}/offer`, { userId: w.people.dana });
  const dana = await w.login('dana@example.com');
  await dana.post(`/api/slots/${w.slot(1).id}/respond`, { answer: 'accept' });
  await tick();
  w.sent.length = 0;

  await w.boss.put(`/api/games/${w.game.id}`, { ...GAME, level: 'U17', miles: 30 });
  await tick();
  assert.equal(w.sent.length, 0, 'changing only the level or miles sends nothing');

  const edited = await w.boss.put(`/api/games/${w.game.id}`, { ...GAME, start: 1080, venue: 'River Park', field: '' });
  assert.equal(edited.status, 200);
  await tick();
  assert.deepEqual(w.sent.map((m) => m.to).sort(), ['alex@example.com', 'dana@example.com'], 'both referees on the game, nobody else');
  const toAlex = mailTo(w, 'alex@example.com')[0];
  assert.match(toAlex.subject, /Game changed: Surf vs Legacy/);
  assert.match(toAlex.text, /Before:[\s\S]*4:30 PM[\s\S]*Cal Expo, Field 3/);
  assert.match(toAlex.text, /Now:[\s\S]*6:00 PM[\s\S]*River Park\n/);
  assert.match(toAlex.text, /Check the new details before you accept/, 'an offered referee is told to re-check');
  assert.match(mailTo(w, 'dana@example.com')[0].text, /are confirmed for[\s\S]*contact your assignor/, 'a confirmed referee is told who to contact');
  assert.match(toAlex.text, /http:\/\/test\/home/);

  w.sent.length = 0;
  await w.boss.put(`/api/games/${w.game.id}`, { ...GAME, start: 1080, venue: 'River Park', field: '' });
  await tick();
  assert.equal(w.sent.length, 0, 'saving with no real change sends nothing');
  await w.close();
});

test('replacing a referee tells the one who was replaced; undoing an unassign tells them they are back', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await tick();
  w.sent.length = 0;
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.dana });
  await tick();
  assert.deepEqual(w.sent.map((m) => m.to).sort(), ['alex@example.com', 'dana@example.com'], 'one email to each');
  assert.match(mailTo(w, 'alex@example.com')[0].subject, /taken off a game/);
  assert.match(mailTo(w, 'dana@example.com')[0].subject, /Game offer/);

  w.sent.length = 0;
  await w.boss.post(`/api/slots/${w.slot(0).id}/clear`);
  await tick();
  assert.match(mailTo(w, 'dana@example.com')[0].subject, /taken off a game/);
  await w.boss.post(`/api/slots/${w.slot(0).id}/undo`);
  await tick();
  const back = mailTo(w, 'dana@example.com').at(-1);
  assert.match(back.subject, /Correction: you are still on Surf vs Legacy/);
  assert.match(back.text, /Ignore the earlier message/);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].ref.name, 'Dana L', 'and they really are back on it');
  await w.close();
});

test('a broken email service never stops unassigning or editing a game', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await w.boss.post(`/api/slots/${w.slot(1).id}/offer`, { userId: w.people.dana });
  await tick();
  const realLog = console.error;
  console.error = () => {};
  const originalPush = w.sent.push;
  w.sent.push = () => { throw new Error('email service down'); };
  const edit = await w.boss.put(`/api/games/${w.game.id}`, { ...GAME, start: 1000 });
  const clear = await w.boss.post(`/api/slots/${w.slot(0).id}/clear`);
  const many = await w.boss.post('/api/slots/clear-many', { slotIds: [w.slot(1).id] });
  await tick();
  w.sent.push = originalPush;
  console.error = realLog;
  assert.equal(edit.status, 200);
  assert.equal(clear.status, 200);
  assert.equal(many.data.cleared, 1);
  assert.ok((await w.boss.get('/api/games')).data.games[0].slots.every((s) => s.status === 'open'));
  await w.close();
});

/* ---------- ratings and suggested assignments ---------- */
async function rated(w, email, name, rating) {
  const refId = admin.createUser(w.db, { leagueId: w.leagueId, email, name, role: 'referee', password: PASSWORD });
  if (rating) assert.equal((await w.boss.put(`/api/referees/${refId}`, { name, rating })).status, 200);
  return refId;
}

test('only the assignor sets a rating, and it must be one of 100 to 400 or empty', async () => {
  const w = await world();
  const set = await w.boss.put(`/api/referees/${w.people.alex}`, { name: 'Alex M', rating: 150 });
  assert.equal(set.data.referee.rating, 150);
  assert.equal((await w.boss.get('/api/referees')).data.referees.find((r) => r.id === w.people.alex).rating, 150);
  assert.equal((await w.boss.put(`/api/referees/${w.people.alex}`, { name: 'Alex M' })).data.referee.rating, 150, 'leaving it out keeps it');
  for (const bad of [120, 50, 'high', 450, -1]) assert.equal((await w.boss.put(`/api/referees/${w.people.alex}`, { name: 'Alex M', rating: bad })).status, 400, String(bad));
  assert.equal((await w.boss.put(`/api/referees/${w.people.alex}`, { name: 'Alex M', rating: null })).data.referee.rating, null, 'empty clears it');
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.put(`/api/referees/${w.people.alex}`, { name: 'Alex M', rating: 100 })).status, 403, 'referees cannot rate themselves');
  await w.close();
});

test('the Assign list puts free, well-suited, better-rated referees first', async () => {
  const w = await world();
  const game = (await w.boss.post('/api/games', { ...GAME, level: 'U19 ECNL', date: '2026-12-12', start: 600 })).data.game;
  const r400 = await rated(w, 'r400@example.com', 'Rookie', 400);
  const r150 = await rated(w, 'r150@example.com', 'Chris', 150);
  const r100 = await rated(w, 'r100@example.com', 'Ace', 100);
  const r250 = await rated(w, 'r250@example.com', 'Mid', 250);
  const busy = await rated(w, 'busy@example.com', 'Busy', 100);
  const busyApi = await w.login('busy@example.com');
  await busyApi.put('/api/availability/2026-12-12', { status: 'out' });

  const list = (await w.boss.get(`/api/slots/${game.slots[0].id}/candidates`)).data;
  assert.deepEqual([list.game.age, list.game.top], [19, true]);
  const names = list.candidates.map((c) => `${c.name}:${c.fit}`);
  // free and suited first (Ace 100, Chris 150), then free but not suited (Mid 250, Rookie 400, unrated Alex/Dana), the unavailable last
  assert.deepEqual(names.slice(0, 2), ['Ace:fit', 'Chris:fit']);
  assert.ok(names.indexOf('Mid:no') < names.indexOf('Busy:fit'), 'a free referee who is not suited still comes before one who is unavailable');
  assert.equal(names.at(-1), 'Busy:fit');
  assert.ok(names.includes('Rookie:no') && names.includes('Alex M:unrated'));
  assert.ok(list.candidates.slice(0, 2).every((c) => !c.reason));
  void [r400, r150, r100, r250, busy];
  await w.close();
});

test('suggested assignments fill the biggest games first with the best suitable free referee, and offer nothing until applied', async () => {
  const w = await world();
  await w.boss.del(`/api/games/${w.game.id}`);
  const top = (await w.boss.post('/api/games', { ...GAME, home: 'Elite A', away: 'Elite B', level: 'U19 ECNL', date: '2026-12-12', start: 600 })).data.game;
  const small = (await w.boss.post('/api/games', { ...GAME, home: 'Tiny A', away: 'Tiny B', level: 'U12 Boys', date: '2026-12-12', start: 630 })).data.game;
  const past = (await w.boss.post('/api/games', { ...GAME, home: 'Old A', away: 'Old B', level: 'U12', date: '2026-11-20', start: 600 })).data.game;
  const r100 = await rated(w, 'r100@example.com', 'Ace', 100);
  const r150 = await rated(w, 'r150@example.com', 'Chris', 150);
  const r350 = await rated(w, 'r350@example.com', 'Newer', 350);
  const r400 = await rated(w, 'r400@example.com', 'Rookie', 400);

  const result = (await w.boss.post('/api/assign/suggest')).data;
  const pick = (slot) => result.picks.find((p) => p.slotId === slot.id);
  assert.equal(pick(top.slots[0]).userId, r100, 'the best referee takes the top game as Center');
  assert.equal(pick(top.slots[1]).userId, r150, 'then the next best as AR');
  assert.equal(pick(top.slots[2]), undefined, 'nobody suits the third top-league slot');
  assert.equal(pick(small.slots[0]).userId, r350, 'the U12 Center goes to a 350, because 100 and 150 are busy at that time on the same morning');
  assert.equal(pick(small.slots[1]).userId, r400, 'and an AR to the 400');
  assert.ok(!result.picks.some((p) => p.gameId === past.id), 'games in the past are left alone');
  assert.equal(result.unrated, 2, 'Alex and Dana have no rating and are left out');
  assert.ok(result.unfilled >= 1);
  assert.equal(new Set(result.picks.map((p) => `${p.userId}|${p.gameId}`)).size, result.picks.length, 'nobody twice on one game');
  assert.equal((await w.boss.get('/api/games')).data.games.flatMap((g) => g.slots).filter((s) => s.status !== 'open').length, 0, 'suggesting changes nothing');
  assert.equal(w.sent.length, 0, 'and sends nothing');

  // keep only two picks and apply them
  const keep = [pick(top.slots[0]), pick(small.slots[1])];
  const applied = await w.boss.post('/api/assign/apply', { picks: keep.map((p) => ({ slotId: p.slotId, userId: p.userId })) });
  assert.equal(applied.status, 200);
  assert.deepEqual([applied.data.drafted, applied.data.failed.length], [2, 0]);
  await tick();
  assert.equal(w.sent.length, 0, 'nothing is sent until the assignments are published');
  let games = (await w.boss.get('/api/games')).data.games.flatMap((g) => g.slots);
  assert.equal(games.filter((s) => s.status !== 'open').length, 0, 'the slots are still open to everyone else');
  assert.equal(games.filter((s) => s.draft).length, 2, 'only what was kept, waiting to be published');

  // a second run no longer proposes the waiting slots
  const again = (await w.boss.post('/api/assign/suggest')).data;
  assert.ok(!again.picks.some((p) => keep.some((k) => k.slotId === p.slotId)));
  const published = await w.boss.post('/api/drafts/publish');
  assert.deepEqual([published.data.published, published.data.failed.length], [2, 0]);
  await tick();
  assert.deepEqual(w.sent.map((m) => m.to).sort(), ['r100@example.com', 'r400@example.com']);
  games = (await w.boss.get('/api/games')).data.games.flatMap((g) => g.slots);
  assert.equal(games.filter((s) => s.status === 'offered').length, 2, 'only what was kept');
  assert.equal(games.filter((s) => s.draft).length, 0);
  const twice = await w.boss.post('/api/assign/apply', { picks: [{ slotId: keep[0].slotId, userId: keep[0].userId }] });
  assert.equal(twice.data.drafted, 0);
  assert.match(twice.data.failed[0].error, /no longer open/);
  await w.close();
});

test('suggestions respect availability and never double-book someone', async () => {
  const w = await world();
  await w.boss.del(`/api/games/${w.game.id}`);
  const first = (await w.boss.post('/api/games', { ...GAME, level: 'U17', date: '2026-12-12', start: 600 })).data.game;
  const second = (await w.boss.post('/api/games', { ...GAME, home: 'B1', away: 'B2', level: 'U17', date: '2026-12-12', start: 630 })).data.game;
  const ace = await rated(w, 'ace@example.com', 'Ace', 100);
  const chris = await rated(w, 'chris@example.com', 'Chris', 150);
  const third = await rated(w, 'third@example.com', 'Third', 200);
  const fourth = await rated(w, 'fourth@example.com', 'Fourth', 250);
  const out = await rated(w, 'out@example.com', 'Away', 100);
  const outApi = await w.login('out@example.com');
  await outApi.put('/api/availability/2026-12-12', { status: 'out' });

  const { picks } = (await w.boss.post('/api/assign/suggest')).data;
  assert.ok(!picks.some((p) => p.userId === out), 'someone marked unavailable is never suggested');
  const on = (game) => picks.filter((p) => p.gameId === game.id).map((p) => `${p.role}:${p.userId}`).sort();
  assert.deepEqual(on(first), [`AR1:${chris}`, `AR2:${third}`, `CR:${ace}`].sort(), 'the first game gets the three best');
  // the second game starts 30 minutes later, so Ace, Chris and Third are busy; only Fourth is left
  assert.deepEqual(on(second), [`CR:${fourth}`]);
  const everyone = picks.map((p) => p.userId);
  assert.equal(everyone.filter((u) => u === ace).length, 1, 'nobody is booked twice at overlapping times');
  await w.close();
});

test('suggestions are for assignors only and never reach another league', async () => {
  const w = await world();
  await rated(w, 'ace@example.com', 'Ace', 100);
  const open = (await w.boss.get('/api/games')).data.games[0].slots[0];
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.post('/api/assign/suggest')).status, 403);
  assert.equal((await alex.post('/api/assign/apply', { picks: [{ slotId: open.id, userId: w.people.alex }] })).status, 403);
  assert.equal((await api(browser(w.base)).post('/api/assign/suggest')).status, 401);
  assert.equal((await w.boss.post('/api/assign/apply', { picks: [] })).status, 400);
  assert.equal((await w.boss.post('/api/assign/apply', { picks: [{ slotId: 'x', userId: 1 }] })).status, 400);

  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  const theirs = (await boss2.post('/api/assign/suggest')).data;
  assert.deepEqual([theirs.picks.length, theirs.unrated, theirs.unfilled], [0, 0, 0], 'they see nothing of our games or referees');
  const ace = w.db.prepare(`SELECT id FROM users WHERE email = 'ace@example.com'`).get().id;
  const stolen = await boss2.post('/api/assign/apply', { picks: [{ slotId: open.id, userId: ace }] });
  assert.equal(stolen.data.drafted, 0, 'they cannot assign our slot');
  assert.equal(stolen.data.failed.length, 1);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[0].status, 'open', 'our slot is untouched');
  const zed = admin.createUser(w.db, { leagueId: otherLeague, email: 'zed@example.com', name: 'Zed', role: 'referee', password: PASSWORD });
  await boss2.put(`/api/referees/${zed}`, { name: 'Zed', rating: 100 });
  const ours = (await w.boss.post('/api/assign/suggest')).data;
  assert.ok(!ours.picks.some((p) => p.userId === zed), 'their referee is never suggested to us');
  await w.close();
});

/* ---------- game presets (length and pay), referee license level and US Soccer ID ---------- */
const HL = { name: 'U15 HL', gameLength: 120, fees: { CR: 100, AR1: 75, AR2: 75 } };
const BASE = { name: 'U15 B', gameLength: 80, fees: { CR: 60, AR1: 45, AR2: 45 } };
const makePreset = async (w, body) => (await w.boss.post('/api/presets', body)).data.presets.find((p) => p.name === body.name);

test('an assignor can make, edit and delete presets; they are checked and kept per league', async () => {
  const w = await world();
  assert.deepEqual((await w.boss.get('/api/presets')).data.presets, []);
  const made = await w.boss.post('/api/presets', HL);
  assert.equal(made.status, 201);
  const hl = made.data.presets[0];
  assert.deepEqual([hl.name, hl.gameLength, hl.fees.CR, hl.games], ['U15 HL', 120, 100, 0]);
  assert.equal((await w.boss.post('/api/presets', { ...BASE, name: 'u15 hl' })).status, 409, 'names are unique, ignoring capitals');
  assert.equal((await w.boss.post('/api/presets', { ...BASE, name: '' })).status, 400);
  assert.equal((await w.boss.post('/api/presets', { ...BASE, gameLength: 10 })).status, 400, 'length is checked like the league setting');
  assert.equal((await w.boss.post('/api/presets', { ...BASE, fees: { CR: -1, AR1: 1, AR2: 1 } })).status, 400);
  const base = await makePreset(w, BASE);
  assert.equal((await w.boss.put(`/api/presets/${base.id}`, { ...BASE, name: 'U15 Base', fees: { CR: 65, AR1: 50, AR2: 50 } })).data.presets.find((p) => p.id === base.id).fees.CR, 65);
  assert.equal((await w.boss.put(`/api/presets/${base.id}`, { ...BASE, name: 'U15 HL' })).status, 409, 'cannot take another preset\'s name');
  assert.equal((await w.boss.put(`/api/presets/${base.id}`, { ...BASE, name: 'U15 Base' })).status, 200, 'but can keep its own');

  const alex = await w.login('alex@example.com');
  assert.equal((await alex.get('/api/presets')).status, 403);
  assert.equal((await alex.post('/api/presets', HL)).status, 403);

  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  assert.deepEqual((await boss2.get('/api/presets')).data.presets, [], 'they see none of ours');
  assert.equal((await boss2.post('/api/presets', HL)).status, 201, 'the same name is fine in another league');
  assert.equal((await boss2.put(`/api/presets/${hl.id}`, HL)).status, 404, 'they cannot edit ours');
  assert.equal((await boss2.del(`/api/presets/${hl.id}`)).status, 404, 'or delete it');
  assert.equal((await w.boss.get('/api/presets')).data.presets.length, 2, 'ours are unchanged');
  assert.equal((await w.boss.del(`/api/presets/${base.id}`)).data.presets.length, 1);
  await w.close();
});

test('a game uses its preset\'s length and pay; no preset means the league settings; other leagues\' presets are refused', async () => {
  const w = await world();
  const hl = await makePreset(w, HL);
  const plain = w.game;
  assert.deepEqual([plain.length, plain.preset, plain.slots[0].fee], [90, null, 85], 'no preset: the league default');
  const withPreset = (await w.boss.post('/api/games', { ...GAME, home: 'P1', away: 'P2', date: '2026-12-12', start: 600, presetId: hl.id })).data.game;
  assert.deepEqual([withPreset.length, withPreset.preset.name], [120, 'U15 HL']);
  assert.deepEqual(withPreset.slots.map((s) => s.fee), [100, 75, 75], 'the preset pay is shown on open slots');
  assert.equal((await w.boss.get(`/api/slots/${withPreset.slots[1].id}/candidates`)).data.slot.fee, 75);

  // editing a game's preset
  const edited = await w.boss.put(`/api/games/${plain.id}`, { ...GAME, presetId: hl.id });
  assert.deepEqual(edited.data.game.slots.map((s) => s.fee), [100, 75, 75]);
  assert.equal((await w.boss.put(`/api/games/${plain.id}`, { ...GAME, presetId: null })).data.game.preset, null, 'and removing it');

  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  assert.equal((await boss2.post('/api/games', { ...GAME, presetId: hl.id })).status, 400, 'a game cannot use another league\'s preset');
  assert.equal((await w.boss.post('/api/games', { ...GAME, presetId: 99999 })).status, 400);
  assert.equal((await w.boss.post('/api/games', { ...GAME, presetId: 'x' })).status, 400);
  await w.close();
});

test('pay is locked when offered, even if the preset or the game\'s preset changes afterwards', async () => {
  const w = await world();
  const hl = await makePreset(w, HL);
  const game = (await w.boss.post('/api/games', { ...GAME, home: 'P1', away: 'P2', date: '2026-12-12', start: 600, presetId: hl.id })).data.game;
  await w.boss.post(`/api/slots/${game.slots[0].id}/offer`, { userId: w.people.alex });
  await w.boss.put(`/api/presets/${hl.id}`, { ...HL, fees: { CR: 999, AR1: 1, AR2: 1 } });
  let g = (await w.boss.get('/api/games')).data.games.find((x) => x.id === game.id);
  assert.equal(g.slots[0].fee, 100, 'the offered referee keeps the pay they were offered');
  assert.equal(g.slots[1].fee, 1, 'open slots follow the edited preset');
  await w.boss.put(`/api/games/${game.id}`, { ...GAME, home: 'P1', away: 'P2', date: '2026-12-12', start: 600, presetId: null });
  g = (await w.boss.get('/api/games')).data.games.find((x) => x.id === game.id);
  assert.equal(g.slots[0].fee, 100, 'still locked after the game moves to another preset');
  assert.equal(g.slots[1].fee, 60, 'and open slots now use the league pay for AR1');
  await w.close();
});

test('clashes use each game\'s own length', async () => {
  const w = await world();
  const long = await makePreset(w, { name: 'Long', gameLength: 150, fees: { CR: 90, AR1: 60, AR2: 60 } });
  const short = await makePreset(w, { name: 'Short', gameLength: 45, fees: { CR: 50, AR1: 40, AR2: 40 } });
  const first = (await w.boss.post('/api/games', { ...GAME, home: 'A', away: 'B', date: '2026-12-12', start: 600, presetId: long.id })).data.game;
  const later = (await w.boss.post('/api/games', { ...GAME, home: 'C', away: 'D', date: '2026-12-12', start: 720, presetId: short.id })).data.game; // 2 hours after the first starts
  const after = (await w.boss.post('/api/games', { ...GAME, home: 'E', away: 'F', date: '2026-12-12', start: 780, presetId: short.id })).data.game; // 3 hours after
  assert.equal((await w.boss.post(`/api/slots/${first.slots[0].id}/offer`, { userId: w.people.alex })).status, 200);
  const blocked = await w.boss.post(`/api/slots/${later.slots[0].id}/offer`, { userId: w.people.alex });
  assert.equal(blocked.status, 409, 'a 150 minute game is still running 2 hours in, where a 90 minute one would be over');
  assert.match(blocked.data.error, /Already on the/);
  assert.equal((await w.boss.post(`/api/slots/${after.slots[0].id}/offer`, { userId: w.people.alex })).status, 200, 'but not 3 hours in');
  // a short game does not clash 60 minutes later, where the league's 90 minutes would
  const quick = (await w.boss.post('/api/games', { ...GAME, home: 'G', away: 'H', date: '2026-12-13', start: 600, presetId: short.id })).data.game;
  const next = (await w.boss.post('/api/games', { ...GAME, home: 'I', away: 'J', date: '2026-12-13', start: 660, presetId: short.id })).data.game;
  await w.boss.post(`/api/slots/${quick.slots[0].id}/offer`, { userId: w.people.dana });
  assert.equal((await w.boss.post(`/api/slots/${next.slots[0].id}/offer`, { userId: w.people.dana })).status, 200, '45 minute games an hour apart are fine');

  // availability must cover the game's own length
  const alex2 = await w.login('alex@example.com');
  await alex2.put('/api/availability/2026-12-14', { status: 'partial', from: 540, to: 720 });
  const g150 = (await w.boss.post('/api/games', { ...GAME, home: 'K', away: 'L', date: '2026-12-14', start: 600, presetId: long.id })).data.game; // 10:00 to 12:30
  const g90 = (await w.boss.post('/api/games', { ...GAME, home: 'M', away: 'N', date: '2026-12-14', start: 600 })).data.game; // 10:00 to 11:30
  assert.equal((await w.boss.post(`/api/slots/${g150.slots[0].id}/offer`, { userId: w.people.alex })).status, 409, 'the long game runs past their availability');
  assert.equal((await w.boss.post(`/api/slots/${g90.slots[0].id}/offer`, { userId: w.people.alex })).status, 200);
  await w.close();
});

test('a preset in use cannot be deleted, and the import can name a preset', async () => {
  const w = await world();
  const hl = await makePreset(w, HL);
  await w.boss.post('/api/games', { ...GAME, home: 'P1', away: 'P2', date: '2026-12-12', start: 600, presetId: hl.id });
  const refused = await w.boss.del(`/api/presets/${hl.id}`);
  assert.equal(refused.status, 409);
  assert.match(refused.data.error, /1 game uses "U15 HL"/);
  assert.equal((await w.boss.get('/api/presets')).data.presets[0].games, 1);

  const csv = ['Date,Time,Home team,Away team,Venue,Preset', '12/19/2026,9:00 AM,A,B,Park,u15 hl', '12/19/2026,10:30 AM,C,D,Park,', '12/19/2026,12:00 PM,E,F,Park,Nope'].join('\n');
  const preview = (await w.boss.post('/api/games/import/preview', { csv })).data;
  assert.deepEqual(preview.rows.map((r) => r.status), ['ok', 'ok', 'error']);
  assert.match(preview.rows[2].error, /no preset called "Nope"/);
  assert.equal((await w.boss.post('/api/games/import', { csv })).data.imported, 2);
  const games = (await w.boss.get('/api/games')).data.games;
  assert.equal(games.find((g) => g.home === 'A').preset.name, 'U15 HL', 'the name matches ignoring capitals');
  assert.equal(games.find((g) => g.home === 'C').preset, null);

  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  const theirs = (await boss2.post('/api/games/import/preview', { csv })).data;
  assert.equal(theirs.rows[0].status, 'error', 'our preset name means nothing to another league');
  await w.close();
});

test('the sample schedule file imports with presets named Base and High Level, and says what is missing without them', async () => {
  const w = await world();
  const fs = require('node:fs');
  const sample = fs.readFileSync(path.join(__dirname, '..', 'public', 'sample-schedule.csv'), 'utf8');
  const without = (await w.boss.post('/api/games/import/preview', { csv: sample })).data;
  assert.deepEqual(without.summary, { ok: 1, duplicates: 0, errors: 7 }, 'only the row with no preset imports until the presets exist');
  assert.match(without.rows[0].error, /no preset called "Base".*Settings/);

  await makePreset(w, { name: 'Base', gameLength: 80, fees: { CR: 60, AR1: 45, AR2: 45 } });
  await makePreset(w, { name: 'High Level', gameLength: 100, fees: { CR: 110, AR1: 80, AR2: 80 } });
  const done = await w.boss.post('/api/games/import', { csv: sample });
  assert.equal(done.data.imported, 8);
  const games = (await w.boss.get('/api/games')).data.games;
  const high = games.find((g) => g.home === 'Riverbend Rovers' && g.away === 'Harbor FC');
  assert.deepEqual([high.preset.name, high.length, high.slots[0].fee], ['High Level', 100, 110]);
  assert.equal(games.find((g) => g.away === 'Cedar Hill FC' && g.home === 'Summit Strikers').preset, null, 'the blank row uses the league default');
  await w.close();
});

test('a referee\'s license level is one of the US Soccer levels, and each assignor marks the US Soccer ID checked for themselves', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  const mine = (body) => alex.put('/api/my/profile', body);
  const check = (body) => w.boss.put(`/api/referees/${w.people.alex}`, body);
  for (const level of ['Grassroots', 'Regional', 'State', 'National', 'Pro', 'FIFA']) assert.equal((await mine({ level })).status, 200, level);
  assert.equal((await mine({ level: 'Super' })).status, 400);
  assert.equal((await mine({ level: '' })).data.profile.level, '', 'a level can be cleared');

  const set = await mine({ level: 'National', ussfId: '2000-1234 5678-9012' });
  assert.equal(set.data.profile.ussfId, '2000123456789012', 'dashes and spaces are removed');
  assert.equal((await mine({ ussfId: '12ab' })).status, 400);
  assert.equal((await mine({ ussfId: '123' })).status, 400);
  assert.equal((await w.boss.get('/api/referees')).data.referees[0].ussfCheckedAt, null, 'a new ID starts unchecked');
  const checked = await check({ ussfChecked: true });
  assert.equal(checked.data.referee.ussfCheckedAt, w.clock.t, 'the day it was checked is recorded');
  w.clock.t += 86400000;
  assert.equal((await check({ ussfChecked: true })).data.referee.ussfCheckedAt, checked.data.referee.ussfCheckedAt, 'checking again keeps the first date');
  await mine({ ussfId: '2000123456789013' });
  assert.equal((await w.boss.get('/api/referees')).data.referees[0].ussfCheckedAt, null, 'when the referee changes the ID, the check is cleared');
  assert.equal((await check({ ussfChecked: true })).data.referee.ussfCheckedAt, w.clock.t);
  assert.equal((await check({ ussfChecked: false })).data.referee.ussfCheckedAt, null);
  await mine({ ussfId: '' });
  assert.equal((await check({ ussfChecked: true })).status, 400, 'cannot mark an empty ID as checked');
  assert.equal((await alex.put(`/api/referees/${w.people.alex}`, { ussfChecked: true })).status, 403, 'referees cannot mark themselves checked');
  await w.close();
});

/* ---------- distances: where referees live and where the parks are ---------- */
const { milesBetween } = require('../src/geocode');
const { distanceBand } = require('../src/rules');

// A pretend address service. It knows a few addresses (matched by the text) and counts how often it is asked.
function fakeGeocoder() {
  const known = new Map([
    ['1 Park Rd', { lat: 38.60, lng: -121.40 }], // Cal Expo, the park
    ['near st', { lat: 38.61, lng: -121.41 }], // about 1 mile from the park
    ['middle st', { lat: 38.75, lng: -121.40 }], // about 10 miles
    ['far st', { lat: 38.95, lng: -121.40 }], // about 24 miles
    ['very far st', { lat: 39.40, lng: -121.40 }], // about 55 miles
  ]);
  const geo = { driver: 'fake', asked: [], down: false, known,
    async lookup(address) {
      geo.asked.push(address);
      if (geo.down) throw new Error('the service is down');
      return known.get(address) || null;
    } };
  return geo;
}
// A referee enters their own address (assignors cannot). Signs in as that referee, then saves it on their profile.
async function setAddress(w, id, name, address) {
  const email = w.db.prepare('SELECT email FROM users WHERE id = ?').get(id).email;
  const saved = await (await w.login(email)).put('/api/my/profile', { address });
  return { status: saved.status, data: { referee: saved.data.profile } };
}

test('distance in miles is straight-line, rounded to a tenth, and the near / middle / far steps', () => {
  assert.equal(milesBetween({ lat: 38.60, lng: -121.40 }, { lat: 38.60, lng: -121.40 }), 0);
  const sacToSf = milesBetween({ lat: 38.58, lng: -121.49 }, { lat: 37.77, lng: -122.42 });
  assert.ok(sacToSf > 75 && sacToSf < 82, `Sacramento to San Francisco is about 80 miles, got ${sacToSf}`);
  assert.equal(milesBetween(null, { lat: 1, lng: 1 }), null);
  assert.equal(milesBetween({ lat: 1, lng: 1 }, { lat: null, lng: 2 }), null);
  assert.deepEqual([0, 10, 10.1, 25, 25.1, null].map(distanceBand), [0, 0, 1, 1, 2, 2]);
});

test('an address is found once, saved, and the distance to each park follows from it', async () => {
  const geo = fakeGeocoder();
  const w = await world({ geocoder: geo });
  const saved = await setAddress(w, w.people.alex, 'Alex M', 'near st');
  assert.equal(saved.data.referee.spot, 'ok');
  assert.equal(geo.asked.length, 1);
  await setAddress(w, w.people.alex, 'Alex M', 'near st'); // saved again with the same address
  assert.equal(geo.asked.length, 1, 'an address that has not changed is not looked up again');
  assert.equal((await w.boss.put('/api/venues', { venue: 'Cal Expo', address: '1 Park Rd' })).data.venue.status, 'ok');
  await setAddress(w, w.people.dana, 'Dana L', 'far st');

  const near = (await w.boss.get(`/api/referees/${w.people.alex}/venues`)).data;
  assert.equal(near.spot, 'ok');
  assert.equal(near.venues[0].name, 'Cal Expo');
  assert.ok(near.venues[0].miles > 0.5 && near.venues[0].miles < 1.5, `about a mile, got ${near.venues[0].miles}`);

  const byPark = (await w.boss.post('/api/venues/referees', { venue: 'Cal Expo' })).data;
  assert.deepEqual(byPark.referees.map((r) => r.name), ['Alex M', 'Dana L'], 'nearest first');
  assert.ok(byPark.referees[1].miles > 20 && byPark.referees[1].miles < 28);
  assert.equal(byPark.withoutAddress, 0);
  await w.close();
});

test('an address that cannot be found still saves, and a retry finds it once it is fixed or the service is back', async () => {
  const geo = fakeGeocoder();
  const w = await world({ geocoder: geo });
  const typo = await setAddress(w, w.people.alex, 'Alex M', 'nere st');
  assert.equal(typo.status, 200, 'the person is saved even though the address was not found');
  assert.equal(typo.data.referee.spot, 'unlocated');
  assert.equal(typo.data.referee.address, 'nere st');
  assert.deepEqual((await w.boss.get(`/api/referees/${w.people.alex}/venues`)).data.venues, []);
  geo.known.set('nere st', { lat: 38.61, lng: -121.41 });
  await w.boss.put('/api/venues', { venue: 'Cal Expo', address: '1 Park Rd' });
  const retry = await w.boss.post('/api/geocode/retry');
  assert.deepEqual(retry.data, { tried: 1, found: 1 });
  assert.equal((await w.boss.get('/api/referees')).data.referees.find((r) => r.id === w.people.alex).spot, 'ok');

  geo.down = true;
  const down = await setAddress(w, w.people.dana, 'Dana L', 'far st');
  assert.equal(down.status, 200, 'a service that is down never stops a save');
  assert.equal(down.data.referee.spot, 'unlocated');
  geo.down = false;
  assert.deepEqual((await w.boss.post('/api/geocode/retry')).data, { tried: 1, found: 1 });
  assert.equal((await setAddress(w, w.people.dana, 'Dana L', '')).data.referee.spot, 'none', 'clearing an address clears the spot');
  await w.close();
});

test('the Assign list shows miles, and among equally suited referees the nearer one comes first', async () => {
  const geo = fakeGeocoder();
  const w = await world({ geocoder: geo });
  await w.boss.put('/api/venues', { venue: 'Cal Expo', address: '1 Park Rd' });
  const veryFar = await rated(w, 'far@example.com', 'Far Fred', 100);
  const nowhere = await rated(w, 'none@example.com', 'No Address', 100);
  const near = await rated(w, 'near@example.com', 'Near Nick', 150);
  await rated(w, 'x@example.com', 'X', 100); // keeps ids moving
  await setAddress(w, veryFar, 'Far Fred', 'very far st');
  await setAddress(w, near, 'Near Nick', 'near st');
  const list = (await w.boss.get(`/api/slots/${w.slot(0).id}/candidates`)).data.candidates.filter((c) => [veryFar, nowhere, near].includes(c.id));
  assert.deepEqual(list.map((c) => c.name), ['Near Nick', 'Far Fred', 'No Address'], 'near beats a better rating; far and unknown keep their rating order, then miles');
  assert.ok(list[0].miles < 2);
  assert.ok(list[1].miles > 50);
  assert.equal(list[2].miles, null, 'a referee with no located address shows no miles');
  assert.ok(!JSON.stringify(list).includes('"lat"'), 'exact coordinates are not sent to the page');
  await w.close();
});

test('Suggest assignments prefers the nearer referee and reports the miles', async () => {
  const geo = fakeGeocoder();
  const w = await world({ geocoder: geo });
  await w.boss.put('/api/venues', { venue: 'Cal Expo', address: '1 Park Rd' });
  const farTop = await rated(w, 'far@example.com', 'Far Fred', 100);
  const nearTop = await rated(w, 'near@example.com', 'Near Nick', 100);
  await setAddress(w, farTop, 'Far Fred', 'very far st');
  await setAddress(w, nearTop, 'Near Nick', 'near st');
  const picks = (await w.boss.post('/api/assign/suggest')).data.picks;
  const center = picks.find((p) => p.gameId === w.game.id && p.role === 'CR');
  assert.equal(center.name, 'Near Nick');
  assert.ok(center.miles < 2);
  await w.close();
});

test('a referee who cannot drive to the park by the arrival time is shown as unavailable', async () => {
  const geo = fakeGeocoder();
  const w = await world({ geocoder: geo });
  await w.boss.put('/api/venues', { venue: 'Cal Expo', address: '1 Park Rd' });
  await setAddress(w, w.people.alex, 'Alex M', 'far st'); // about 24 miles: a 40 minute drive by the formula
  const alex = await w.login('alex@example.com');
  const candidate = async () => (await w.boss.get(`/api/slots/${w.slot(0).id}/candidates`)).data.candidates.find((c) => c.id === w.people.alex);
  assert.equal((await w.boss.get('/api/settings')).data.settings.arriveEarly, 30, 'referees are expected 30 minutes early unless changed');

  // The game is at 4:30 PM, so with 30 minutes early the referee is due at 4:00 PM.
  await alex.put('/api/availability/2026-12-05', { status: 'partial', from: 930, to: 1260 }); // free from 3:30 PM, there at 4:10 PM
  const late = await candidate();
  assert.equal(late.travel, 40);
  assert.match(late.reason, /Cannot arrive by 4:00 PM.*free from 3:30 PM.*40 min/);
  const refused = await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  assert.equal(refused.status, 409);

  await alex.put('/api/availability/2026-12-05', { status: 'partial', from: 900, to: 1260 }); // free from 3:00 PM, there at 3:40 PM
  assert.equal((await candidate()).reason, '');

  // A shorter early-arrival expectation makes the 3:30 PM referee fine again; a game can set its own number.
  await alex.put('/api/availability/2026-12-05', { status: 'partial', from: 930, to: 1260 });
  assert.equal((await w.boss.put('/api/settings', { gameLength: 90, fees: { CR: 85, AR1: 60, AR2: 70 }, arriveEarly: 15 })).data.settings.arriveEarly, 15);
  assert.equal((await candidate()).reason, '', 'due at 4:15 PM, there at 4:10 PM');
  const g = w.game;
  const own = await w.boss.put(`/api/games/${g.id}`, { home: g.home, away: g.away, date: g.date, start: g.start, level: g.level, venue: g.venue, field: g.field, arriveEarly: 45 });
  assert.equal(own.status, 200);
  assert.equal(own.data.game.arriveEarly, 45);
  assert.match((await candidate()).reason, /Cannot arrive by 3:45 PM/, 'this game asks for 45 minutes early');
  assert.equal((await w.boss.put(`/api/games/${g.id}`, { home: g.home, away: g.away, date: g.date, start: g.start, level: g.level, venue: g.venue, field: g.field, arriveEarly: 7 })).status, 400);
  assert.equal((await w.boss.put('/api/settings', { gameLength: 90, fees: { CR: 85, AR1: 60, AR2: 70 }, arriveEarly: 200 })).status, 400);

  // Nothing is blocked for people free all day, or whose address is not known.
  await alex.put('/api/availability/2026-12-05', { status: 'all' });
  assert.equal((await candidate()).reason, '');
  const dana = (await w.boss.get(`/api/slots/${w.slot(0).id}/candidates`)).data.candidates.find((c) => c.id === w.people.dana);
  assert.equal(dana.travel, null);
  await w.login('dana@example.com').then((d) => d.put('/api/availability/2026-12-05', { status: 'partial', from: 930, to: 1260 }));
  assert.equal((await w.boss.get(`/api/slots/${w.slot(0).id}/candidates`)).data.candidates.find((c) => c.id === w.people.dana).reason, '', 'no address, no drive estimate, no block');
  await w.close();
});

test('a game can carry the league it is played in, and it is optional', async () => {
  const w = await world();
  assert.equal((await w.boss.get('/api/games')).data.games[0].division, '', 'blank until the assignor fills it in');
  const g = w.game;
  const body = { home: g.home, away: g.away, date: g.date, start: g.start, level: g.level, venue: g.venue, field: g.field };
  const saved = await w.boss.put(`/api/games/${g.id}`, { ...body, division: 'Sac Valley Premier' });
  assert.equal(saved.data.game.division, 'Sac Valley Premier');
  assert.equal((await w.boss.post('/api/games', { ...body, division: 'Delta League' })).data.game.division, 'Delta League');
  assert.equal((await w.boss.put(`/api/games/${g.id}`, { ...body, division: 'x'.repeat(41) })).status, 400);
  await w.close();
});

test('a game can be cancelled: it stays listed, but nobody can be offered it, and it stops counting as open work', async () => {
  const w = await world();
  const g = w.game;
  const body = { home: g.home, away: g.away, date: g.date, start: g.start, level: g.level, venue: g.venue, field: g.field };
  assert.equal((await w.boss.get('/api/games')).data.games[0].cancelled, false);
  const before = (await w.boss.get('/api/summary')).data.openSlots;
  const saved = await w.boss.put(`/api/games/${g.id}`, { ...body, cancelled: true });
  assert.equal(saved.data.game.cancelled, true);
  assert.equal((await w.boss.get('/api/summary')).data.openSlots, before - 3, 'its open slots are not counted');
  assert.equal((await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex })).status, 409);
  assert.equal((await w.boss.put(`/api/games/${g.id}`, { ...body, cancelled: false })).data.game.cancelled, false);
  assert.equal((await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex })).status, 200);
  // another league's assignor cannot cancel it
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss9@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss9 = await w.login('boss9@example.com');
  assert.equal((await boss9.put(`/api/games/${g.id}`, { ...body, cancelled: true })).status, 404);
  await w.close();
});

test('cancelling a game emails its referees, closes their offers, and putting it back on tells them again', async () => {
  const w = await world();
  const g = w.game;
  const body = { home: g.home, away: g.away, date: g.date, start: g.start, level: g.level, venue: g.venue, field: g.field };
  assert.equal((await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex })).status, 200);
  assert.equal((await w.boss.post(`/api/slots/${w.slot(1).id}/offer`, { userId: w.people.dana })).status, 200);
  await tick();
  const token = offerToken(mailTo(w, 'alex@example.com')[0]);
  const alex = await w.login('alex@example.com');
  w.sent.length = 0;

  await w.boss.put(`/api/games/${g.id}`, { ...body, cancelled: true });
  await tick();
  assert.deepEqual(w.sent.map((m) => m.to).sort(), ['alex@example.com', 'dana@example.com']);
  assert.match(w.sent[0].subject, /^Cancelled: Surf vs Legacy/);
  assert.equal((await alex.get('/api/my/games')).data.games[0].cancelled, true);
  assert.equal((await alex.get('/api/summary')).data.offers, 0, 'nothing to answer');
  assert.equal((await alex.post(`/api/slots/${w.slot(0).id}/respond`, { answer: 'accept' })).status, 409);
  assert.equal((await api(browser(w.base)).get(`/api/offer-links/${token}`)).status, 409, 'the email link says it is cancelled');

  w.sent.length = 0;
  await w.boss.put(`/api/games/${g.id}`, { ...body, start: g.start + 30, cancelled: true });
  await tick();
  assert.equal(w.sent.length, 0, 'editing a game that stays cancelled emails nobody');

  await w.boss.put(`/api/games/${g.id}`, { ...body, cancelled: false });
  await tick();
  assert.equal(w.sent.length, 2);
  assert.match(w.sent[0].subject, /^Back on:/);
  assert.equal((await alex.post(`/api/slots/${w.slot(0).id}/respond`, { answer: 'accept' })).status, 200);

  await w.boss.put(`/api/games/${g.id}`, { ...body, cancelled: true });
  assert.equal((await w.boss.del(`/api/games/${g.id}`)).status, 200, 'a cancelled game can be deleted: its referees were told');
  await w.close();
});

test('several games can be moved or sent to one venue at once, with a preview first, and never across leagues', async () => {
  const w = await world();
  const late = (await w.boss.post('/api/games', { home: 'Oak', away: 'Pine', date: '2026-12-12', start: 1410, venue: 'River Park', field: 'F1', level: 'U12' })).data.game;
  await w.boss.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex });
  await tick();
  w.sent.length = 0;
  const ids = [w.game.id, late.id];
  const read = async () => (await w.boss.get('/api/games')).data.games;

  const preview = await w.boss.post('/api/games/batch', { gameIds: ids, shiftMinutes: 60, venue: 'Cal Expo North', preview: true });
  assert.equal(preview.status, 200);
  assert.equal(preview.data.emails, 1, 'one referee would be told');
  assert.deepEqual(preview.data.changes.find((c) => c.id === late.id).after, { date: '2026-12-13', start: 30, venue: 'Cal Expo North', field: 'F1' }, 'past midnight rolls to the next day');
  assert.equal((await read()).find((g) => g.id === late.id).start, 1410, 'a preview saves nothing');
  assert.equal(w.sent.length, 0);

  assert.equal((await w.boss.post('/api/games/batch', { gameIds: ids, shiftMinutes: -60, field: 'Field 9' })).data.changed, 2);
  await tick();
  const after = await read();
  assert.equal(after.find((g) => g.id === w.game.id).start, 930);
  assert.equal(after.find((g) => g.id === w.game.id).field, 'Field 9');
  assert.equal(after.find((g) => g.id === late.id).venue, 'River Park', 'venue untouched when not asked');
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0].subject, /^Game changed/);

  const same = await w.boss.post('/api/games/batch', { gameIds: ids, setDate: '2026-12-20', setStart: 540, preview: true });
  assert.deepEqual(same.data.changes.map((c) => [c.after.date, c.after.start, c.after.venue]), [['2026-12-20', 540, 'Cal Expo'], ['2026-12-20', 540, 'River Park']], 'same date and time, venues kept');
  assert.deepEqual((await w.boss.post('/api/games/batch', { gameIds: ids, setStart: 600, shiftMinutes: 30, preview: true })).data.changes.map((c) => [c.after.date, c.after.start]), [['2026-12-05', 630], ['2026-12-12', 630]], 'only the time is set, dates kept, then moved');
  assert.equal((await w.boss.post('/api/games/batch', { gameIds: ids, setDate: '2026-02-31' })).status, 400);
  assert.equal((await w.boss.post('/api/games/batch', { gameIds: ids, setStart: 1440 })).status, 400);
  assert.equal((await w.boss.post('/api/games/batch', { gameIds: ids })).status, 400, 'a change is required');
  assert.equal((await w.boss.post('/api/games/batch', { gameIds: [], shiftMinutes: 5 })).status, 400);
  assert.equal((await w.boss.post('/api/games/batch', { gameIds: ids, shiftMinutes: 1.5 })).status, 400);
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss8@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss8 = await w.login('boss8@example.com');
  assert.equal((await boss8.post('/api/games/batch', { gameIds: ids, shiftMinutes: 60 })).status, 404);
  const mixed = (await boss8.post('/api/games', { home: 'A', away: 'B', date: '2026-12-12', start: 600, venue: 'X', field: '', level: '' })).data.game;
  assert.equal((await w.boss.post('/api/games/batch', { gameIds: [w.game.id, mixed.id], shiftMinutes: 60 })).status, 404, 'one foreign game refuses the whole batch');
  assert.equal((await read()).find((g) => g.id === w.game.id).start, 930, 'and nothing was changed');
  await w.close();
});

test('Bolt: a referee\'s open slots for a day say what they can take, and only this league\'s assignor can ask', async () => {
  const w = await world();
  const ace = await rated(w, 'ace@example.com', 'Ace Top', 100);
  const rookie = await rated(w, 'rookie@example.com', 'Rookie Low', 400);
  const bolt = (id, date = '2026-12-05') => w.boss.get(`/api/referees/${id}/bolt?date=${date}`);

  const open = (await bolt(ace)).data;
  assert.equal(open.slots.length, 3, 'three open slots on the day\'s one game');
  assert.deepEqual(open.slots.map((s) => [s.role, s.fit, s.reason]), [['CR', 'fit', ''], ['AR1', 'fit', ''], ['AR2', 'fit', '']]);
  const low = (await bolt(rookie)).data.slots;
  assert.ok(low.every((s) => s.fit === 'no'), 'a 400 does not suit a U19 game');
  assert.equal((await bolt(ace, '2026-12-06')).data.slots.length, 0, 'no games that day');

  // Taking one role leaves the other roles on that game closed to the same person.
  assert.equal((await w.boss.post(`/api/slots/${open.slots[0].slotId}/offer`, { userId: ace })).status, 200);
  const after = (await bolt(ace)).data.slots;
  assert.deepEqual(after.map((s) => s.reason), ['Already on this game', 'Already on this game']);

  // Not available, and the day list says so.
  const alex = await w.login('alex@example.com');
  await alex.put('/api/availability/2026-12-05', { status: 'out' });
  assert.equal((await bolt(w.people.alex)).data.slots[0].reason, 'Marked not available');
  const day = (await w.boss.get('/api/bolt/referees?date=2026-12-05')).data.referees;
  assert.deepEqual(day.find((r) => r.id === w.people.alex).day, { status: 'out' });
  assert.equal(day.find((r) => r.id === ace).gamesThatDay, 1);

  // Bad input, other roles, other leagues.
  assert.equal((await w.boss.get(`/api/referees/${ace}/bolt?date=nope`)).status, 400);
  assert.equal((await alex.get(`/api/referees/${ace}/bolt?date=2026-12-05`)).status, 403);
  assert.equal((await alex.get('/api/bolt/referees?date=2026-12-05')).status, 403);
  const other = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: other, email: 'boss2@example.com', name: 'Boss Two', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  assert.equal((await boss2.get(`/api/referees/${ace}/bolt?date=2026-12-05`)).status, 404, 'cannot reach another league\'s referee');
  assert.deepEqual((await boss2.get('/api/bolt/referees?date=2026-12-05')).data.referees, [], 'sees none of our referees');
  await w.close();
});

test('the arrive-early setting is only for the assignor of that league', async () => {
  const w = await world();
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.put('/api/settings', { gameLength: 90, fees: { CR: 1, AR1: 1, AR2: 1 }, arriveEarly: 0 })).status, 403);
  const other = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: other, email: 'boss2@example.com', name: 'Boss Two', role: 'assignor', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  await boss2.put('/api/settings', { gameLength: 90, fees: { CR: 1, AR1: 1, AR2: 1 }, arriveEarly: 60 });
  assert.equal((await w.boss.get('/api/settings')).data.settings.arriveEarly, 30, 'another league cannot change ours');
  await w.close();
});

test('suggestions go park by park and keep referees on back-to-back games at one park', async () => {
  const w = await world();
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(await rated(w, `r${i}@example.com`, `Ref ${i}`, 100));
  // Two parks, three games each in a row (9:00, 10:30, 12:00), same day. Six referees are on hand in all, so three can stay at each park.
  for (let i = 4; i < 6; i++) ids.push(await rated(w, `r${i}@example.com`, `Ref ${i}`, 100));
  for (const venue of ['North Park', 'South Park']) {
    for (const start of [540, 630, 720]) {
      const made = await w.boss.post('/api/games', { home: `${venue} A${start}`, away: `${venue} B${start}`, date: '2026-12-12', start, venue, field: '1', level: 'U15' });
      assert.equal(made.status, 201);
    }
  }
  const { picks } = (await w.boss.post('/api/assign/suggest')).data;
  const mine = picks.filter((p) => ['North Park', 'South Park'].includes(p.venue));
  assert.equal(mine.length, 18);
  const parksByRef = new Map();
  for (const p of mine) parksByRef.set(p.userId, new Set([...(parksByRef.get(p.userId) || []), p.venue]));
  for (const [id, parks] of parksByRef) assert.equal(parks.size, 1, `referee ${id} is kept at one park`);
  const perRef = new Map();
  for (const p of mine) perRef.set(p.userId, (perRef.get(p.userId) || 0) + 1);
  assert.ok([...perRef.values()].every((n) => n === 3), 'each referee works all three games at their park');
  assert.ok(mine.some((p) => p.inARow === 3), 'the picks say which game in a row it is');
  assert.deepEqual(mine.map((p) => p.venue).join(','), [...mine].sort((a, b) => a.venue.localeCompare(b.venue) || a.start - b.start).map((p) => p.venue).join(','), 'listed park by park');
  await w.close();
});

test('venues and distances never cross leagues, and only the assignor manages them', async () => {
  const geo = fakeGeocoder();
  const w = await world({ geocoder: geo });
  await w.boss.put('/api/venues', { venue: 'Cal Expo', address: '1 Park Rd' });
  await setAddress(w, w.people.alex, 'Alex M', 'near st');
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss2@example.com', name: 'Boss Two', role: 'assignor', password: PASSWORD });
  const outsider = admin.createUser(w.db, { leagueId: otherLeague, email: 'out@example.com', name: 'Out Sider', role: 'referee', password: PASSWORD });
  const boss2 = await w.login('boss2@example.com');
  assert.deepEqual((await boss2.get('/api/venues')).data.venues, [], 'another league sees none of these venues');
  assert.equal((await boss2.get(`/api/referees/${w.people.alex}/venues`)).status, 404, 'cannot look up another league\'s referee');
  assert.equal((await boss2.put(`/api/referees/${w.people.alex}`, { name: 'Alex M', address: 'far st' })).status, 404);
  const theirs = (await boss2.post('/api/venues/referees', { venue: 'Cal Expo' })).data;
  assert.deepEqual(theirs.referees, [], 'the same venue name in another league has no one near it');
  await boss2.put('/api/venues', { venue: 'Cal Expo', address: 'far st' });
  assert.equal((await w.boss.get('/api/venues')).data.venues.find((v) => v.name === 'Cal Expo').address, '1 Park Rd', 'another league cannot change our venue');
  assert.equal((await w.boss.post('/api/venues/referees', { venue: 'Cal Expo' })).data.referees[0].name, 'Alex M');
  void outsider;

  const alex = await w.login('alex@example.com');
  for (const [method, url] of [['get', '/api/venues'], ['put', '/api/venues'], ['post', '/api/geocode/retry'], ['post', '/api/venues/referees'], ['get', `/api/referees/${w.people.alex}/venues`]]) {
    assert.equal((await alex[method](url, ...(method === 'get' ? [] : [{ venue: 'x', address: 'y' }]))).status, 403, `${method} ${url}`);
  }
  await w.close();
});

test('a referee can enter their own address; the map link for a park is only available once the park has an address', async () => {
  const geo = fakeGeocoder();
  const w = await world({ geocoder: geo });
  const alex = await w.login('alex@example.com');
  assert.deepEqual((await alex.get('/api/my/address')).data, { address: '', spot: 'none' });
  const put = await alex.put('/api/my/address', { address: 'near st' });
  assert.deepEqual(put.data, { address: 'near st', spot: 'ok' });
  assert.equal((await alex.put('/api/my/address', { address: 'x'.repeat(201) })).status, 400);
  assert.equal((await w.boss.put('/api/my/address', { address: 'near st' })).status, 403);
  assert.equal((await w.boss.get('/api/games')).data.games[0].venueAddress, '');
  await w.boss.put('/api/venues', { venue: 'cal expo', address: '1 Park Rd' });
  assert.equal((await w.boss.get('/api/games')).data.games[0].venueAddress, '1 Park Rd', 'venue names match whatever the capital letters');
  await w.close();
});

test('the Census lookup falls back to OpenStreetMap for parks only, never for a home address', async () => {
  const { censusGeocoder } = require('../src/geocode');
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(new URL(url).host);
    return new Response(JSON.stringify(url.includes('census') ? { result: { addressMatches: [] } } : [{ lat: '38.39', lon: '-121.42' }]), { status: 200 });
  };
  const geo = censusGeocoder({ fetchFn });
  assert.equal(await geo.lookup('1 New Rd, Elk Grove, CA'), null, 'a home address is not sent to the backup service');
  assert.deepEqual(asked, ['geocoding.geo.census.gov']);
  asked.length = 0;
  assert.deepEqual(await geo.lookup('1 New Rd, Elk Grove, CA', { publicPlace: true }), { lat: 38.39, lng: -121.42 });
  assert.deepEqual(asked, ['geocoding.geo.census.gov', 'nominatim.openstreetmap.org']);
});

test('a new referee who gives an address when joining is located at once, and unfound addresses are retried automatically', async () => {
  const geo = fakeGeocoder();
  const w = await world({ geocoder: geo });
  await w.boss.put('/api/venues', { venue: 'Cal Expo', address: '1 Park Rd' });
  const invite = await w.boss.post('/api/invites', { name: 'New Ref', email: 'new@example.com' });
  const token = invite.data.devLink.split('/invite/')[1];
  const joined = await browser(w.base).call('POST', `/api/invites/${token}/accept`, { password: 'a long test password', address: 'near st' });
  assert.equal(joined.status, 201);
  const newId = w.db.prepare(`SELECT id FROM users WHERE email = 'new@example.com'`).get().id;
  const near = (await w.boss.get(`/api/referees/${newId}/venues`)).data;
  assert.equal(near.spot, 'ok', 'located as soon as they joined');
  assert.equal(near.venues[0].name, 'Cal Expo', 'and already measured to every park');

  geo.down = true;
  await setAddress(w, w.people.alex, 'Alex M', 'near st');
  geo.down = false;
  assert.equal((await w.boss.get('/api/referees')).data.referees.find((r) => r.id === w.people.alex).spot, 'unlocated');
  assert.deepEqual(await w.api.retryLocations(), { tried: 1, found: 1 });
  assert.equal((await w.boss.get('/api/referees')).data.referees.find((r) => r.id === w.people.alex).spot, 'ok');
  await w.close();
});

test('searching for a park by name suggests addresses, from Google when a key is set and OpenStreetMap otherwise, and saves nothing', async () => {
  const { censusGeocoder } = require('../src/geocode');
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ host: new URL(url).host, key: init.headers && init.headers['X-Goog-Api-Key'] });
    return new Response(JSON.stringify(url.includes('google')
      ? { places: [{ displayName: { text: 'Hal Bartholomew Sports Park' }, formattedAddress: '10150 Franklin High Rd, Elk Grove, CA 95757, USA' }, { displayName: { text: 'No Address' } }] }
      : [{ name: 'Bartholomew Sports Park', display_name: 'x', address: { house_number: '10150', road: 'Franklin High Road', city: 'Elk Grove', state: 'California', postcode: '95757' } }]), { status: 200 });
  };
  const google = await censusGeocoder({ fetchFn, googleKey: 'secret-key' }).search('Bartholomew Sports Park Elk Grove');
  assert.deepEqual(google, [{ name: 'Hal Bartholomew Sports Park', address: '10150 Franklin High Rd, Elk Grove, CA 95757, USA' }], 'a result with no address is dropped');
  assert.deepEqual(calls[0], { host: 'places.googleapis.com', key: 'secret-key' });
  const osm = await censusGeocoder({ fetchFn }).search('Bartholomew Sports Park Elk Grove');
  assert.deepEqual(osm, [{ name: 'Bartholomew Sports Park', address: '10150 Franklin High Road, Elk Grove, California 95757' }]);
  assert.equal(calls[1].host, 'nominatim.openstreetmap.org');

  const w = await world({ geocoder: { ...fakeGeocoder(), placeSearch: 'fake', async search(q) { return [{ name: q, address: '1 Park Rd' }]; } } });
  const found = await w.boss.post('/api/venues/search', { query: 'Cal Expo' });
  assert.deepEqual(found.data, { results: [{ name: 'Cal Expo', address: '1 Park Rd' }], source: 'fake' });
  assert.equal((await w.boss.get('/api/venues')).data.venues.find((v) => v.name === 'Cal Expo').address, '', 'a search saves nothing');
  assert.equal((await w.boss.post('/api/venues/search', { query: '' })).status, 400);
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.post('/api/venues/search', { query: 'x' })).status, 403, 'referees cannot search');
  await w.close();
  const w2 = await world({ geocoder: { ...fakeGeocoder(), async search() { throw new Error('down'); } } });
  assert.equal((await w2.boss.post('/api/venues/search', { query: 'x' })).status, 502, 'a service that is down is a clear message, not a crash');
  await w2.close();
});

test('a park Whistle has never seen is found automatically: area, search, save, locate, and flagged for a check', async () => {
  const geo = { ...fakeGeocoder(), placeSearch: 'fake', searched: [], results: [{ name: 'Cal Expo Fairgrounds', address: '1 Park Rd' }],
    async search(q) { geo.searched.push(q); return geo.results; } };
  geo.lookup = fakeGeocoder().lookup; // the address -> spot table
  const w = await world({ geocoder: geo });
  const park = async () => (await w.boss.get('/api/venues')).data.venues.find((v) => v.name === 'Cal Expo');

  await w.api.idle();
  assert.equal(geo.searched.length, 0, 'no home area set: nothing is searched');
  assert.equal((await park()).address, '');

  assert.equal((await w.boss.put('/api/area', { area: 'Sacramento, CA' })).data.area, 'Sacramento, CA');
  await w.api.idle();
  assert.deepEqual(geo.searched, ['Cal Expo Sacramento, CA'], 'the park name plus the home area is searched');
  assert.deepEqual(await park(), { name: 'Cal Expo', address: '1 Park Rd', status: 'ok', auto: true, upcoming: 1, games: 1 }, 'saved, found on the map, and marked for a check');
  assert.equal((await w.boss.get(`/api/referees/${w.people.alex}/venues`)).data.spot, 'none');

  await setAddress(w, w.people.alex, 'Alex M', 'near st');
  assert.equal((await w.boss.get(`/api/slots/${w.slot(0).id}/candidates`)).data.candidates.find((c) => c.id === w.people.alex).miles < 2, true, 'distances work with no typing at all');

  assert.deepEqual((await w.boss.post('/api/venues/confirm', { venue: 'Cal Expo' })).data, { ok: true });
  assert.equal((await park()).auto, false, 'confirming clears the check mark');

  // a new unseen park with a result whose name does not fit is not saved
  geo.results = [{ name: 'Totally Different Stadium', address: '9 Other St' }];
  await w.boss.post('/api/games', { home: 'A', away: 'B', date: '2026-12-06', start: 600, venue: 'Mather Field', field: '1', level: 'U12' });
  await w.api.idle();
  const mather = (await w.boss.get('/api/venues')).data.venues.find((v) => v.name === 'Mather Field');
  assert.equal(mather.address, '', 'a result with a different name is not trusted');
  const before = geo.searched.length;
  await w.boss.post('/api/games', { home: 'C', away: 'D', date: '2026-12-07', start: 600, venue: 'Mather Field', field: '2', level: 'U12' });
  await w.api.idle();
  assert.equal(geo.searched.length, before, 'a park that was just tried is not searched again within a day');
  w.clock.t += 25 * 3600 * 1000;
  geo.results = [{ name: 'Mather Field Park', address: '1 Park Rd' }];
  assert.equal(await w.api.findMissingParks(), 1, 'the hourly check tries again after a day');
  assert.equal((await w.boss.get('/api/venues')).data.venues.find((v) => v.name === 'Mather Field').auto, true);

  // a typed address is never overwritten by the automatic search, and another league is left alone
  await w.boss.put('/api/venues', { venue: 'Mather Field', address: 'near st' });
  assert.equal((await w.boss.get('/api/venues')).data.venues.find((v) => v.name === 'Mather Field').auto, false, 'typing an address clears the mark');
  const other = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: other, email: 'boss3@example.com', name: 'Boss 3', role: 'assignor', password: PASSWORD });
  const boss3 = await w.login('boss3@example.com');
  assert.equal((await boss3.get('/api/area')).data.area, '', 'another league has its own area');
  const n = geo.searched.length;
  await boss3.post('/api/games', { home: 'A', away: 'B', date: '2026-12-06', start: 600, venue: 'Cal Expo', field: '1', level: 'U12' });
  await w.api.idle();
  assert.equal(geo.searched.length, n, 'a league with no area triggers no search');
  const alex = await w.login('alex@example.com');
  for (const [m, u] of [['get', '/api/area'], ['put', '/api/area'], ['post', '/api/venues/confirm']]) assert.equal((await alex[m](u, ...(m === 'get' ? [] : [{}]))).status, 403, `${m} ${u}`);
  await w.close();
});

/* ---------- referees who work for several leagues ---------- */
// Capital League (the usual world) plus Club B with its own assignor. Alex is invited to Club B and joins with the password he already has.
async function twoClubs() {
  const w = await world();
  w.clubB = admin.createLeague(w.db, 'Club B');
  admin.createUser(w.db, { leagueId: w.clubB, email: 'boss-b@example.com', name: 'Boss B', role: 'assignor', password: PASSWORD });
  w.bossB = await w.login('boss-b@example.com');
  const invited = await w.bossB.post('/api/invites', { email: 'alex@example.com', name: 'Alex M' });
  assert.equal(invited.status, 201, 'an existing referee can be invited by a second league');
  w.token = invited.data.devLink.split('/invite/')[1];
  const joiner = browser(w.base);
  const joined = await joiner.call('POST', `/api/invites/${w.token}/accept`, { password: PASSWORD });
  assert.equal(joined.status, 201);
  w.alex = api(joiner);
  const gameB = await w.bossB.post('/api/games', { home: 'Oak', away: 'Pine', date: '2026-12-05', start: 990, venue: 'Park B', field: '1', level: 'U19' });
  w.gameB = gameB.data.game;
  return w;
}
const candidate = async (boss, slotId, refId) => (await boss.get(`/api/slots/${slotId}/candidates`)).data.candidates.find((c) => c.id === refId);

test('an existing referee joins a second league with their current password, and is then in both', async () => {
  const w = await world();
  const clubB = admin.createLeague(w.db, 'Club B');
  admin.createUser(w.db, { leagueId: clubB, email: 'boss-b@example.com', name: 'Boss B', role: 'assignor', password: PASSWORD });
  const bossB = await w.login('boss-b@example.com');
  const invited = await bossB.post('/api/invites', { email: 'alex@example.com', name: 'Alex M' });
  assert.equal(invited.status, 201);
  const token = invited.data.devLink.split('/invite/')[1];
  const peek = await browser(w.base).call('GET', `/api/invites/${token}`);
  assert.equal(peek.data.invite.existingAccount, true, 'the page knows to ask for the existing password');
  assert.equal((await browser(w.base).call('POST', `/api/invites/${token}/accept`, { password: 'not the password at all' })).status, 401, 'a wrong password does not join');
  assert.equal((await bossB.get('/api/referees')).data.referees.length, 0, 'and nothing was added');
  const joiner = browser(w.base);
  const joined = await joiner.call('POST', `/api/invites/${token}/accept`, { password: PASSWORD });
  assert.equal(joined.status, 201);
  assert.equal(joined.data.user.id, w.people.alex, 'the same person, not a second account');
  assert.equal((await bossB.get('/api/referees')).data.referees.map((r) => r.name).join(), 'Alex M');
  assert.equal((await w.boss.get('/api/referees')).data.referees.some((r) => r.id === w.people.alex), true, 'and still with the first league');
  assert.equal((await api(joiner).get('/api/me')).data.user.league, 'Capital League, Club B');
  assert.equal((await bossB.post('/api/invites', { email: 'alex@example.com', name: 'Alex M' })).status, 409, 'cannot invite someone already in your league');
  assert.equal((await w.boss.post('/api/invites', { email: 'boss-b@example.com', name: 'Boss' })).status, 409, 'an assignor account cannot be invited as a referee');
  assert.equal(w.db.prepare(`SELECT COUNT(*) n FROM users WHERE email = 'alex@example.com'`).get().n, 1);
  await w.close();
});

test('each assignor rates a shared referee privately', async () => {
  const w = await twoClubs();
  await w.boss.put(`/api/referees/${w.people.alex}`, { name: 'Alex M', rating: 150 });
  assert.equal((await w.bossB.get('/api/referees')).data.referees[0].rating, null, 'Club B cannot see the rating Capital League gave');
  await w.bossB.put(`/api/referees/${w.people.alex}`, { name: 'Alex M', rating: 300 });
  assert.equal((await w.boss.get('/api/referees')).data.referees.find((r) => r.id === w.people.alex).rating, 150, 'and setting its own does not change the other');
  assert.equal((await w.bossB.get('/api/referees')).data.referees[0].rating, 300);
  assert.equal((await candidate(w.boss, w.slot(0).id, w.people.alex)).rating, 150);
  assert.equal((await candidate(w.bossB, w.gameB.slots[0].id, w.people.alex)).rating, 300, 'each league ranks with its own rating');
  assert.ok(!JSON.stringify((await w.bossB.get(`/api/referees/${w.people.alex}`)).data).includes('150'), 'the other rating is nowhere in the profile');
  const alexView = JSON.stringify((await w.alex.get('/api/my/games')).data);
  assert.ok(!alexView.includes('"rating"'), 'referees do not see ratings at all');
  await w.close();
});

test('availability set once applies to every league; a club-only entry overrides it for that club', async () => {
  const w = await twoClubs();
  const slotA = w.slot(0).id;
  const slotB = w.gameB.slots[0].id;
  assert.equal((await candidate(w.boss, slotA, w.people.alex)).reason, '');
  assert.equal((await w.alex.put('/api/availability/2026-12-05', { status: 'out' })).status, 200);
  assert.equal((await candidate(w.boss, slotA, w.people.alex)).reason, 'Marked not available', 'blocked for the first club');
  assert.equal((await candidate(w.bossB, slotB, w.people.alex)).reason, 'Marked not available', 'and the second, from one entry');

  // all clubs: out, but Club B only: available all day
  const putB = await w.alex.put('/api/availability/2026-12-05', { status: 'all', scope: w.clubB });
  assert.equal(putB.status, 200);
  assert.equal((await candidate(w.bossB, slotB, w.people.alex)).reason, '', 'Club B uses its own entry');
  assert.equal((await candidate(w.boss, slotA, w.people.alex)).reason, 'Marked not available', 'Capital League still sees the all-clubs entry');

  // the calendar for one club shows its own days and what it inherits
  const mine = (await w.alex.get(`/api/availability?scope=${w.clubB}`)).data;
  assert.deepEqual(mine.days.map((d) => d.status), ['all']);
  assert.deepEqual(mine.base.map((d) => d.status), ['out']);
  assert.deepEqual(mine.clubs.map((c) => c.name), ['Capital League', 'Club B']);
  assert.deepEqual((await w.alex.get('/api/availability')).data.days.map((d) => d.status), ['out'], 'the default calendar is all clubs');

  // clearing the club entry falls back to all clubs
  assert.equal((await w.alex.del(`/api/availability/2026-12-05?scope=${w.clubB}`)).status, 200);
  assert.equal((await candidate(w.bossB, slotB, w.people.alex)).reason, 'Marked not available');

  // a club-only block leaves the other club alone
  await w.alex.del('/api/availability/2026-12-05');
  await w.alex.put('/api/availability/2026-12-05', { status: 'out', scope: w.clubB });
  assert.equal((await candidate(w.boss, slotA, w.people.alex)).reason, '');
  assert.equal((await candidate(w.bossB, slotB, w.people.alex)).reason, 'Marked not available');

  const otherLeague = admin.createLeague(w.db, 'Club C');
  assert.equal((await w.alex.put('/api/availability/2026-12-06', { status: 'out', scope: otherLeague })).status, 400, 'cannot set availability for a club they do not work for');
  assert.equal((await w.alex.get(`/api/availability?scope=${otherLeague}`)).status, 400);
  await w.close();
});

test('a game from one league makes the referee look blocked to the other, without showing the other league\'s game', async () => {
  const w = await twoClubs();
  const slotA = w.slot(0).id;
  const slotB = w.gameB.slots[0].id;
  assert.equal((await w.boss.post(`/api/slots/${slotA}/offer`, { userId: w.people.alex })).status, 200);
  const seenByB = await candidate(w.bossB, slotB, w.people.alex);
  assert.equal(seenByB.reason, 'Marked not available', 'it reads like a block the referee set');
  assert.ok(!JSON.stringify(seenByB).includes('Surf') && !JSON.stringify(seenByB).includes('Cal Expo') && !JSON.stringify(seenByB).includes('Capital'), 'nothing of the first league\'s game leaks');
  assert.equal((await w.bossB.post(`/api/slots/${slotB}/offer`, { userId: w.people.alex })).status, 409, 'and the offer is refused');
  const overlapA = await w.boss.post('/api/games', { home: 'P', away: 'Q', date: '2026-12-05', start: 1020, venue: 'Cal Expo', field: '2', level: 'U19' });
  assert.match((await candidate(w.boss, overlapA.data.game.slots[0].id, w.people.alex)).reason, /^Already on the 4:30 PM game$/, 'inside one league the clash is described as before');
  // a game that does not overlap is fine
  const later = await w.bossB.post('/api/games', { home: 'X', away: 'Y', date: '2026-12-05', start: 1200, venue: 'Park B', field: '1', level: 'U19' });
  assert.equal((await candidate(w.bossB, later.data.game.slots[0].id, w.people.alex)).reason, '');
  // Club B's referee profile never lists Capital League's games
  assert.deepEqual((await w.bossB.get(`/api/referees/${w.people.alex}`)).data.assignments, []);
  // the referee sees both clubs' games, labelled, and can answer either
  assert.equal((await w.bossB.post(`/api/slots/${later.data.game.slots[0].id}/offer`, { userId: w.people.alex })).status, 200);
  const mine = (await w.alex.get('/api/my/games')).data;
  assert.deepEqual(mine.games.map((g) => g.club), ['Capital League', 'Club B']);
  assert.equal((await w.alex.post(`/api/slots/${later.data.game.slots[0].id}/respond`, { answer: 'accept' })).status, 200, 'answering a second-club offer works');
  await w.close();
});

test('deactivating a shared referee affects only that league', async () => {
  const w = await twoClubs();
  assert.equal((await w.boss.post(`/api/referees/${w.people.alex}/deactivate`)).data.referee.active, false);
  assert.equal((await w.bossB.get('/api/referees')).data.referees[0].active, true, 'still active for Club B');
  assert.equal((await w.boss.get(`/api/slots/${w.slot(0).id}/candidates`)).data.candidates.some((c) => c.id === w.people.alex), false, 'not offered games by the league that deactivated them');
  assert.equal((await browser(w.base).call('POST', '/api/login', { email: 'alex@example.com', password: PASSWORD })).status, 200, 'but can still sign in');
  assert.equal((await w.alex.get('/api/me')).data.user.league, 'Club B');
  assert.equal((await w.bossB.post(`/api/referees/${w.people.alex}/deactivate`)).status, 200);
  assert.equal((await browser(w.base).call('POST', '/api/login', { email: 'alex@example.com', password: PASSWORD })).status, 401, 'with no active league they cannot sign in');
  assert.equal((await w.boss.post(`/api/referees/${w.people.alex}/reactivate`)).data.referee.active, true);
  assert.equal((await browser(w.base).call('POST', '/api/login', { email: 'alex@example.com', password: PASSWORD })).status, 200);
  await w.close();
});

test('one league cannot reach another league\'s referee, even one they share nothing with', async () => {
  const w = await twoClubs();
  const dana = w.people.dana; // only in Capital League
  assert.equal((await w.bossB.get(`/api/referees/${dana}`)).status, 404);
  assert.equal((await w.bossB.put(`/api/referees/${dana}`, { name: 'Dana L', rating: 100 })).status, 404);
  assert.equal((await w.bossB.post(`/api/slots/${w.gameB.slots[0].id}/offer`, { userId: dana })).status, 404);
  assert.equal((await w.bossB.get('/api/referees')).data.referees.some((r) => r.id === dana), false);
  assert.equal((await w.alex.get('/api/my/games')).data.games.every((g) => ['Capital League', 'Club B'].includes(g.club)), true);
  assert.equal((await w.alex.post(`/api/slots/${w.slot(0).id}/offer`, { userId: w.people.alex })).status, 403, 'a referee cannot offer');
  await w.close();
});

test('a shared referee\'s details are the same for every league and neither assignor can change them', async () => {
  const w = await twoClubs();
  await w.alex.put('/api/my/profile', { phone: '(916) 555-0111', level: 'Regional' });
  for (const boss of [w.boss, w.bossB]) {
    const row = (await boss.get('/api/referees')).data.referees.find((r) => r.id === w.people.alex);
    assert.deepEqual([row.phone, row.level], ['(916) 555-0111', 'Regional']);
    assert.equal((await boss.put(`/api/referees/${w.people.alex}`, { phone: '000' })).status, 403);
  }
  await w.close();
});

test('assignments wait to be published: nobody is told, they count as busy, and publishing sends them all at once', async () => {
  const w = await world();
  const second = (await w.boss.post('/api/games', { home: 'A', away: 'B', date: '2026-12-05', start: 1020, venue: 'Cal Expo', field: 'Field 4', level: 'U15' })).data.game;
  const slots = async () => (await w.boss.get('/api/games')).data.games.flatMap((g) => g.slots);

  const one = await w.boss.post(`/api/slots/${w.slot(0).id}/draft`, { userId: w.people.alex });
  assert.equal(one.status, 200);
  assert.equal(one.data.slot.draft.ref.name, 'Alex M');
  await tick();
  assert.equal(w.sent.length, 0, 'no email yet');
  const mine = (await slots()).find((s) => s.id === w.slot(0).id);
  assert.deepEqual([mine.status, mine.ref, mine.draft.ref.id], ['open', null, w.people.alex], 'still open, with a waiting name');
  // the referee sees nothing of it
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.get('/api/my/games')).data.games.length, 0);

  // Alex already counts as busy: the 5:00 game overlaps the 4:30 one
  const bolt = (await w.boss.get(`/api/referees/${w.people.alex}/bolt?date=2026-12-05`)).data.slots;
  assert.ok(!bolt.some((s) => s.slotId === w.slot(0).id), 'the slot with a waiting name is not offered again');
  assert.equal(bolt.find((s) => s.slotId === w.slot(1).id).reason, 'Already on this game');
  assert.match(bolt.find((s) => s.gameId === second.id).reason, /Already on the/);
  assert.equal((await w.boss.post(`/api/slots/${second.slots[0].id}/draft`, { userId: w.people.alex })).status, 409);
  assert.equal((await w.boss.post(`/api/slots/${w.slot(1).id}/draft`, { userId: w.people.alex })).status, 409, 'not twice on one game');
  assert.equal((await w.boss.post(`/api/slots/${w.slot(1).id}/draft`, { userId: w.people.dana })).status, 200);

  // taking one off the list tells no one
  assert.equal((await w.boss.post(`/api/slots/${w.slot(1).id}/clear`)).data.draftRemoved, true);
  assert.equal((await slots()).filter((s) => s.draft).length, 1);
  await w.boss.post(`/api/slots/${w.slot(1).id}/draft`, { userId: w.people.dana });
  await tick();
  assert.equal(w.sent.length, 0);

  const published = await w.boss.post('/api/drafts/publish');
  assert.deepEqual([published.data.published, published.data.failed.length], [2, 0]);
  await tick();
  assert.deepEqual(w.sent.map((m) => m.to).sort(), ['alex@example.com', 'dana@example.com']);
  const after = await slots();
  assert.deepEqual(after.filter((s) => s.status === 'offered').length, 2);
  assert.equal(after.filter((s) => s.draft).length, 0);
  assert.equal((await w.boss.post('/api/drafts/publish')).status, 409, 'nothing left to publish');
  assert.equal((await alex.get('/api/my/games')).data.games.length, 1, 'now Alex sees it');
  await w.close();
});

test('drafts can be saved with a name, opened again and deleted', async () => {
  const w = await world();
  assert.equal((await w.boss.post('/api/drafts', { name: 'Empty' })).status, 409, 'nothing to save');
  await w.boss.post(`/api/slots/${w.slot(0).id}/draft`, { userId: w.people.alex });
  assert.equal((await w.boss.post('/api/drafts', { name: '   ' })).status, 400);
  const saved = await w.boss.post('/api/drafts', { name: 'Saturday plan' });
  assert.equal(saved.status, 201);
  assert.deepEqual([saved.data.draft.name, saved.data.draft.count], ['Saturday plan', 1]);
  assert.equal(typeof saved.data.draft.createdAt, 'number', 'saved with the date and time');
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots.filter((s) => s.draft).length, 0, 'the calendar is clear after saving');
  const list = (await w.boss.get('/api/drafts')).data;
  assert.deepEqual([list.pending, list.drafts.length], [0, 1]);

  // something waiting already: opening needs to say replace
  await w.boss.post(`/api/slots/${w.slot(2).id}/draft`, { userId: w.people.dana });
  assert.equal((await w.boss.post(`/api/drafts/${saved.data.draft.id}/open`)).status, 409);
  const opened = await w.boss.post(`/api/drafts/${saved.data.draft.id}/open`, { replace: true });
  assert.deepEqual([opened.data.loaded, opened.data.skipped], [1, 0]);
  const now = (await w.boss.get('/api/games')).data.games[0].slots;
  assert.deepEqual(now.map((s) => s.draft && s.draft.ref.id), [w.people.alex, null, null], 'the old waiting list was replaced');
  assert.equal((await w.boss.get('/api/drafts')).data.drafts.length, 0, 'opening takes it off the saved list');

  // a pick that is no longer possible is skipped
  await w.boss.post('/api/drafts', { name: 'Again' });
  await w.boss.put(`/api/referees/${w.people.alex}`, { name: 'Alex M', rating: 100 });
  const alexApi = await w.login('alex@example.com');
  await alexApi.put('/api/availability/2026-12-05', { status: 'out' });
  const skipped = await w.boss.post(`/api/drafts/${(await w.boss.get('/api/drafts')).data.drafts[0].id}/open`);
  assert.deepEqual([skipped.data.loaded, skipped.data.skipped], [0, 1]);

  await w.boss.post(`/api/slots/${w.slot(0).id}/draft`, { userId: w.people.dana });
  const keep = (await w.boss.post('/api/drafts', { name: 'Throwaway' })).data.draft;
  assert.equal((await w.boss.del(`/api/drafts/${keep.id}`)).status, 200);
  assert.equal((await w.boss.del(`/api/drafts/${keep.id}`)).status, 404);
  await w.close();
});

test('assignments waiting to be published and saved drafts never reach another league or a referee', async () => {
  const w = await world();
  await w.boss.post(`/api/slots/${w.slot(0).id}/draft`, { userId: w.people.alex });
  const saved = (await w.boss.post('/api/drafts', { name: 'Ours' })).data.draft;
  await w.boss.post(`/api/slots/${w.slot(1).id}/draft`, { userId: w.people.dana });
  const alex = await w.login('alex@example.com');
  for (const [method, url] of [['post', `/api/slots/${w.slot(0).id}/draft`], ['post', '/api/drafts/publish'], ['get', '/api/drafts'], ['post', '/api/drafts'], ['post', `/api/drafts/${saved.id}/open`], ['del', `/api/drafts/${saved.id}`]]) {
    assert.equal((await alex[method](url, ...(method === 'del' || method === 'get' ? [] : [{ userId: w.people.alex, name: 'x' }]))).status, 403, `${method} ${url}`);
  }
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss3@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const zed = admin.createUser(w.db, { leagueId: otherLeague, email: 'zed3@example.com', name: 'Zed', role: 'referee', password: PASSWORD });
  const boss3 = await w.login('boss3@example.com');
  assert.equal((await boss3.post(`/api/slots/${w.slot(2).id}/draft`, { userId: zed })).status, 404, 'cannot draft onto our game');
  assert.equal((await w.boss.post(`/api/slots/${w.slot(2).id}/draft`, { userId: zed })).status, 404, 'we cannot use their referee');
  assert.deepEqual((await boss3.get('/api/drafts')).data, { pending: 0, drafts: [] });
  assert.equal((await boss3.post(`/api/drafts/${saved.id}/open`)).status, 404);
  assert.equal((await boss3.del(`/api/drafts/${saved.id}`)).status, 404);
  assert.equal((await boss3.post('/api/drafts/publish')).status, 409, 'they have nothing waiting, and ours stays untouched');
  assert.equal((await boss3.post(`/api/slots/${w.slot(1).id}/clear`)).status, 404);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[1].draft.ref.id, w.people.dana);
  assert.equal((await w.boss.get('/api/drafts')).data.drafts.length, 1);
  await w.close();
});

test('a declined offer shows red to the assignor until offered again or cleared, and never to another league', async () => {
  const w = await world();
  const slot = w.slot(1);
  await w.boss.post(`/api/slots/${slot.id}/offer`, { userId: w.people.dana });
  const dana = await w.login('dana@example.com');
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[1].declined, null);
  await dana.post(`/api/slots/${slot.id}/respond`, { answer: 'decline' });
  const shown = (await w.boss.get('/api/games')).data.games[0].slots[1];
  assert.equal(shown.status, 'open');
  assert.equal(shown.declined.ref.id, w.people.dana);
  assert.equal((await dana.get('/api/my/games')).data.games.length, 0, 'the referee list does not carry it');
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss4@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss4 = await w.login('boss4@example.com');
  assert.deepEqual((await boss4.get('/api/games')).data.games, []);
  assert.equal((await boss4.post(`/api/slots/${slot.id}/clear`)).status, 404);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[1].declined.ref.id, w.people.dana, 'still red');
  // offering it again, or clearing it, takes the red away
  await w.boss.post(`/api/slots/${slot.id}/offer`, { userId: w.people.alex });
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[1].declined, null);
  const alex = await w.login('alex@example.com');
  await alex.post(`/api/slots/${slot.id}/respond`, { answer: 'decline' });
  assert.ok((await w.boss.get('/api/games')).data.games[0].slots[1].declined);
  await w.boss.post(`/api/slots/${slot.id}/clear`);
  assert.equal((await w.boss.get('/api/games')).data.games[0].slots[1].declined, null);
  await w.close();
});

test('organizations and their levels: assignors add them, checks apply, another league and referees cannot reach them', async () => {
  const w = await world();
  const crews = [['Referee'], ['Referee', 'Assistant 1'], ['Referee', 'Assistant 1', 'Assistant 2'], ['Referee', 'Assistant 1', 'Assistant 2', 'Fourth']];
  const g = (age, level, gender, pay) => ({ age, level, gender, pay });
  const good = { name: 'Valley Club', maxReferees: 4, crews, levels: [{ name: 'MLS Next', rating: 150 }, { name: 'Rec', rating: 350 }], games: [
    g(13, 'MLS Next', '', [{ referees: 1, amounts: [6000] }, { referees: 3, amounts: [6000, 4000, 4000] }]),
    g(13, 'MLS Next', 'female', [{ referees: 3, amounts: [6500, 4500, 4500] }]),
    g(13, 'Rec', '', [{ referees: 2, amounts: [3500, 2500] }])] };
  const made = await w.boss.post('/api/organizations', good);
  assert.equal(made.status, 201);
  const org = made.data.organizations[0];
  assert.deepEqual(org.levels.map((l) => [l.name, l.rating]), [['MLS Next', 150], ['Rec', 350]]);
  assert.deepEqual(org.games.map((x) => [x.age, x.level, x.gender, x.pay.map((p) => p.referees)]), [[13, 'MLS Next', '', [1, 3]], [13, 'MLS Next', 'female', [3]], [13, 'Rec', '', [2]]]);
  assert.deepEqual(org.games[0].pay[1].amounts, [6000, 4000, 4000]);
  assert.equal(org.maxReferees, 4);
  assert.deepEqual(org.crews, crews);
  const blanks = await w.boss.post('/api/organizations', { ...good, name: 'Blanks', games: [g(12, 'Rec', '', [{ referees: 3, amounts: [5000, null, null] }])] });
  assert.equal(blanks.status, 201, 'a position can be left empty');
  assert.deepEqual(blanks.data.organizations.find((o) => o.name === 'Blanks').games[0].pay[0].amounts, [5000, null, null], 'and stays empty, not zero');
  assert.equal((await w.boss.del(`/api/organizations/${blanks.data.organizations.find((o) => o.name === 'Blanks').id}`)).status, 200);
  const okGame = g(12, 'Rec', '', [{ referees: 1, amounts: [5000] }]);
  const withGames = (games) => ({ ...good, name: 'Other', games });
  for (const bad of [{ ...good, name: '' }, { ...good, name: 'Other', maxReferees: 0 }, { ...good, name: 'Other', maxReferees: 11 },
    { ...good, name: 'Other', crews: crews.slice(0, 3) }, { ...good, name: 'Other', crews: [['Referee'], ['Referee'], crews[2], crews[3]] },
    { ...good, name: 'Other', crews: [['Referee'], ['Referee', 'referee'], crews[2], crews[3]] }, { ...good, name: 'Other', crews: [[''], crews[1], crews[2], crews[3]] },
    { ...good, name: 'Other', levels: [] }, { ...good, name: 'Other', levels: [{ name: 'X', rating: 100 }] }, { ...good, name: 'Other', levels: [{ name: 'X', rating: 175 }] },
    { ...good, name: 'Other', levels: [{ name: 'X', rating: 450 }] }, { ...good, name: 'Other', levels: [{ name: '', rating: 200 }] },
    { ...good, name: 'Other', levels: [{ name: 'X', rating: 200 }, { name: 'x', rating: 250 }] },
    withGames([]), withGames(undefined), withGames([{ ...okGame, age: 3 }]), withGames([{ ...okGame, age: undefined }]),
    withGames([{ ...okGame, level: 'Nope' }]), withGames([{ ...okGame, gender: 'robot' }]), withGames([{ ...okGame, pay: [] }]),
    withGames([okGame, okGame]), withGames([okGame, { ...okGame, level: 'rec' }]),
    withGames([{ ...okGame, pay: [{ referees: 5, amounts: [1, 2, 3, 4, 5] }] }]), withGames([{ ...okGame, pay: [{ referees: 2, amounts: [5000] }] }]),
    withGames([{ ...okGame, pay: [{ referees: 1, amounts: [-5] }] }]),
    withGames([{ ...okGame, pay: [{ referees: 1, amounts: [5000] }, { referees: 1, amounts: [4000] }] }])]) {
    assert.equal((await w.boss.post('/api/organizations', bad)).status, 400, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal((await w.boss.post('/api/organizations', withGames([okGame, { ...okGame, gender: 'male' }, { ...okGame, age: 13 }]))).status, 201, 'the same level in other ages and genders is fine');
  assert.equal((await w.boss.del(`/api/organizations/${(await w.boss.get('/api/organizations')).data.organizations.find((o) => o.name === 'Other').id}`)).status, 200);
  assert.equal((await w.boss.post('/api/organizations', { ...good, name: 'valley club' })).status, 409, 'same name');
  // editing: levels keep their ids, new ones are added, missing ones go, and the games are rewritten
  const orgId = org.id;
  const [mls] = org.levels;
  const edited = await w.boss.put(`/api/organizations/${orgId}`, { ...good, name: 'Valley FC', levels: [{ id: mls.id, name: 'MLS Next', rating: 200 }, { name: 'New', rating: 300 }],
    games: [g(14, 'MLS Next', '', [{ referees: 1, amounts: [7000] }]), g(14, 'New', 'coed', [{ referees: 2, amounts: [1000, 900] }])] });
  assert.equal(edited.status, 200);
  const after = edited.data.organizations[0];
  assert.equal(after.name, 'Valley FC');
  assert.deepEqual(after.levels.map((l) => [l.name, l.rating, l.id === mls.id]), [['MLS Next', 200, true], ['New', 300, false]]);
  assert.deepEqual(after.games.map((x) => [x.age, x.level, x.gender, x.levelId === mls.id]), [[14, 'MLS Next', '', true], [14, 'New', 'coed', false]]);
  assert.equal((await w.boss.put(`/api/organizations/${orgId}`, { ...good, levels: [{ id: 999999, name: 'Rec', rating: 350 }], games: [g(12, 'Rec', '', [{ referees: 1, amounts: [1] }])] })).status, 400, 'a level id that is not this organization\'s is refused');
  assert.equal((await w.boss.put(`/api/organizations/${orgId}`, good)).status, 200, 'levels without ids are fine');
  assert.equal((await w.boss.put(`/api/organizations/999999`, good)).status, 404);
  assert.equal((await w.boss.get('/api/organizations')).data.organizations.length, 1, 'nothing half-saved');
  const alex = await w.login('alex@example.com');
  assert.equal((await alex.get('/api/organizations')).status, 403);
  assert.equal((await alex.post('/api/organizations', good)).status, 403);
  const otherLeague = admin.createLeague(w.db, 'Other League');
  admin.createUser(w.db, { leagueId: otherLeague, email: 'boss5@example.com', name: 'Other Boss', role: 'assignor', password: PASSWORD });
  const boss5 = await w.login('boss5@example.com');
  assert.deepEqual((await boss5.get('/api/organizations')).data.organizations, []);
  assert.equal((await boss5.del(`/api/organizations/${made.data.organizations[0].id}`)).status, 404);
  assert.equal((await boss5.put(`/api/organizations/${made.data.organizations[0].id}`, good)).status, 404, 'another league cannot edit it');
  assert.equal((await alex.put(`/api/organizations/${made.data.organizations[0].id}`, good)).status, 403);
  assert.equal((await boss5.post('/api/organizations', good)).status, 201, 'the same name is fine in another league');
  assert.equal((await w.boss.get('/api/organizations')).data.organizations.length, 1);
  assert.equal((await w.boss.del(`/api/organizations/${made.data.organizations[0].id}`)).status, 200);
  await w.close();
});

const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules');
const auth = require('../src/auth');

const game = { id: 1, date: '2026-12-05', start_min: 990 }; // 4:30 PM

test('a referee with nothing set and no other games is free', () => {
  assert.equal(rules.blocker({ game }), '');
});

test('a game 30 minutes away on the same day clashes, one 90 minutes away does not', () => {
  const near = { id: 2, date: '2026-12-05', start_min: 960 };
  const far = { id: 3, date: '2026-12-05', start_min: 1080 };
  assert.match(rules.blocker({ game, otherGames: [near] }), /Already on the 4:00 PM game/);
  assert.equal(rules.blocker({ game, otherGames: [far] }), '');
});

test('a game on another day never clashes', () => {
  assert.equal(rules.blocker({ game, otherGames: [{ id: 2, date: '2026-12-06', start_min: 990 }] }), '');
});

test('the same game is not a clash with itself', () => {
  assert.equal(rules.blocker({ game, otherGames: [game] }), '');
});

test('a day marked not available blocks the game', () => {
  assert.equal(rules.blocker({ game, availability: { status: 'out' } }), 'Marked not available');
});

test('partial availability must cover the whole game', () => {
  const covers = { status: 'partial', from_min: 900, to_min: 1200 };
  const tooEarly = { status: 'partial', from_min: 900, to_min: 1020 }; // ends 5:00 PM, game runs to 6:00 PM
  const tooLate = { status: 'partial', from_min: 1000, to_min: 1260 }; // starts after the game does
  assert.equal(rules.blocker({ game, availability: covers }), '');
  assert.match(rules.blocker({ game, availability: tooEarly }), /Only available 3:00 PM to 5:00 PM/);
  assert.match(rules.blocker({ game, availability: tooLate }), /Only available/);
});

test('all day availability never blocks', () => {
  assert.equal(rules.blocker({ game, availability: { status: 'all' } }), '');
});

test('availability entries are checked', () => {
  assert.equal(rules.checkAvailability({ status: 'all' }), '');
  assert.equal(rules.checkAvailability({ status: 'partial', from: 540, to: 1020 }), '');
  assert.match(rules.checkAvailability({ status: 'maybe' }), /Choose/);
  assert.match(rules.checkAvailability({ status: 'partial', from: 1020, to: 540 }), /after the start/);
  assert.match(rules.checkAvailability({ status: 'partial', from: 100, to: 540 }), /between 6:00 AM/);
  assert.match(rules.checkAvailability({ status: 'partial', from: 545, to: 1020 }), /30-minute/);
  assert.match(rules.checkAvailability({ status: 'partial', from: '540', to: 1020 }), /between/);
});

test('dates must be real calendar dates', () => {
  assert.ok(rules.isDate('2026-12-31'));
  assert.ok(!rules.isDate('2026-02-30'));
  assert.ok(!rules.isDate('2026-1-5'));
  assert.ok(!rules.isDate('tomorrow'));
  assert.ok(!rules.isDate(20261205));
});

test('passwords are stored hashed and verified', () => {
  const stored = auth.hashPassword('correct horse battery');
  assert.ok(!stored.includes('correct horse'));
  assert.ok(auth.verifyPassword('correct horse battery', stored));
  assert.ok(!auth.verifyPassword('wrong horse battery', stored));
  assert.notEqual(stored, auth.hashPassword('correct horse battery'), 'each hash uses a new random salt');
  assert.ok(!auth.verifyPassword('anything', 'garbage'));
});

test('password rules', () => {
  assert.match(auth.checkPassword('short'), /at least 10/);
  assert.match(auth.checkPassword('a'.repeat(201)), /200/);
  assert.match(auth.checkPassword('me@example.com', 'ME@example.com'), /email/);
  assert.equal(auth.checkPassword('a long enough one'), '');
});

test('the login limiter blocks after the limit and frees up after the window', () => {
  const limiter = auth.createLimiter({ limit: 3, windowMs: 1000 });
  assert.equal(limiter.hit('a', 0), 0);
  assert.equal(limiter.hit('a', 1), 0);
  assert.equal(limiter.hit('a', 2), 0);
  assert.ok(limiter.hit('a', 3) > 0, 'fourth try is blocked');
  assert.equal(limiter.hit('b', 3), 0, 'other keys are not affected');
  assert.equal(limiter.hit('a', 1500), 0, 'allowed again after the window');
});

test('drive time: 4:30 for the first mile, 2:15 for each mile to 6, 1:20 beyond, rounded down to 5', () => {
  const { travelMinutes, blocker } = require('../src/rules');
  assert.deepEqual([0, 0.5, 1, 2, 3, 6, 7, 10, 20, 25, 50].map(travelMinutes), [0, 0, 0, 5, 5, 15, 15, 20, 30, 40, 70]);
  assert.equal(travelMinutes(null), null);
  assert.equal(travelMinutes(undefined), null);
  // 11:00 AM start of availability, 50 minutes away, game at 12:00 PM, 30 minutes early: due 11:30 AM, there about 11:50 AM.
  const game = { id: 1, date: '2026-12-05', start_min: 720 };
  const free = { status: 'partial', from_min: 660, to_min: 1200 };
  assert.match(blocker({ game, availability: free, travelMin: 50, earlyMin: 30 }), /Cannot arrive by 11:30 AM/);
  assert.equal(blocker({ game, availability: free, travelMin: 30, earlyMin: 30 }), '', 'arriving exactly on time is fine');
  assert.equal(blocker({ game, availability: { status: 'all' }, travelMin: 50, earlyMin: 30 }), '');
  assert.equal(blocker({ game, availability: free, travelMin: null, earlyMin: 30 }), '');
});

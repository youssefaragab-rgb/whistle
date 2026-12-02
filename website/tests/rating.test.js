// The 100 to 400 rating rules. Plain functions, no server needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLevel, fitFor, gamePriority, RATINGS } = require('../src/rules');

test('a game level is read for its age and whether it is a top league', () => {
  assert.deepEqual(parseLevel('U15 Boys'), { age: 15, top: false });
  assert.deepEqual(parseLevel('u12'), { age: 12, top: false });
  assert.deepEqual(parseLevel('U-14 Girls'), { age: 14, top: false });
  assert.deepEqual(parseLevel('U17 ECNL'), { age: 17, top: true });
  assert.deepEqual(parseLevel('U19 ECNL-RL'), { age: 19, top: true });
  assert.deepEqual(parseLevel('U13 MLS Next'), { age: 13, top: true });
  assert.deepEqual(parseLevel('U16 N1'), { age: 16, top: true });
  assert.deepEqual(parseLevel('U15 Elite'), { age: 15, top: true });
  assert.deepEqual(parseLevel('Adult'), { age: null, top: false });
  assert.deepEqual(parseLevel(''), { age: null, top: false });
  assert.equal(parseLevel('U15 Rec').top, false, 'ordinary words do not make a top league');
  assert.equal(parseLevel('U10 Boys').age, 10);
  assert.equal(parseLevel('Under 15').age, null, 'only the U15 form is read');
});

// One row per rating. Each string lists, for U10 U12 U15 U17 U19 then U15 top and U19 top: f = fit, s = stretch, n = no.
const LEVELS = ['U10', 'U12', 'U15', 'U17', 'U19', 'U15 ECNL', 'U19 ECNL'].map(parseLevel);
const row = (rating, role) => LEVELS.map((level) => fitFor(rating, role, level)[0]).join('');

test('the guide: 100 and 150 suit everything', () => {
  for (const rating of [100, 150]) for (const role of ['CR', 'AR1', 'AR2']) assert.equal(row(rating, role), 'fffffff');
});

test('the guide: 200 is an AR everywhere, and a Center at lower levels', () => {
  assert.equal(row(200, 'AR1'), 'fffffff');
  assert.equal(row(200, 'CR'), 'fffffnn');
});

test('the guide: 250 does lower levels at all ages, and top levels only as an AR up to U15', () => {
  assert.equal(row(250, 'CR'), 'fffffnn');
  assert.equal(row(250, 'AR2'), 'ffffffn');
});

test('the guide: 300 centers lower levels up to U15 and may stretch to older ARs and younger top games', () => {
  assert.equal(row(300, 'CR'), 'fffnnnn');
  assert.equal(row(300, 'AR1'), 'fffsssn');
  assert.equal(fitFor(300, 'CR', parseLevel('U12 ECNL')), 'stretch', 'a younger top-league game is a possible stretch');
});

test('the guide: 350 centers U12, 400 only ARs lower levels up to U15', () => {
  assert.equal(row(350, 'CR'), 'ffnnnnn');
  assert.equal(row(350, 'AR1'), 'fffnnnn');
  assert.equal(row(400, 'CR'), 'nnnnnnn', 'a new referee is not a Center');
  assert.equal(row(400, 'AR1'), 'fffnnnn');
});

test('a level with no age is treated as the oldest, and unknown ratings are "unrated"', () => {
  assert.equal(fitFor(350, 'CR', parseLevel('')), 'no');
  assert.equal(fitFor(150, 'CR', parseLevel('')), 'fit');
  assert.equal(fitFor(null, 'CR', parseLevel('U12')), 'unrated');
  assert.equal(fitFor(123, 'CR', parseLevel('U12')), 'unrated');
  assert.deepEqual(RATINGS, [100, 150, 200, 250, 300, 350, 400]);
});

test('top leagues come first, then the older ages', () => {
  const order = ['U10', 'U19', 'U12 ECNL', 'U15', 'U19 MLS Next'].map(parseLevel).sort((a, b) => gamePriority(b) - gamePriority(a));
  assert.deepEqual(order.map((l) => `${l.age}${l.top ? 'T' : ''}`), ['19T', '12T', '19', '15', '10']);
});

// The filters behind every list: games, referees, the Assign list, suggestions, a referee's own games.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../public/filters.js');

const slot = (role, status = 'open', name = null, id = null, conflict = '') => ({ id: Math.random(), role, status, conflict, ref: name ? { id, name } : null });
const game = (id, over = {}) => ({ id, date: '2026-12-05', start: 540, home: 'Harbor FC', away: 'Summit', level: 'U12 Boys', venue: 'North Park', field: 'Field 1', miles: 10, preset: null,
  slots: [slot('CR'), slot('AR1'), slot('AR2')], ...over });

const GAMES = [
  game(1),                                                                                   // Sat 9:00 U12 Boys
  game(2, { date: '2026-12-06', start: 780, level: 'U15 Girls', venue: 'South Park', miles: 25, preset: { id: 7, name: 'Base' } }), // Sun 1:00 PM
  game(3, { date: '2026-12-12', start: 1020, level: 'U17 ECNL', venue: 'North Park', miles: null, preset: { id: 8, name: 'High Level' },
    slots: [slot('CR', 'confirmed', 'Avery', 11), slot('AR1', 'confirmed', 'Blake', 12), slot('AR2', 'confirmed', 'Cam', 13)] }),
  game(4, { date: '2026-12-13', start: 600, level: 'U19', venue: 'East Field', miles: 40, home: 'Eagles', away: 'Hawks',
    slots: [slot('CR', 'offered', 'Avery', 11, 'Already on the 9:00 AM game'), slot('AR1'), slot('AR2', 'confirmed', 'Dana', 14)] }),
];
const ids = (list) => list.map((g) => g.id);
const withF = (over) => ({ ...F.newGameFilters(), ...over });

test('a game level is read for age, gender and top league', () => {
  assert.deepEqual(F.gameTraits({ level: 'U12 Boys' }), { age: 12, gender: 'Boys', top: false });
  assert.deepEqual(F.gameTraits({ level: 'U15 Girls' }), { age: 15, gender: 'Girls', top: false });
  assert.deepEqual(F.gameTraits({ level: 'U17 ECNL' }), { age: 17, gender: 'Not stated', top: true });
  assert.equal(F.gameTraits({ level: 'U14 Coed' }).gender, 'Coed');
  assert.equal(F.gameTraits({ level: 'Women' }).gender, 'Girls', 'women is read as girls, and not mistaken for men');
  assert.equal(F.gameTraits({ level: 'Mens Open' }).gender, 'Boys');
  assert.deepEqual(F.gameTraits({ level: '' }), { age: null, gender: 'Not stated', top: false });
});

test('no filters shows every game', () => {
  assert.deepEqual(ids(F.filterGames(GAMES, F.newGameFilters())), [1, 2, 3, 4]);
  assert.deepEqual(F.activeGameFilters(F.newGameFilters()), []);
});

test('games: by date range and start time', () => {
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ dateFrom: '2026-12-06', dateTo: '2026-12-12' }))), [2, 3], 'both ends are included');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ dateFrom: '2026-12-12' }))), [3, 4]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ timeFrom: '12:00' }))), [2, 3]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ timeTo: '10:00' }))), [1, 4], 'a 10:00 start is included');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ timeFrom: '09:30', timeTo: '14:00' }))), [2, 4]);
});

test('games: by venue, age, gender and level type', () => {
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ venues: ['North Park'] }))), [1, 3]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ venues: ['North Park', 'East Field'] }))), [1, 3, 4], 'several venues add together');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ ages: ['12', '17'] }))), [1, 3]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ ages: ['19'] }))), [4]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ genders: ['Girls'] }))), [2]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ genders: ['Not stated'] }))), [3, 4]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ tiers: ['top'] }))), [3]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ tiers: ['standard'] }))), [1, 2, 4]);
});

test('games: by what still needs doing, who is on them, distance and status', () => {
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ staffing: ['center'] }))), [1, 2], 'games with an open Center slot');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ staffing: ['assistant'] }))), [1, 2, 4], 'games with an open assistant slot');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ staffing: ['needs'] }))), [1, 2, 4]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ staffing: ['full'] }))), [3]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ staffing: ['empty'] }))), [1, 2]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ staffing: ['full', 'empty'] }))), [1, 2, 3], 'several staffing choices add together');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ staffing: ['center', 'full'] }))), [1, 2, 3]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ referee: '11' }))), [3, 4], 'games a referee is on');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ maxMiles: '10' }))), [1], 'within 10 miles; a game with no distance is not included');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ maxMiles: 30 }))), [1, 2]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ maxMiles: '0' }))), []);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ status: 'conflict' }))), [4]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ status: 'offered' }))), [4]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ status: 'confirmed' }))), [3, 4]);
});

test('games: search covers teams, place, level, preset and referees, and filters combine', () => {
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ query: 'eagles' }))), [4]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ query: 'south park' }))), [2]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ query: 'high level' }))), [3], 'the preset name');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ query: 'dana' }))), [4], 'a referee on the game');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ query: '  ECNL ' }))), [3]);
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ venues: ['North Park'], genders: ['Boys'], timeTo: '10:00' }))), [1], 'every filter has to match');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ venues: ['North Park'], staffing: ['full'], maxMiles: '5' }))), [], 'nothing matches, and that is an empty list not an error');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ venues: ['North Park'], staffing: ['full', 'center'] }))), [1, 3], 'staffing choices add together, then combine with the venue');
});

test('the chips above the list describe each active filter and can be removed one at a time', () => {
  const f = withF({ dateFrom: '2026-12-05', venues: ['North Park', 'East Field'], ages: ['12'], tiers: ['top'], staffing: ['needs', 'center'], referee: '11', maxMiles: '15' });
  const chips = F.activeGameFilters(f, { refereeName: (id) => ({ 11: 'Avery' }[id]) });
  assert.deepEqual(chips.map((c) => c.label), ['From 2026-12-05', 'North Park', 'East Field', 'U12', 'Top league', 'Needs referees', 'Needs a Center', 'Referee: Avery', 'Within 15 miles']);
  const less = F.withoutGameFilter(f, 'venues', 'North Park');
  assert.deepEqual(less.venues, ['East Field']);
  assert.deepEqual(f.venues, ['North Park', 'East Field'], 'the original is not changed');
  assert.deepEqual(F.withoutGameFilter(f, 'staffing', 'needs').staffing, ['center']);
  assert.equal(F.withoutGameFilter(f, 'maxMiles', '15').maxMiles, '');
  assert.equal(F.withoutGameFilter(f, 'dateFrom', '2026-12-05').dateFrom, '');
  let left = f;
  for (const chip of chips) left = F.withoutGameFilter(left, chip.key, chip.value);
  assert.deepEqual(F.activeGameFilters(left), [], 'removing every chip clears the filter');
});

const REFS = [
  { id: 1, name: 'Avery Stone', email: 'avery@x.test', phone: '(916) 555-0100', address: '1 Oak St', level: 'National', rating: 100, ussfId: '2000111122223333', ussfCheckedAt: 5, active: true, holds: 2 },
  { id: 2, name: 'Blake Rivera', email: 'blake@x.test', phone: '', address: '', level: 'Regional', rating: 150, ussfId: '2000999988887777', ussfCheckedAt: null, active: true, holds: 0 },
  { id: 3, name: 'Cam Hayes', email: 'cam@x.test', phone: '', address: '', level: '', rating: null, ussfId: '', ussfCheckedAt: null, active: false, holds: 0 },
];
test('referees: by search, status, rating, license level, ID check and whether they have games', () => {
  const run = (over) => F.filterReferees(REFS, { ...F.newRefereeFilters(), ...over }).map((r) => r.id);
  assert.deepEqual(run({}), [1, 2, 3]);
  assert.deepEqual(run({ query: '555-0100' }), [1], 'phone');
  assert.deepEqual(run({ query: '9999' }), [2], 'the US Soccer ID');
  assert.deepEqual(run({ query: 'oak' }), [1], 'address');
  assert.deepEqual(run({ status: 'active' }), [1, 2]);
  assert.deepEqual(run({ status: 'inactive' }), [3]);
  assert.deepEqual(run({ ratings: ['100', '150'] }), [1, 2]);
  assert.deepEqual(run({ ratings: ['none'] }), [3], 'not rated');
  assert.deepEqual(run({ levels: ['Regional', 'none'] }), [2, 3]);
  assert.deepEqual(run({ ussf: 'checked' }), [1]);
  assert.deepEqual(run({ ussf: 'unchecked' }), [2], 'has an ID that nobody has checked');
  assert.deepEqual(run({ ussf: 'none' }), [3], 'no ID entered');
  assert.deepEqual(run({ holds: 'has' }), [1]);
  assert.deepEqual(run({ holds: 'none' }), [2, 3]);
  assert.deepEqual(run({ status: 'active', holds: 'none', ratings: ['150'] }), [2]);
});

test('Referees table sorting: a header click goes ascending, then descending, then back to no sort', () => {
  let sort = null;
  sort = F.nextSort(sort, 'name'); assert.deepEqual(sort, { key: 'name', dir: 'asc' });
  sort = F.nextSort(sort, 'name'); assert.deepEqual(sort, { key: 'name', dir: 'desc' });
  sort = F.nextSort(sort, 'name'); assert.equal(sort, null, 'the third click removes the sort');
  assert.deepEqual(F.nextSort({ key: 'name', dir: 'desc' }, 'rating'), { key: 'rating', dir: 'asc' }, 'another column starts at ascending');
});

test('Referees table sorting: every column, blanks last, and the original order is kept for ties and for no sort', () => {
  const rows = [
    { id: 1, name: 'cam', email: 'z@x.test', phone: '(916) 555-0110', level: 'State', rating: 250, holds: 3, active: true },
    { id: 2, name: 'Avery', email: 'b@x.test', phone: '', level: '', rating: null, holds: 0, active: false },
    { id: 3, name: 'blake', email: 'a@x.test', phone: '(916) 555-0102', level: 'FIFA', rating: 100, holds: 12, active: true },
    { id: 4, name: 'Dana', email: 'c@x.test', phone: '(916) 555-0101', level: 'Grassroots', rating: 100, holds: 3, active: true },
  ];
  const order = (key, dir) => F.sortReferees(rows, { key, dir }).map((r) => r.id);
  assert.deepEqual(F.sortReferees(rows, null), rows, 'no sort leaves the list as it was');
  assert.deepEqual(order('name', 'asc'), [2, 3, 1, 4], 'A to Z, ignoring capitals');
  assert.deepEqual(order('name', 'desc'), [4, 1, 3, 2]);
  assert.deepEqual(order('email', 'asc'), [3, 2, 4, 1]);
  assert.deepEqual(order('phone', 'asc'), [4, 3, 1, 2], 'no phone goes last');
  assert.deepEqual(order('phone', 'desc'), [1, 3, 4, 2], 'and still last when sorted the other way');
  assert.deepEqual(order('level', 'asc'), [4, 1, 3, 2], 'Grassroots up to FIFA, not set last');
  assert.deepEqual(order('level', 'desc'), [3, 1, 4, 2]);
  assert.deepEqual(order('rating', 'asc'), [3, 4, 1, 2], 'best (100) first, not rated last; the two 100s keep their order');
  assert.deepEqual(order('rating', 'desc'), [1, 3, 4, 2], 'the two 100s still keep their original order');
  assert.deepEqual(order('holds', 'asc'), [2, 1, 4, 3], 'a 0 is a real number and sorts first; ties keep their order');
  assert.deepEqual(order('holds', 'desc'), [3, 1, 4, 2]);
  assert.deepEqual(order('status', 'asc'), [1, 3, 4, 2], 'active before inactive');
  assert.deepEqual(order('status', 'desc'), [2, 1, 3, 4]);
  assert.deepEqual(F.sortReferees(rows, { key: 'nope', dir: 'asc' }), rows, 'an unknown column changes nothing');
  assert.deepEqual(rows.map((r) => r.id), [1, 2, 3, 4], 'the original list is never changed');
});

test('the Assign list: by name, availability, fit, rating and license level', () => {
  const people = [
    { id: 1, name: 'Ace', level: 'National', rating: 100, fit: 'fit', reason: '' },
    { id: 2, name: 'Busy', level: 'State', rating: 150, fit: 'fit', reason: 'Marked not available' },
    { id: 3, name: 'Mid', level: '', rating: 250, fit: 'no', reason: '' },
    { id: 4, name: 'New', level: '', rating: null, fit: 'unrated', reason: '' },
  ];
  const run = (over) => F.filterCandidates(people, { ...F.newCandidateFilters(), ...over }).map((p) => p.id);
  assert.deepEqual(run({}), [1, 2, 3, 4]);
  assert.deepEqual(run({ query: 'bu' }), [2]);
  assert.deepEqual(run({ freeOnly: true }), [1, 3, 4]);
  assert.deepEqual(run({ fits: ['fit'] }), [1, 2]);
  assert.deepEqual(run({ fits: ['fit'], freeOnly: true }), [1]);
  assert.deepEqual(run({ fits: ['no', 'unrated'] }), [3, 4]);
  assert.deepEqual(run({ ratings: ['100', 'none'] }), [1, 4]);
  assert.deepEqual(run({ levels: ['National'] }), [1]);
  assert.deepEqual(run({ levels: ['none'] }), [3, 4]);
});

test('Suggest assignments: by name or game, by Center or AR, and by date', () => {
  const picks = [
    { name: 'Ace', role: 'CR', home: 'Harbor', away: 'Summit', venue: 'North Park', level: 'U19', date: '2026-12-05' },
    { name: 'Chris', role: 'AR1', home: 'Harbor', away: 'Summit', venue: 'North Park', level: 'U19', date: '2026-12-05' },
    { name: 'Dana', role: 'AR2', home: 'Eagles', away: 'Hawks', venue: 'East Field', level: 'U15', date: '2026-12-12' },
  ];
  const run = (over) => F.filterPicks(picks, { ...F.newPickFilters(), ...over }).map((p) => p.name);
  assert.deepEqual(run({}), ['Ace', 'Chris', 'Dana']);
  assert.deepEqual(run({ query: 'eagles' }), ['Dana']);
  assert.deepEqual(run({ query: 'north' }), ['Ace', 'Chris']);
  assert.deepEqual(run({ roles: ['CR'] }), ['Ace']);
  assert.deepEqual(run({ roles: ['AR'] }), ['Chris', 'Dana'], 'both assistant slots count as AR');
  assert.deepEqual(run({ dateFrom: '2026-12-06' }), ['Dana']);
  assert.deepEqual(run({ dateTo: '2026-12-05' }), ['Ace', 'Chris']);
});

test('a referee\'s upcoming games, import rows, and presets and files by name', () => {
  const list = [{ status: 'offered', date: '2026-12-05' }, { status: 'confirmed', date: '2026-12-12' }, { status: 'confirmed', date: '2026-12-19' }];
  const run = (over) => F.filterUpcoming(list, { ...F.newUpcomingFilters(), ...over }).length;
  assert.deepEqual([run({}), run({ status: 'confirmed' }), run({ dateFrom: '2026-12-12', dateTo: '2026-12-12' }), run({ status: 'offered', dateFrom: '2026-12-10' })], [3, 2, 1, 0]);
  const rows = [{ status: 'ok' }, { status: 'duplicate' }, { status: 'error' }, { status: 'ok' }];
  assert.deepEqual([F.filterImportRows(rows, 'all').length, F.filterImportRows(rows, 'ok').length, F.filterImportRows(rows, 'error').length], [4, 2, 1]);
  assert.deepEqual(F.filterByName([{ name: 'Test Base' }, { name: 'High Level' }], 'LEVEL').map((x) => x.name), ['High Level']);
  assert.deepEqual(F.filterByName([{ title: 'Referee rating guide' }], 'guide', 'title').length, 1);
  assert.equal(F.filterByName([{ name: 'a' }], '').length, 1);
});

test('a referee\'s own games: by search, status, role and date', () => {
  const mine = [
    { game: { home: 'Harbor', away: 'Summit', venue: 'North Park', field: 'F1', level: 'U12', date: '2026-12-05' }, slot: { role: 'CR', status: 'confirmed' } },
    { game: { home: 'Eagles', away: 'Hawks', venue: 'East Field', field: '', level: 'U15', date: '2026-12-12' }, slot: { role: 'AR1', status: 'offered' } },
    { game: { home: 'Owls', away: 'Wolves', venue: 'North Park', field: 'F2', level: 'U19', date: '2026-12-13' }, slot: { role: 'AR2', status: 'confirmed' } },
  ];
  const run = (over) => F.filterMine(mine, { ...F.newMineFilters(), ...over }).map((x) => x.game.home);
  assert.deepEqual(run({}), ['Harbor', 'Eagles', 'Owls']);
  assert.deepEqual(run({ query: 'north' }), ['Harbor', 'Owls']);
  assert.deepEqual(run({ status: 'offered' }), ['Eagles']);
  assert.deepEqual(run({ roles: ['AR'] }), ['Eagles', 'Owls']);
  assert.deepEqual(run({ roles: ['CR'], status: 'confirmed' }), ['Harbor']);
  assert.deepEqual(run({ dateFrom: '2026-12-10' }), ['Eagles', 'Owls']);
});

test('within N miles of a referee uses their distance to each park; without a referee it uses the miles typed on the game', () => {
  const distances = new Map([['north park', 4.2], ['south park', 18], ['east field', 60]]);
  const near = (maxMiles, nearRef = '11') => ids(F.filterGames(GAMES, withF({ maxMiles, nearRef }), distances));
  assert.deepEqual(near('5'), [1, 3], 'North Park is 4.2 miles from them, whatever miles were typed on the game');
  assert.deepEqual(near('20'), [1, 2, 3]);
  assert.deepEqual(near('0'), []);
  assert.deepEqual(near('5', ''), [], 'with no referee chosen the typed miles are used (game 1 has 10)');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ maxMiles: '5', nearRef: '11' }), null)), ids(GAMES), 'nothing is hidden while the distances load');
  assert.deepEqual(ids(F.filterGames(GAMES, withF({ maxMiles: '5', nearRef: '11' }), new Map())), [], 'a referee with no address on the map is near nothing');
  const chips = F.activeGameFilters(withF({ maxMiles: '15', nearRef: '11' }), { nearName: () => 'Avery' });
  assert.deepEqual(chips.map((c) => c.label), ['Within 15 miles of Avery\'s home']);
  assert.equal(F.withoutGameFilter(withF({ maxMiles: '15', nearRef: '11' }), 'maxMiles', '15').nearRef, '', 'removing the distance also removes the referee');
  assert.deepEqual(F.activeGameFilters(withF({ nearRef: '11' }), { nearName: () => 'Avery' }).map((c) => c.label), ['Near Avery']);
});

test('future and past split games by whether they have started, and the state switch splits assigned, missing and cancelled', () => {
  const now = { date: '2026-12-06', minutes: 700 }; // Sunday 11:40 AM
  // Game 1 (Dec 5) and the 9:00 AM game on Dec 6 are past; the 1:00 PM game that day and later days are future.
  const today9 = game(5, { date: '2026-12-06', start: 540 });
  const all = [...GAMES, today9];
  assert.deepEqual(ids(F.filterGames(all, withF({ when: 'future' }), null, now)), [2, 3, 4]);
  assert.deepEqual(ids(F.filterGames(all, withF({ when: 'past' }), null, now)), [1, 5]);
  assert.deepEqual(ids(F.filterGames(all, withF({ when: '' }), null, now)), [1, 2, 3, 4, 5], 'no choice shows everything');
  const cancelled = game(6, { cancelled: true });
  const list = [...GAMES, cancelled];
  assert.deepEqual(ids(F.filterGames(list, withF({ state: 'assigned' }))), [3], 'every slot has someone on it');
  assert.deepEqual(ids(F.filterGames(list, withF({ state: 'missing' }))), [1, 2, 4], 'a slot is still open; cancelled games are not missing anything');
  assert.deepEqual(ids(F.filterGames(list, withF({ state: 'cancelled' }))), [6]);
  assert.deepEqual(ids(F.filterGames(list, withF({ state: 'all' }))), [1, 2, 3, 4, 6]);
});

// Assignor: the Games page (the schedule: add, import, edit, see who is on each game) and the Assign page (calendar, batch assign, suggestions).
// The same script runs both; ASSIGN says which one this is.
const ASSIGN = document.body.dataset.page === 'Assign';
const FILTERS = [['all', 'All'], ['open', 'Open'], ['offered', 'Offered'], ['confirmed', 'Confirmed'], ['conflict', 'Conflict']];
const asked = new URLSearchParams(location.search).get('show');
// Games page filters start on Future; the Assign page shows every game.
const freshFilters = () => { const f = Filters.newGameFilters(); if (!ASSIGN) f.when = 'future'; return f; };
const view = { selected: new Set(), hideEmpty: false, venueNames: [], dateOpen: false, month: '', anchor: '', mode: ASSIGN ? 'grid' : 'sheet', gridDay: (ASSIGN && new URLSearchParams(location.search).get('day')) || '', bolt: null, boltRefs: [], boltDay: '', boltQuery: '', drafts: [], draftsOpen: false, dayOpen: false, dayFree: false, dayMonth: '', gridDays: [], refSort: 'avail', refFilter: { avail: [], ratings: [], levels: [] }, refMenuOpen: false, games: [], presets: [], referees: [], distances: null, distFor: '', nearSpot: 'ok', f: freshFilters(), panelOpen: false };
view.f.status = FILTERS.some(([key]) => key === asked) ? asked : 'all';

const allSlots = () => view.games.flatMap((g) => g.slots);
// A slot shows as a conflict when the server found a clash; otherwise its own status.
const shownStatus = (s) => (s.conflict ? 'conflict' : s.status);
// Assignments waiting to be published (chosen, but the referee has not been told).
const waitingSlots = () => allSlots().filter((s) => s.draft);

async function load() {
  const [games, presets, people, parks, saved] = await Promise.all([api.get('/api/games'), api.get('/api/presets'), api.get('/api/referees'),
    ASSIGN ? Promise.resolve({ venues: [] }) : api.get('/api/venues'), ASSIGN ? api.get('/api/drafts') : Promise.resolve({ drafts: [] })]);
  view.drafts = saved.drafts;
  // Cancelled games stay on the Games page, but there is nothing to assign on them.
  view.games = ASSIGN ? games.games.filter((g) => !g.cancelled) : games.games;
  view.venueNames = parks.venues.map((v) => v.name);
  const ids = new Set(view.games.map((g) => g.id));
  view.selected = new Set([...view.selected].filter((id) => ids.has(id)));
  view.referees = people.referees.filter((r) => r.active);
  view.presets = presets.presets;
  renderPanel();
  render();
}

function slotHtml(s) {
  const key = `slot-${s.id}`;
  const status = shownStatus(s);
  const action = s.status === 'open' && ASSIGN
    ? `<button type="button" class="btn btn-primary" data-assign="${s.id}" data-key="${key}" aria-label="Assign ${s.role}">Assign</button>` : '';
  return `<li class="slot${s.status === 'open' ? ' slot-open' : ''}" data-key="row-${key}" tabindex="-1">
    <span class="slot-role">${s.role}</span>${s.ref && !ASSIGN ? `<span class="slot-name">${esc(s.ref.name)}</span>` : s.ref
      ? `<button type="button" class="name-link slot-name" data-ref="${s.ref.id}" data-slot="${s.id}" data-key="ref-${s.id}" aria-label="${esc(s.ref.name)}, ${s.role}. See details or unassign">${esc(s.ref.name)}</button>`
      : '<span class="slot-name"></span>'}${chip(status)}${action}</li>`;
}

// The little tick box on every game: on a list card, a calendar card and a spreadsheet row. Several can be picked at once.
const selBtn = (game) => `<button type="button" class="selbtn" data-select="${game.id}" data-key="sel-${game.id}" aria-pressed="${view.selected.has(game.id)}" aria-label="Select ${esc(teams(game))}"><span class="selbox">${icon('check')}</span></button>`;
const cancelledTag = (game) => (game.cancelled ? ' <span class="tag-cancelled">Cancelled</span>' : '');

function gameHtml(game) {
  // A conflict shows its reason and the way to fix it in the same place.
  const notes = game.slots.filter((s) => s.conflict).map((s) => `<div class="conflict-note">${icon('warn')}<span>${esc(s.ref.name)}: ${esc(s.conflict)}.</span>
    ${ASSIGN ? `<button type="button" class="btn btn-secondary" data-assign="${s.id}" data-key="slot-${s.id}" aria-label="Replace ${s.role} on ${esc(teams(game))}">Replace ${s.role}</button>` : ''}</div>`).join('');
  return `<article class="card game${view.selected.has(game.id) ? ' is-selected' : ''}${game.cancelled ? ' is-cancelled' : ''}">
    <div><div class="game-time num">${clock(game.start)}</div><div class="caption">${dayText(game.date)}</div></div>
    <div><div class="game-head"><div><h3>${esc(teams(game))}${cancelledTag(game)}</h3><div class="caption">${esc([game.level, game.preset && game.preset.name, place(game)].filter(Boolean).join(' · '))}</div></div>
      <div class="row">${selBtn(game)}<button type="button" class="btn btn-ghost" data-edit-game="${game.id}" data-key="edit-${game.id}" aria-label="Edit game ${esc(teams(game))}">${icon('gear')}Edit</button></div></div>
      <ul class="slots" aria-label="Referees">${game.slots.map(slotHtml).join('')}</ul>${notes}</div>
  </article>`;
}

/* ---------- grid view: one day, a column for every field, a calendar of hours down the side ---------- */
// The calendar always shows 7:00 AM to 10:00 PM, hour by hour, and grows if a game falls outside that. A game is as tall as it is long.
const HOUR_PX = 76;
const GRID_FROM = 7;
const GRID_TO = 22;
// The little x next to a name on the Assign page. It asks first, then takes them off.
const removeButton = (s, game, name) => `<button type="button" class="slot-x" data-remove-slot="${s.id}" data-key="x-${s.id}" title="Remove ${esc(name)} from this game" aria-label="Remove ${esc(name)} from game ${game.id}">${icon('close')}</button>`;
// Why the picked referee cannot take an open slot ('' when they can).
const boltReason = (s) => {
  const info = view.bolt.slots.get(s.id);
  return !info ? 'Not on this day' : info.reason || (info.fit === 'no' ? 'Rating does not suit this role' : '');
};
const isTakeable = (s) => s.status === 'open' && !s.draft && !boltReason(s);
const gridSlot = (s, game) => {
  const key = `slot-${s.id}`;
  const status = shownStatus(s);
  const picked = ASSIGN && view.bolt && s.status === 'open' && !s.draft;
  let inner;
  if (!ASSIGN) {
    inner = s.ref
      ? `<span class="gslot-who"><span class="slot-name" title="${esc(s.conflict ? `${s.ref.name}: ${s.conflict}` : s.ref.name)}">${esc(s.ref.name)}</span>${chip(status)}</span>`
      : '<span class="slot-name muted">Open</span>';
  } else if (s.draft) {
    const name = s.draft.ref.name;
    inner = `<span class="gslot-who"><span class="slot-who-name"><span class="slot-name" title="${esc(`${name}: waiting to be published`)}">${esc(name)}</span>${removeButton(s, game, name)}</span></span>`;
  } else if (s.declined) {
    // Turned the game down: stays red until it is offered to someone again or the x clears it. If a referee is picked, they can still be assigned here.
    const name = s.declined.ref.name;
    inner = `<span class="gslot-who"><span class="slot-who-name"><span class="slot-name" title="${esc(`${name} turned this game down`)}">${esc(name)}</span>${removeButton(s, game, name)}</span><span class="declined-tag">Declined</span></span>${picked && isTakeable(s) ? boltSlot(s, game) : ''}`;
  } else if (picked) {
    inner = boltSlot(s, game);
  } else if (s.ref) {
    inner = `<span class="gslot-who"><span class="slot-who-name"><button type="button" class="name-link slot-name" data-ref="${s.ref.id}" data-slot="${s.id}" data-key="ref-${s.id}" title="${esc(s.conflict ? `${s.ref.name}: ${s.conflict}` : s.ref.name)}" aria-label="${esc(s.ref.name)}, ${s.role}${s.conflict ? `, conflict: ${esc(s.conflict)}` : ''}. See details or unassign">${esc(s.ref.name)}</button>${removeButton(s, game, s.ref.name)}</span>${chip(status)}</span>`;
  } else {
    inner = `<button type="button" class="btn btn-primary btn-assign" data-assign="${s.id}" data-key="${key}" aria-label="Assign ${s.role} on ${esc(teams(game))}">Assign</button>`;
  }
  const red = picked && !s.declined && boltReason(s);
  const mine = s.draft && view.bolt && s.draft.ref.id === view.bolt.ref.id; // the referee being assigned right now
  const kind = s.draft ? (mine ? 'draft gslot-draft-mine' : 'draft') : s.ref ? status : s.declined ? 'declined' : 'open';
  return `<li class="gslot gslot-${kind}${red ? ' gslot-na' : ''}" data-key="row-${key}" tabindex="-1"><span class="slot-role">${s.role}</span>${inner}</li>`;
};
// An open slot while a referee is picked: one tap assigns them (it waits to be published), or a short note says why they cannot.
function boltSlot(s, game) {
  const info = view.bolt.slots.get(s.id);
  const name = view.bolt.ref.name;
  const reason = boltReason(s);
  if (reason) return `<span class="gslot-why" title="${esc(`${name}: ${reason}`)}">${info && info.fit === 'no' && !info.reason ? 'Not suited' : 'Unavailable'}<span class="sr-only">: ${esc(reason)}</span></span>`;
  const stretch = info.fit === 'stretch' || info.fit === 'unrated';
  const tag = info.fit === 'stretch' ? 'Stretch' : info.fit === 'unrated' ? 'Not rated' : '';
  const away = info.miles === null || info.miles === undefined ? '' : `${milesText(info.miles)}${info.travel === null ? '' : `, about ${info.travel} min`}`;
  return `${tag ? `<span class="gslot-tag">${tag}</span>` : ''}${away ? `<span class="gslot-meta" title="${esc(away)} from ${esc(name)}'s home">${milesText(info.miles)}</span>` : ''}<button type="button" class="btn ${stretch ? 'btn-secondary' : 'btn-primary'} btn-assign" data-bolt-assign="${s.id}" data-key="slot-${s.id}" aria-label="Assign ${esc(name)} as ${s.role} on ${esc(teams(game))}${tag ? `, ${tag.toLowerCase()}` : ''}">Assign</button>`;
}
// The level text split into the age (U15) and the rest (Boys, ECNL...), shown beside the referee squares.
// Age and gender in one tag (U12M, U12F, U12C for coed). The level is the league the game is played in: the "League" typed on the game,
// or, until that is filled in, whatever else the level text says (for example ECNL).
const levelParts = (game) => {
  const text = String(game.level || '');
  const age = text.match(/\bU[- ]?(\d{1,2})\b/i);
  const gender = { Boys: 'M', Girls: 'F', Coed: 'C' }[Filters.gameTraits(game).gender] || '';
  const rest = text.replace(/\bU[- ]?\d{1,2}\b/i, '').replace(/\b(girls?|boys?|women'?s?|men'?s?|co-?ed|mixed)\b/ig, '').replace(/\s+/g, ' ').trim();
  return { age: age ? `U${age[1]}${gender}` : '—', level: game.division || rest || '—' };
};
const gridGame = (game, base) => {
  const { age, level } = levelParts(game);
  const top = ((game.start - base * 60) / 60) * HOUR_PX;
  const height = ((game.length || 90) / 60) * HOUR_PX;
  // The picked referee cannot work anything here (a game they are already on is not reddened).
  const notForThem = ASSIGN && view.bolt && !game.slots.some(isTakeable)
    && !game.slots.some((s) => (s.draft ? s.draft.ref.id : s.ref && s.ref.id) === view.bolt.ref.id);
  return `<article class="gcard${view.selected.has(game.id) ? ' is-selected' : ''}${game.cancelled ? ' is-cancelled' : ''}${notForThem ? ' is-na' : ''}" style="top:${top}px;height:${height}px" aria-label="${esc(`${teams(game)}, ${clock(game.start)}${notForThem ? `, not available for ${view.bolt.ref.name}` : ''}`)}">
    <div class="gcard-head"><strong>${esc(teams(game))}${cancelledTag(game)}</strong>${ASSIGN ? '' : selBtn(game)}
      <button type="button" class="btn btn-ghost btn-icon" data-edit-game="${game.id}" data-key="edit-${game.id}" aria-label="Edit game ${esc(teams(game))}">${icon('gear')}</button></div>
    <div class="gcard-body">
      <ul class="gslots" aria-label="Referees">${game.slots.map((s) => gridSlot(s, game)).join('')}</ul>
      <dl class="ginfo"><div><dt class="sr-only">Age</dt><dd>${esc(age)}</dd></div>${level === '—' ? '' : `<div><dt class="sr-only">Level</dt><dd title="${esc(level)}">${esc(level)}</dd></div>`}</dl>
    </div></article>`;
};
// Every park in the league (the parks list plus any park named on a game), each with every field a game has used there.
function parkColumns() {
  const columns = new Map();
  const names = new Map(view.venueNames.map((n) => [n.toLowerCase(), n]));
  view.games.forEach((g) => names.set(g.venue.toLowerCase(), names.get(g.venue.toLowerCase()) || g.venue));
  names.forEach((name, key) => columns.set(`${key}|`, { venue: name, field: '' }));
  view.games.forEach((g) => { if (g.field) { columns.delete(`${g.venue.toLowerCase()}|`); columns.set(`${g.venue.toLowerCase()}|${g.field}`, { venue: names.get(g.venue.toLowerCase()), field: g.field }); } });
  return columns;
}
// The day picker on the Assign page: a month calendar under the date. Months before the real current month are greyed out and cannot be opened.
function drawDayPop() {
  const pop = $('#day-pop');
  if (!pop) return;
  const thisMonth = isoDay(new Date()).slice(0, 7);
  if (!view.dayMonth) view.dayMonth = view.gridDay.slice(0, 7) < thisMonth ? thisMonth : view.gridDay.slice(0, 7);
  const [y, m] = view.dayMonth.split('-').map(Number);
  const lead = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  const today = isoDay(new Date());
  const withGames = new Set(view.gridDays);
  const cells = Array.from({ length: lead }, () => '<span></span>');
  for (let d = 1; d <= count; d++) {
    const iso = `${y}-${pad2(m)}-${pad2(d)}`;
    const has = withGames.has(iso);
    cells.push(`<button type="button" class="cal-day${iso === view.gridDay ? ' is-edge' : ''}${iso === today ? ' is-today' : ''}${has ? ' has-games' : ''}" data-day-pick="${iso}" aria-pressed="${iso === view.gridDay}" aria-label="${esc(longDay(iso))}${has ? ', has games' : ', no games'}">${d}</button>`);
  }
  const atStart = view.dayMonth <= thisMonth;
  pop.innerHTML = `<div class="cal-head"><button type="button" class="btn btn-ghost btn-icon" data-daycal-month="-1" ${atStart ? 'disabled' : ''} aria-label="Previous month">&lsaquo;</button><strong>${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</strong><button type="button" class="btn btn-ghost btn-icon" data-daycal-month="1" aria-label="Next month">&rsaquo;</button></div>
    <div class="cal-grid" role="group" aria-label="Days">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<span class="cal-dow" aria-hidden="true">${d}</span>`).join('')}${cells.join('')}</div>
    <p class="caption">A dot means games that day. You can open any day, even one with no games yet.</p>`;
}
function closeDayPop() {
  view.dayOpen = false;
  const pop = $('#day-pop'); if (pop) pop.hidden = true;
  const b = $('#grid-day-button'); if (b) b.setAttribute('aria-expanded', 'false');
}
function gridHtml(shown) {
  const gameDays = [...new Set(shown.map((g) => g.date))].sort();
  if (!gameDays.length) return '';
  // A day picked from the calendar may have no games yet; it still takes part in Previous day / Next day.
  const days = ASSIGN && view.dayFree && !gameDays.includes(view.gridDay) ? [...gameDays, view.gridDay].sort() : gameDays;
  const index = days.indexOf(view.gridDay);
  view.gridDays = gameDays;
  $('#grid-nav').hidden = false;
  $('#grid-nav').innerHTML = `<button type="button" class="btn btn-secondary" data-grid-step="-1" ${index === 0 ? 'disabled' : ''} aria-label="Previous day with games">Previous day</button>
    <label class="sr-only" for="grid-day">Day</label>
    ${ASSIGN
    ? `<div class="day-wrap"><button type="button" class="btn btn-secondary day-button" id="grid-day-button" aria-haspopup="dialog" aria-expanded="${view.dayOpen}" aria-controls="day-pop"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/></svg>${esc(longDay(view.gridDay))}</button><div class="date-pop day-pop" id="day-pop" role="dialog" aria-label="Choose a day" ${view.dayOpen ? '' : 'hidden'}></div></div>`
    : `<select class="input" id="grid-day">${days.map((d) => `<option value="${d}"${d === view.gridDay ? ' selected' : ''}>${esc(longDay(d))}</option>`).join('')}</select>`}
    <button type="button" class="btn btn-secondary" data-grid-step="1" ${index === days.length - 1 ? 'disabled' : ''} aria-label="Next day with games">Next day</button>
    ${ASSIGN ? '' : `<label class="check"><input type="checkbox" id="hide-empty"${view.hideEmpty ? ' checked' : ''}> Hide empty parks and fields</label>`}`;
  if (ASSIGN && view.dayOpen) drawDayPop();
  const day = shown.filter((g) => g.date === view.gridDay);
  // The Assign page shows a column for each field that has a game that day. The Games page shows every park the league has, with all the
  // fields known there, unless "Hide empty parks and fields" is on, which leaves out the ones with no game that day.
  const used = new Set(day.map((g) => `${g.venue.toLowerCase()}|${g.field}`));
  const everyColumn = ASSIGN ? new Map() : parkColumns();
  day.forEach((g) => everyColumn.set(`${g.venue.toLowerCase()}|${g.field}`, { venue: g.venue, field: g.field }));
  const columns = [...everyColumn.entries()].filter(([key]) => ASSIGN || !view.hideEmpty || used.has(key))
    .sort((a, b) => a[1].venue.localeCompare(b[1].venue) || String(a[1].field).localeCompare(String(b[1].field), undefined, { numeric: true }));
  const first = Math.min(GRID_FROM, ...day.map((g) => Math.floor(g.start / 60)));
  const last = Math.max(GRID_TO, ...day.map((g) => Math.ceil((g.start + (g.length || 90)) / 60)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const hourName = (h) => `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`;
  const open = day.flatMap((g) => g.slots).filter((s) => s.status === 'open').length;
  const head = columns.map(([key, c]) => `<div class="grid-colhead${used.has(key) ? '' : ' is-empty'}"><strong>${esc(c.venue)}</strong><span class="caption">${c.field ? esc(c.field) : '&nbsp;'}</span></div>`).join('');
  const cols = columns.map(([key, c]) => `<div class="grid-col" role="group" aria-label="${esc(`${c.venue}, ${c.field || 'no field'}`)}">${day.filter((g) => `${g.venue.toLowerCase()}|${g.field}` === key).map((g) => gridGame(g, first)).join('')}</div>`).join('');
  const waiting = waitingSlots().length;
  const publishBar = !ASSIGN ? '' : `<div class="publish-bar"><span class="caption" role="status">${waiting ? `${waiting} ${waiting === 1 ? 'assignment' : 'assignments'} waiting to be published` : 'Nothing waiting to be published'}</span>
    <button type="button" class="btn btn-secondary" data-save-draft${waiting ? '' : ' disabled'}>Save Draft</button><button type="button" class="btn btn-primary" data-publish${waiting ? '' : ' disabled'}>Publish Assignments${waiting ? ` (${waiting})` : ''}</button></div>`;
  return `<section class="stack"><div class="day-heading"><h2>${longDay(view.gridDay)}</h2><span class="caption">${day.length} ${day.length === 1 ? 'game' : 'games'} · ${open} open ${open === 1 ? 'slot' : 'slots'}</span>${publishBar}</div>
    <div class="grid-scroll" tabindex="0" role="region" aria-label="Calendar for ${esc(longDay(view.gridDay))}, one column per field, hour by hour">
      <div class="grid" style="--hour:${HOUR_PX}px;--hours:${hours.length};grid-template-columns:48px ${columns.map(([key]) => (used.has(key) ? 'minmax(208px, 232px)' : '104px')).join(' ')}"><div class="grid-corner">Time</div>${head}
        <div class="grid-times" aria-hidden="true">${hours.map((h) => `<div class="grid-hour num">${hourName(h)}</div>`).join('')}</div>${cols}</div></div></section>`;
}

/* ---------- Referee panel: pick a referee, see where they can work, assign with one tap ---------- */
const DAY_ORDER = { free: 0, partial: 1, out: 2 };
function boltDayText(day) {
  return day.status === 'out' ? 'Not available' : day.status === 'partial' ? `Free ${clock(day.from)} to ${clock(day.to)}` : 'Free all day';
}
// How the referees can be ordered. The first is how the list starts.
const byName = (a, b) => a.name.localeCompare(b.name);
const lowerFirst = (a, b) => (a.rating ?? 999) - (b.rating ?? 999);
const licenseRank = (r) => { const i = REF_LEVELS.indexOf(r.level); return i < 0 ? -1 : i; };
const REF_SORTS = [
  ['avail', 'Availability that day', (a, b) => DAY_ORDER[a.day.status] - DAY_ORDER[b.day.status] || lowerFirst(a, b) || byName(a, b)],
  ['name', 'Name, A to Z', byName],
  ['rating', 'Rating, best first', (a, b) => lowerFirst(a, b) || byName(a, b)],
  ['ratingLow', 'Rating, lowest first', (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byName(a, b)],
  ['license', 'License, highest first', (a, b) => licenseRank(b) - licenseRank(a) || byName(a, b)],
  ['light', 'Fewest games that day', (a, b) => a.gamesThatDay - b.gamesThatDay || DAY_ORDER[a.day.status] - DAY_ORDER[b.day.status] || byName(a, b)],
  ['busy', 'Most games that day', (a, b) => b.gamesThatDay - a.gamesThatDay || byName(a, b)],
];
const refFilterCount = () => view.refFilter.avail.length + view.refFilter.ratings.length + view.refFilter.levels.length;
const shownReferees = () => {
  const f = view.refFilter;
  const sort = REF_SORTS.find(([key]) => key === view.refSort) || REF_SORTS[0];
  return Filters.filterByName(view.boltRefs, view.boltQuery)
    .filter((r) => (!f.avail.length || f.avail.includes(r.day.status)) && (!f.ratings.length || f.ratings.includes(r.rating ? String(r.rating) : 'none'))
      && (!f.levels.length || f.levels.includes(r.level || 'none')))
    .sort(sort[2]);
};
function drawBoltList() {
  const list = $('#bolt-list');
  if (!list) return;
  const people = shownReferees();
  list.innerHTML = people.length ? people.map((r) => `<li><button type="button" class="bolt-ref" data-bolt-ref="${r.id}" data-key="bolt-${r.id}" aria-pressed="${Boolean(view.bolt && view.bolt.ref.id === r.id)}">
      <span class="grow"><strong>${esc(r.name)}</strong>
      <span class="caption">${esc(r.rating ? ratingText(r.rating) : 'Not rated')}${r.level ? ` · ${esc(r.level)}` : ''}</span>
      <span class="caption ${r.day.status === 'out' ? 'error' : 'free'}">${boltDayText(r.day)}${r.gamesThatDay ? ` · ${r.gamesThatDay} ${r.gamesThatDay === 1 ? 'game' : 'games'}` : ''}</span></span></button></li>`).join('')
    : '<li class="muted">No referees match.</li>';
  const count = $('#bolt-count');
  if (count) count.textContent = view.boltRefs.length && people.length !== view.boltRefs.length ? `Showing ${people.length} of ${view.boltRefs.length} referees` : '';
}
// The "Filter or Sort" menu under the search box: how to order the referees, and which ones to show. Its options come from the referees on the day.
function drawBoltMenu() {
  const menu = $('#bolt-menu');
  const button = $('#bolt-menu-button');
  if (!menu) return;
  const f = view.refFilter;
  const ratings = [...new Set(view.boltRefs.map((r) => (r.rating ? String(r.rating) : 'none')))].sort((a, b) => (a === 'none') - (b === 'none') || Number(a) - Number(b));
  const levels = REF_LEVELS.filter((l) => view.boltRefs.some((r) => r.level === l)).concat(view.boltRefs.some((r) => !r.level) ? ['none'] : []);
  const box = (name, value, label, on) => `<label class="check"><input type="checkbox" name="${name}" value="${esc(value)}"${on ? ' checked' : ''}> ${esc(label)}</label>`;
  menu.innerHTML = `<fieldset class="bolt-group"><legend>Sort by</legend>${REF_SORTS.map(([key, label]) => `<label class="check"><input type="radio" name="refSort" value="${key}"${view.refSort === key ? ' checked' : ''}> ${esc(label)}</label>`).join('')}</fieldset>
    <fieldset class="bolt-group"><legend>Show only</legend>
      ${[['free', 'Free all day'], ['partial', 'Free part of the day'], ['out', 'Not available']].map(([v, l]) => box('avail', v, l, f.avail.includes(v))).join('')}</fieldset>
    ${ratings.length ? `<fieldset class="bolt-group"><legend>Rating</legend>${ratings.map((r) => box('ratings', r, r === 'none' ? 'Not rated' : r, f.ratings.includes(r))).join('')}</fieldset>` : ''}
    ${levels.length ? `<fieldset class="bolt-group"><legend>License</legend>${levels.map((l) => box('levels', l, l === 'none' ? 'Not set' : l, f.levels.includes(l))).join('')}</fieldset>` : ''}
    <button type="button" class="btn btn-ghost" data-bolt-reset>Reset</button>`;
  menu.hidden = !view.refMenuOpen;
  button.setAttribute('aria-expanded', String(view.refMenuOpen));
  const on = refFilterCount() + (view.refSort === 'avail' ? 0 : 1);
  button.innerHTML = `${icon('gear')}Filter or Sort${on ? `<span class="badge" aria-hidden="true">${on}</span><span class="sr-only">, ${on} on</span>` : ''}`;
}
function readBoltMenu() {
  const menu = $('#bolt-menu');
  const many = (name) => [...menu.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
  const sort = menu.querySelector('input[name="refSort"]:checked');
  view.refSort = sort ? sort.value : 'avail';
  view.refFilter = { avail: many('avail'), ratings: many('ratings'), levels: many('levels') };
  drawBoltList();
  const button = $('#bolt-menu-button');
  const on = refFilterCount() + (view.refSort === 'avail' ? 0 : 1);
  button.innerHTML = `${icon('gear')}Filter or Sort${on ? `<span class="badge" aria-hidden="true">${on}</span><span class="sr-only">, ${on} on</span>` : ''}`;
}
// The referee panel is always there, to the right of the games.
function drawBoltPanel() {
  const panel = $('#bolt-panel');
  panel.hidden = false;
  if (!$('#bolt-list', panel)) {
    panel.innerHTML = `<p class="caption" id="bolt-help"></p>
      <label class="sr-only" for="bolt-day">Day</label><select class="input" id="bolt-day"></select>
      <div class="search"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5"/></svg>
        <label class="sr-only" for="bolt-search">Search referees</label><input class="input" id="bolt-search" type="search" placeholder="Search referees" autocomplete="off" value="${esc(view.boltQuery)}"></div>
      <button type="button" class="filter bolt-sort" id="bolt-menu-button" aria-expanded="false" aria-controls="bolt-menu"></button>
      <div class="bolt-menu" id="bolt-menu" hidden></div>
      <p class="caption" id="bolt-count" role="status"></p>
      <ul class="bolt-list" id="bolt-list"></ul>`;
  }
  const days = [...new Set([...(view.allDays || []), ...(view.gridDay ? [view.gridDay] : [])])].sort();
  $('#bolt-day', panel).innerHTML = days.map((d) => `<option value="${d}"${d === view.gridDay ? ' selected' : ''}>${esc(dayText(d))}</option>`).join('');
  $('#bolt-day', panel).disabled = !days.length;
  $('#bolt-help', panel).textContent = !view.gridDay ? 'Add games to start assigning.'
    : view.bolt ? `${view.bolt.ref.name} is picked. Red games are ones they cannot work. Tap Assign on an open spot.`
    : 'Click a referee to see where they can work.';
  drawBoltMenu();
  drawBoltList();
}
// Loads the day's referees and, if one is picked, which open slots they can take. Called when the day changes and after anything is assigned.
async function boltRefresh() {
  if (!view.gridDay) return;
  const day = view.gridDay;
  try {
    const [refs, mine] = await Promise.all([api.get(`/api/bolt/referees?date=${day}`),
      view.bolt ? api.get(`/api/referees/${view.bolt.ref.id}/bolt?date=${day}`) : Promise.resolve(null)]);
    if (day !== view.gridDay) return; // the day changed while loading
    view.boltRefs = refs.referees;
    view.boltDay = day;
    if (mine) view.bolt = { ref: mine.referee, slots: new Map(mine.slots.map((x) => [x.slotId, x])) };
  } catch (error) {
    view.boltDay = day; // do not retry in a loop
    if (view.bolt) view.bolt = null;
    fail(error);
  }
  render();
}
// One click picks a referee (the calendar shows where they can work); clicking them again puts them back.
async function armBolt(refId, { toggle = false } = {}) {
  if (toggle && view.bolt && view.bolt.ref.id === refId) { view.bolt = null; return render(); }
  try {
    const mine = await api.get(`/api/referees/${refId}/bolt?date=${view.gridDay}`);
    view.bolt = { ref: mine.referee, slots: new Map(mine.slots.map((x) => [x.slotId, x])) };
  } catch (error) { return fail(error); }
  if (view.mode !== 'grid') view.mode = 'grid';
  render();
  focusKey(`bolt-${refId}`);
}
// One tap: the picked referee goes on the spot, waiting to be published. Nobody is told yet.
async function boltAssign(slotId, button) {
  const referee = view.bolt.ref;
  await busy(button, async () => {
    try { await api.post(`/api/slots/${slotId}/draft`, { userId: referee.id }); } catch (error) { return fail(error); }
    await load();
    await boltRefresh();
  });
}

/* ---------- Publish, save a draft, saved drafts, remove a referee ---------- */
const waitingReferees = () => new Set(waitingSlots().map((s) => s.draft.ref.id)).size;
async function publishAll(button) {
  const n = waitingSlots().length;
  if (!n) return;
  const people = waitingReferees();
  const ok = await askConfirm('Publish assignments?', `Send ${n} ${n === 1 ? 'assignment' : 'assignments'} to ${people} ${people === 1 ? 'referee' : 'referees'} now.`,
    { detail: 'They are told right away and can answer from their Home page.', confirmText: 'Publish' });
  if (!ok) return;
  await busy(button, async () => {
    let result;
    try { result = await api.post('/api/drafts/publish'); } catch (error) { return fail(error); }
    await load();
    if (view.bolt) await boltRefresh();
    refreshSummary();
    $('main').focus();
    toast(result.failed.length
      ? `Published ${result.published}. ${result.failed.length} could not go out: ${result.failed[0].name}: ${result.failed[0].error}`
      : `Published ${result.published} ${result.published === 1 ? 'assignment' : 'assignments'}. Referees were notified.`);
  });
}
async function saveDraft(button) {
  const n = waitingSlots().length;
  if (!n) return;
  const name = await askText('Save draft', `Name this draft. It keeps the ${n} waiting ${n === 1 ? 'assignment' : 'assignments'}, with today's date and time.`,
    { label: 'Draft name', placeholder: 'For example, Saturday U15 games', max: 80 }, { confirmText: 'Save draft' });
  if (!name) return;
  await busy(button, async () => {
    try { await api.post('/api/drafts', { name }); } catch (error) { return fail(error); }
    await load();
    if (view.bolt) await boltRefresh();
    toast(`Saved "${name}". Find it under Saved Drafts.`);
  });
}
const stamp = (ms) => { const d = new Date(ms); return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`; };
// The Saved Drafts button is greyed out and does nothing until there is a draft.
function drawDrafts() {
  const button = $('#drafts-button');
  const panel = $('#drafts-panel');
  if (!button) return;
  const n = view.drafts.length;
  button.disabled = n === 0;
  button.innerHTML = `${icon('file')}Saved Drafts${n ? `<span class="badge" aria-hidden="true">${n}</span><span class="sr-only">, ${n} saved</span>` : ''}`;
  if (!n) view.draftsOpen = false;
  button.setAttribute('aria-expanded', String(view.draftsOpen));
  panel.hidden = !view.draftsOpen;
  panel.innerHTML = `<div class="filter-head"><h2>Saved drafts</h2><button type="button" class="btn btn-primary" data-close-drafts>Done</button></div>
    <ul class="drafts-list">${view.drafts.map((d) => `<li class="draft-row"><div class="grow"><strong>${esc(d.name)}</strong>
      <span class="caption">Saved ${esc(stamp(d.createdAt))} · ${d.count} ${d.count === 1 ? 'assignment' : 'assignments'}</span></div>
      <button type="button" class="btn btn-secondary" data-draft-open="${d.id}" aria-label="Open draft ${esc(d.name)}">Open</button>
      <button type="button" class="btn btn-ghost" data-draft-delete="${d.id}" aria-label="Delete draft ${esc(d.name)}">Delete</button></li>`).join('')}</ul>`;
}
const closeDrafts = () => { view.draftsOpen = false; drawDrafts(); };
async function openDraft(draftId, button) {
  const draft = view.drafts.find((d) => d.id === draftId);
  if (!draft) return;
  const waiting = waitingSlots().length;
  if (waiting && !await askConfirm('Replace the waiting assignments?', `${waiting} ${waiting === 1 ? 'assignment is' : 'assignments are'} waiting to be published. Opening "${draft.name}" replaces them.`,
    { detail: 'Save them as a draft first if you want to keep them.', confirmText: 'Replace and open' })) return;
  await busy(button, async () => {
    let result;
    try { result = await api.post(`/api/drafts/${draftId}/open`, { replace: waiting > 0 }); } catch (error) { return fail(error); }
    view.draftsOpen = false;
    await load();
    if (view.bolt) await boltRefresh();
    toast(`Opened "${result.name}": ${result.loaded} ${result.loaded === 1 ? 'assignment' : 'assignments'} ready to publish${result.skipped ? `. ${result.skipped} no longer possible and left out.` : '.'}`);
  });
}
async function deleteDraft(draftId, button) {
  const draft = view.drafts.find((d) => d.id === draftId);
  if (!draft || !await askConfirm('Delete this draft?', `"${draft.name}" will be deleted. This cannot be undone.`, { confirmText: 'Delete draft', danger: true })) return;
  await busy(button, async () => {
    try { await api.del(`/api/drafts/${draftId}`); } catch (error) { return fail(error); }
    await load();
    toast(`Deleted "${draft.name}".`);
  });
}
// The little x: ask first, then take the referee off the game. Someone only waiting to be published was never told, so nobody is emailed.
async function removeFromGame(slotId, button) {
  const game = view.games.find((g) => g.slots.some((s) => s.id === slotId));
  const slot = game && game.slots.find((s) => s.id === slotId);
  const person = slot && (slot.draft ? slot.draft.ref : slot.ref || (slot.declined && slot.declined.ref));
  if (!person) return;
  if (slot.declined && !slot.draft && !slot.ref) { // just clears the red mark: nobody is on it, so there is nothing to tell anyone
    await busy(button, async () => {
      try { await api.post(`/api/slots/${slotId}/clear`); } catch (error) { return fail(error); }
      await load();
      if (view.bolt) await boltRefresh();
    });
    return;
  }
  const ok = await askConfirm('Remove referee?', `Remove ${person.name} from game ${game.id}?`,
    { detail: `${teams(game)}, ${dayText(game.date)} at ${clock(game.start)}. ${slot.draft ? `${person.name} has not been told about this one yet.` : `${person.name} will be told they are no longer on it.`}`, confirmText: 'Remove', danger: true });
  if (!ok) return;
  await busy(button, async () => {
    try { await api.post(`/api/slots/${slotId}/clear`); } catch (error) { return fail(error); }
    await load();
    if (view.bolt) await boltRefresh();
    refreshSummary();
    toast(`${person.name} was removed from game ${game.id}.`);
  });
}

// The day the referee panel and the calendar work on: the next day with games, unless one was chosen.
function chooseDay(shown) {
  const days = [...new Set(shown.map((g) => g.date))].sort();
  if (!(ASSIGN && view.dayFree && view.gridDay) && !days.includes(view.gridDay)) view.gridDay = days.length ? days.find((d) => d >= isoDay(new Date())) || days[days.length - 1] : '';
  return days;
}

/* ---------- spreadsheet view and download ---------- */
// One row per game, the same six columns on the page and in the downloaded file.
const SHEET_HEAD = ['Game #', 'Date and time', 'Age and level', 'Location', 'Teams', 'Officials'];
const ageLevel = (game) => {
  const { age, level } = levelParts(game);
  const parts = [age, level].filter((p) => p !== '—');
  return parts.length ? parts.join(' · ') : String(game.level || '—');
};
const officialText = (s) => `${s.role}: ${s.ref ? `${s.ref.name}${s.status === 'offered' ? ' (offered)' : ''}` : 'Open'}`;
const sheetRow = (game) => ({
  num: `#${game.id}`, when: `${game.date} ${clock(game.start)}`, ageLevel: ageLevel(game),
  where: [game.venue, game.field].filter(Boolean).join(' · '), teams: `${teams(game)}${game.cancelled ? ' (Cancelled)' : ''}`,
  officials: game.slots.map(officialText).join('; '),
});
function sheetHtml(list) {
  return `<div class="sheet-wrap" tabindex="0" role="region" aria-label="Games as a spreadsheet"><table class="games-table">
    <thead><tr><th scope="col" class="col-select"><span class="sr-only">Select</span></th>${SHEET_HEAD.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
    <tbody>${list.map((g) => {
      const r = sheetRow(g);
      return `<tr class="${view.selected.has(g.id) ? 'is-selected' : ''}${g.cancelled ? ' is-cancelled' : ''}"><td class="col-select">${selBtn(g)}</td>
        <td class="num">${r.num}</td><td><strong class="num">${dayText(g.date)}</strong> <span class="num">${clock(g.start)}</span></td><td>${esc(r.ageLevel)}</td><td>${esc(r.where)}</td>
        <td>${esc(teams(g))}${cancelledTag(g)}</td>
        <td><ul class="officials">${g.slots.map((s) => `<li><span class="slot-role">${s.role}</span> ${s.ref ? `${esc(s.ref.name)}${s.status === 'offered' ? ' <span class="caption">(offered)</span>' : ''}` : '<span class="muted">Open</span>'}</li>`).join('')}</ul></td></tr>`;
    }).join('')}</tbody></table></div>`;
}
// A spreadsheet cell that starts with = + - or @ would be read as a formula when the file is opened, so it gets a quote in front.
const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
function downloadGames(list) {
  const rows = [SHEET_HEAD, ...list.map((g) => { const r = sheetRow(g); return [r.num, r.when, r.ageLevel, r.where, r.teams, r.officials]; })];
  const file = new Blob(['﻿', rows.map((row) => row.map(csvCell).join(',')).join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `whistle-games-${isoDay(new Date())}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  toast(`Downloaded ${list.length} ${list.length === 1 ? 'game' : 'games'}. Open the file in Excel, Numbers or Google Sheets.`);
}

/* ---------- picking games (Games page) ---------- */
// What the page is showing right now, in the order shown. Select all, Download and the picked games all work from this.
let shownGames = [];
function applySelection() {
  document.querySelectorAll('[data-select]').forEach((button) => {
    const on = view.selected.has(Number(button.dataset.select));
    button.setAttribute('aria-pressed', String(on));
    const holder = button.closest('.game, .gcard, tr');
    if (holder) holder.classList.toggle('is-selected', on);
  });
  const picked = shownGames.filter((g) => view.selected.has(g.id)).length;
  const all = $('#select-all');
  all.setAttribute('aria-pressed', picked === 0 ? 'false' : picked === shownGames.length ? 'true' : 'mixed');
  $('.selbox', all).dataset.box = picked === 0 ? 'none' : picked === shownGames.length ? 'all' : 'some';
  const bar = $('#select-bar');
  const n = view.selected.size;
  bar.hidden = n === 0;
  if (!n) return;
  bar.innerHTML = `<strong class="num">${n} selected</strong>
    <button type="button" class="btn" data-bar-edit title="${n === 1 ? 'Edit this game' : `Change the time or venue of all ${n} games`}">${icon('gear')}${n === 1 ? 'Edit' : `Edit ${n} games`}</button>
    <button type="button" class="btn" data-bar-download>${icon('file')}Download</button>`;
}
function toggleSelect(id) {
  if (view.selected.has(id)) view.selected.delete(id); else view.selected.add(id);
  applySelection();
}
function toggleSelectAll() {
  const everyone = shownGames.length > 0 && shownGames.every((g) => view.selected.has(g.id));
  shownGames.forEach((g) => (everyone ? view.selected.delete(g.id) : view.selected.add(g.id)));
  applySelection();
}

/* ---------- the date picker: one day, or a range of days ---------- */
const pad2 = (n) => String(n).padStart(2, '0');
function dateLabel() {
  const { dateFrom, dateTo } = view.f;
  if (!dateFrom) return 'Any date';
  return !dateTo || dateTo === dateFrom ? dayText(dateFrom) : `${dayText(dateFrom)} – ${dayText(dateTo)}`;
}
function quickRange(kind) {
  const today = new Date();
  const day = today.getDay();
  if (kind === 'today') return [isoDay(today), isoDay(today)];
  if (kind === 'week') return [isoDay(today), isoDay(addDays(today, 6))];
  if (kind === 'weekend') return day === 0 ? [isoDay(today), isoDay(today)] : [isoDay(addDays(today, day === 6 ? 0 : 6 - day)), isoDay(addDays(today, day === 6 ? 1 : 7 - day))];
  return ['', ''];
}
function setDates(from, to) {
  view.f.dateFrom = from;
  view.f.dateTo = to;
  view.anchor = '';
  if ($('#filter-form') && $('#filter-form').elements.dateFrom) { $('#filter-form').elements.dateFrom.value = from; $('#filter-form').elements.dateTo.value = to; }
  render();
  if (view.dateOpen) drawDate();
}
function drawDate() {
  const pop = $('#date-pop');
  if (!view.month) view.month = (view.f.dateFrom || isoDay(new Date())).slice(0, 7);
  const [y, m] = view.month.split('-').map(Number);
  const lead = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  const today = isoDay(new Date());
  const withGames = new Set(view.games.map((g) => g.date));
  const lo = view.f.dateFrom;
  const hi = view.f.dateTo || view.f.dateFrom;
  const cells = Array.from({ length: lead }, () => '<span></span>');
  for (let d = 1; d <= count; d++) {
    const iso = `${y}-${pad2(m)}-${pad2(d)}`;
    const inside = lo && iso >= lo && iso <= hi;
    const edge = iso === lo || iso === hi;
    cells.push(`<button type="button" class="cal-day${edge ? ' is-edge' : inside ? ' is-in' : ''}${iso === today ? ' is-today' : ''}${withGames.has(iso) ? ' has-games' : ''}" data-cal-day="${iso}" aria-pressed="${Boolean(inside)}" aria-label="${esc(longDay(iso))}${withGames.has(iso) ? ', has games' : ''}">${d}</button>`);
  }
  pop.innerHTML = `<div class="quick-row"><button type="button" class="bubble" data-quick="today">Today</button><button type="button" class="bubble" data-quick="weekend">This weekend</button><button type="button" class="bubble" data-quick="week">Next 7 days</button><button type="button" class="bubble" data-quick="any">Any date</button></div>
    <div class="cal-head"><button type="button" class="btn btn-ghost btn-icon" data-cal-month="-1" aria-label="Previous month">&lsaquo;</button><strong>${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</strong><button type="button" class="btn btn-ghost btn-icon" data-cal-month="1" aria-label="Next month">&rsaquo;</button></div>
    <div class="cal-grid" role="group" aria-label="Days">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<span class="cal-dow" aria-hidden="true">${d}</span>`).join('')}${cells.join('')}</div>
    <p class="caption">${view.anchor ? 'Now click the last day of the range. Click the same day again for just that day.' : 'Click a day, or click a day and then another to pick a range. A dot means games that day.'}</p>
    <div class="row between"><button type="button" class="btn btn-ghost" data-quick="any">Clear</button><button type="button" class="btn btn-primary" data-date-done>Done</button></div>`;
}
const openDate = () => { view.dateOpen = true; view.month = ''; $('#date-pop').hidden = false; $('#date-button').setAttribute('aria-expanded', 'true'); drawDate(); };
const closeDate = () => { view.dateOpen = false; view.anchor = ''; $('#date-pop').hidden = true; $('#date-button').setAttribute('aria-expanded', 'false'); };
function pickDay(iso) {
  if (!view.anchor) { view.anchor = iso; setDates(iso, iso); view.anchor = iso; drawDate(); return; }
  const [from, to] = [view.anchor, iso].sort();
  setDates(from, to);
  drawDate();
}

// Keeps the controls above the list in step with the filter: which side of each switch is on, the date label, the count.
function syncToolbar(shown) {
  const f = view.f;
  document.querySelectorAll('[data-when]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.when === f.when)));
  document.querySelectorAll('[data-state]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.state === f.state)));
  document.querySelectorAll('#views [data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === view.mode)));
  $('#date-label').textContent = dateLabel();
  const live = shown.filter((g) => !g.cancelled).length;
  const off = shown.length - live;
  $('#games-count').textContent = `${live} ${live === 1 ? 'game' : 'games'} scheduled${off ? ` · ${off} cancelled` : ''}`;
}

function render() {
  const slots = allSlots();
  if (ASSIGN) {
    const stats = [
      ['all', view.games.length, 'Games scheduled', 'stat-blue'],
      ['open', slots.filter((s) => s.status === 'open').length, 'Open slots', 'stat-red'],
      ['offered', slots.filter((s) => s.status === 'offered').length, 'Awaiting reply', 'stat-blue'],
      ['conflict', slots.filter((s) => s.conflict).length, 'Conflicts', 'stat-red'],
    ];
    $('#stats').innerHTML = stats.map(([filter, value, label, tone]) =>
      `<button type="button" class="card stat ${tone}" data-filter="${filter}" data-key="stat-${filter}"><strong class="num">${value}</strong><span>${label}</span></button>`).join('');
  }
  $('#filters').innerHTML = `<button type="button" class="filter filter-toggle" id="filters-toggle" aria-expanded="${view.panelOpen}" aria-controls="filter-panel">${icon('gear')}Filters${chips().length ? `<span class="badge" aria-hidden="true">${chips().length}</span><span class="sr-only">, ${chips().length} on</span>` : ''}</button>`;

  syncDistances();
  const shown = Filters.filterGames(view.games, view.f, view.distances);
  renderActive(shown.length);
  // Past games read newest first; everything else reads soonest first.
  const ordered = !ASSIGN && view.f.when === 'past' ? [...shown].reverse() : shown;
  shownGames = ordered;
  const days = [...new Set(ordered.map((g) => g.date))];
  view.allDays = chooseDay(shown);
  if (!ASSIGN) syncToolbar(shown);
  if (!(view.mode === 'grid' && days.length) && $('#grid-nav')) $('#grid-nav').hidden = true;
  const scroller = $('.grid-scroll');
  const scrolled = scroller ? [scroller.scrollLeft, scroller.scrollTop, view.gridDay] : null;
  $('#games').innerHTML = days.length && view.mode === 'grid' ? gridHtml(shown)
    : days.length && view.mode === 'sheet' ? sheetHtml(ordered)
    : days.length
    ? days.map((date) => {
      const list = ordered.filter((g) => g.date === date);
      return `<section class="stack"><div class="day-heading"><h2>${longDay(date)}</h2><span class="caption">${list.length} ${list.length === 1 ? 'game' : 'games'}</span></div>${list.map(gameHtml).join('')}</section>`;
    }).join('')
    : view.games.length
      ? '<div class="card empty"><h2>No games match</h2><p class="muted">Try another search, date or filter.</p><button type="button" class="btn btn-primary" data-clear>Show all games</button></div>'
      : '<div class="card empty"><h2>No games yet</h2><p class="muted">Add your first game to start assigning referees.</p><button type="button" class="btn btn-cta" data-new-game>Add your first game</button></div>';
  const kept = scrolled && $('.grid-scroll');
  if (kept && scrolled[2] === view.gridDay) { kept.scrollLeft = scrolled[0]; kept.scrollTop = scrolled[1]; }
  $('#result-count').textContent = `${shown.length} ${shown.length === 1 ? 'game' : 'games'} shown`;
  if (!ASSIGN) applySelection();
  if (ASSIGN) {
    drawBoltPanel();
    drawDrafts();
    if (view.gridDay && view.boltDay !== view.gridDay) boltRefresh();
  }
}

async function openAssign(slotId) {
  const game = view.games.find((g) => g.slots.some((s) => s.id === slotId));
  const slot = game.slots.find((s) => s.id === slotId);
  let data;
  try { data = await api.get(`/api/slots/${slotId}/candidates`); } catch (error) { return fail(error); }
  const people = data.candidates;
  const f = Filters.newCandidateFilters();
  const card = (r) => `<li class="person"><div><h3>${esc(r.name)}</h3><div class="caption">${r.rating ? `<strong class="fit fit-${r.fit}">${FIT_TEXT[r.fit]}</strong> · ${esc(ratingText(r.rating))}` : '<strong class="fit fit-unrated">Not rated</strong>'} · ${esc(r.level || 'No level set')}${r.gamesThatDay ? ` · ${r.gamesThatDay} ${r.gamesThatDay === 1 ? 'game' : 'games'} that day` : ''} · ${r.miles === null ? '<span class="muted">distance unknown</span>' : `<strong class="num">${milesText(r.miles)} from the park</strong>${r.travel === null || r.travel === undefined ? '' : ` · about ${r.travel} min drive`}`}</div>
      ${r.reason ? `<div class="error">Conflict: ${esc(r.reason)}</div>` : '<div class="caption free">Available</div>'}</div>
      ${r.reason ? '' : `<button type="button" class="btn btn-cta" data-offer="${r.id}" data-name="${esc(r.name)}">Assign<span class="sr-only"> ${esc(r.name)}</span></button>`}</li>`;
  const sheet = openSheet(`Assign ${slot.role}`, `${teams(game)} · ${dayText(game.date)}, ${clock(game.start)}`,
    `<p class="caption">Available referees are listed first, then the best fit for this game${data.game.age ? ` (U${data.game.age}${data.game.top ? ', top league' : ''})` : ''}, then who lives closest to the park, then rating. Fee: $${data.slot.fee}.</p>
    ${people.length ? `<form id="cand-filters" class="stack" novalidate aria-label="Filter referees">
          <label class="sr-only" for="c-query">Search by name</label><input class="input" id="c-query" name="query" type="search" placeholder="Search by name" autocomplete="off">
          <div class="dd-row">
            ${dd({ name: 'freeOnly', label: 'Availability', single: true, options: [['1', 'Available only']] })}
            ${dd({ name: 'fits', label: 'Fit', options: [['fit', 'Good fit'], ['stretch', 'Stretch'], ['no', 'Not suited'], ['unrated', 'Not rated']] })}
            ${dd({ name: 'ratings', label: 'Rating', options: [...RATINGS.map((r) => [r, String(r)]), ['none', 'Not rated']] })}
            ${dd({ name: 'levels', label: 'License', options: [...REF_LEVELS.map((l) => [l, l]), ['none', 'Not set']] })}
            <button type="button" class="btn btn-ghost" data-clear-cand>Clear</button>
          </div>
        </form>
      <p class="caption" id="cand-count" role="status"></p><div id="cand-list"></div>`
      : '<div class="empty"><p class="muted">No referees to offer yet.</p><a class="btn btn-primary" href="/referees">Invite referees</a></div>'}`);
  const draw = () => {
    if (!people.length) return;
    const shown = Filters.filterCandidates(people, f);
    $('#cand-count', sheet).textContent = `Showing ${shown.length} of ${people.length} referees`;
    $('#cand-list', sheet).innerHTML = shown.length ? `<ul class="people">${shown.map(card).join('')}</ul>` : '<p class="muted">No referees match these filters.</p>';
  };
  const read = () => {
    const form = $('#cand-filters', sheet);
    const many = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
    Object.assign(f, { query: form.elements.query.value, freeOnly: many('freeOnly').length > 0, fits: many('fits'), ratings: many('ratings'), levels: many('levels') });
    draw();
  };
  draw();
  if (people.length) {
    const form = $('#cand-filters', sheet);
    form.addEventListener('submit', (event) => event.preventDefault());
    sheet.oninput = (event) => { if (event.target.closest('#cand-filters')) read(); };
    sheet.onchange = sheet.oninput;
  }
  sheet.onclick = async (event) => {
    if (event.target.closest('[data-clear-cand]')) { $('#cand-filters', sheet).reset(); ddRefreshAll(sheet); read(); return; }
    const button = event.target.closest('[data-offer]');
    if (!button) return;
    await busy(button, async () => {
      try {
        await api.post(`/api/slots/${slotId}/draft`, { userId: Number(button.dataset.offer) });
      } catch (error) {
        return fail(error);
      }
      sheet.close();
      await load();
      refreshSummary();
      focusKey(`row-slot-${slotId}`);
    });
  };
}

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// One form for adding a game and for editing one. Pass a game to edit it.
function openGameForm(game = null) {
  const v = game || { home: '', away: '', date: '', start: null, level: '', venue: '', field: '', miles: null, preset: null };
  const field = (id, label, type = 'text', extra = '', value = '') =>
    `<label class="field" for="${id}">${label}${extra.includes('required') ? ' *' : ''}<input class="input" id="${id}" name="${id}" type="${type}" value="${esc(value ?? '')}" ${extra}></label>`;
  const sheet = openSheet(game ? 'Edit game' : 'New game', game ? 'Referees stay on the game. A new date or time may show a conflict.' : 'It starts with three open referee slots.', `
    <form class="stack grow" novalidate>
      ${field('home', 'Home team', 'text', 'required maxlength="60"', v.home)}${field('away', 'Away team', 'text', 'required maxlength="60"', v.away)}
      <div class="two">${field('date', 'Date', 'date', 'required', v.date)}${field('time', 'Start time', 'time', 'required', v.start === null ? '' : hhmm(v.start))}</div>
      ${field('level', 'Age group and level', 'text', 'maxlength="40" placeholder="U15 Boys, or U17 ECNL" aria-describedby="level-help"', v.level)}
      <p class="caption" id="level-help">Start with the age, like U15. Add ECNL, MLS Next, N1 or Elite for a top league. This is how referees are matched to the game.</p>
      ${field('division', 'League (optional)', 'text', 'maxlength="40" placeholder="The league or division this game is in" aria-describedby="division-help"', v.division)}
      <p class="caption" id="division-help">Shown as the game's level on the grid.</p>
      ${pills({ name: 'presetId', legend: 'Preset', options: [['', 'Default'], ...view.presets.map((p) => [p.id, p.name])], value: v.preset ? v.preset.id : '' })}
      <p class="caption">${view.presets.length ? 'A preset sets the game length and what referees are paid. Default uses the numbers on your Settings page.' : 'No presets yet. Add them on the <a href="/settings">Settings page</a> to give different games their own length and pay.'}</p>
      <div class="two">${field('venue', 'Venue', 'text', 'required maxlength="60"', v.venue)}${field('field', 'Field', 'text', 'maxlength="20" placeholder="Field 1"', v.field)}</div>
      ${field('arriveEarly', 'Arrive early, in minutes (optional)', 'number', 'min="0" max="120" step="5" inputmode="numeric" aria-describedby="early-help"', v.arriveEarly)}
      <p class="caption" id="early-help">Leave blank to use the number on your Settings page${v.earlyMin === undefined ? '' : ` (now ${v.earlyMin} min)`}.</p>
      ${field('miles', 'Miles from the club (optional)', 'number', 'min="0" max="1000" step="1" inputmode="numeric"', v.miles)}
      ${game ? `<label class="check"><input type="checkbox" name="cancelled"${v.cancelled ? ' checked' : ''}> This game is cancelled</label>
      <p class="caption">It stays on the schedule, marked cancelled, and cannot be offered. Referees already on it are emailed, and again if you put it back on.</p>` : ''}
      <p class="error" id="form-error" role="alert"></p>
      <div class="sheet-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn btn-cta btn-block">${game ? 'Save changes' : 'Add game'}</button></div>
      ${game ? `<button type="button" class="btn btn-secondary" id="delete-game">Delete this game</button>` : ''}
    </form>`);
  sheet.onclick = null;
  sheet.onchange = null;
  $('form', sheet).addEventListener('submit', async (event) => {
    event.preventDefault();
    const inputs = [...event.target.querySelectorAll('input[required]')];
    inputs.forEach((i) => i.setAttribute('aria-invalid', !i.value.trim()));
    const missing = inputs.filter((i) => !i.value.trim());
    if (missing.length) {
      $('#form-error', sheet).textContent = `Fill in the ${missing.length === 1 ? 'highlighted field' : `${missing.length} highlighted fields`}.`;
      missing[0].focus();
      return;
    }
    const value = Object.fromEntries(new FormData(event.target));
    const [h, m] = value.time.split(':').map(Number);
    const payload = { home: value.home, away: value.away, date: value.date, start: h * 60 + m, level: value.level, venue: value.venue, field: value.field,
      cancelled: value.cancelled === 'on',
      division: value.division, arriveEarly: value.arriveEarly === '' ? null : Number(value.arriveEarly), miles: value.miles === '' ? null : Number(value.miles), presetId: value.presetId === '' || value.presetId === undefined ? null : Number(value.presetId) };
    await busy($('[type=submit]', sheet), async () => {
      try {
        if (game) {
          await api.put(`/api/games/${game.id}`, payload);
          sheet.close();
          await load();
          refreshSummary();
          toast('Game saved.');
          focusKey(`edit-${game.id}`);
        } else {
          const { game: made } = await api.post('/api/games', payload);
          sheet.close();
          clearFilters();
          await load();
          refreshSummary();
          toast('Game added.');
          focusKey(`slot-${made.slots[0].id}`);
        }
      } catch (error) {
        $('#form-error', sheet).textContent = error.message;
      }
    });
  });
  if (game) {
    $('#delete-game', sheet).addEventListener('click', (event) => busy(event.currentTarget, async () => {
      if (!confirm(`Delete ${teams(game)}? This cannot be undone.`)) return;
      try {
        await api.del(`/api/games/${game.id}`);
        sheet.close();
        await load();
        refreshSummary();
        toast('Game deleted.');
        $('main').focus();
      } catch (error) { $('#form-error', sheet).textContent = error.message; }
    }));
  }
}
const openNewGame = () => openGameForm();

/* ---------- changing several games at once ---------- */
// Step 1 (a side sheet): how far to move the games, and/or which venue they all go to. Step 2 (a full page): every game as a spreadsheet,
// the old time or place in red with an arrow to the new one. Nothing is saved until Apply changes.
const BATCH_BLANK = { open: '', timeMode: '', timeAmount: '', timeUnit: '60', timeDir: '1', setTime: '', dateMode: '', dayAmount: '', dayDir: '1', setDate: '', venue: '', field: '' };
let batchDraft = { ...BATCH_BLANK };
// What each box says it does to the games (its fixed meaning), kept apart from what you have chosen so far (its result, shown in colour).
const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
function batchSummary(d) {
  const timeUnit = d.timeUnit === '1' ? 'minute' : 'hour';
  return {
    time: d.timeMode === 'move' && Number(d.timeAmount) ? `${d.timeDir === '1' ? 'Later' : 'Earlier'} by ${plural(d.timeAmount, timeUnit)}`
      : d.timeMode === 'set' && d.setTime ? `All start at ${clock(Number(d.setTime.slice(0, 2)) * 60 + Number(d.setTime.slice(3, 5)))}` : '',
    date: d.dateMode === 'move' && Number(d.dayAmount) ? `${d.dayDir === '1' ? 'Later' : 'Earlier'} by ${plural(d.dayAmount, 'day')}`
      : d.dateMode === 'set' && d.setDate ? `All on ${dayText(d.setDate)}` : '',
    venue: [d.venue && `Venue: ${d.venue}`, d.field && `Field: ${d.field}`].filter(Boolean).join(' · '),
  };
}
function openBatch() {
  const ids = view.games.filter((g) => view.selected.has(g.id)).map((g) => g.id);
  const parks = [...new Set([...view.venueNames, ...view.games.map((g) => g.venue)])].sort((a, b) => a.localeCompare(b));
  const d = batchDraft;
  let month = (d.setDate || isoDay(new Date())).slice(0, 7);
  const sel = (value, now) => (value === now ? ' selected' : '');
  const switchBtns = (box, modes) => `<div class="seg" role="group" aria-label="${box} change">${modes.map(([key, label]) => `<button type="button" class="seg-btn" data-b-mode="${box}:${key}" data-key="bm-${box}-${key}" aria-pressed="${d[`${box}Mode`] === key}">${label}</button>`).join('')}</div>`;
  const calendar = () => {
    const [y, m] = month.split('-').map(Number);
    const lead = new Date(y, m - 1, 1).getDay();
    const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
      const iso = `${y}-${pad2(m)}-${pad2(i + 1)}`;
      return `<button type="button" class="cal-day${iso === d.setDate ? ' is-edge' : ''}${iso === isoDay(new Date()) ? ' is-today' : ''}" data-b-day="${iso}" data-key="bd-${iso}" aria-pressed="${iso === d.setDate}" aria-label="${esc(longDay(iso))}">${i + 1}</button>`;
    });
    return `<div class="cal-head"><button type="button" class="btn btn-ghost btn-icon" data-b-month="-1" data-key="bmo--1" aria-label="Previous month">&lsaquo;</button><strong>${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</strong><button type="button" class="btn btn-ghost btn-icon" data-b-month="1" data-key="bmo-1" aria-label="Next month">&rsaquo;</button></div>
      <div class="cal-grid" role="group" aria-label="Days">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => `<span class="cal-dow" aria-hidden="true">${x}</span>`).join('')}${Array.from({ length: lead }, () => '<span></span>').join('')}${days.join('')}</div>`;
  };
  const boxes = [
    ['time', 'Time', `Changes when each of the ${ids.length} games starts`, () => `${switchBtns('time', [['move', 'Move by'], ['set', 'Set time']])}
      ${d.timeMode === 'move' ? `<div class="batch-row"><label class="field" for="b-tamount">Amount<input class="input" id="b-tamount" data-draft="timeAmount" type="number" min="0" step="any" inputmode="decimal" placeholder="0" value="${esc(d.timeAmount)}"></label>
        <label class="field" for="b-tunit">Unit<select class="input" id="b-tunit" data-draft="timeUnit"><option value="1"${sel('1', d.timeUnit)}>minutes</option><option value="60"${sel('60', d.timeUnit)}>hours</option></select></label>
        <label class="field" for="b-tdir">Which way<select class="input" id="b-tdir" data-draft="timeDir"><option value="1"${sel('1', d.timeDir)}>later</option><option value="-1"${sel('-1', d.timeDir)}>earlier</option></select></label></div>` : ''}
      ${d.timeMode === 'set' ? `<label class="field" for="b-time">Start every game at<input class="input" id="b-time" data-draft="setTime" type="time" value="${esc(d.setTime)}"></label>` : ''}`],
    ['date', 'Date', `Changes which day each of the ${ids.length} games is on`, () => `${switchBtns('date', [['move', 'Move by'], ['set', 'Set date']])}
      ${d.dateMode === 'move' ? `<div class="batch-row batch-row-2"><label class="field" for="b-damount">Days<input class="input" id="b-damount" data-draft="dayAmount" type="number" min="0" step="1" inputmode="numeric" placeholder="0" value="${esc(d.dayAmount)}"></label>
        <label class="field" for="b-ddir">Which way<select class="input" id="b-ddir" data-draft="dayDir"><option value="1"${sel('1', d.dayDir)}>later</option><option value="-1"${sel('-1', d.dayDir)}>earlier</option></select></label></div>` : ''}
      ${d.dateMode === 'set' ? calendar() : ''}`],
    ['venue', 'Venue', `Changes where each of the ${ids.length} games is played`, () => `<label class="field" for="b-venue">New venue<input class="input" id="b-venue" data-draft="venue" list="b-parks" maxlength="60" autocomplete="off" placeholder="Leave blank to keep each game's venue" value="${esc(d.venue)}"></label>
      <datalist id="b-parks">${parks.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      <label class="field" for="b-field">New field (optional)<input class="input" id="b-field" data-draft="field" maxlength="20" placeholder="Leave blank to keep each game's field" value="${esc(d.field)}"></label>`],
  ];
  const sheet = openSheet(`Edit ${ids.length} games`, 'Open a box to change that part of every selected game. You see every change before anything is saved.', `
    <form class="stack grow" novalidate>
      <div class="stack" id="b-boxes"></div>
      <p class="error" id="form-error" role="alert"></p>
      <div class="sheet-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn btn-cta btn-block">Next</button></div>
    </form>`);
  const draw = (focus) => {
    const summary = batchSummary(batchDraft);
    $('#b-boxes', sheet).innerHTML = boxes.map(([key, title, affects, body]) => `<section class="batch-box${d.open === key ? ' is-open' : ''}">
      <button type="button" class="batch-head" data-b-toggle="${key}" data-key="bt-${key}" aria-expanded="${d.open === key}" aria-controls="b-body-${key}">
        <span class="batch-title"><strong>${title}</strong><span class="batch-affects">${esc(affects)}</span></span>
        <span class="batch-result${summary[key] ? ' has-change' : ''}" id="b-result-${key}">${summary[key] ? esc(summary[key]) : 'No change'}</span>
        <span class="batch-chevron" aria-hidden="true">${d.open === key ? '−' : '+'}</span></button>
      <div class="batch-body" id="b-body-${key}"${d.open === key ? '' : ' hidden'}>${d.open === key ? body() : ''}</div></section>`).join('');
    if (focus) focusKey(focus);
  };
  draw();
  sheet.oninput = (event) => {
    const field = event.target.dataset.draft;
    if (!field) return;
    batchDraft[field] = event.target.value;
    const summary = batchSummary(batchDraft);
    ['time', 'date', 'venue'].forEach((key) => { const r = $(`#b-result-${key}`, sheet); r.textContent = summary[key] || 'No change'; r.classList.toggle('has-change', Boolean(summary[key])); });
  };
  sheet.onchange = sheet.oninput;
  sheet.onclick = (event) => {
    const toggle = event.target.closest('[data-b-toggle]');
    const mode = event.target.closest('[data-b-mode]');
    const day = event.target.closest('[data-b-day]');
    const step = event.target.closest('[data-b-month]');
    if (toggle) { batchDraft.open = batchDraft.open === toggle.dataset.bToggle ? '' : toggle.dataset.bToggle; draw(`bt-${toggle.dataset.bToggle}`); return; }
    if (mode) {
      const [box, key] = mode.dataset.bMode.split(':');
      batchDraft[`${box}Mode`] = batchDraft[`${box}Mode`] === key ? '' : key; // click the lit one again to turn it off
      draw(mode.dataset.key);
      return;
    }
    if (day) { batchDraft.setDate = batchDraft.setDate === day.dataset.bDay ? '' : day.dataset.bDay; draw(day.dataset.key); return; }
    if (step) {
      const [y, m] = month.split('-').map(Number);
      const next = new Date(y, m - 1 + Number(step.dataset.bMonth), 1);
      month = `${next.getFullYear()}-${pad2(next.getMonth() + 1)}`;
      draw(step.dataset.key);
    }
  };
  $('form', sheet).addEventListener('submit', async (event) => {
    event.preventDefault();
    const b = batchDraft;
    const amount = (value, unit) => (b[value] === '' ? 0 : Math.round(Number(b[value]) * unit));
    const shiftMinutes = (b.timeMode === 'move' ? amount('timeAmount', Number(b.timeUnit) * Number(b.timeDir)) : 0)
      + (b.dateMode === 'move' ? amount('dayAmount', 1440 * Number(b.dayDir)) : 0);
    if (!Number.isFinite(shiftMinutes)) { $('#form-error', sheet).textContent = 'Enter how far to move the games as a number.'; return; }
    const [th, tm] = b.timeMode === 'set' && b.setTime ? b.setTime.split(':').map(Number) : [null, null];
    const payload = { gameIds: ids, shiftMinutes, venue: b.venue.trim(), field: b.field.trim(),
      setDate: b.dateMode === 'set' && b.setDate ? b.setDate : null, setStart: th === null ? null : th * 60 + tm };
    await busy($('[type=submit]', sheet), async () => {
      let data;
      try { data = await api.post('/api/games/batch', { ...payload, preview: true }); } catch (error) { $('#form-error', sheet).textContent = error.message; return; }
      openReview(payload, data, sheet);
    });
  });
}

function openReview(payload, data, sheet) {
  let box = document.getElementById('review');
  if (!box) {
    box = document.createElement('dialog');
    box.id = 'review';
    box.className = 'review';
    box.setAttribute('aria-labelledby', 'review-title');
    document.body.appendChild(box);
  }
  const byId = new Map(view.games.map((g) => [g.id, g]));
  const when = (x) => `${dayText(x.date)} ${clock(x.start)}`;
  const where = (x) => [x.venue, x.field].filter(Boolean).join(' · ') || '—';
  // Unchanged text is plain; changed text shows the old value in red, an arrow, then the new value.
  const diff = (a, b) => (a === b ? esc(a) : `<span class="was">${esc(a)}</span> <span aria-hidden="true">→</span><span class="sr-only"> changed to </span> <strong>${esc(b)}</strong>`);
  const changed = data.changes.filter((c) => when(c.before) !== when(c.after) || where(c.before) !== where(c.after)).length;
  box.innerHTML = `<div class="review-inner">
    <header class="review-head"><div><h2 id="review-title">Review ${data.changes.length} games</h2>
      <p class="muted">${changed} ${changed === 1 ? 'game changes' : 'games change'}. ${data.emails ? `${data.emails} ${data.emails === 1 ? 'referee is' : 'referees are'} emailed about it.` : 'No referees are on the changed games, so no emails go out.'} Old times and places are in red. Nothing is saved until you apply.</p></div>
      <div class="row"><button type="button" class="btn btn-secondary" data-review-back>Back</button><button type="button" class="btn btn-cta" data-review-apply>Apply changes</button></div></header>
    <p class="error" id="review-error" role="alert"></p>
    <div class="sheet-wrap" tabindex="0" role="region" aria-label="Games with their changes"><table class="games-table">
      <thead><tr>${SHEET_HEAD.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
      <tbody>${data.changes.map((c) => { const g = byId.get(c.id); return `<tr>
        <td class="num">#${g.id}</td><td class="num">${diff(when(c.before), when(c.after))}</td><td>${esc(ageLevel(g))}</td><td>${diff(where(c.before), where(c.after))}</td>
        <td>${esc(teams(g))}${cancelledTag(g)}</td><td><ul class="officials">${g.slots.map((s) => `<li><span class="slot-role">${s.role}</span> ${s.ref ? esc(s.ref.name) : '<span class="muted">Open</span>'}</li>`).join('')}</ul></td></tr>`; }).join('')}</tbody></table></div></div>`;
  box.onclick = async (event) => {
    if (event.target.closest('[data-review-back]')) { box.close(); return; }
    const apply = event.target.closest('[data-review-apply]');
    if (!apply) return;
    await busy(apply, async () => {
      try { await api.post('/api/games/batch', payload); } catch (error) { $('#review-error', box).textContent = error.message; return; }
      box.close();
      sheet.close();
      await load();
      refreshSummary();
      toast(`${changed} ${changed === 1 ? 'game' : 'games'} changed.`);
    });
  };
  box.showModal();
  $('[data-review-apply]', box).focus();
}

// A referee's details, every upcoming game, and the ways to unassign them (one game, or several at once).
async function openReferee(refId, fromSlotId = null) {
  let data;
  try { data = await api.get(`/api/referees/${refId}`); } catch (error) { return fail(error); }
  const { referee: r, assignments } = data;
  const fromGame = fromSlotId && view.games.find((g) => g.slots.some((s) => s.id === fromSlotId));
  const fromSlot = fromGame && fromGame.slots.find((s) => s.id === fromSlotId);
  const detail = (label, value, href) => `<div><dt class="caption">${label}</dt><dd>${value ? (href ? `<a href="${href}">${esc(value)}</a>` : esc(value)) : '<span class="muted">Not added</span>'}</dd></div>`;
  const sheet = openSheet(r.name, `${r.level || 'No level set'} · ${ratingText(r.rating)}${r.active ? '' : ' · Inactive'}`, `
    <dl class="details">${detail('Email', r.email, `mailto:${encodeURI(r.email)}`)}${detail('Phone', r.phone, r.phone ? `tel:${r.phone.replace(/[^0-9+]/g, '')}` : '')}<div><dt class="caption">Address</dt><dd>${r.address ? addressLink(r.address) : '<span class="muted">Not added</span>'}</dd></div>${detail('US Soccer ID', r.ussfId ? `${r.ussfId}${r.ussfCheckedAt ? ' (checked)' : ' (not checked)'}` : '')}</dl>
    <p class="caption">Contact details and address are added on the <a href="/referees">Referees page</a>.</p>
    <div class="stack"><h3>Closest parks</h3><div id="closest-parks"></div></div>
    ${fromSlot ? `<button type="button" class="btn btn-secondary" id="unassign-here">Unassign from ${esc(teams(fromGame))}, ${fromSlot.role}</button>` : ''}
    <div class="stack"><div class="row between"><h3>Upcoming games (${assignments.length})</h3>
      ${assignments.length ? '<label class="check"><input type="checkbox" id="pick-all"> Select all</label>' : ''}</div>
      ${assignments.length ? `<form id="up-filters" class="dd-row" novalidate aria-label="Filter upcoming games">
        ${dd({ name: 'status', label: 'Show', single: true, options: [['offered', 'Offered'], ['confirmed', 'Confirmed']] })}
        ${ddCustom({ label: 'Date', content: '<div class="two"><label class="field" for="up-from">From<input class="input" id="up-from" name="dateFrom" type="date"></label><label class="field" for="up-to">To<input class="input" id="up-to" name="dateTo" type="date"></label></div>' })}
      </form>
      <p class="caption" id="up-count" role="status"></p><div id="upcoming-list"></div>
      <button type="button" class="btn btn-secondary" id="unassign-picked" disabled>Unassign selected</button>`
        : '<p class="muted">No upcoming games.</p>'}</div>`);
  loadClosestParks(refId, $('#closest-parks', sheet));
  const uf = Filters.newUpcomingFilters();
  const drawUpcoming = () => {
    if (!assignments.length) return;
    const shown = Filters.filterUpcoming(assignments, uf);
    $('#up-count', sheet).textContent = `Showing ${shown.length} of ${assignments.length}`;
    $('#upcoming-list', sheet).innerHTML = shown.length ? `<ul class="people">${shown.map((a) => `<li class="person"><label class="check grow"><input type="checkbox" data-pick="${a.slotId}" aria-label="Select ${esc(`${a.home} vs ${a.away}`)}">
      <span><strong>${dayText(a.date)}, ${clock(a.start)}</strong> · ${a.role}<br>${esc(`${a.home} vs ${a.away}`)}<br><span class="caption">${esc([a.level, a.venue, a.field].filter(Boolean).join(' · '))}</span></span></label>${chip(a.status)}</li>`).join('')}</ul>` : '<p class="muted">No games match these filters.</p>';
    const all = $('#pick-all', sheet);
    if (all) all.checked = false;
  };
  drawUpcoming();

  const picks = () => [...sheet.querySelectorAll('[data-pick]')];
  const chosen = () => picks().filter((p) => p.checked).map((p) => Number(p.dataset.pick));
  const syncPicked = () => {
    const button = $('#unassign-picked', sheet);
    if (!button) return;
    const n = chosen().length;
    button.disabled = n === 0;
    button.textContent = n ? `Unassign ${n} selected game${n === 1 ? '' : 's'}` : 'Unassign selected';
    const all = $('#pick-all', sheet);
    if (all) all.checked = n > 0 && n === picks().length;
  };
  sheet.onchange = (event) => {
    if (event.target.closest('#up-filters')) {
      const form = $('#up-filters', sheet);
      Object.assign(uf, { status: (form.querySelector('input[name=status]:checked') || { value: 'all' }).value, dateFrom: form.elements.dateFrom.value, dateTo: form.elements.dateTo.value });
      drawUpcoming();
    } else if (event.target.id === 'pick-all') picks().forEach((p) => { p.checked = event.target.checked; });
    syncPicked();
  };
  sheet.onclick = async (event) => {
    const here = event.target.closest('#unassign-here');
    const batch = event.target.closest('#unassign-picked');
    if (here) {
      if (!confirm(`Take ${r.name} off ${teams(fromGame)}? The ${fromSlot.role} slot goes back to open.`)) return;
      await busy(here, async () => {
        try { await api.post(`/api/slots/${fromSlotId}/clear`); } catch (error) { return fail(error); }
        sheet.close();
        await load();
        refreshSummary();
        focusKey(`slot-${fromSlotId}`);
        toast(`${r.name} unassigned from ${teams(fromGame)}.`, async () => {
          try { await api.post(`/api/slots/${fromSlotId}/undo`); await load(); refreshSummary(); } catch (error) { fail(error); }
        });
      });
    } else if (batch) {
      const ids = chosen();
      if (!confirm(`Unassign ${r.name} from ${ids.length} game${ids.length === 1 ? '' : 's'}? Each slot goes back to open. This cannot be undone from here.`)) return;
      await busy(batch, async () => {
        try { await api.post('/api/slots/clear-many', { slotIds: ids }); } catch (error) { return fail(error); }
        sheet.close();
        await load();
        refreshSummary();
        toast(`${r.name} unassigned from ${ids.length} game${ids.length === 1 ? '' : 's'}.`);
        $('main').focus();
      });
    }
  };
}

// Suggest assignments: the server fills open slots on paper following the rating guide; the assignor keeps or drops each pick.
async function openSuggest() {
  let data;
  try { data = await busy($('#suggest'), () => api.post('/api/assign/suggest')); } catch (error) { return fail(error); }
  if (!data) return;
  const picks = data.picks;
  const selected = new Set(picks.map((p, i) => i)); // every pick starts kept
  const f = Filters.newPickFilters();
  const notes = [];
  if (data.unfilled) notes.push(`${data.unfilled} open ${data.unfilled === 1 ? 'slot' : 'slots'} had no suitable free referee.`);
  if (data.unrated) notes.push(`${data.unrated} ${data.unrated === 1 ? 'referee has' : 'referees have'} no rating and ${data.unrated === 1 ? 'was' : 'were'} left out. Rate them on the Referees page.`);
  const sheet = openSheet('Suggested assignments', 'Park by park, keeping referees on back-to-back games at the same park where they can. Nothing is sent to referees until you publish.', `
    ${notes.length ? `<div class="stack">${notes.map((n) => `<p class="caption">${esc(n)}</p>`).join('')}</div>` : ''}
    ${picks.length ? `<form id="pick-filters" class="stack" novalidate aria-label="Filter suggestions">
          <label class="sr-only" for="pk-query">Search referee, team or venue</label><input class="input" id="pk-query" name="query" type="search" placeholder="Search referee, team or venue" autocomplete="off">
          <div class="dd-row">
            ${dd({ name: 'roles', label: 'Slot', options: [['CR', 'Center'], ['AR', 'Assistant']] })}
            ${ddCustom({ label: 'Date', content: '<div class="two"><label class="field" for="pk-from">From<input class="input" id="pk-from" name="dateFrom" type="date"></label><label class="field" for="pk-to">To<input class="input" id="pk-to" name="dateTo" type="date"></label></div>' })}
            <button type="button" class="btn btn-ghost" data-clear-picks>Clear</button>
          </div>
        </form>
      <p class="caption">Only the picks shown below are added to your list to publish, so you can filter to one weekend or one referee first.</p>
      <div class="row between"><strong id="pick-count" role="status"></strong><label class="check"><input type="checkbox" id="keep-all"> Select all shown</label></div>
      <div id="pick-list"></div>
      <div class="sheet-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-cta btn-block" id="offer-kept">Assign</button></div>`
      : '<div class="empty"><p class="muted">Nothing to suggest right now. Open slots may need rated referees who are free, or games with a level such as U15.</p></div>'}`);
  if (!picks.length) return;
  const shownIndexes = () => picks.map((p, i) => [p, i]).filter(([p]) => Filters.filterPicks([p], f).length).map(([, i]) => i);
  const draw = () => {
    const shown = shownIndexes();
    $('#pick-list', sheet).innerHTML = shown.length ? `<ul class="people">${shown.map((i) => { const p = picks[i]; return `<li class="person"><label class="check grow"><input type="checkbox" data-keep="${i}"${selected.has(i) ? ' checked' : ''} aria-label="Assign ${esc(p.name)} as ${esc(p.role)} on ${esc(`${p.home} vs ${p.away}`)}">
        <span><strong>${esc(p.name)}</strong> <span class="caption">${esc(ratingText(p.rating))}${p.fit === 'stretch' ? ' · <strong class="fit fit-stretch">Stretch</strong>' : ''}${p.miles === null || p.miles === undefined ? '' : ` · ${milesText(p.miles)} from the park`}${p.inARow > 1 ? ` · <strong>game ${p.inARow} in a row here</strong>` : ''}</span><br>${p.role} · ${esc(`${p.home} vs ${p.away}`)}<br>
        <span class="caption">${dayText(p.date)}, ${clock(p.start)} · ${esc([p.level, p.venue, p.field].filter(Boolean).join(' · '))}</span></span></label></li>`; }).join('')}</ul>`
      : '<p class="muted">No suggestions match these filters.</p>';
    const kept = shown.filter((i) => selected.has(i)).length;
    $('#pick-count', sheet).textContent = `${kept} of ${shown.length} shown selected (${picks.length} suggested in all)`;
    $('#offer-kept', sheet).disabled = kept === 0;
    $('#offer-kept', sheet).textContent = kept ? `Assign ${kept} ${kept === 1 ? 'game' : 'games'}` : 'Assign';
    $('#keep-all', sheet).checked = shown.length > 0 && kept === shown.length;
  };
  const readFilters = () => {
    const form = $('#pick-filters', sheet);
    Object.assign(f, { query: form.elements.query.value, dateFrom: form.elements.dateFrom.value, dateTo: form.elements.dateTo.value,
      roles: [...form.querySelectorAll('input[name=roles]:checked')].map((i) => i.value) });
    draw();
  };
  $('#pick-filters', sheet).addEventListener('submit', (event) => event.preventDefault());
  draw();
  sheet.oninput = (event) => { if (event.target.closest('#pick-filters')) readFilters(); };
  sheet.onchange = (event) => {
    if (event.target.closest('#pick-filters')) return readFilters();
    if (event.target.id === 'keep-all') shownIndexes().forEach((i) => (event.target.checked ? selected.add(i) : selected.delete(i)));
    else if (event.target.dataset.keep !== undefined) (event.target.checked ? selected.add : selected.delete).call(selected, Number(event.target.dataset.keep));
    draw();
  };
  sheet.onclick = async (event) => {
    if (event.target.closest('[data-clear-picks]')) { $('#pick-filters', sheet).reset(); ddRefreshAll(sheet); return readFilters(); }
    const go = event.target.closest('#offer-kept');
    if (!go) return;
    const keep = shownIndexes().filter((i) => selected.has(i)).map((i) => picks[i]);
    await busy(go, async () => {
      let result;
      try { result = await api.post('/api/assign/apply', { picks: keep.map((p) => ({ slotId: p.slotId, userId: p.userId })) }); } catch (error) { return fail(error); }
      sheet.close();
      await load();
      refreshSummary();
      $('main').focus();
      toast(result.failed.length
        ? `Added ${result.drafted} to publish. ${result.failed.length} could not be added: ${result.failed[0].error}`
        : `Added ${result.drafted} ${result.drafted === 1 ? 'assignment' : 'assignments'} to publish. Nothing is sent until you press Publish Assignments.`);
    });
  };
}

/* ---------- filters ---------- */
// When a referee is chosen for the distance filter, their miles to every park are fetched (once) and used by the filter.
function syncDistances() {
  const id = view.f.nearRef;
  if (!id) { view.distances = null; view.distFor = ''; view.nearSpot = 'ok'; return; }
  if (view.distFor === id) return;
  view.distFor = id;
  view.distances = null;
  api.get(`/api/referees/${id}/venues`).then((data) => {
    if (view.distFor !== id) return;
    view.distances = new Map(data.venues.map((v) => [v.name.toLowerCase(), v.miles]));
    view.nearSpot = data.spot;
    render();
  }).catch(fail);
}

// On the Games page the dates already show on their own button, so they are not repeated as chips.
const chips = () => Filters.activeGameFilters(view.f, {
  nearName: (id) => (view.referees.find((r) => String(r.id) === String(id)) || { name: id }).name,
  refereeName: (id) => (view.games.flatMap((g) => g.slots).find((s) => s.ref && String(s.ref.id) === String(id)) || { ref: { name: id } }).ref.name,
}).filter((c) => ASSIGN || (c.key !== 'dateFrom' && c.key !== 'dateTo'));

// The chips above the list: what is filtered, how many games match, and a button to remove each filter.
function renderActive(shownCount) {
  const list = chips();
  const narrowed = list.length || view.f.status !== 'all' || view.f.query;
  $('#active-filters').innerHTML = (ASSIGN || narrowed ? `<span class="caption" role="status">Showing ${shownCount} of ${view.games.length} ${view.games.length === 1 ? 'game' : 'games'}</span>` : '')
    + list.map((c) => `<button type="button" class="chip-remove" data-remove-key="${esc(c.key)}" data-remove-value="${esc(c.value)}" aria-label="Remove filter: ${esc(c.label)}">${esc(c.label)}${icon('close')}</button>`).join('')
    + (view.f.nearRef && view.distances && view.nearSpot !== 'ok' ? `<span class="caption error">${esc((view.referees.find((r) => String(r.id) === String(view.f.nearRef)) || { name: 'That referee' }).name)}'s address is not on the map yet, so no game can be measured. Add it on the Referees page.</span>` : '')
    + (narrowed ? '<button type="button" class="btn btn-ghost" data-clear-filters>Clear all filters</button>' : '');
}

function clearFilters() {
  view.f = freshFilters();
  $('#search').value = '';
  renderPanel();
  render();
}

// The Filters menu is built from the games you have, so it only offers venues, ages and referees that exist.
// It is hidden until the Filters button is clicked.
function renderPanel() {
  const f = view.f;
  const traits = view.games.map(Filters.gameTraits);
  const venues = [...new Set(view.games.map((g) => g.venue))].sort((a, b) => a.localeCompare(b));
  const ages = [...new Set(traits.map((t) => t.age))].sort((a, b) => (a === null) - (b === null) || a - b);
  const genders = ['Boys', 'Girls', 'Coed', 'Not stated'].filter((g) => traits.some((t) => t.gender === g));
  const referees = [...new Map(view.games.flatMap((g) => g.slots).filter((s) => s.ref).map((s) => [s.ref.id, s.ref.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const field = (name, label, type, value, extra = '') => `<label class="field" for="f-${name}">${label}<input class="input" id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  $('#filter-panel').innerHTML = `<form id="filter-form" novalidate aria-label="Game filters">
    <div class="filter-head"><h2>Filters</h2><button type="button" class="btn btn-ghost" data-clear-filters>Clear all</button><button type="button" class="btn btn-primary" data-close-filters>Done</button></div>
    <div class="filter-groups">
      ${pills({ name: 'status', legend: 'Status', options: FILTERS, value: f.status })}
      ${ASSIGN ? `<div class="filter-group"><strong>Date</strong>
        <div class="quick-row"><button type="button" class="bubble" data-quick="today">Today</button><button type="button" class="bubble" data-quick="weekend">This weekend</button><button type="button" class="bubble" data-quick="week">Next 7 days</button></div>
        <div class="two">${field('dateFrom', 'From', 'date', f.dateFrom)}${field('dateTo', 'To', 'date', f.dateTo)}</div></div>` : ''}
      <div class="filter-group"><strong>Start time</strong><div class="two">${field('timeFrom', 'After', 'time', f.timeFrom)}${field('timeTo', 'Before', 'time', f.timeTo)}</div></div>
      ${pillSearch({ name: 'venues', legend: 'Location', placeholder: 'Search venues', values: f.venues, options: venues.map((v) => [v, v]) })}
      ${pillChecks({ name: 'ages', legend: 'Age', values: f.ages, options: ages.map((a) => [a === null ? 'none' : a, a === null ? 'No age' : `U${a}`]) })}
      ${pillChecks({ name: 'genders', legend: 'Gender', values: f.genders, options: genders.map((g) => [g, g]) })}
      ${pillChecks({ name: 'tiers', legend: 'League', values: f.tiers, options: [['top', 'Top league'], ['standard', 'Standard level']] })}
      ${pillChecks({ name: 'staffing', legend: 'Staffing', values: f.staffing, options: [['needs', 'Needs referees'], ['center', 'Needs a Center'], ['assistant', 'Needs an assistant'], ['full', 'Fully staffed'], ['empty', 'No one assigned']] })}
      ${pillSearch({ name: 'referee', legend: 'Referee on the game', single: true, placeholder: 'Search referees', values: f.referee ? [f.referee] : [], options: referees.map(([id, name]) => [id, name]) })}
      <div class="filter-group">${field('maxMiles', 'Within this many miles', 'number', f.maxMiles, 'min="0" max="1000" step="1" inputmode="numeric"')}
        ${pillSearch({ name: 'nearRef', legend: 'Of this referee\'s home', single: true, placeholder: 'Search referees', values: f.nearRef ? [f.nearRef] : [], options: view.referees.map((r) => [r.id, r.name]) })}
        <p class="caption">Choose a referee to measure from their home to each park. With no referee chosen, the miles typed on each game are used. Games with no distance are left out.</p></div>
    </div>
  </form>`;
  ddRefreshAll($('#filter-panel'));
  $('#filter-panel').hidden = !view.panelOpen;
}

const openPanel = () => { view.panelOpen = true; $('#filter-panel').hidden = false; $('#filters-toggle').setAttribute('aria-expanded', 'true'); };
const closePanel = () => { view.panelOpen = false; $('#filter-panel').hidden = true; $('#filters-toggle').setAttribute('aria-expanded', 'false'); };

// Reads what is ticked or typed in the panel into the filter.
function readPanel() {
  const form = $('#filter-form');
  if (!form) return;
  const many = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
  const one = (name, fallback) => (form.querySelector(`input[name="${name}"]:checked`) || { value: fallback }).value;
  if (form.elements.dateFrom) Object.assign(view.f, { dateFrom: form.elements.dateFrom.value, dateTo: form.elements.dateTo.value });
  Object.assign(view.f, {
    timeFrom: form.elements.timeFrom.value, timeTo: form.elements.timeTo.value,
    status: one('status', 'all'), maxMiles: form.elements.maxMiles.value, venues: many('venues'), ages: many('ages'), genders: many('genders'), tiers: many('tiers'),
    staffing: many('staffing'), referee: one('referee', ''), nearRef: one('nearRef', ''),
  });
}

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
// The quick buttons for dates (in the date picker, and in the Assign page's filter menu).
const applyQuick = (kind) => setDates(...quickRange(kind));

const toggleFocus = () => { const t = $('#filters-toggle'); if (t) t.focus(); };
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && view.dateOpen && !document.querySelector('dialog[open]')) { closeDate(); $('#date-button').focus(); return; }
  if (event.key === 'Escape' && view.panelOpen && !document.querySelector('dialog[open]')) { closePanel(); toggleFocus(); }
});

function main() {
  $('#search').addEventListener('input', (event) => { view.f.query = event.target.value; render(); });
  const panel = $('#filter-panel');
  panel.addEventListener('submit', (event) => event.preventDefault());
  panel.addEventListener('input', () => { readPanel(); render(); });
  panel.addEventListener('change', () => { readPanel(); render(); });
  if ($('#new-game')) $('#new-game').addEventListener('click', openNewGame);
  if (ASSIGN) {
    $('#bolt-panel').addEventListener('change', (event) => {
      if (event.target.id === 'bolt-day') { view.gridDay = event.target.value; render(); }
      else if (event.target.closest('#bolt-menu')) readBoltMenu();
    });
    $('#bolt-panel').addEventListener('input', (event) => { if (event.target.id === 'bolt-search') { view.boltQuery = event.target.value; drawBoltList(); } });
    $('#bolt-panel').addEventListener('click', (event) => {
      if (event.target.closest('#bolt-menu-button')) { view.refMenuOpen = !view.refMenuOpen; drawBoltMenu(); }
      else if (event.target.closest('[data-bolt-reset]')) { view.refSort = 'avail'; view.refFilter = { avail: [], ratings: [], levels: [] }; drawBoltMenu(); drawBoltList(); }
    });
  }
  // The day buttons and the day list above the calendar (both pages).
  $('#grid-nav').addEventListener('click', (event) => {
    if (event.target.closest('#grid-day-button')) {
      view.dayOpen = !view.dayOpen; view.dayMonth = '';
      $('#day-pop').hidden = !view.dayOpen; event.target.closest('#grid-day-button').setAttribute('aria-expanded', String(view.dayOpen));
      if (view.dayOpen) drawDayPop();
      return;
    }
    const monthStep = event.target.closest('[data-daycal-month]');
    if (monthStep) {
      const [y, m] = view.dayMonth.split('-').map(Number);
      const next = new Date(y, m - 1 + Number(monthStep.dataset.daycalMonth), 1);
      const key = `${next.getFullYear()}-${pad2(next.getMonth() + 1)}`;
      if (key < isoDay(new Date()).slice(0, 7)) return; // never before the real current month
      view.dayMonth = key; drawDayPop();
      const again = $(`[data-daycal-month="${monthStep.dataset.daycalMonth}"]`, $('#day-pop')); if (again && !again.disabled) again.focus();
      return;
    }
    const pick = event.target.closest('[data-day-pick]');
    if (pick) { view.gridDay = pick.dataset.dayPick; view.dayFree = true; view.dayOpen = false; render(); focusKey('mode-grid'); return; }
    const step = event.target.closest('[data-grid-step]');
    if (!step) return;
    const gameDays = [...new Set(Filters.filterGames(view.games, view.f, view.distances).map((g) => g.date))].sort();
    const days = ASSIGN && view.dayFree && !gameDays.includes(view.gridDay) ? [...gameDays, view.gridDay].sort() : gameDays;
    view.gridDay = days[Math.max(0, Math.min(days.length - 1, days.indexOf(view.gridDay) + Number(step.dataset.gridStep)))];
    render();
    focusKey('mode-grid');
  });
  document.addEventListener('click', (event) => { if (view.dayOpen && !event.target.closest('.day-wrap')) closeDayPop(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && view.dayOpen) { closeDayPop(); const b = $('#grid-day-button'); if (b) b.focus(); } });
  $('#grid-nav').addEventListener('change', (event) => {
    if (event.target.id === 'grid-day') { view.gridDay = event.target.value; render(); }
    if (event.target.id === 'hide-empty') { view.hideEmpty = event.target.checked; render(); const box = $('#hide-empty'); if (box) box.focus(); }
  });
  if ($('#suggest')) $('#suggest').addEventListener('click', openSuggest);
  if (!ASSIGN) {
    $('#download').addEventListener('click', () => (shownGames.length ? downloadGames(shownGames) : toast('There are no games shown to download.')));
    $('#select-all').addEventListener('click', toggleSelectAll);
    $('#select-all').addEventListener('dblclick', () => { view.selected.clear(); applySelection(); }); // a double click always ends with nothing picked
    $('#date-button').addEventListener('click', () => (view.dateOpen ? closeDate() : openDate()));
    $('#date-pop').addEventListener('click', (event) => {
      event.stopPropagation(); // the picker redraws itself, which would otherwise look like a click outside it
      const day = event.target.closest('[data-cal-day]');
      const month = event.target.closest('[data-cal-month]');
      const quick = event.target.closest('[data-quick]');
      if (day) pickDay(day.dataset.calDay);
      else if (month) {
        const [y, m] = view.month.split('-').map(Number);
        const next = new Date(y, m - 1 + Number(month.dataset.calMonth), 1);
        view.month = `${next.getFullYear()}-${pad2(next.getMonth() + 1)}`;
        drawDate();
        const again = $(`[data-cal-month="${month.dataset.calMonth}"]`, $('#date-pop'));
        if (again) again.focus();
      } else if (quick) { applyQuick(quick.dataset.quick); drawDate(); }
      else if (event.target.closest('[data-date-done]')) { closeDate(); $('#date-button').focus(); }
    });
    $('#select-bar').addEventListener('click', (event) => {
      if (event.target.closest('[data-bar-download]')) downloadGames(view.games.filter((g) => view.selected.has(g.id)));
      else if (event.target.closest('[data-bar-edit]')) { if (view.selected.size === 1) openGameForm(view.games.find((g) => view.selected.has(g.id))); else openBatch(); }
    });
    document.addEventListener('click', (event) => { if (view.dateOpen && !event.target.closest('.date-wrap')) closeDate(); });
  }
  $('main').addEventListener('click', (event) => {
    const when = event.target.closest('[data-when]');
    const state = event.target.closest('[data-state]');
    const select = event.target.closest('[data-select]');
    if (select) { toggleSelect(Number(select.dataset.select)); return; }
    if (when) { view.f.when = when.dataset.when; render(); return; }
    if (state) { view.f.state = view.f.state === state.dataset.state ? 'all' : state.dataset.state; render(); return; } // click the lit one again to show everything
    const filter = event.target.closest('[data-filter]');
    const boltRef = event.target.closest('[data-bolt-ref]');
    const boltAssignButton = event.target.closest('[data-bolt-assign]');
    if (boltRef) { armBolt(Number(boltRef.dataset.boltRef), { toggle: true }); return; }
    if (boltAssignButton) { boltAssign(Number(boltAssignButton.dataset.boltAssign), boltAssignButton); return; }
    const removeX = event.target.closest('[data-remove-slot]');
    if (removeX) { removeFromGame(Number(removeX.dataset.removeSlot), removeX); return; }
    const publish = event.target.closest('[data-publish]');
    if (publish) { publishAll(publish); return; }
    const saveButton = event.target.closest('[data-save-draft]');
    if (saveButton) { saveDraft(saveButton); return; }
    if (event.target.closest('#drafts-button')) { if (view.draftsOpen) closeDrafts(); else { closePanel(); view.draftsOpen = true; drawDrafts(); } return; }
    if (event.target.closest('[data-close-drafts]')) { closeDrafts(); const b = $('#drafts-button'); if (b) b.focus(); return; }
    const openSaved = event.target.closest('[data-draft-open]');
    if (openSaved) { openDraft(Number(openSaved.dataset.draftOpen), openSaved); return; }
    const deleteSaved = event.target.closest('[data-draft-delete]');
    if (deleteSaved) { deleteDraft(Number(deleteSaved.dataset.draftDelete), deleteSaved); return; }
    if (view.draftsOpen && !event.target.closest('#drafts-panel')) closeDrafts(); // a click anywhere else closes the list
    const mode = event.target.closest('[data-mode]');
    if (mode) { view.mode = mode.dataset.mode; render(); focusKey(mode.dataset.key); return; }
    const assign = event.target.closest('[data-assign]');
    const edit = event.target.closest('[data-edit-game]');
    const quick = event.target.closest('[data-quick]');
    const remove = event.target.closest('[data-remove-key]');
    const toggle = event.target.closest('#filters-toggle');
    if (toggle) { if (view.panelOpen) closePanel(); else { if (view.draftsOpen) closeDrafts(); openPanel(); } return; }
    if (event.target.closest('[data-close-filters]')) { closePanel(); toggleFocus(); return; }
    if (view.panelOpen && !event.target.closest('#filter-panel')) closePanel(); // a click anywhere else closes the menu
    if (quick && !quick.closest('#date-pop')) { applyQuick(quick.dataset.quick); return; }
    if (remove) { view.f = Filters.withoutGameFilter(view.f, remove.dataset.removeKey, remove.dataset.removeValue); renderPanel(); render(); return; }
    if (event.target.closest('[data-clear-filters]')) { clearFilters(); return; }
    const person = event.target.closest('[data-ref]');
    if (edit) {
      openGameForm(view.games.find((g) => g.id === Number(edit.dataset.editGame)));
    } else if (person) {
      openReferee(Number(person.dataset.ref), Number(person.dataset.slot));
    } else if (filter) {
      view.f.status = filter.dataset.filter;
      renderPanel();
      render();
      focusKey(filter.dataset.key);
    } else if (assign) {
      openAssign(Number(assign.dataset.assign));
    } else if (event.target.closest('[data-clear]')) {
      clearFilters();
      $('#search').focus();
    } else if (event.target.closest('[data-new-game]')) {
      openNewGame();
    }
  });
  return load();
}

$('#games').innerHTML = '<p class="muted" role="status">Loading games…</p>';
boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

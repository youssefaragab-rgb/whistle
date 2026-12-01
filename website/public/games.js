// Assignor: Games page.
const REFEREES = [
  { name: 'Alex M', level: 'Regional', miles: 6 },
  { name: 'Dana L', level: 'State', miles: 14 },
  { name: 'Priya N', level: 'Regional', miles: 9, outOn: ['2026-12-05'] },
  { name: ME, level: 'Regional', miles: 12 },
  { name: 'Chris W', level: 'Grassroots', miles: 22 },
];
const GAME_LENGTH = 90;
const FILTERS = [['all', 'All'], ['open', 'Open'], ['offered', 'Offered'], ['confirmed', 'Confirmed'], ['conflict', 'Conflict']];

const asked = new URLSearchParams(location.search).get('show');
const view = { filter: FILTERS.some(([key]) => key === asked) ? asked : 'all', query: '' };
const count = (status) => Store.data.games.reduce((n, g) => n + g.slots.filter((s) => s.status === status).length, 0);

// Why a referee cannot take this game, or '' if they can.
function blocker(referee, game) {
  const clash = Store.data.games.find((other) => other.id !== game.id && other.date === game.date
    && Math.abs(other.start - game.start) < GAME_LENGTH && other.slots.some((s) => s.ref === referee.name));
  if (clash) return `Already on the ${clock(clash.start)} game`;
  if ((referee.outOn || []).includes(game.date)) return 'Marked not available';
  if (referee.name === ME) {
    const day = Store.data.availability[game.date];
    if (day?.status === 'out') return 'Marked not available';
    if (day?.status === 'partial' && (game.start < day.from || game.start + GAME_LENGTH > day.to)) return `Only available ${clock(day.from)} to ${clock(day.to)}`;
  }
  return '';
}

function slotHtml(game, s, index) {
  const key = `slot-${game.id}-${index}`;
  const name = esc(s.ref); // empty when open: the Open label already says so
  const action = s.status === 'open'
    ? `<button type="button" class="btn btn-primary" data-assign="${game.id}:${index}" data-key="${key}" aria-label="Assign ${s.role} for ${esc(teams(game))}">Assign</button>`
    : '';
  return `<li class="slot${s.status === 'open' ? ' slot-open' : ''}" data-key="row-${key}" tabindex="-1">
    <span class="slot-role">${s.role}</span><span class="slot-name">${name}</span>${chip(s.status)}${action}</li>`;
}

function gameHtml(game) {
  // A conflict shows its reason and the way to fix it in the same place.
  const notes = game.slots.map((s, i) => (s.status !== 'conflict' ? '' : `<div class="conflict-note">${icon('warn')}<span>${esc(s.note)}</span>
    <button type="button" class="btn btn-secondary" data-assign="${game.id}:${i}" data-key="slot-${game.id}-${i}" aria-label="Replace ${s.role} for ${esc(teams(game))}">Replace ${s.role}</button></div>`)).join('');
  return `<article class="card game">
    <div><div class="game-time num">${clock(game.start)}</div><div class="caption">${dayText(game.date)}</div></div>
    <div><h3>${esc(teams(game))}</h3><div class="caption">${esc(game.level)} · ${esc(place(game))}</div>
      <ul class="slots" aria-label="Referees">${game.slots.map((s, i) => slotHtml(game, s, i)).join('')}</ul>${notes}</div>
  </article>`;
}

function render() {
  const stats = [
    ['all', Store.data.games.length, 'Games scheduled', 'stat-blue'],
    ['open', count('open'), 'Open slots', 'stat-red'],
    ['offered', count('offered'), 'Awaiting reply', 'stat-blue'],
    ['conflict', count('conflict'), 'Conflicts', 'stat-red'],
  ];
  $('#stats').innerHTML = stats.map(([filter, value, label, tone]) =>
    `<button type="button" class="card stat ${tone}" data-filter="${filter}" data-key="stat-${filter}"><strong class="num">${value}</strong><span>${label}</span></button>`).join('');
  $('#filters').innerHTML = FILTERS.map(([key, label]) =>
    `<button type="button" class="filter" aria-pressed="${view.filter === key}" data-filter="${key}" data-key="filter-${key}">${label}</button>`).join('');

  const query = view.query.trim().toLowerCase();
  const shown = Store.data.games.slice().sort(byTime).filter((g) =>
    (view.filter === 'all' || g.slots.some((s) => s.status === view.filter))
    && (!query || [teams(g), place(g), g.level, ...g.slots.map((s) => s.ref)].join(' ').toLowerCase().includes(query)));
  const days = [...new Set(shown.map((g) => g.date))];
  $('#games').innerHTML = days.length
    ? days.map((date) => {
      const list = shown.filter((g) => g.date === date);
      return `<section class="stack"><div class="day-heading"><h2>${longDay(date)}</h2><span class="caption">${list.length} ${list.length === 1 ? 'game' : 'games'}</span></div>${list.map(gameHtml).join('')}</section>`;
    }).join('')
    : '<div class="card empty"><h2>No games match</h2><p class="muted">Try another search or filter.</p><button type="button" class="btn btn-primary" data-clear>Show all games</button></div>';
  $('#result-count').textContent = `${shown.length} ${shown.length === 1 ? 'game' : 'games'} shown`;
}

function openAssign(gameId, index) {
  const game = Store.data.games.find((g) => g.id === gameId);
  const target = game.slots[index];
  const taken = game.slots.map((s) => s.ref);
  const people = REFEREES.filter((r) => !taken.includes(r.name))
    .map((r) => ({ ...r, why: blocker(r, game) }))
    .sort((a, b) => Boolean(a.why) - Boolean(b.why) || a.miles - b.miles);
  const sheet = openSheet(`Assign ${target.role}`, `${teams(game)} · ${dayText(game.date)}, ${clock(game.start)}`,
    `<p class="caption">Available referees are listed first, nearest at the top. Fee: $${FEES[target.role]}.</p>
    <ul class="people">${people.map((r) => `<li class="person"><div><h3>${esc(r.name)}</h3><div class="caption">${r.level} · ${r.miles} mi</div>
      ${r.why ? `<div class="error">Conflict: ${esc(r.why)}</div>` : '<div class="caption free">Available</div>'}</div>
      ${r.why ? '' : `<button type="button" class="btn btn-cta" data-offer="${esc(r.name)}">Offer game<span class="sr-only"> to ${esc(r.name)}</span></button>`}</li>`).join('')}</ul>`);
  sheet.onclick = (event) => {
    const button = event.target.closest('[data-offer]');
    if (!button) return;
    const before = { ...target };
    Object.assign(target, { ref: button.dataset.offer, status: 'offered', note: '' });
    sheet.close();
    render();
    persist(`Offer sent to ${target.ref} (sample only).`, () => { Object.assign(target, before); Store.save(); render(); renderNav(); focusKey(`slot-${gameId}-${index}`); });
    focusKey(`row-slot-${gameId}-${index}`);
  };
}

function openNewGame() {
  const field = (id, label, type = 'text', extra = '') =>
    `<label class="field" for="${id}">${label} *<input class="input" id="${id}" name="${id}" type="${type}" required ${extra}></label>`;
  const sheet = openSheet('New game', 'It starts with three open referee slots.', `
    <form class="stack" novalidate style="flex:1">
      ${field('home', 'Home team', 'text', 'maxlength="60"')}${field('away', 'Away team', 'text', 'maxlength="60"')}
      <div class="two">${field('date', 'Date', 'date')}${field('time', 'Start time', 'time')}</div>
      ${field('level', 'Age group and level', 'text', 'maxlength="40" placeholder="U15 Boys"')}
      <div class="two">${field('venue', 'Venue', 'text', 'maxlength="60"')}${field('field', 'Field', 'text', 'maxlength="20" placeholder="Field 1"')}</div>
      <p class="error" id="form-error" role="alert"></p>
      <div class="sheet-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn btn-cta btn-block">Add game</button></div>
    </form>`);
  sheet.onclick = null;
  $('form', sheet).addEventListener('submit', (event) => {
    event.preventDefault();
    const inputs = [...event.target.querySelectorAll('input')];
    inputs.forEach((i) => i.setAttribute('aria-invalid', !i.value.trim()));
    const missing = inputs.filter((i) => !i.value.trim());
    if (missing.length) {
      $('#form-error', sheet).textContent = `Fill in the ${missing.length === 1 ? 'highlighted field' : `${missing.length} highlighted fields`}.`;
      missing[0].focus();
      return;
    }
    const value = Object.fromEntries(new FormData(event.target));
    const [h, m] = value.time.split(':').map(Number);
    const id = Math.max(0, ...Store.data.games.map((g) => g.id)) + 1;
    Store.data.games.push({ id, date: value.date, start: h * 60 + m, home: value.home.trim(), away: value.away.trim(), level: value.level.trim(),
      venue: value.venue.trim(), field: value.field.trim(), slots: [slot('CR'), slot('AR1'), slot('AR2')] });
    sheet.close();
    view.filter = 'all'; view.query = ''; $('#search').value = '';
    render();
    persist('Game added.');
    focusKey(`slot-${id}-0`);
  });
}

$('#search').addEventListener('input', (event) => { view.query = event.target.value; render(); });
$('#new-game').addEventListener('click', openNewGame);
$('main').addEventListener('click', (event) => {
  const filter = event.target.closest('[data-filter]');
  const assign = event.target.closest('[data-assign]');
  if (filter) {
    const key = filter.dataset.key;
    view.filter = filter.dataset.filter;
    render();
    focusKey(key);
  } else if (assign) {
    openAssign(...assign.dataset.assign.split(':').map(Number));
  } else if (event.target.closest('[data-clear]')) {
    view.filter = 'all'; view.query = ''; $('#search').value = '';
    render();
    $('#search').focus();
  }
});
render();

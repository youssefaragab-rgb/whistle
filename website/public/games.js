// Assignor: Games page.
const FILTERS = [['all', 'All'], ['open', 'Open'], ['offered', 'Offered'], ['confirmed', 'Confirmed'], ['conflict', 'Conflict']];
const asked = new URLSearchParams(location.search).get('show');
const view = { games: [], filter: FILTERS.some(([key]) => key === asked) ? asked : 'all', query: '' };

const allSlots = () => view.games.flatMap((g) => g.slots);
// A slot shows as a conflict when the server found a clash; otherwise its own status.
const shownStatus = (s) => (s.conflict ? 'conflict' : s.status);
const matches = (s, filter) => (filter === 'conflict' ? Boolean(s.conflict) : s.status === filter);

async function load() {
  view.games = (await api.get('/api/games')).games;
  render();
}

function slotHtml(s) {
  const key = `slot-${s.id}`;
  const status = shownStatus(s);
  const action = s.status === 'open'
    ? `<button type="button" class="btn btn-primary" data-assign="${s.id}" data-key="${key}" aria-label="Assign ${s.role}">Assign</button>` : '';
  return `<li class="slot${s.status === 'open' ? ' slot-open' : ''}" data-key="row-${key}" tabindex="-1">
    <span class="slot-role">${s.role}</span><span class="slot-name">${s.ref ? esc(s.ref.name) : ''}</span>${chip(status)}${action}</li>`;
}

function gameHtml(game) {
  // A conflict shows its reason and the way to fix it in the same place.
  const notes = game.slots.filter((s) => s.conflict).map((s) => `<div class="conflict-note">${icon('warn')}<span>${esc(s.ref.name)}: ${esc(s.conflict)}.</span>
    <button type="button" class="btn btn-secondary" data-assign="${s.id}" data-key="slot-${s.id}" aria-label="Replace ${s.role} on ${esc(teams(game))}">Replace ${s.role}</button></div>`).join('');
  return `<article class="card game">
    <div><div class="game-time num">${clock(game.start)}</div><div class="caption">${dayText(game.date)}</div></div>
    <div><h3>${esc(teams(game))}</h3><div class="caption">${esc([game.level, place(game)].filter(Boolean).join(' · '))}</div>
      <ul class="slots" aria-label="Referees">${game.slots.map(slotHtml).join('')}</ul>${notes}</div>
  </article>`;
}

function render() {
  const slots = allSlots();
  const stats = [
    ['all', view.games.length, 'Games scheduled', 'stat-blue'],
    ['open', slots.filter((s) => s.status === 'open').length, 'Open slots', 'stat-red'],
    ['offered', slots.filter((s) => s.status === 'offered').length, 'Awaiting reply', 'stat-blue'],
    ['conflict', slots.filter((s) => s.conflict).length, 'Conflicts', 'stat-red'],
  ];
  $('#stats').innerHTML = stats.map(([filter, value, label, tone]) =>
    `<button type="button" class="card stat ${tone}" data-filter="${filter}" data-key="stat-${filter}"><strong class="num">${value}</strong><span>${label}</span></button>`).join('');
  $('#filters').innerHTML = FILTERS.map(([key, label]) =>
    `<button type="button" class="filter" aria-pressed="${view.filter === key}" data-filter="${key}" data-key="filter-${key}">${label}</button>`).join('');

  const query = view.query.trim().toLowerCase();
  const shown = view.games.filter((g) =>
    (view.filter === 'all' || g.slots.some((s) => matches(s, view.filter)))
    && (!query || [teams(g), place(g), g.level, ...g.slots.map((s) => s.ref?.name || '')].join(' ').toLowerCase().includes(query)));
  const days = [...new Set(shown.map((g) => g.date))];
  $('#games').innerHTML = days.length
    ? days.map((date) => {
      const list = shown.filter((g) => g.date === date);
      return `<section class="stack"><div class="day-heading"><h2>${longDay(date)}</h2><span class="caption">${list.length} ${list.length === 1 ? 'game' : 'games'}</span></div>${list.map(gameHtml).join('')}</section>`;
    }).join('')
    : view.games.length
      ? '<div class="card empty"><h2>No games match</h2><p class="muted">Try another search or filter.</p><button type="button" class="btn btn-primary" data-clear>Show all games</button></div>'
      : '<div class="card empty"><h2>No games yet</h2><p class="muted">Add your first game to start assigning referees.</p><button type="button" class="btn btn-cta" data-new-game>Add your first game</button></div>';
  $('#result-count').textContent = `${shown.length} ${shown.length === 1 ? 'game' : 'games'} shown`;
}

async function openAssign(slotId) {
  const game = view.games.find((g) => g.slots.some((s) => s.id === slotId));
  const slot = game.slots.find((s) => s.id === slotId);
  let data;
  try { data = await api.get(`/api/slots/${slotId}/candidates`); } catch (error) { return fail(error); }
  const people = data.candidates;
  const sheet = openSheet(`Assign ${slot.role}`, `${teams(game)} · ${dayText(game.date)}, ${clock(game.start)}`,
    `<p class="caption">Available referees are listed first. Fee: $${data.slot.fee}.</p>
    ${people.length ? `<ul class="people">${people.map((r) => `<li class="person"><div><h3>${esc(r.name)}</h3><div class="caption">${esc(r.level || 'No level set')}${r.gamesThatDay ? ` · ${r.gamesThatDay} ${r.gamesThatDay === 1 ? 'game' : 'games'} that day` : ''}</div>
      ${r.reason ? `<div class="error">Conflict: ${esc(r.reason)}</div>` : '<div class="caption free">Available</div>'}</div>
      ${r.reason ? '' : `<button type="button" class="btn btn-cta" data-offer="${r.id}" data-name="${esc(r.name)}">Offer game<span class="sr-only"> to ${esc(r.name)}</span></button>`}</li>`).join('')}</ul>`
      : '<div class="empty"><p class="muted">No referees to offer yet.</p><a class="btn btn-primary" href="/referees">Invite referees</a></div>'}`);
  sheet.onclick = async (event) => {
    const button = event.target.closest('[data-offer]');
    if (!button) return;
    await busy(button, async () => {
      try {
        await api.post(`/api/slots/${slotId}/offer`, { userId: Number(button.dataset.offer) });
      } catch (error) {
        return fail(error);
      }
      sheet.close();
      await load();
      refreshSummary();
      focusKey(`row-slot-${slotId}`);
      toast(`Offer made to ${button.dataset.name}. They will see it when they sign in.`, async () => {
        try { await api.post(`/api/slots/${slotId}/undo`); await load(); refreshSummary(); focusKey(`slot-${slotId}`); } catch (error) { fail(error); }
      });
    });
  };
}

function openNewGame() {
  const field = (id, label, type = 'text', extra = '') =>
    `<label class="field" for="${id}">${label}${extra.includes('required') ? ' *' : ''}<input class="input" id="${id}" name="${id}" type="${type}" ${extra}></label>`;
  const sheet = openSheet('New game', 'It starts with three open referee slots.', `
    <form class="stack grow" novalidate>
      ${field('home', 'Home team', 'text', 'required maxlength="60"')}${field('away', 'Away team', 'text', 'required maxlength="60"')}
      <div class="two">${field('date', 'Date', 'date', 'required')}${field('time', 'Start time', 'time', 'required')}</div>
      ${field('level', 'Age group and level', 'text', 'maxlength="40" placeholder="U15 Boys"')}
      <div class="two">${field('venue', 'Venue', 'text', 'required maxlength="60"')}${field('field', 'Field', 'text', 'maxlength="20" placeholder="Field 1"')}</div>
      <p class="error" id="form-error" role="alert"></p>
      <div class="sheet-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn btn-cta btn-block">Add game</button></div>
    </form>`);
  sheet.onclick = null;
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
    await busy($('[type=submit]', sheet), async () => {
      try {
        const { game } = await api.post('/api/games', { home: value.home, away: value.away, date: value.date, start: h * 60 + m, level: value.level, venue: value.venue, field: value.field });
        sheet.close();
        view.filter = 'all'; view.query = ''; $('#search').value = '';
        await load();
        refreshSummary();
        toast('Game added.');
        focusKey(`slot-${game.slots[0].id}`);
      } catch (error) {
        $('#form-error', sheet).textContent = error.message;
      }
    });
  });
}

function main() {
  $('#search').addEventListener('input', (event) => { view.query = event.target.value; render(); });
  $('#new-game').addEventListener('click', openNewGame);
  $('main').addEventListener('click', (event) => {
    const filter = event.target.closest('[data-filter]');
    const assign = event.target.closest('[data-assign]');
    if (filter) {
      view.filter = filter.dataset.filter;
      render();
      focusKey(filter.dataset.key);
    } else if (assign) {
      openAssign(Number(assign.dataset.assign));
    } else if (event.target.closest('[data-clear]')) {
      view.filter = 'all'; view.query = ''; $('#search').value = '';
      render();
      $('#search').focus();
    } else if (event.target.closest('[data-new-game]')) {
      openNewGame();
    }
  });
  return load();
}

$('#games').innerHTML = '<p class="muted" role="status">Loading games…</p>';
boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

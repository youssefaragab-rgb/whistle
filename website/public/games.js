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
    <span class="slot-role">${s.role}</span>${s.ref
      ? `<button type="button" class="name-link slot-name" data-ref="${s.ref.id}" data-slot="${s.id}" data-key="ref-${s.id}" aria-label="${esc(s.ref.name)}, ${s.role}. See details or unassign">${esc(s.ref.name)}</button>`
      : '<span class="slot-name"></span>'}${chip(status)}${action}</li>`;
}

function gameHtml(game) {
  // A conflict shows its reason and the way to fix it in the same place.
  const notes = game.slots.filter((s) => s.conflict).map((s) => `<div class="conflict-note">${icon('warn')}<span>${esc(s.ref.name)}: ${esc(s.conflict)}.</span>
    <button type="button" class="btn btn-secondary" data-assign="${s.id}" data-key="slot-${s.id}" aria-label="Replace ${s.role} on ${esc(teams(game))}">Replace ${s.role}</button></div>`).join('');
  return `<article class="card game">
    <div><div class="game-time num">${clock(game.start)}</div><div class="caption">${dayText(game.date)}</div></div>
    <div><div class="game-head"><div><h3>${esc(teams(game))}</h3><div class="caption">${esc([game.level, place(game)].filter(Boolean).join(' · '))}</div></div>
      <button type="button" class="btn btn-ghost" data-edit-game="${game.id}" data-key="edit-${game.id}" aria-label="Edit game ${esc(teams(game))}">${icon('gear')}Edit</button></div>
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

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// One form for adding a game and for editing one. Pass a game to edit it.
function openGameForm(game = null) {
  const v = game || { home: '', away: '', date: '', start: null, level: '', venue: '', field: '', miles: null };
  const field = (id, label, type = 'text', extra = '', value = '') =>
    `<label class="field" for="${id}">${label}${extra.includes('required') ? ' *' : ''}<input class="input" id="${id}" name="${id}" type="${type}" value="${esc(value ?? '')}" ${extra}></label>`;
  const sheet = openSheet(game ? 'Edit game' : 'New game', game ? 'Referees stay on the game. A new date or time may show a conflict.' : 'It starts with three open referee slots.', `
    <form class="stack grow" novalidate>
      ${field('home', 'Home team', 'text', 'required maxlength="60"', v.home)}${field('away', 'Away team', 'text', 'required maxlength="60"', v.away)}
      <div class="two">${field('date', 'Date', 'date', 'required', v.date)}${field('time', 'Start time', 'time', 'required', v.start === null ? '' : hhmm(v.start))}</div>
      ${field('level', 'Age group and level', 'text', 'maxlength="40" placeholder="U15 Boys"', v.level)}
      <div class="two">${field('venue', 'Venue', 'text', 'required maxlength="60"', v.venue)}${field('field', 'Field', 'text', 'maxlength="20" placeholder="Field 1"', v.field)}</div>
      ${field('miles', 'Miles from the club (optional)', 'number', 'min="0" max="1000" step="1" inputmode="numeric"', v.miles)}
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
      miles: value.miles === '' ? null : Number(value.miles) };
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
          view.filter = 'all'; view.query = ''; $('#search').value = '';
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

// A referee's details, every upcoming game, and the ways to unassign them (one game, or several at once).
async function openReferee(refId, fromSlotId = null) {
  let data;
  try { data = await api.get(`/api/referees/${refId}`); } catch (error) { return fail(error); }
  const { referee: r, assignments } = data;
  const fromGame = fromSlotId && view.games.find((g) => g.slots.some((s) => s.id === fromSlotId));
  const fromSlot = fromGame && fromGame.slots.find((s) => s.id === fromSlotId);
  const detail = (label, value, href) => `<div><dt class="caption">${label}</dt><dd>${value ? (href ? `<a href="${href}">${esc(value)}</a>` : esc(value)) : '<span class="muted">Not added</span>'}</dd></div>`;
  const sheet = openSheet(r.name, `${r.level || 'No level set'}${r.active ? '' : ' · Inactive'}`, `
    <dl class="details">${detail('Email', r.email, `mailto:${encodeURI(r.email)}`)}${detail('Phone', r.phone, r.phone ? `tel:${r.phone.replace(/[^0-9+]/g, '')}` : '')}${detail('Address', r.address)}</dl>
    <p class="caption">Contact details and address are added on the <a href="/referees">Referees page</a>.</p>
    ${fromSlot ? `<button type="button" class="btn btn-secondary" id="unassign-here">Unassign from ${esc(teams(fromGame))}, ${fromSlot.role}</button>` : ''}
    <div class="stack"><div class="row between"><h3>Upcoming games (${assignments.length})</h3>
      ${assignments.length ? '<label class="check"><input type="checkbox" id="pick-all"> Select all</label>' : ''}</div>
      ${assignments.length ? `<ul class="people">${assignments.map((a) => `<li class="person"><label class="check grow"><input type="checkbox" data-pick="${a.slotId}" aria-label="Select ${esc(`${a.home} vs ${a.away}`)}">
        <span><strong>${dayText(a.date)}, ${clock(a.start)}</strong> · ${a.role}<br>${esc(`${a.home} vs ${a.away}`)}<br><span class="caption">${esc([a.level, a.venue, a.field].filter(Boolean).join(' · '))}</span></span></label>${chip(a.status)}</li>`).join('')}</ul>
      <button type="button" class="btn btn-secondary" id="unassign-picked" disabled>Unassign selected</button>`
        : '<p class="muted">No upcoming games.</p>'}</div>`);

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
    if (event.target.id === 'pick-all') picks().forEach((p) => { p.checked = event.target.checked; });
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

function main() {
  $('#search').addEventListener('input', (event) => { view.query = event.target.value; render(); });
  $('#new-game').addEventListener('click', openNewGame);
  $('main').addEventListener('click', (event) => {
    const filter = event.target.closest('[data-filter]');
    const assign = event.target.closest('[data-assign]');
    const edit = event.target.closest('[data-edit-game]');
    const person = event.target.closest('[data-ref]');
    if (edit) {
      openGameForm(view.games.find((g) => g.id === Number(edit.dataset.editGame)));
    } else if (person) {
      openReferee(Number(person.dataset.ref), Number(person.dataset.slot));
    } else if (filter) {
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

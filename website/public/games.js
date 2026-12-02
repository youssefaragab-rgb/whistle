// Assignor: Games page.
const FILTERS = [['all', 'All'], ['open', 'Open'], ['offered', 'Offered'], ['confirmed', 'Confirmed'], ['conflict', 'Conflict']];
const asked = new URLSearchParams(location.search).get('show');
const view = { games: [], presets: [], f: Filters.newGameFilters(), panelOpen: false };
view.f.status = FILTERS.some(([key]) => key === asked) ? asked : 'all';

const allSlots = () => view.games.flatMap((g) => g.slots);
// A slot shows as a conflict when the server found a clash; otherwise its own status.
const shownStatus = (s) => (s.conflict ? 'conflict' : s.status);

async function load() {
  const [games, presets] = await Promise.all([api.get('/api/games'), api.get('/api/presets')]);
  view.games = games.games;
  view.presets = presets.presets;
  renderPanel();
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
    <div><div class="game-head"><div><h3>${esc(teams(game))}</h3><div class="caption">${esc([game.level, game.preset && game.preset.name, place(game)].filter(Boolean).join(' · '))}</div></div>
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
    `<button type="button" class="filter" aria-pressed="${view.f.status === key}" data-filter="${key}" data-key="filter-${key}">${label}</button>`).join('')
    + `<button type="button" class="filter filter-toggle" id="filters-toggle" aria-expanded="${view.panelOpen}" aria-controls="filter-panel">${icon('gear')}More filters${chips().length ? `<span class="badge" aria-hidden="true">${chips().length}</span><span class="sr-only">, ${chips().length} on</span>` : ''}</button>`;

  const shown = Filters.filterGames(view.games, view.f);
  renderActive(shown.length);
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
  const f = Filters.newCandidateFilters();
  const card = (r) => `<li class="person"><div><h3>${esc(r.name)}</h3><div class="caption">${r.rating ? `<strong class="fit fit-${r.fit}">${FIT_TEXT[r.fit]}</strong> · ${esc(ratingText(r.rating))}` : '<strong class="fit fit-unrated">Not rated</strong>'} · ${esc(r.level || 'No level set')}${r.gamesThatDay ? ` · ${r.gamesThatDay} ${r.gamesThatDay === 1 ? 'game' : 'games'} that day` : ''}</div>
      ${r.reason ? `<div class="error">Conflict: ${esc(r.reason)}</div>` : '<div class="caption free">Available</div>'}</div>
      ${r.reason ? '' : `<button type="button" class="btn btn-cta" data-offer="${r.id}" data-name="${esc(r.name)}">Offer game<span class="sr-only"> to ${esc(r.name)}</span></button>`}</li>`;
  const sheet = openSheet(`Assign ${slot.role}`, `${teams(game)} · ${dayText(game.date)}, ${clock(game.start)}`,
    `<p class="caption">Available referees are listed first, then the best fit for this game${data.game.age ? ` (U${data.game.age}${data.game.top ? ', top league' : ''})` : ''} by rating. Fee: $${data.slot.fee}.</p>
    ${people.length ? `<details class="filter-details"><summary>Filters</summary>
        <form id="cand-filters" class="stack" novalidate>
          <label class="field" for="c-query">Search by name<input class="input" id="c-query" name="query" type="search" autocomplete="off"></label>
          ${pillChecks({ name: 'freeOnly', legend: 'Availability', values: [], options: [['1', 'Available only']] })}
          ${pillChecks({ name: 'fits', legend: 'Fit for this game', values: [], options: [['fit', 'Good fit'], ['stretch', 'Stretch'], ['no', 'Not suited'], ['unrated', 'Not rated']] })}
          ${pillChecks({ name: 'ratings', legend: 'Rating', values: [], options: [...RATINGS.map((r) => [r, String(r)]), ['none', 'Not rated']] })}
          ${pillChecks({ name: 'levels', legend: 'License level', values: [], options: [...REF_LEVELS.map((l) => [l, l]), ['none', 'Not set']] })}
          <div class="row"><button type="button" class="btn btn-ghost" data-clear-cand>Clear filters</button></div>
        </form></details>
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
    if (event.target.closest('[data-clear-cand]')) { $('#cand-filters', sheet).reset(); read(); return; }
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
  const v = game || { home: '', away: '', date: '', start: null, level: '', venue: '', field: '', miles: null, preset: null };
  const field = (id, label, type = 'text', extra = '', value = '') =>
    `<label class="field" for="${id}">${label}${extra.includes('required') ? ' *' : ''}<input class="input" id="${id}" name="${id}" type="${type}" value="${esc(value ?? '')}" ${extra}></label>`;
  const sheet = openSheet(game ? 'Edit game' : 'New game', game ? 'Referees stay on the game. A new date or time may show a conflict.' : 'It starts with three open referee slots.', `
    <form class="stack grow" novalidate>
      ${field('home', 'Home team', 'text', 'required maxlength="60"', v.home)}${field('away', 'Away team', 'text', 'required maxlength="60"', v.away)}
      <div class="two">${field('date', 'Date', 'date', 'required', v.date)}${field('time', 'Start time', 'time', 'required', v.start === null ? '' : hhmm(v.start))}</div>
      ${field('level', 'Age group and level', 'text', 'maxlength="40" placeholder="U15 Boys, or U17 ECNL" aria-describedby="level-help"', v.level)}
      <p class="caption" id="level-help">Start with the age, like U15. Add ECNL, MLS Next, N1 or Elite for a top league. This is how referees are matched to the game.</p>
      ${pills({ name: 'presetId', legend: 'Preset', options: [['', 'Default'], ...view.presets.map((p) => [p.id, p.name])], value: v.preset ? v.preset.id : '' })}
      <p class="caption">${view.presets.length ? 'A preset sets the game length and what referees are paid. Default uses the numbers on your Settings page.' : 'No presets yet. Add them on the <a href="/settings">Settings page</a> to give different games their own length and pay.'}</p>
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
      miles: value.miles === '' ? null : Number(value.miles), presetId: value.presetId === '' || value.presetId === undefined ? null : Number(value.presetId) };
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

// A referee's details, every upcoming game, and the ways to unassign them (one game, or several at once).
async function openReferee(refId, fromSlotId = null) {
  let data;
  try { data = await api.get(`/api/referees/${refId}`); } catch (error) { return fail(error); }
  const { referee: r, assignments } = data;
  const fromGame = fromSlotId && view.games.find((g) => g.slots.some((s) => s.id === fromSlotId));
  const fromSlot = fromGame && fromGame.slots.find((s) => s.id === fromSlotId);
  const detail = (label, value, href) => `<div><dt class="caption">${label}</dt><dd>${value ? (href ? `<a href="${href}">${esc(value)}</a>` : esc(value)) : '<span class="muted">Not added</span>'}</dd></div>`;
  const sheet = openSheet(r.name, `${r.level || 'No level set'} · ${ratingText(r.rating)}${r.active ? '' : ' · Inactive'}`, `
    <dl class="details">${detail('Email', r.email, `mailto:${encodeURI(r.email)}`)}${detail('Phone', r.phone, r.phone ? `tel:${r.phone.replace(/[^0-9+]/g, '')}` : '')}${detail('Address', r.address)}${detail('US Soccer ID', r.ussfId ? `${r.ussfId}${r.ussfCheckedAt ? ' (checked)' : ' (not checked)'}` : '')}</dl>
    <p class="caption">Contact details and address are added on the <a href="/referees">Referees page</a>.</p>
    ${fromSlot ? `<button type="button" class="btn btn-secondary" id="unassign-here">Unassign from ${esc(teams(fromGame))}, ${fromSlot.role}</button>` : ''}
    <div class="stack"><div class="row between"><h3>Upcoming games (${assignments.length})</h3>
      ${assignments.length ? '<label class="check"><input type="checkbox" id="pick-all"> Select all</label>' : ''}</div>
      ${assignments.length ? `<form id="up-filters" class="stack" novalidate>
        ${pills({ name: 'status', legend: 'Show', value: 'all', options: [['all', 'All'], ['offered', 'Offered'], ['confirmed', 'Confirmed']] })}
        <div class="two"><label class="field" for="up-from">From date<input class="input" id="up-from" name="dateFrom" type="date"></label><label class="field" for="up-to">To date<input class="input" id="up-to" name="dateTo" type="date"></label></div></form>
      <p class="caption" id="up-count" role="status"></p><div id="upcoming-list"></div>
      <button type="button" class="btn btn-secondary" id="unassign-picked" disabled>Unassign selected</button>`
        : '<p class="muted">No upcoming games.</p>'}</div>`);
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
  const sheet = openSheet('Suggested assignments', 'Biggest games first, each with the best-rated free referee who suits it. Nothing is offered until you press the button.', `
    ${notes.length ? `<div class="stack">${notes.map((n) => `<p class="caption">${esc(n)}</p>`).join('')}</div>` : ''}
    ${picks.length ? `<details class="filter-details"><summary>Filters</summary>
        <form id="pick-filters" class="stack" novalidate>
          <label class="field" for="pk-query">Search referee, team or venue<input class="input" id="pk-query" name="query" type="search" autocomplete="off"></label>
          ${pillChecks({ name: 'roles', legend: 'Slot', values: [], options: [['CR', 'Center'], ['AR', 'Assistant']] })}
          <div class="two"><label class="field" for="pk-from">From date<input class="input" id="pk-from" name="dateFrom" type="date"></label><label class="field" for="pk-to">To date<input class="input" id="pk-to" name="dateTo" type="date"></label></div>
          <div class="row"><button type="button" class="btn btn-ghost" data-clear-picks>Clear filters</button></div>
        </form></details>
      <p class="caption">Only the picks shown below are offered, so you can filter to one weekend or one referee first.</p>
      <div class="row between"><strong id="pick-count" role="status"></strong><label class="check"><input type="checkbox" id="keep-all"> Select all shown</label></div>
      <div id="pick-list"></div>
      <div class="sheet-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-cta btn-block" id="offer-kept">Offer</button></div>`
      : '<div class="empty"><p class="muted">Nothing to suggest right now. Open slots may need rated referees who are free, or games with a level such as U15.</p></div>'}`);
  if (!picks.length) return;
  const shownIndexes = () => picks.map((p, i) => [p, i]).filter(([p]) => Filters.filterPicks([p], f).length).map(([, i]) => i);
  const draw = () => {
    const shown = shownIndexes();
    $('#pick-list', sheet).innerHTML = shown.length ? `<ul class="people">${shown.map((i) => { const p = picks[i]; return `<li class="person"><label class="check grow"><input type="checkbox" data-keep="${i}"${selected.has(i) ? ' checked' : ''} aria-label="Offer ${esc(p.role)} on ${esc(`${p.home} vs ${p.away}`)} to ${esc(p.name)}">
        <span><strong>${esc(p.name)}</strong> <span class="caption">${esc(ratingText(p.rating))}${p.fit === 'stretch' ? ' · <strong class="fit fit-stretch">Stretch</strong>' : ''}</span><br>${p.role} · ${esc(`${p.home} vs ${p.away}`)}<br>
        <span class="caption">${dayText(p.date)}, ${clock(p.start)} · ${esc([p.level, p.venue, p.field].filter(Boolean).join(' · '))}</span></span></label></li>`; }).join('')}</ul>`
      : '<p class="muted">No suggestions match these filters.</p>';
    const kept = shown.filter((i) => selected.has(i)).length;
    $('#pick-count', sheet).textContent = `${kept} of ${shown.length} shown selected (${picks.length} suggested in all)`;
    $('#offer-kept', sheet).disabled = kept === 0;
    $('#offer-kept', sheet).textContent = kept ? `Offer ${kept} ${kept === 1 ? 'game' : 'games'}` : 'Offer';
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
    if (event.target.closest('[data-clear-picks]')) { $('#pick-filters', sheet).reset(); return readFilters(); }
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
        ? `Offered ${result.offered}. ${result.failed.length} could not be offered: ${result.failed[0].error}`
        : `Offered ${result.offered} ${result.offered === 1 ? 'game' : 'games'}. Referees were emailed.`);
    });
  };
}

/* ---------- filters ---------- */
const chips = () => Filters.activeGameFilters(view.f, {
  presetName: (id) => (view.presets.find((p) => String(p.id) === String(id)) || {}).name || 'Preset',
  refereeName: (id) => (view.games.flatMap((g) => g.slots).find((s) => s.ref && String(s.ref.id) === String(id)) || { ref: { name: id } }).ref.name,
});

// The chips above the list: what is filtered, how many games match, and a button to remove each filter.
function renderActive(shownCount) {
  const list = chips();
  $('#active-filters').innerHTML = `<span class="caption" role="status">Showing ${shownCount} of ${view.games.length} ${view.games.length === 1 ? 'game' : 'games'}</span>`
    + list.map((c) => `<button type="button" class="chip-remove" data-remove-key="${esc(c.key)}" data-remove-value="${esc(c.value)}" aria-label="Remove filter: ${esc(c.label)}">${esc(c.label)}${icon('close')}</button>`).join('')
    + (list.length || view.f.status !== 'all' || view.f.query ? '<button type="button" class="btn btn-ghost" data-clear-filters>Clear all filters</button>' : '');
}

function clearFilters() {
  view.f = Filters.newGameFilters();
  $('#search').value = '';
  renderPanel();
  render();
}

// The filter panel is built from the games you have, so it only offers venues, ages and referees that exist.
function renderPanel() {
  const f = view.f;
  const traits = view.games.map(Filters.gameTraits);
  const venues = [...new Set(view.games.map((g) => g.venue))].sort((a, b) => a.localeCompare(b));
  const ages = [...new Set(traits.map((t) => t.age))].sort((a, b) => (a === null) - (b === null) || a - b);
  const genders = ['Boys', 'Girls', 'Coed', 'Not stated'].filter((g) => traits.some((t) => t.gender === g));
  const referees = [...new Map(view.games.flatMap((g) => g.slots).filter((s) => s.ref).map((s) => [s.ref.id, s.ref.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const input = (name, label, type, value, extra = '') => `<label class="field" for="f-${name}">${label}<input class="input" id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  $('#filter-panel').innerHTML = `<form id="filter-form" class="card filter-panel" novalidate aria-label="Game filters">
    <div class="filter-grid">
      <div class="stack">
        <div class="two">${input('dateFrom', 'From date', 'date', f.dateFrom)}${input('dateTo', 'To date', 'date', f.dateTo)}</div>
        <div class="row"><button type="button" class="btn btn-ghost" data-quick="today">Today</button><button type="button" class="btn btn-ghost" data-quick="weekend">This weekend</button><button type="button" class="btn btn-ghost" data-quick="week">Next 7 days</button></div>
      </div>
      ${pillChecks({ name: 'days', legend: 'Day of the week', values: f.days, options: [1, 2, 3, 4, 5, 6, 0].map((d) => [d, Filters.DAYS[d]]) })}
      <div class="stack">
        <div class="two">${input('timeFrom', 'Starts after', 'time', f.timeFrom)}${input('timeTo', 'Starts before', 'time', f.timeTo)}</div>
        <div class="row"><button type="button" class="btn btn-ghost" data-quick="morning">Morning</button><button type="button" class="btn btn-ghost" data-quick="afternoon">Afternoon</button><button type="button" class="btn btn-ghost" data-quick="evening">Evening</button></div>
      </div>
      ${pillChecks({ name: 'venues', legend: 'Location (venue)', values: f.venues, scroll: true, options: venues.map((v) => [v, v]) })}
      ${pillChecks({ name: 'ages', legend: 'Age group', values: f.ages, options: ages.map((a) => [a === null ? 'none' : a, a === null ? 'No age' : `U${a}`]) })}
      ${pillChecks({ name: 'genders', legend: 'Gender', values: f.genders, options: genders.map((g) => [g, g]) })}
      ${pillChecks({ name: 'tiers', legend: 'League type', values: f.tiers, options: [['top', 'Top league'], ['standard', 'Standard level']] })}
      ${pillChecks({ name: 'presets', legend: 'Preset (length and pay)', values: f.presets, options: [['default', 'Default'], ...view.presets.map((p) => [p.id, p.name])] })}
      ${pillChecks({ name: 'needs', legend: 'Still needs', values: f.needs, options: [['CR', 'A Center'], ['AR', 'An assistant']] })}
      ${pills({ name: 'staffing', legend: 'Staffing', value: f.staffing, options: [['all', 'Any'], ['needs', 'Needs referees'], ['full', 'Fully staffed'], ['empty', 'No one assigned']] })}
      ${pills({ name: 'referee', legend: 'Referee on the game', value: f.referee, options: [['', 'Anyone'], ...referees.map(([id, name]) => [id, name])] }).replace('class="pills"', 'class="pills pills-scroll"')}
      <div class="stack">${input('maxMiles', 'Within this many miles', 'number', f.maxMiles, 'min="0" max="1000" step="1" inputmode="numeric"')}<p class="caption">Games with no distance entered are left out.</p></div>
    </div>
    <div class="row"><button type="button" class="btn btn-secondary" data-clear-filters>Clear all filters</button></div>
  </form>`;
  $('#filter-panel').hidden = !view.panelOpen;
}

// Reads what is ticked or typed in the panel into the filter.
function readPanel() {
  const form = $('#filter-form');
  if (!form) return;
  const many = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
  const one = (name, fallback) => (form.querySelector(`input[name="${name}"]:checked`) || { value: fallback }).value;
  Object.assign(view.f, {
    dateFrom: form.elements.dateFrom.value, dateTo: form.elements.dateTo.value, timeFrom: form.elements.timeFrom.value, timeTo: form.elements.timeTo.value,
    maxMiles: form.elements.maxMiles.value, days: many('days'), venues: many('venues'), ages: many('ages'), genders: many('genders'), tiers: many('tiers'),
    presets: many('presets'), needs: many('needs'), staffing: one('staffing', 'all'), referee: one('referee', ''),
  });
}

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
// The quick buttons for dates and times of day.
function applyQuick(kind) {
  const today = new Date();
  const set = {
    today: { dateFrom: isoDay(today), dateTo: isoDay(today) },
    week: { dateFrom: isoDay(today), dateTo: isoDay(addDays(today, 6)) },
    weekend: today.getDay() === 0 ? { dateFrom: isoDay(today), dateTo: isoDay(today) }
      : { dateFrom: isoDay(addDays(today, today.getDay() === 6 ? 0 : 6 - today.getDay())), dateTo: isoDay(addDays(today, today.getDay() === 6 ? 1 : 7 - today.getDay())) },
    morning: { timeFrom: '', timeTo: '11:59' },
    afternoon: { timeFrom: '12:00', timeTo: '16:59' },
    evening: { timeFrom: '17:00', timeTo: '' },
  }[kind];
  Object.assign(view.f, set);
  renderPanel();
  render();
}

function main() {
  $('#search').addEventListener('input', (event) => { view.f.query = event.target.value; render(); });
  const panel = $('#filter-panel');
  panel.addEventListener('submit', (event) => event.preventDefault());
  panel.addEventListener('input', () => { readPanel(); render(); });
  panel.addEventListener('change', () => { readPanel(); render(); });
  $('#new-game').addEventListener('click', openNewGame);
  $('#suggest').addEventListener('click', openSuggest);
  $('main').addEventListener('click', (event) => {
    const filter = event.target.closest('[data-filter]');
    const assign = event.target.closest('[data-assign]');
    const edit = event.target.closest('[data-edit-game]');
    const quick = event.target.closest('[data-quick]');
    const remove = event.target.closest('[data-remove-key]');
    const toggle = event.target.closest('#filters-toggle');
    if (toggle) {
      view.panelOpen = !view.panelOpen;
      $('#filter-panel').hidden = !view.panelOpen;
      toggle.setAttribute('aria-expanded', view.panelOpen);
      return;
    }
    if (quick) { applyQuick(quick.dataset.quick); return; }
    if (remove) { view.f = Filters.withoutGameFilter(view.f, remove.dataset.removeKey, remove.dataset.removeValue); renderPanel(); render(); return; }
    if (event.target.closest('[data-clear-filters]')) { clearFilters(); return; }
    const person = event.target.closest('[data-ref]');
    if (edit) {
      openGameForm(view.games.find((g) => g.id === Number(edit.dataset.editGame)));
    } else if (person) {
      openReferee(Number(person.dataset.ref), Number(person.dataset.slot));
    } else if (filter) {
      view.f.status = filter.dataset.filter;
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

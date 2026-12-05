// Assignor: Settings page. The league's default game length and pay, and its game presets.
const ROLES = ['CR', 'AR1', 'AR2'];

function fill(settings) {
  $('#length').value = settings.gameLength;
  $('#early').value = settings.arriveEarly;
  ROLES.forEach((role) => { $(`#fee-${role}`).value = settings.fees[role]; });
}

/* ---------- presets ---------- */
let presets = [];
let presetQuery = '';

function renderPresets() {
  const shown = Filters.filterByName(presets, presetQuery);
  $('#presets').innerHTML = shown.length
    ? `<div class="card table-wrap"><table><caption class="sr-only">Game presets</caption>
        <thead><tr><th scope="col">Name</th><th scope="col">Length</th><th scope="col">Center</th><th scope="col">AR 1</th><th scope="col">AR 2</th><th scope="col">Games</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${shown.map((p) => `<tr><th scope="row">${esc(p.name)}</th><td>${p.gameLength} min</td><td>$${p.fees.CR}</td><td>$${p.fees.AR1}</td><td>$${p.fees.AR2}</td><td>${p.games}</td>
          <td class="right"><button type="button" class="btn btn-secondary" data-edit-preset="${p.id}" aria-label="Edit ${esc(p.name)}">Edit</button></td></tr>`).join('')}</tbody></table></div>`
    : presets.length ? '<div class="card empty"><h2>No presets match</h2></div>'
    : '<div class="card empty"><h2>No presets yet</h2><p class="muted">Make one for each kind of game that has its own length or pay, for example U15 High Level.</p></div>';
}

function openPreset(preset = null) {
  const num = (id, label, value, extra) => `<label class="field" for="${id}">${label}<input class="input" id="${id}" name="${id}" type="number" inputmode="numeric" step="1" value="${value ?? ''}" ${extra}></label>`;
  const sheet = openSheet(preset ? 'Edit preset' : 'New preset', 'Games that use it take this length and pay.', `
    <form class="stack grow" novalidate>
      <label class="field" for="p-name">Name<input class="input" id="p-name" name="name" type="text" maxlength="40" value="${esc(preset ? preset.name : '')}" placeholder="U15 High Level" autocomplete="off"></label>
      ${num('p-length', 'Minutes per game', preset ? preset.gameLength : 90, 'min="30" max="240" step="5"')}
      <div class="settings-grid">${num('p-CR', 'Center ($)', preset ? preset.fees.CR : '', 'min="0" max="1000"')}${num('p-AR1', 'Assistant 1 ($)', preset ? preset.fees.AR1 : '', 'min="0" max="1000"')}${num('p-AR2', 'Assistant 2 ($)', preset ? preset.fees.AR2 : '', 'min="0" max="1000"')}</div>
      <p class="caption">A referee's pay is locked in when you offer them a game. Editing a preset only affects games you offer from now on.</p>
      <p class="error" id="form-error" role="alert"></p>
      <div class="sheet-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn btn-cta btn-block">${preset ? 'Save preset' : 'Add preset'}</button></div>
      ${preset ? '<button type="button" class="btn btn-secondary" id="delete-preset">Delete this preset</button>' : ''}
    </form>`);
  sheet.onclick = null;
  const form = $('form', sheet);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const inputs = [...form.querySelectorAll('input')];
    inputs.forEach((i) => i.setAttribute('aria-invalid', i.value.trim() === ''));
    const missing = inputs.find((i) => i.value.trim() === '');
    if (missing) { $('#form-error', sheet).textContent = 'Fill in every box.'; return missing.focus(); }
    const body = { name: $('#p-name', sheet).value.trim(), gameLength: Number($('#p-length', sheet).value), fees: Object.fromEntries(ROLES.map((r) => [r, Number($(`#p-${r}`, sheet).value)])) };
    await busy($('[type=submit]', form), async () => {
      try {
        presets = (preset ? await api.put(`/api/presets/${preset.id}`, body) : await api.post('/api/presets', body)).presets;
        sheet.close();
        renderPresets();
        toast(`Saved ${body.name}.`);
      } catch (error) { $('#form-error', sheet).textContent = error.message; }
    });
  });
  if (preset) {
    $('#delete-preset', sheet).addEventListener('click', (event) => busy(event.currentTarget, async () => {
      if (!confirm(`Delete the preset ${preset.name}?`)) return;
      try {
        presets = (await api.del(`/api/presets/${preset.id}`)).presets;
        sheet.close();
        renderPresets();
        toast('Preset deleted.');
      } catch (error) { $('#form-error', sheet).textContent = error.message; }
    }));
  }
}

/* ---------- parks (venues) ---------- */
let parks = [];
let parkQuery = '';
const PARK_STATUS = { ok: ['Found on map', 'chip-confirmed'], none: ['No address', 'chip-open'], unlocated: ['Not found', 'chip-conflict'] };
const parkChip = (p) => (p.auto && p.address ? '<span class="chip chip-offered">Auto-found: check it</span>' : `<span class="chip ${PARK_STATUS[p.status][1]}">${PARK_STATUS[p.status][0]}</span>`);

function renderParks() {
  const shown = Filters.filterByName(parks, parkQuery);
  $('#parks').innerHTML = shown.length
    ? `<div class="card table-wrap"><table><caption class="sr-only">Parks</caption>
        <thead><tr><th scope="col">Park</th><th scope="col">Address</th><th scope="col">Map</th><th scope="col">Upcoming games</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${shown.map((p) => `<tr><th scope="row">${esc(p.name)}</th><td>${p.address ? addressLink(p.address) : '<span class="muted">Not added</span>'}</td><td>${parkChip(p)}${p.auto && p.address && p.status === 'ok' ? '<span class="caption"> on map</span>' : ''}</td><td>${p.upcoming}</td>
          <td class="right">${p.auto && p.address ? `<button type="button" class="btn btn-secondary" data-confirm-park="${esc(p.name)}" aria-label="Confirm the address of ${esc(p.name)} is right">Looks right</button>` : ''}<button type="button" class="btn btn-secondary" data-edit-park="${esc(p.name)}" aria-label="Edit address of ${esc(p.name)}">Address</button>
          ${p.status === 'ok' ? `<button type="button" class="btn btn-secondary" data-near-park="${esc(p.name)}" aria-label="Referees closest to ${esc(p.name)}">Closest referees</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
    : parks.length ? '<div class="card empty"><h2>No parks match</h2></div>'
    : '<div class="card empty"><h2>No parks yet</h2><p class="muted">Parks appear here once games are added.</p></div>';
}

function openPark(name) {
  const park = parks.find((p) => p.name === name);
  const sheet = openSheet(park.name, 'Where is this park?', `
    <form class="stack grow" novalidate>
      <div class="stack" id="park-find"><label class="field" for="park-query">Find it by name<input class="input" id="park-query" type="search" value="${esc(park.name)}" autocomplete="off" aria-describedby="find-help"></label>
        <p class="caption" id="find-help">Add the city so the right park comes up, for example "${esc(park.name)} Elk Grove CA".</p>
        <div class="row"><button type="button" class="btn btn-secondary" id="park-search-go">${icon('pin')}Search maps</button></div>
        <div id="park-results" role="status" aria-live="polite"></div></div>
      <label class="field" for="park-address">Street address<input class="input" id="park-address" name="address" type="text" maxlength="200" value="${esc(park.address)}" placeholder="1600 Exposition Blvd, Sacramento, CA" autocomplete="off" aria-describedby="park-help"></label>
      <p class="caption" id="park-help">Use a street address with city and state. Park names alone cannot be found. The same address is used for the Directions link on referees' Home page.</p>
      <p class="error" id="form-error" role="alert"></p>
      <div class="sheet-actions"><button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="submit" class="btn btn-cta btn-block">Save address</button></div>
    </form>`);
  const form = $('form', sheet);
  // Search by name; picking a result fills in the address box (nothing is saved until Save address).
  let found = [];
  const searchNow = () => busy($('#park-search-go', sheet), async () => {
    const query = $('#park-query', sheet).value.trim();
    if (!query) return;
    $('#park-results', sheet).innerHTML = '<p class="caption">Searching...</p>';
    try {
      const data = await api.post('/api/venues/search', { query });
      found = data.results;
      $('#park-results', sheet).innerHTML = found.length
        ? `<ul class="people">${found.map((r, i) => `<li class="person"><div><strong>${esc(r.name)}</strong><div class="caption">${esc(r.address)}</div></div><button type="button" class="btn btn-secondary" data-use="${i}" aria-label="Use the address of ${esc(r.name)}">Use</button></li>`).join('')}</ul>`
        : '<p class="muted">Nothing found. Add the city and state, or type the street address below.</p>';
    } catch (error) { $('#park-results', sheet).innerHTML = `<p class="error">${esc(error.message)}</p>`; }
  });
  $('#park-search-go', sheet).addEventListener('click', searchNow);
  $('#park-query', sheet).addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); searchNow(); } });
  $('#park-results', sheet).addEventListener('click', (event) => {
    const use = event.target.closest('[data-use]');
    if (!use) return;
    form.elements.address.value = found[Number(use.dataset.use)].address;
    form.elements.address.focus();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    await busy($('[type=submit]', form), async () => {
      try {
        const result = await api.put('/api/venues', { venue: park.name, address: form.elements.address.value.trim() });
        parks = (await api.get('/api/venues')).venues;
        sheet.close();
        renderParks();
        toast(result.venue.status === 'unlocated' ? `Saved, but ${park.name}'s address could not be found. Check the spelling.` : `Saved ${park.name}.`);
      } catch (error) { $('#form-error', sheet).textContent = error.message; }
    });
  });
}

async function openNear(name) {
  let data;
  try { data = await api.post('/api/venues/referees', { venue: name }); } catch (error) { return fail(error); }
  openSheet(name, 'Referees who live closest, nearest first', `
    ${data.referees.length ? `<ul class="people">${data.referees.map((r) => `<li class="person"><div><strong>${esc(r.name)}</strong><div class="caption">${esc(r.level || 'No level set')} · ${esc(ratingText(r.rating))}</div></div><strong class="num">${milesText(r.miles)}</strong></li>`).join('')}</ul>`
      : '<p class="muted">No referee has an address on the map yet.</p>'}
    ${data.withoutAddress ? `<p class="caption">${data.withoutAddress} ${data.withoutAddress === 1 ? 'referee has' : 'referees have'} no address on the map, so ${data.withoutAddress === 1 ? 'is' : 'are'} not listed.</p>` : ''}`);
}

function main() {
  api.get('/api/area').then((data) => { $('#area').value = data.area; });
  $('#area-form').addEventListener('submit', (event) => {
    event.preventDefault();
    return busy($('[type=submit]', event.currentTarget), async () => {
      try {
        const data = await api.put('/api/area', { area: $('#area').value.trim() });
        toast(data.area ? 'Saved. Parks with no address are being looked up now. Refresh in a moment to see them.' : 'Saved. New parks will not be looked up automatically.');
        setTimeout(async () => { try { parks = (await api.get('/api/venues')).venues; renderParks(); } catch { /* the page keeps what it had */ } }, 4000);
      } catch (error) { fail(error); }
    });
  });
  $('#park-search').addEventListener('input', (event) => { parkQuery = event.target.value; renderParks(); });
  $('#parks').addEventListener('click', (event) => {
    const confirmButton = event.target.closest('[data-confirm-park]');
    if (confirmButton) {
      return busy(confirmButton, async () => {
        try { await api.post('/api/venues/confirm', { venue: confirmButton.dataset.confirmPark }); parks = (await api.get('/api/venues')).venues; renderParks(); toast('Thanks, marked as checked.'); } catch (error) { fail(error); }
      });
    }
    const edit = event.target.closest('[data-edit-park]');
    const near = event.target.closest('[data-near-park]');
    if (edit) openPark(edit.dataset.editPark);
    if (near) openNear(near.dataset.nearPark);
  });
  $('#retry-parks').addEventListener('click', (event) => busy(event.currentTarget, async () => {
    try {
      const result = await api.post('/api/geocode/retry');
      parks = (await api.get('/api/venues')).venues;
      renderParks();
      toast(result.tried ? `Looked up ${result.tried} ${result.tried === 1 ? 'address' : 'addresses'}: ${result.found} found.` : 'Nothing is waiting to be looked up.');
    } catch (error) { fail(error); }
  }));
  api.get('/api/venues').then((data) => { parks = data.venues; renderParks(); });
  $('#new-preset').addEventListener('click', () => openPreset());
  $('#preset-search').addEventListener('input', (event) => { presetQuery = event.target.value; renderPresets(); });
  $('#presets').addEventListener('click', (event) => {
    const button = event.target.closest('[data-edit-preset]');
    if (button) openPreset(presets.find((p) => p.id === Number(button.dataset.editPreset)));
  });
  api.get('/api/presets').then((data) => { presets = data.presets; renderPresets(); });
  const form = $('#settings-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const gameLength = Number($('#length').value);
    const arriveEarly = Number($('#early').value);
    const fees = Object.fromEntries(ROLES.map((role) => [role, Number($(`#fee-${role}`).value)]));
    const inputs = [...form.querySelectorAll('input')];
    inputs.forEach((i) => i.setAttribute('aria-invalid', i.value.trim() === ''));
    const missing = inputs.find((i) => i.value.trim() === '');
    if (missing) {
      $('#form-error').textContent = 'Fill in every box.';
      return missing.focus();
    }
    $('#form-error').textContent = '';
    await busy($('[type=submit]', form), async () => {
      try {
        fill((await api.put('/api/settings', { gameLength, fees, arriveEarly })).settings);
        toast('Settings saved.');
      } catch (error) {
        $('#form-error').textContent = error.message;
      }
    });
  });
  return api.get('/api/settings').then(({ settings }) => fill(settings));
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

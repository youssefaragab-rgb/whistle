// Assignor: Settings page. The league's default game length and pay, and its game presets.
const ROLES = ['CR', 'AR1', 'AR2'];

function fill(settings) {
  $('#length').value = settings.gameLength;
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

function main() {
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
        fill((await api.put('/api/settings', { gameLength, fees })).settings);
        toast('Settings saved.');
      } catch (error) {
        $('#form-error').textContent = error.message;
      }
    });
  });
  return api.get('/api/settings').then(({ settings }) => fill(settings));
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

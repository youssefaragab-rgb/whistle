// Assignor: add an organization, one step per screen. 1) name and the most referees on a game, 2) the position names for each crew size,
// 3) the levels. Needs client.js, common.js and ui.js first.
const STEPS = ['Basics', 'Positions', 'Levels'];
const HINTS = ['Referee', 'Assistant 1', 'Assistant 2', 'Fourth official', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { step: 0, name: '', max: '', crews: [], levels: [], error: '' };

const crewRow = (size) => `<fieldset class="crew-row">
  <legend>${size === 1 ? '1 referee' : `${size} referees`}</legend>
  <p class="caption">${size === 1 ? 'A game with only one referee.' : `A game with ${size} referees.`} Name ${size === 1 ? 'the position' : 'each position'}.</p>
  <div class="crew-inputs">${Array.from({ length: size }, (_, k) => `<label class="field">Position ${k + 1}<input class="input" data-crew="${size - 1}" data-slot="${k}" maxlength="40" placeholder="${HINTS[k]}" autocomplete="off" value="${esc((state.crews[size - 1] || [])[k] || '')}"></label>`).join('')}</div>
</fieldset>`;

const RATINGS_LIST = [150, 200, 250, 300, 350, 400];
const blankLevel = () => ({ name: '', rating: '' });

// One row per level, like a spreadsheet: a name and a number from 150 (hardest games) to 400 (easiest).
const levelRow = (l, i) => `<tr data-level="${i}">
  <td><input class="input" data-f="name" aria-label="Level name, row ${i + 1}" maxlength="60" placeholder="MLS Next" autocomplete="off" value="${esc(l.name)}"></td>
  <td><select class="input" data-f="rating" aria-label="Level number, row ${i + 1}"><option value="">Choose</option>${RATINGS_LIST.map((r) => `<option value="${r}"${String(l.rating) === String(r) ? ' selected' : ''}>${r}</option>`).join('')}</select></td>
  <td class="row-tools"><button type="button" class="btn btn-ghost btn-icon" data-duplicate="${i}" title="Duplicate this row" aria-label="Duplicate level ${i + 1}">${icon('copy')}</button>
    <button type="button" class="btn btn-ghost btn-icon" data-remove="${i}" title="Delete this row" aria-label="Delete level ${i + 1}"${state.levels.length === 1 ? ' disabled' : ''}>${icon('trash')}</button></td>
</tr>`;

const PANES = [
  () => `<h2>Name and crew size</h2>
    <label class="field" for="org-name">Organization name<input class="input" id="org-name" maxlength="60" autocomplete="off" value="${esc(state.name)}"></label>
    <label class="field" for="org-max">Most referees on one game<input class="input" id="org-max" type="number" inputmode="numeric" min="1" max="10" value="${esc(state.max)}"></label>
    <p class="caption">For example 4: a center, two assistants and a fourth official. Next you name the positions for games with 1, 2, 3 and 4 referees.</p>`,
  () => `<h2>Positions</h2>
    <p class="muted">One row for each crew size. Row 1 is a game with one referee, row 2 a game with two, and so on. Only name the positions.</p>
    ${Array.from({ length: Number(state.max) }, (_, i) => crewRow(i + 1)).join('')}`,
  () => `<h2>Levels</h2>
    <p class="muted">A level is a kind of game you assign, such as MLS Next or Rec. Give each one a name and a number from 150 to 400 in steps of 50. <strong>150</strong> is the hardest level, for the top referees. A game an amateur can center is around <strong>350</strong>. <strong>400</strong> is the easiest.</p>
    <div class="sheet-wrap division-sheet"><table class="sheet-grid levels-grid"><thead><tr><th scope="col">Level name</th><th scope="col">Level number</th><th scope="col"><span class="sr-only">Row actions</span></th></tr></thead>
    <tbody>${state.levels.map(levelRow).join('')}</tbody></table></div>
    <div><button type="button" class="btn btn-secondary" id="add-level">${icon('plus')}Add new level</button></div>`,
];

function draw(focus) {
  $('#steps').innerHTML = STEPS.map((label, i) => `<li${i === state.step ? ' aria-current="step"' : ''} class="${i < state.step ? 'is-done' : ''}"><span class="step-n">${i + 1}</span>${label}</li>`).join('');
  const last = state.step === STEPS.length - 1;
  $('#wizard').innerHTML = `${PANES[state.step]()}
    <p class="error" id="form-error" role="alert">${esc(state.error)}</p>
    <div class="row wizard-actions">${state.step ? '<button type="button" class="btn btn-secondary" id="back">Back</button>' : '<a class="btn btn-ghost" href="/organizations">Cancel</a>'}
      <button type="submit" class="btn btn-cta">${last ? 'Save organization' : 'Next'}</button></div>`;
  state.error = '';
  const target = focus ? $(focus) : $('#wizard input, #wizard select');
  if (target) target.focus();
}

// Copies what is typed on the current screen into `state`.
function collect() {
  if (state.step === 0) { state.name = $('#org-name').value.trim(); state.max = $('#org-max').value.trim(); }
  if (state.step === 1) all('[data-crew]').forEach((i) => { (state.crews[Number(i.dataset.crew)] ||= [])[Number(i.dataset.slot)] = i.value.trim(); });
  if (state.step === 2) state.levels = all('[data-level]').map((row) => ({ name: $('[data-f=name]', row).value.trim(), rating: $('[data-f=rating]', row).value }));
}

function check() {
  if (state.step === 0) {
    const max = Number(state.max);
    if (!state.name) return 'Enter a name for the organization.';
    if (!Number.isInteger(max) || max < 1 || max > 10) return 'Enter the most referees on one game, a whole number from 1 to 10.';
  }
  if (state.step === 1) {
    for (let size = 1; size <= Number(state.max); size++) {
      const names = Array.from({ length: size }, (_, k) => (state.crews[size - 1] || [])[k] || '');
      if (names.some((n) => !n)) return `Row ${size} needs all ${size} position ${size === 1 ? 'name' : 'names'}.`;
      if (new Set(names.map((n) => n.toLowerCase())).size !== size) return `Row ${size} has the same position name twice.`;
    }
  }
  if (state.step === 2) {
    const seen = new Set();
    for (const [i, l] of state.levels.entries()) {
      if (!l.name) return `Level ${i + 1} needs a name.`;
      if (!l.rating) return `Level ${i + 1} needs a number from 150 to 400.`;
      if (seen.has(l.name.toLowerCase())) return `"${l.name}" is listed twice.`;
      seen.add(l.name.toLowerCase());
    }
  }
  return '';
}

async function save() {
  const max = Number(state.max);
  const crews = Array.from({ length: max }, (_, i) => Array.from({ length: i + 1 }, (_, k) => state.crews[i][k]));
  const levels = state.levels.map((l) => ({ name: l.name, rating: Number(l.rating) }));
  await busy($('[type=submit]'), async () => {
    try { await api.post('/api/organizations', { name: state.name, maxReferees: max, crews, levels }); } catch (e) { state.error = e.message; return draw(); }
    sessionStorage.setItem('whistle-flash', `${state.name} was added.`);
    location.assign('/organizations');
  });
}

async function main() {
  await boot();
  const form = $('#wizard');
  draw();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    collect();
    state.error = check();
    if (state.error) return draw(state.step === 1 ? null : null);
    if (state.step < STEPS.length - 1) { state.step += 1; if (state.step === 2 && !state.levels.length) state.levels.push(blankLevel()); return draw(); }
    await save();
  });
  form.addEventListener('click', (event) => {
    if (event.target.closest('#back')) { collect(); state.error = ''; state.step -= 1; return draw(); }
    if (event.target.closest('#add-level')) { collect(); state.levels.push(blankLevel()); draw(); return all('[data-f=name]').pop().focus(); }
    const copy = event.target.closest('[data-duplicate]');
    if (copy) { collect(); const at = Number(copy.dataset.duplicate); state.levels.splice(at + 1, 0, { ...state.levels[at] }); draw(); return all('[data-f=name]')[at + 1].focus(); }
    const remove = event.target.closest('[data-remove]');
    if (remove) { collect(); const at = Number(remove.dataset.remove); state.levels.splice(at, 1); draw(`[data-level="${Math.min(at, state.levels.length - 1)}"] [data-remove]`); }
  });
}

main().catch((error) => showLoadError(error, () => location.reload()));

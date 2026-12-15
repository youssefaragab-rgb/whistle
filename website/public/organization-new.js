// Assignor: add an organization, one step per screen. 1) name and the most referees on a game, 2) the position names for each crew size,
// 3) the divisions. Needs client.js, common.js and ui.js first.
const STEPS = ['Basics', 'Positions', 'Divisions'];
const HINTS = ['Referee', 'Assistant 1', 'Assistant 2', 'Fourth official', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { step: 0, name: '', max: '', crews: [], divisions: [{ name: '', age: '', level: '', gender: '' }], error: '' };

const crewRow = (size) => `<fieldset class="crew-row">
  <legend>${size === 1 ? '1 referee' : `${size} referees`}</legend>
  <p class="caption">${size === 1 ? 'A game with only one referee.' : `A game with ${size} referees.`} Name ${size === 1 ? 'the position' : 'each position'}.</p>
  <div class="crew-inputs">${Array.from({ length: size }, (_, k) => `<label class="field">Position ${k + 1}<input class="input" data-crew="${size - 1}" data-slot="${k}" maxlength="40" placeholder="${HINTS[k]}" autocomplete="off" value="${esc((state.crews[size - 1] || [])[k] || '')}"></label>`).join('')}</div>
</fieldset>`;

const divisionRow = (d, i) => `<fieldset class="division-row" data-division="${i}">
  <legend class="sr-only">Division ${i + 1}</legend>
  <label class="field">Division name<input class="input" data-f="name" maxlength="60" placeholder="U13 MLS Next" autocomplete="off" value="${esc(d.name)}"></label>
  <label class="field">Age<input class="input" data-f="age" type="number" inputmode="numeric" min="4" max="23" placeholder="13" value="${esc(d.age)}"></label>
  <label class="field">Level (optional)<input class="input" data-f="level" maxlength="40" placeholder="MLS Next" autocomplete="off" value="${esc(d.level)}"></label>
  <label class="field">Gender (optional)<select class="input" data-f="gender">${[['', 'Any'], ['male', 'Male'], ['female', 'Female'], ['coed', 'Coed']].map(([v, t]) => `<option value="${v}"${d.gender === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
  ${state.divisions.length > 1 ? `<button type="button" class="btn btn-ghost" data-remove="${i}" aria-label="Remove division ${i + 1}">Remove</button>` : ''}
</fieldset>`;

const PANES = [
  () => `<h2>Name and crew size</h2>
    <label class="field" for="org-name">Organization name<input class="input" id="org-name" maxlength="60" autocomplete="off" value="${esc(state.name)}"></label>
    <label class="field" for="org-max">Most referees on one game<input class="input" id="org-max" type="number" inputmode="numeric" min="1" max="10" value="${esc(state.max)}"></label>
    <p class="caption">For example 4: a center, two assistants and a fourth official. Next you name the positions for games with 1, 2, 3 and 4 referees.</p>`,
  () => `<h2>Positions</h2>
    <p class="muted">One row for each crew size. Row 1 is a game with one referee, row 2 a game with two, and so on. Only name the positions.</p>
    ${Array.from({ length: Number(state.max) }, (_, i) => crewRow(i + 1)).join('')}`,
  () => `<h2>Divisions</h2>
    <p class="muted">A division is an age, plus a level and a gender if they matter. Split by gender only when boys and girls games are paid differently.</p>
    <div class="stack" id="divisions">${state.divisions.map(divisionRow).join('')}</div>
    <div><button type="button" class="btn btn-secondary" id="add-division">Add new division</button></div>`,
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
  if (state.step === 2) state.divisions = all('[data-division]').map((row) => Object.fromEntries(['name', 'age', 'level', 'gender'].map((k) => [k, $(`[data-f=${k}]`, row).value.trim()])));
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
    for (const [i, d] of state.divisions.entries()) {
      const age = Number(d.age);
      if (!d.name) return `Division ${i + 1} needs a name.`;
      if (!d.age || !Number.isInteger(age) || age < 4 || age > 23) return `Division ${i + 1} needs an age between 4 and 23.`;
    }
  }
  return '';
}

async function save() {
  const max = Number(state.max);
  const crews = Array.from({ length: max }, (_, i) => Array.from({ length: i + 1 }, (_, k) => state.crews[i][k]));
  const divisions = state.divisions.map((d) => ({ name: d.name, age: Number(d.age), level: d.level, gender: d.gender }));
  await busy($('[type=submit]'), async () => {
    try { await api.post('/api/organizations', { name: state.name, maxReferees: max, crews, divisions }); } catch (e) { state.error = e.message; return draw(); }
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
    if (state.step < STEPS.length - 1) { state.step += 1; return draw(); }
    await save();
  });
  form.addEventListener('click', (event) => {
    if (event.target.closest('#back')) { collect(); state.error = ''; state.step -= 1; return draw(); }
    if (event.target.closest('#add-division')) { collect(); state.divisions.push({ name: '', age: '', level: '', gender: '' }); draw(); return all('[data-f=name]').pop().focus(); }
    const remove = event.target.closest('[data-remove]');
    if (remove) { collect(); state.divisions.splice(Number(remove.dataset.remove), 1); draw('#add-division'); }
  });
}

main().catch((error) => showLoadError(error, () => location.reload()));

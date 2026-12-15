// Assignor: add an organization, one step per screen. 1) name and the most referees on a game, 2) the position names for each crew size,
// 3) the divisions. Needs client.js, common.js and ui.js first.
const STEPS = ['Basics', 'Positions', 'Divisions'];
const HINTS = ['Referee', 'Assistant 1', 'Assistant 2', 'Fourth official', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { step: 0, name: '', max: '', crews: [], divisions: [], error: '' };

const crewRow = (size) => `<fieldset class="crew-row">
  <legend>${size === 1 ? '1 referee' : `${size} referees`}</legend>
  <p class="caption">${size === 1 ? 'A game with only one referee.' : `A game with ${size} referees.`} Name ${size === 1 ? 'the position' : 'each position'}.</p>
  <div class="crew-inputs">${Array.from({ length: size }, (_, k) => `<label class="field">Position ${k + 1}<input class="input" data-crew="${size - 1}" data-slot="${k}" maxlength="40" placeholder="${HINTS[k]}" autocomplete="off" value="${esc((state.crews[size - 1] || [])[k] || '')}"></label>`).join('')}</div>
</fieldset>`;

const blankDivision = () => ({ name: '', age: '', gender: '', periodType: 'halves', periodMinutes: '', totalMinutes: '' });
const opts = (list, value) => list.map(([v, t]) => `<option value="${v}"${value === v ? ' selected' : ''}>${t}</option>`).join('');
const cell = (i, f, label, attrs, value) => `<td><input class="input" data-f="${f}" aria-label="${label}, division ${i + 1}" ${attrs} value="${esc(value)}"></td>`;

// One row per division, like a spreadsheet: type straight into the cells.
const divisionRow = (d, i) => `<tr data-division="${i}">
  ${cell(i, 'name', 'Division name', 'maxlength="60" placeholder="U13 MLS Next" autocomplete="off"', d.name)}
  ${cell(i, 'age', 'Age', 'type="number" inputmode="numeric" min="4" max="23" placeholder="13"', d.age)}
  <td><select class="input" data-f="gender" aria-label="Gender, division ${i + 1}">${opts([['', 'Any'], ['male', 'Male'], ['female', 'Female'], ['coed', 'Coed']], d.gender)}</select></td>
  <td><select class="input" data-f="periodType" aria-label="Game periods, division ${i + 1}">${opts([['halves', 'Halves'], ['periods', 'Periods'], ['quarters', 'Quarters']], d.periodType)}</select></td>
  ${cell(i, 'periodMinutes', 'Period length in minutes', 'type="number" inputmode="numeric" min="1" max="120" placeholder="35"', d.periodMinutes)}
  ${cell(i, 'totalMinutes', 'Total duration in minutes', 'type="number" inputmode="numeric" min="1" max="300" placeholder="80"', d.totalMinutes)}
  <td class="row-tools"><button type="button" class="btn btn-ghost btn-icon" data-duplicate="${i}" title="Duplicate this row" aria-label="Duplicate division ${i + 1}">${icon('copy')}</button>
    <button type="button" class="btn btn-ghost btn-icon" data-remove="${i}" title="Delete this row" aria-label="Delete division ${i + 1}"${state.divisions.length === 1 ? ' disabled' : ''}>${icon('trash')}</button></td>
</tr>`;

const PANES = [
  () => `<h2>Name and crew size</h2>
    <label class="field" for="org-name">Organization name<input class="input" id="org-name" maxlength="60" autocomplete="off" value="${esc(state.name)}"></label>
    <label class="field" for="org-max">Most referees on one game<input class="input" id="org-max" type="number" inputmode="numeric" min="1" max="10" value="${esc(state.max)}"></label>
    <p class="caption">For example 4: a center, two assistants and a fourth official. Next you name the positions for games with 1, 2, 3 and 4 referees.</p>`,
  () => `<h2>Positions</h2>
    <p class="muted">One row for each crew size. Row 1 is a game with one referee, row 2 a game with two, and so on. Only name the positions.</p>
    ${Array.from({ length: Number(state.max) }, (_, i) => crewRow(i + 1)).join('')}`,
  () => `<h2>Divisions</h2>
    <p class="muted">A division is an age, plus a gender if it matters. Split by gender only when boys and girls games are paid differently. <strong>Period length</strong> is one half, quarter or period. <strong>Total duration</strong> is the whole game including the break, and it is the time a game takes up on the calendar.</p>
    <div class="sheet-wrap division-sheet"><table class="sheet-grid"><thead><tr><th scope="col">Division name</th><th scope="col">Age</th><th scope="col">Gender <span class="muted">(optional)</span></th><th scope="col">Game periods</th><th scope="col">Period length (min)</th><th scope="col">Total duration (min)</th><th scope="col"><span class="sr-only">Row actions</span></th></tr></thead>
    <tbody id="divisions">${state.divisions.map(divisionRow).join('')}</tbody></table></div>
    <div><button type="button" class="btn btn-secondary" id="add-division">${icon('plus')}Add new division</button></div>`,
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
  if (state.step === 2) state.divisions = all('[data-division]').map((row) => Object.fromEntries(['name', 'age', 'gender', 'periodType', 'periodMinutes', 'totalMinutes'].map((k) => [k, $(`[data-f=${k}]`, row).value.trim()])));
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
      const period = Number(d.periodMinutes);
      const total = Number(d.totalMinutes);
      if (!d.periodMinutes || !Number.isInteger(period) || period < 1 || period > 120) return `Division ${i + 1} needs a period length in minutes (1 to 120).`;
      if (!d.totalMinutes || !Number.isInteger(total) || total < 1 || total > 300) return `Division ${i + 1} needs a total duration in minutes (1 to 300).`;
      if (total < period) return `Division ${i + 1}: the total duration cannot be shorter than one period.`;
    }
  }
  return '';
}

async function save() {
  const max = Number(state.max);
  const crews = Array.from({ length: max }, (_, i) => Array.from({ length: i + 1 }, (_, k) => state.crews[i][k]));
  const divisions = state.divisions.map((d) => ({ name: d.name, age: Number(d.age), gender: d.gender, periodType: d.periodType, periodMinutes: Number(d.periodMinutes), totalMinutes: Number(d.totalMinutes) }));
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
    if (state.step < STEPS.length - 1) { state.step += 1; if (state.step === 2 && !state.divisions.length) state.divisions.push(blankDivision()); return draw(); }
    await save();
  });
  form.addEventListener('click', (event) => {
    if (event.target.closest('#back')) { collect(); state.error = ''; state.step -= 1; return draw(); }
    if (event.target.closest('#add-division')) { collect(); state.divisions.push(blankDivision()); draw(); return all('[data-f=name]').pop().focus(); }
    const copy = event.target.closest('[data-duplicate]');
    if (copy) { collect(); const at = Number(copy.dataset.duplicate); state.divisions.splice(at + 1, 0, { ...state.divisions[at] }); draw(); return all('[data-f=name]')[at + 1].focus(); }
    const remove = event.target.closest('[data-remove]');
    if (remove) { collect(); const at = Number(remove.dataset.remove); state.divisions.splice(at, 1); draw(`[data-division="${Math.min(at, state.divisions.length - 1)}"] [data-remove]`); }
  });
}

main().catch((error) => showLoadError(error, () => location.reload()));

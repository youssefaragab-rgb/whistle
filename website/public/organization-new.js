// Assignor: add or edit an organization, one step per screen.
// 1) name and the most referees on a game, 2) the position names for each crew size, 3) the levels, 4) the pay for each level.
// Editing uses the same screens, filled in with what was saved (the address ends in ?id=...). Needs client.js, common.js and ui.js first.
const STEPS = ['Basics', 'Positions', 'Levels', 'Pay'];
const HINTS = ['Referee', 'Assistant 1', 'Assistant 2', 'Fourth official', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];
const RATINGS_LIST = [150, 200, 250, 300, 350, 400];
const GENDER_LIST = [['', 'All'], ['male', 'Male'], ['female', 'Female'], ['coed', 'Coed']];
const GENDER_TAG = { '': 'All games', male: 'Male only', female: 'Female only', coed: 'Coed only' };
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { step: 0, editId: null, name: '', max: '', crews: [], levels: [], error: '' };

const dollars = (cents) => (cents / 100).toFixed(2);
const toCents = (text) => (/^\$?\d{1,4}(\.\d{1,2})?$/.test(String(text).trim()) ? Math.round(Number(String(text).trim().replace('$', '')) * 100) : null);
const plural = (n) => `${n} ${n === 1 ? 'referee' : 'referees'}`;
const position = (size, slot) => (state.crews[size - 1] || [])[slot] || `Position ${slot + 1}`;

/* ---------- step 2: positions ---------- */
const crewRow = (size) => `<fieldset class="crew-row">
  <legend>${size === 1 ? '1 referee' : `${size} referees`}</legend>
  <p class="caption">${size === 1 ? 'A game with only one referee.' : `A game with ${size} referees.`} Name ${size === 1 ? 'the position' : 'each position'}.</p>
  <div class="crew-inputs">${Array.from({ length: size }, (_, k) => `<label class="field">Position ${k + 1}<input class="input" data-crew="${size - 1}" data-slot="${k}" maxlength="40" placeholder="${HINTS[k]}" autocomplete="off" value="${esc((state.crews[size - 1] || [])[k] || '')}"></label>`).join('')}</div>
</fieldset>`;

/* ---------- step 3: levels ---------- */
const blankLevel = () => ({ id: null, name: '', rating: '', pay: [] });
// One row per level, like a spreadsheet: a name and a number from 150 (hardest games) to 400 (easiest).
const levelRow = (l, i) => `<tr data-level="${i}">
  <td><input class="input" data-f="name" aria-label="Level name, row ${i + 1}" maxlength="60" placeholder="MLS Next" autocomplete="off" value="${esc(l.name)}"></td>
  <td><select class="input" data-f="rating" aria-label="Level number, row ${i + 1}"><option value="">Choose</option>${RATINGS_LIST.map((r) => `<option value="${r}"${String(l.rating) === String(r) ? ' selected' : ''}>${r}</option>`).join('')}</select></td>
  <td class="row-tools"><button type="button" class="btn btn-ghost btn-icon" data-duplicate="${i}" title="Duplicate this row" aria-label="Duplicate level ${i + 1}">${icon('copy')}</button>
    <button type="button" class="btn btn-ghost btn-icon" data-remove="${i}" title="Delete this row" aria-label="Delete level ${i + 1}"${state.levels.length === 1 ? ' disabled' : ''}>${icon('trash')}</button></td>
</tr>`;

/* ---------- step 4: pay ---------- */
// The first pay row that is not taken yet: all genders at 1 referee, then 2, ... then the same for each single gender.
function freshPay(level) {
  const max = Number(state.max);
  for (const [gender] of GENDER_LIST) {
    for (let refs = 1; refs <= max; refs++) {
      if (!level.pay.some((p) => p.gender === gender && Number(p.refs) === refs)) return { gender, refs, amounts: Array(refs).fill('') };
    }
  }
  return null;
}
const payRow = (level, p, li, pi) => {
  const refs = Number(p.refs);
  const taken = (gender, n) => level.pay.some((q, k) => k !== pi && q.gender === gender && Number(q.refs) === n);
  return `<div class="pay-row${p.gender ? ' is-gender' : ''}" data-pay="${li}:${pi}">
    <div class="pay-head">
      <label class="field">Gender<select class="input" data-p="gender" aria-label="Gender, ${esc(level.name)} pay row ${pi + 1}">${GENDER_LIST.map(([v, t]) => `<option value="${v}"${p.gender === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="field">Referees on the game<select class="input" data-p="refs" aria-label="Referees on the game, ${esc(level.name)} pay row ${pi + 1}">${Array.from({ length: Number(state.max) }, (_, k) => k + 1).map((n) => `<option value="${n}"${n === refs ? ' selected' : ''}${taken(p.gender, n) ? ' disabled' : ''}>${n}</option>`).join('')}</select></label>
      <span class="pay-tag${p.gender ? ' is-gender' : ''}">${GENDER_TAG[p.gender]}</span>
      <button type="button" class="btn btn-ghost btn-icon" data-pay-remove="${li}:${pi}" title="Delete this pay row" aria-label="Delete ${esc(level.name)} pay row ${pi + 1}"${level.pay.length === 1 ? ' disabled' : ''}>${icon('trash')}</button>
    </div>
    <div class="pay-amounts">${Array.from({ length: refs }, (_, k) => `<label class="field">${esc(position(refs, k))} ($)<input class="input" data-amt="${k}" inputmode="decimal" placeholder="60.00" autocomplete="off" value="${esc(p.amounts[k] ?? '')}"></label>`).join('')}</div>
  </div>`;
};
const payLevel = (l, li) => `<section class="pay-level" aria-label="${esc(l.name)} pay">
  <h3>${esc(l.name)} <span class="pay-tag">${l.rating}</span></h3>
  ${l.pay.map((p, pi) => payRow(l, p, li, pi)).join('')}
  <div><button type="button" class="btn btn-secondary" data-pay-add="${li}"${freshPay(l) ? '' : ' disabled'}>${icon('plus')}New pay scale</button></div>
</section>`;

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
  () => `<h2>Pay</h2>
    <p class="muted">What each referee is paid for one game, level by level. Add a pay scale for each number of referees on the game: a game with 1 referee has one box, a game with 3 has three, named after the positions you set. Leave the gender on <strong>All</strong> unless boys and girls games pay differently. Then add a separate scale for that gender. It is marked clearly.</p>
    ${state.levels.map(payLevel).join('')}`,
];

function draw(focus) {
  $('#steps').innerHTML = STEPS.map((label, i) => `<li${i === state.step ? ' aria-current="step"' : ''} class="${i < state.step ? 'is-done' : ''}"><span class="step-n">${i + 1}</span>${label}</li>`).join('');
  const last = state.step === STEPS.length - 1;
  $('#wizard').innerHTML = `${PANES[state.step]()}
    <p class="error" id="form-error" role="alert">${esc(state.error)}</p>
    <div class="row wizard-actions">${state.step ? '<button type="button" class="btn btn-secondary" id="back">Back</button>' : '<a class="btn btn-ghost" href="/organizations">Cancel</a>'}
      <button type="submit" class="btn btn-cta">${last ? (state.editId ? 'Save changes' : 'Save organization') : 'Next'}</button></div>`;
  state.error = '';
  const target = focus ? $(focus) : $('#wizard input, #wizard select');
  if (target) target.focus();
}

// Copies what is typed on the current screen into `state`.
function collect() {
  if (state.step === 0) { state.name = $('#org-name').value.trim(); state.max = $('#org-max').value.trim(); }
  if (state.step === 1) all('[data-crew]').forEach((i) => { (state.crews[Number(i.dataset.crew)] ||= [])[Number(i.dataset.slot)] = i.value.trim(); });
  if (state.step === 2) state.levels = all('[data-level]').map((row, i) => ({ ...state.levels[i], name: $('[data-f=name]', row).value.trim(), rating: $('[data-f=rating]', row).value }));
  if (state.step === 3) {
    state.levels.forEach((l, li) => {
      l.pay = all(`[data-pay^="${li}:"]`).map((row) => ({ gender: $('[data-p=gender]', row).value, refs: Number($('[data-p=refs]', row).value), amounts: all('[data-amt]', row).map((i) => i.value.trim()) }));
    });
  }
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
  if (state.step === 3) {
    for (const l of state.levels) {
      const seen = new Set();
      for (const p of l.pay) {
        const key = `${p.gender}|${p.refs}`;
        if (seen.has(key)) return `${l.name} has two pay rows for ${plural(p.refs)} (${GENDER_TAG[p.gender].toLowerCase()}). Change one of them.`;
        seen.add(key);
        for (const [k, a] of p.amounts.entries()) {
          if (toCents(a) === null) return `${l.name}, ${plural(p.refs)}: enter the pay for ${position(p.refs, k)} as dollars, like 60 or 60.50.`;
        }
      }
    }
  }
  return '';
}

// Getting ready to show the pay step: every level gets a first pay row, and rows are trimmed to the crew sizes that exist.
function preparePay() {
  const max = Number(state.max);
  for (const l of state.levels) {
    l.pay = l.pay.filter((p) => p.refs >= 1 && p.refs <= max).map((p) => ({ ...p, amounts: Array.from({ length: p.refs }, (_, k) => p.amounts[k] ?? '') }));
    if (!l.pay.length) l.pay.push(freshPay(l));
  }
}

async function save() {
  const max = Number(state.max);
  const crews = Array.from({ length: max }, (_, i) => Array.from({ length: i + 1 }, (_, k) => state.crews[i][k]));
  const levels = state.levels.map((l) => ({
    ...(l.id ? { id: l.id } : {}), name: l.name, rating: Number(l.rating),
    pay: l.pay.map((p) => ({ gender: p.gender, referees: p.refs, amounts: p.amounts.map(toCents) })),
  }));
  const body = { name: state.name, maxReferees: max, crews, levels };
  await busy($('[type=submit]'), async () => {
    try {
      if (state.editId) await api.put(`/api/organizations/${state.editId}`, body); else await api.post('/api/organizations', body);
    } catch (e) { state.error = e.message; return draw(); }
    sessionStorage.setItem('whistle-flash', `${state.name} was ${state.editId ? 'saved' : 'added'}.`);
    location.assign('/organizations');
  });
}

// Editing: fill the screens with what was saved.
async function load(editId) {
  const org = (await api.get('/api/organizations')).organizations.find((o) => String(o.id) === String(editId));
  if (!org) return location.replace('/organizations');
  state.editId = org.id;
  state.name = org.name;
  state.max = org.maxReferees <= 10 ? String(org.maxReferees) : '';
  state.crews = org.crews.map((row) => [...row]);
  state.levels = org.levels.map((l) => ({ id: l.id, name: l.name, rating: String(l.rating), pay: l.pay.map((p) => ({ gender: p.gender, refs: p.referees, amounts: p.amounts.map(dollars) })) }));
  document.title = 'Whistle · Edit organization';
  $('h1').textContent = 'Edit organization';
}

async function main() {
  await boot();
  const editId = new URLSearchParams(location.search).get('id');
  if (location.pathname === '/organizations/edit') { if (!editId) return location.replace('/organizations'); await load(editId); }
  const form = $('#wizard');
  draw();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    collect();
    state.error = check();
    if (state.error) return draw();
    if (state.step < STEPS.length - 1) {
      state.step += 1;
      if (state.step === 2 && !state.levels.length) state.levels.push(blankLevel());
      if (state.step === 3) preparePay();
      return draw();
    }
    await save();
  });
  // Choosing a different number of referees changes how many pay boxes the row has; a gender change updates the row's tag.
  form.addEventListener('change', (event) => {
    const select = event.target.closest('[data-p]');
    if (!select) return;
    const row = select.closest('[data-pay]');
    const [li, pi] = row.dataset.pay.split(':').map(Number);
    collect();
    const p = state.levels[li].pay[pi];
    p.amounts = Array.from({ length: p.refs }, (_, k) => p.amounts[k] ?? '');
    draw(`[data-pay="${li}:${pi}"] [data-p=${select.dataset.p}]`);
  });
  form.addEventListener('click', (event) => {
    if (event.target.closest('#back')) { collect(); state.error = ''; state.step -= 1; return draw(); }
    if (event.target.closest('#add-level')) { collect(); state.levels.push(blankLevel()); draw(); return all('[data-f=name]').pop().focus(); }
    const copy = event.target.closest('[data-duplicate]');
    if (copy) {
      collect(); const at = Number(copy.dataset.duplicate);
      state.levels.splice(at + 1, 0, { ...state.levels[at], id: null, pay: state.levels[at].pay.map((p) => ({ ...p, amounts: [...p.amounts] })) });
      draw(); return all('[data-f=name]')[at + 1].focus();
    }
    const remove = event.target.closest('[data-remove]');
    if (remove) { collect(); const at = Number(remove.dataset.remove); state.levels.splice(at, 1); return draw(`[data-level="${Math.min(at, state.levels.length - 1)}"] [data-remove]`); }
    const add = event.target.closest('[data-pay-add]');
    if (add) {
      collect(); const li = Number(add.dataset.payAdd); const next = freshPay(state.levels[li]);
      if (next) state.levels[li].pay.push(next);
      draw(); return all(`[data-pay^="${li}:"]`).pop().querySelector('[data-amt]').focus();
    }
    const del = event.target.closest('[data-pay-remove]');
    if (del) {
      collect(); const [li, pi] = del.dataset.payRemove.split(':').map(Number);
      state.levels[li].pay.splice(pi, 1);
      draw(`[data-pay-add="${li}"]`);
    }
  });
}

main().catch((error) => showLoadError(error, () => location.reload()));

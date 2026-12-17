// Assignor: add or edit an organization, one step per screen.
// 1) name and the most referees on a game, 2) the position names for each crew size, 3) the levels, 4) the pay for each level.
// Editing uses the same screens, filled in with what was saved (the address ends in ?id=...). Needs client.js, common.js and ui.js first.
const STEPS = ['Basics', 'Positions', 'Levels', 'Pay'];
const HINTS = ['Referee', 'Assistant 1', 'Assistant 2', 'Fourth official', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];
const RATINGS_LIST = [150, 200, 250, 300, 350, 400];
const GENDER_LIST = [['', 'All'], ['male', 'Male'], ['female', 'Female'], ['coed', 'Coed']];
const GENDER_TAG = { '': 'All', male: 'Male', female: 'Female', coed: 'Coed' };
let keyCount = 0;
const newKey = () => `n${++keyCount}`;
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { step: 0, editId: null, name: '', max: '', crews: [], levels: [], games: [], error: '' };

const dollars = (cents) => (cents === null ? '' : (cents / 100).toFixed(2));
const toCents = (text) => (String(text).trim() === '' ? null : /^\$?\d{1,4}(\.\d{1,2})?$/.test(String(text).trim()) ? Math.round(Number(String(text).trim().replace('$', '')) * 100) : undefined);
const plural = (n) => `${n} ${n === 1 ? 'referee' : 'referees'}`;
const position = (size, slot) => (state.crews[size - 1] || [])[slot] || `Position ${slot + 1}`;

/* ---------- step 2: positions ---------- */
const crewRow = (size) => `<fieldset class="crew-row">
  <legend>${size === 1 ? '1 referee' : `${size} referees`}</legend>
  <p class="caption">${size === 1 ? 'A game with only one referee.' : `A game with ${size} referees.`} Name ${size === 1 ? 'the position' : 'each position'}.</p>
  <div class="crew-inputs">${Array.from({ length: size }, (_, k) => `<label class="field">Position ${k + 1}<input class="input" data-crew="${size - 1}" data-slot="${k}" maxlength="40" placeholder="${HINTS[k]}" autocomplete="off" value="${esc((state.crews[size - 1] || [])[k] || '')}"></label>`).join('')}</div>
</fieldset>`;

/* ---------- step 3: levels ---------- */
const blankLevel = () => ({ id: null, key: newKey(), name: '', rating: '' });
// One row per level, like a spreadsheet: a name and a number from 150 (hardest games) to 400 (easiest).
const levelRow = (l, i) => `<tr data-level="${i}">
  <td><input class="input" data-f="name" aria-label="Level name, row ${i + 1}" maxlength="60" placeholder="MLS Next" autocomplete="off" value="${esc(l.name)}"></td>
  <td><select class="input" data-f="rating" aria-label="Level number, row ${i + 1}"><option value="">Choose</option>${RATINGS_LIST.map((r) => `<option value="${r}"${String(l.rating) === String(r) ? ' selected' : ''}>${r}</option>`).join('')}</select></td>
  <td class="row-tools"><button type="button" class="btn btn-ghost btn-icon" data-duplicate="${i}" title="Duplicate this row" aria-label="Duplicate level ${i + 1}">${icon('copy')}</button>
    <button type="button" class="btn btn-ghost btn-icon" data-remove="${i}" title="Delete this row" aria-label="Delete level ${i + 1}"${state.levels.length === 1 ? ' disabled' : ''}>${icon('trash')}</button></td>
</tr>`;

/* ---------- step 4: pay ---------- */
// A "game" here is an age, a level and a gender. Each game has pay rows: one for each number of referees on the game.
const levelOf = (key) => state.levels.find((l) => l.key === key);
const gameLabel = (g) => `${g.age ? `U${g.age}` : 'Age?'} ${levelOf(g.levelKey)?.name || ''}${g.gender ? ` · ${GENDER_TAG[g.gender]}` : ''}`.trim();
const blankGame = () => ({ open: true, age: '', levelKey: state.levels[0]?.key, gender: '', pay: [{ refs: 1, amounts: [''] }] });
// The next number of referees this game has no pay row for (or null when every number is used).
const freshRefs = (g) => Array.from({ length: Number(state.max) }, (_, k) => k + 1).find((n) => !g.pay.some((p) => Number(p.refs) === n)) ?? null;

// Everything is kept to one line: a small label inside each box, so a pay row or a game heading is only one row tall.
const tools = (kind, at, what, disabledDelete, disabledCopy = false) => `<span class="row-tools">
  <button type="button" class="btn btn-ghost btn-icon" data-${kind}-dup="${at}" title="Duplicate this ${what}" aria-label="Duplicate ${esc(what)}"${disabledCopy ? ' disabled' : ''}>${icon('copy')}</button>
  <button type="button" class="btn btn-ghost btn-icon" data-${kind}-remove="${at}" title="Delete this ${what}" aria-label="Delete ${esc(what)}"${disabledDelete ? ' disabled' : ''}>${icon('trash')}</button></span>`;
const payRow = (g, p, gi, pi) => {
  const refs = Number(p.refs);
  const taken = (n) => g.pay.some((q, k) => k !== pi && Number(q.refs) === n);
  return `<div class="pay-row" data-pay="${gi}:${pi}">
    <label class="inline-field refs-field"><span>Referees</span><select data-p="refs" aria-label="Referees on the game, ${esc(gameLabel(g))} pay row ${pi + 1}">${Array.from({ length: Number(state.max) }, (_, k) => k + 1).map((n) => `<option value="${n}"${n === refs ? ' selected' : ''}${taken(n) ? ' disabled' : ''}>${n}</option>`).join('')}</select></label>
    ${Array.from({ length: refs }, (_, k) => `<label class="inline-field amt-field"><span>${esc(position(refs, k))} $</span><input data-amt="${k}" inputmode="decimal" autocomplete="off" value="${esc(p.amounts[k] ?? '')}"></label>`).join('')}
    ${tools('pay', `${gi}:${pi}`, `pay row ${pi + 1} of ${gameLabel(g)}`, g.pay.length === 1, !freshRefs(g))}
  </div>`;
};
const payGame = (g, gi) => `<section class="pay-game${g.gender ? ' is-gender' : ''}${g.open ? '' : ' is-collapsed'}" data-game="${gi}" aria-label="Game ${gi + 1}: ${esc(gameLabel(g))}">
  <div class="game-head">
    <button type="button" class="btn btn-ghost btn-icon game-toggle" data-game-toggle="${gi}" aria-expanded="${g.open}" aria-controls="pay-rows-${gi}" title="${g.open ? 'Collapse' : 'Expand'} this game" aria-label="${g.open ? 'Collapse' : 'Expand'} game ${gi + 1}, ${esc(gameLabel(g))}">${icon('chev')}</button>
    <label class="inline-field age-field"><span>Age U</span><input data-g="age" type="number" inputmode="numeric" min="4" max="23" aria-label="Age, game ${gi + 1}" value="${esc(g.age)}"></label>
    <label class="inline-field level-field"><span>Level</span><select data-g="levelKey" aria-label="Level, game ${gi + 1}">${state.levels.map((l) => `<option value="${l.key}"${l.key === g.levelKey ? ' selected' : ''}>${esc(l.name)} (${l.rating})</option>`).join('')}</select></label>
    <label class="inline-field gender-field"><span>Gender</span><select data-g="gender" aria-label="Gender, game ${gi + 1}">${GENDER_LIST.map(([v, t]) => `<option value="${v}"${g.gender === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <button type="button" class="btn btn-secondary btn-small" data-pay-add="${gi}"${freshRefs(g) ? '' : ' disabled'}>${icon('plus')}New pay scale</button>
    ${g.open ? '' : `<span class="collapsed-note">${g.pay.length} ${g.pay.length === 1 ? 'pay scale' : 'pay scales'}</span>`}
    ${tools('game', gi, `game ${gi + 1}, ${gameLabel(g)}`, state.games.length === 1)}
  </div>
  <div class="pay-rows" id="pay-rows-${gi}"${g.open ? '' : ' hidden'}>${g.pay.map((p, pi) => payRow(g, p, gi, pi)).join('')}</div>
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
    <p class="muted">Each block is one game: an <strong>age</strong>, then a <strong>level</strong>, then a <strong>gender</strong> (leave it on All unless boys and girls games pay differently). Under it, add a pay scale for each number of referees on that game: 1 referee gets one box, 3 referees get three, named after your positions. <strong>New pay scale</strong> adds a row to the same game. <strong>New game</strong> starts another age, level and gender. The arrow at the left of a game folds it up; folded games are greyed out.</p>
    ${state.games.map(payGame).join('')}
    <div><button type="button" class="btn btn-secondary" id="add-game">${icon('plus')}New game</button></div>`,
];

function draw(focus) {
  // While creating, the steps are only a progress marker: each one must be finished with Next. While editing, every step can be clicked.
  $('#steps').innerHTML = STEPS.map((label, i) => {
    const inner = `<span class="step-n">${i + 1}</span>${label}`;
    return `<li${i === state.step ? ' aria-current="step"' : ''} class="${i < state.step || state.editId ? 'is-done' : ''}">${state.editId ? `<button type="button" class="step-link" data-goto="${i}"${i === state.step ? ' aria-current="step"' : ''}>${inner}</button>` : inner}</li>`;
  }).join('');
  const last = state.step === STEPS.length - 1;
  $('#wizard').innerHTML = `${PANES[state.step]()}
    <p class="error" id="form-error" role="alert">${esc(state.error)}</p>
    <div class="row wizard-actions">${state.step ? '<button type="button" class="btn btn-secondary" id="back">Back</button>' : '<a class="btn btn-ghost" href="/organizations">Cancel</a>'}
      <span class="row">${state.editId && !last ? '<button type="button" class="btn btn-cta" id="save-now">Save changes</button>' : ''}
      <button type="submit" class="btn ${state.editId && !last ? 'btn-secondary' : 'btn-cta'}">${last ? (state.editId ? 'Save changes' : 'Save organization') : 'Next'}</button></span></div>`;
  state.error = '';
  const target = focus ? $(focus) : $('#wizard input, #wizard select');
  if (target) target.focus();
}

// Moves to a step, getting its screen ready.
function enterStep(i) {
  state.step = i;
  if (i === 2 && !state.levels.length) state.levels.push(blankLevel());
  if (i === 3) preparePay();
}

// Editing only: checks every page (so a change on one page cannot break another) and saves. A page with a problem is opened.
async function saveEverything() {
  collect();
  if (state.step === 3 || state.games.length) preparePay();
  const here = state.step;
  for (let i = 0; i < STEPS.length; i++) {
    state.step = i;
    const problem = check();
    if (problem) { enterStep(i); state.error = problem; return draw(); }
  }
  state.step = here;
  await save();
}

// Copies what is typed on the current screen into `state`.
function collect() {
  if (state.step === 0) { state.name = $('#org-name').value.trim(); state.max = $('#org-max').value.trim(); }
  if (state.step === 1) all('[data-crew]').forEach((i) => { (state.crews[Number(i.dataset.crew)] ||= [])[Number(i.dataset.slot)] = i.value.trim(); });
  if (state.step === 2) state.levels = all('[data-level]').map((row, i) => ({ ...state.levels[i], name: $('[data-f=name]', row).value.trim(), rating: $('[data-f=rating]', row).value }));
  if (state.step === 3) {
    state.games = all('[data-game]').map((box, gi) => ({
      open: state.games[gi]?.open !== false,
      age: $('[data-g=age]', box).value.trim(), levelKey: $('[data-g=levelKey]', box).value, gender: $('[data-g=gender]', box).value,
      pay: all(`[data-pay^="${gi}:"]`).map((row) => ({ refs: Number($('[data-p=refs]', row).value), amounts: all('[data-amt]', row).map((i) => i.value.trim()) })),
    }));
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
    const seen = new Set();
    for (const [gi, g] of state.games.entries()) {
      const age = Number(g.age);
      if (!g.age || !Number.isInteger(age) || age < 4 || age > 23) return (g.open = true, `Game ${gi + 1} needs an age between 4 and 23 (for U13, type 13).`);
      const key = `${g.age}|${g.levelKey}|${g.gender}`;
      if (seen.has(key)) return (g.open = true, `${gameLabel(g)} is listed twice. Change the age, level or gender of one of them.`);
      seen.add(key);
      for (const p of g.pay) {
        for (const [k, a] of p.amounts.entries()) {
          if (toCents(a) === undefined) return (g.open = true, `${gameLabel(g)}, ${plural(p.refs)}: enter the pay for ${position(p.refs, k)} as dollars, like 60 or 60.50, or leave it empty.`);
        }
      }
    }
  }
  return '';
}

// Getting ready to show the pay step: every level gets a first pay row, and rows are trimmed to the crew sizes that exist.
function preparePay() {
  const max = Number(state.max);
  state.games = state.games.filter((g) => levelOf(g.levelKey));
  for (const g of state.games) {
    g.pay = g.pay.filter((p) => p.refs >= 1 && p.refs <= max).map((p) => ({ ...p, amounts: Array.from({ length: p.refs }, (_, k) => p.amounts[k] ?? '') }));
    if (!g.pay.length) g.pay.push({ refs: 1, amounts: [''] });
  }
  if (!state.games.length) state.games.push(blankGame());
}

async function save() {
  const max = Number(state.max);
  const crews = Array.from({ length: max }, (_, i) => Array.from({ length: i + 1 }, (_, k) => state.crews[i][k]));
  const levels = state.levels.map((l) => ({ ...(l.id ? { id: l.id } : {}), name: l.name, rating: Number(l.rating) }));
  const games = state.games.map((g) => ({ age: Number(g.age), level: levelOf(g.levelKey).name, gender: g.gender, pay: g.pay.map((p) => ({ referees: p.refs, amounts: p.amounts.map(toCents) })) }));
  const body = { name: state.name, maxReferees: max, crews, levels, games };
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
  state.levels = org.levels.map((l) => ({ id: l.id, key: `id${l.id}`, name: l.name, rating: String(l.rating) }));
  state.games = org.games.map((g) => ({ open: true, age: g.age ? String(g.age) : '', levelKey: `id${g.levelId}`, gender: g.gender, pay: g.pay.map((p) => ({ refs: p.referees, amounts: p.amounts.map(dollars) })) }));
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
    if (state.step < STEPS.length - 1) { enterStep(state.step + 1); return draw(); }
    if (state.editId) return saveEverything();
    await save();
  });
  // Editing: click a step to go to it. The basics must be valid first, because every other page depends on the crew size.
  $('#steps').addEventListener('click', (event) => {
    const link = event.target.closest('[data-goto]');
    if (!link || !state.editId) return;
    const to = Number(link.dataset.goto);
    collect();
    if (to === state.step) return;
    const here = state.step;
    state.step = 0;
    const problem = to > 0 ? check() : '';
    state.step = here;
    if (problem) { enterStep(0); state.error = problem; return draw(); }
    enterStep(to);
    draw();
  });
  // Choosing a different number of referees changes how many pay boxes the row has; changing the age, level or gender updates the game's heading.
  form.addEventListener('change', (event) => {
    const select = event.target.closest('[data-p], [data-g]');
    if (!select || select.dataset.g === 'age') return; // typing an age needs no redraw
    const box = select.closest('[data-game]');
    const gi = Number(box.dataset.game);
    const pi = select.closest('[data-pay]') ? Number(select.closest('[data-pay]').dataset.pay.split(':')[1]) : null;
    collect();
    if (pi !== null) { const p = state.games[gi].pay[pi]; p.amounts = Array.from({ length: p.refs }, (_, k) => p.amounts[k] ?? ''); }
    const where = pi !== null ? `[data-pay="${gi}:${pi}"] [data-p=${select.dataset.p}]` : `[data-game="${gi}"] [data-g=${select.dataset.g}]`;
    draw(where);
  });
  form.addEventListener('click', (event) => {
    if (event.target.closest('#back')) { collect(); state.error = ''; enterStep(state.step - 1); return draw(); }
    if (event.target.closest('#save-now')) return saveEverything();
    if (event.target.closest('#add-level')) { collect(); state.levels.push(blankLevel()); draw(); return all('[data-f=name]').pop().focus(); }
    const copy = event.target.closest('[data-duplicate]');
    if (copy) {
      collect(); const at = Number(copy.dataset.duplicate);
      state.levels.splice(at + 1, 0, { ...state.levels[at], id: null, key: newKey() });
      draw(); return all('[data-f=name]')[at + 1].focus();
    }
    const remove = event.target.closest('[data-remove]');
    if (remove) { collect(); const at = Number(remove.dataset.remove); state.levels.splice(at, 1); return draw(`[data-level="${Math.min(at, state.levels.length - 1)}"] [data-remove]`); }
    if (event.target.closest('#add-game')) { collect(); state.games.push(blankGame()); draw(); return all('[data-g=age]').pop().focus(); }
    const toggle = event.target.closest('[data-game-toggle]');
    if (toggle) { collect(); const at = Number(toggle.dataset.gameToggle); state.games[at].open = !state.games[at].open; return draw(`[data-game-toggle="${at}"]`); }
    const dupGame = event.target.closest('[data-game-dup]');
    if (dupGame) {
      collect(); const at = Number(dupGame.dataset.gameDup); const src = state.games[at];
      state.games.splice(at + 1, 0, { ...src, open: true, pay: src.pay.map((p) => ({ ...p, amounts: [...p.amounts] })) });
      draw(); return all('[data-g=age]')[at + 1].focus();
    }
    const dupPay = event.target.closest('[data-pay-dup]');
    if (dupPay) {
      collect(); const [gi, pi] = dupPay.dataset.payDup.split(':').map(Number); const g = state.games[gi]; const refs = freshRefs(g);
      if (refs) g.pay.splice(pi + 1, 0, { refs, amounts: Array.from({ length: refs }, (_, k) => g.pay[pi].amounts[k] ?? '') });
      draw(); return all(`[data-pay^="${gi}:"]`)[pi + 1].querySelector('[data-amt]').focus();
    }
    const dropGame = event.target.closest('[data-game-remove]');
    if (dropGame) { collect(); state.games.splice(Number(dropGame.dataset.gameRemove), 1); return draw('#add-game'); }
    const add = event.target.closest('[data-pay-add]');
    if (add) {
      collect(); const gi = Number(add.dataset.payAdd); const refs = freshRefs(state.games[gi]);
      if (refs) state.games[gi].pay.push({ refs, amounts: Array(refs).fill('') });
      draw(); return all(`[data-pay^="${gi}:"]`).pop().querySelector('[data-amt]').focus();
    }
    const del = event.target.closest('[data-pay-remove]');
    if (del) {
      collect(); const [gi, pi] = del.dataset.payRemove.split(':').map(Number);
      state.games[gi].pay.splice(pi, 1);
      draw(`[data-pay-add="${gi}"]`);
    }
  });
}

main().catch((error) => showLoadError(error, () => location.reload()));

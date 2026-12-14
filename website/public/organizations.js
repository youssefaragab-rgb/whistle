// Assignor: Organizations page. An organization is a club or competition you assign for; its divisions (age, optional level, optional gender)
// are what pay is set by. Needs client.js, common.js and ui.js first.
let orgs = [];
const GENDER_TEXT = { male: 'Male', female: 'Female', coed: 'Coed' };
const all = (selector, root = document) => [...root.querySelectorAll(selector)];

function renderList() {
  $('#list').innerHTML = orgs.length
    ? orgs.map((o) => `<section class="card stack org" aria-label="${esc(o.name)}">
        <div class="row between"><div><h2>${esc(o.name)}</h2><p class="caption">Up to ${o.maxReferees} ${o.maxReferees === 1 ? 'referee' : 'referees'} · ${o.divisions.length} ${o.divisions.length === 1 ? 'division' : 'divisions'}</p></div>
          <button type="button" class="btn btn-ghost" data-delete="${o.id}" data-name="${esc(o.name)}" aria-label="Delete ${esc(o.name)}">Delete</button></div>
        <div class="table-wrap"><table><caption class="sr-only">Divisions of ${esc(o.name)}</caption>
          <thead><tr><th scope="col">Division</th><th scope="col">Age</th><th scope="col">Level</th><th scope="col">Gender</th></tr></thead>
          <tbody>${o.divisions.map((d) => `<tr><th scope="row">${esc(d.name)}</th><td>U${d.age}</td><td>${d.level ? esc(d.level) : '<span class="muted">—</span>'}</td><td>${d.gender ? GENDER_TEXT[d.gender] : '<span class="muted">Any</span>'}</td></tr>`).join('')}</tbody></table></div>
      </section>`).join('')
    : `<div class="card empty"><h2>No organizations yet</h2><p class="muted">Add the clubs or competitions you assign for, and the divisions each one pays by.</p><button type="button" class="btn btn-cta" data-new>New organization</button></div>`;
}

const divisionRow = (i) => `<fieldset class="division-row" data-division>
  <legend class="sr-only">Division ${i}</legend>
  <label class="field">Division name<input class="input" data-f="name" maxlength="60" placeholder="U13 MLS Next" autocomplete="off"></label>
  <label class="field">Age<input class="input" data-f="age" type="number" inputmode="numeric" min="4" max="23" placeholder="13"></label>
  <label class="field">Level (optional)<input class="input" data-f="level" maxlength="40" placeholder="MLS Next" autocomplete="off"></label>
  <label class="field">Gender (optional)<select class="input" data-f="gender"><option value="">Any</option><option value="male">Male</option><option value="female">Female</option><option value="coed">Coed</option></select></label>
  <button type="button" class="btn btn-ghost" data-remove-division aria-label="Remove division ${i}">Remove</button>
</fieldset>`;

function openNew() {
  const sheet = openSheet('New organization', 'Name it, set how many referees it can use, then list its divisions.', `<form class="stack" id="org-form" novalidate>
    <label class="field" for="org-name">Organization name<input class="input" id="org-name" name="name" maxlength="60" autocomplete="off" required></label>
    <label class="field" for="org-max">Most referees that can work for it<input class="input" id="org-max" name="max" type="number" inputmode="numeric" min="1" max="10000" required></label>
    <h3>Divisions</h3>
    <p class="caption">A division is an age, plus a level and a gender if they matter. Split by gender only when boys and girls games are paid differently.</p>
    <div class="stack" id="divisions">${divisionRow(1)}</div>
    <button type="button" class="btn btn-secondary" id="add-division">Add new division</button>
    <p class="error" id="form-error" role="alert"></p>
    <div class="row"><button type="submit" class="btn btn-cta">Save organization</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`);
  const holder = $('#divisions', sheet);
  const renumber = () => all('[data-division]', holder).forEach((row, i) => {
    $('legend', row).textContent = `Division ${i + 1}`;
    $('[data-remove-division]', row).setAttribute('aria-label', `Remove division ${i + 1}`);
    $('[data-remove-division]', row).hidden = holder.children.length === 1;
  });
  renumber();
  $('#add-division', sheet).addEventListener('click', () => {
    holder.insertAdjacentHTML('beforeend', divisionRow(holder.children.length + 1));
    renumber();
    all('[data-f=name]', holder).pop().focus();
  });
  holder.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove-division]');
    if (!remove || holder.children.length === 1) return;
    remove.closest('[data-division]').remove();
    renumber();
    $('#add-division', sheet).focus();
  });
  $('#org-form', sheet).addEventListener('submit', async (event) => {
    event.preventDefault();
    const error = (m) => { $('#form-error', sheet).textContent = m; };
    const name = $('#org-name', sheet).value.trim();
    const max = Number($('#org-max', sheet).value);
    if (!name) return error('Enter a name for the organization.');
    if (!Number.isInteger(max) || max < 1) return error('Enter the most referees that can work for it (a whole number).');
    const divisions = [];
    for (const [i, row] of all('[data-division]', holder).entries()) {
      const f = (k) => $(`[data-f=${k}]`, row).value.trim();
      if (!f('name')) return error(`Division ${i + 1} needs a name.`);
      const age = Number(f('age'));
      if (!f('age') || !Number.isInteger(age) || age < 4 || age > 23) return error(`Division ${i + 1} needs an age between 4 and 23.`);
      divisions.push({ name: f('name'), age, level: f('level'), gender: f('gender') });
    }
    await busy($('[type=submit]', sheet), async () => {
      try {
        orgs = (await api.post('/api/organizations', { name, maxReferees: max, divisions })).organizations;
      } catch (e) { return error(e.message); }
      sheet.close();
      renderList();
      toast(`${name} was added.`);
    });
  });
}

async function main() {
  orgs = (await api.get('/api/organizations')).organizations;
  renderList();
  $('#new-org').addEventListener('click', openNew);
  $('#list').addEventListener('click', async (event) => {
    if (event.target.closest('[data-new]')) return openNew();
    const del = event.target.closest('[data-delete]');
    if (!del) return;
    const ok = await askConfirm('Delete organization?', `Delete ${del.dataset.name} and all of its divisions?`, { detail: 'This cannot be undone.', confirmText: 'Delete', danger: true });
    if (!ok) return;
    try { orgs = (await api.del(`/api/organizations/${del.dataset.delete}`)).organizations; } catch (error) { return fail(error); }
    renderList();
    toast(`${del.dataset.name} was deleted.`);
  });
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

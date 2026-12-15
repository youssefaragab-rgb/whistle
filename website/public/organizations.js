// Assignor: Organizations page. An organization is a club or competition you assign for; its levels (a name and a difficulty number)
// are what pay is set by. Needs client.js, common.js and ui.js first.
let orgs = [];
const GENDER_TEXT = { male: 'Male', female: 'Female', coed: 'Coed' };

function renderList() {
  $('#list').innerHTML = orgs.length
    ? orgs.map((o) => `<section class="card stack org" aria-label="${esc(o.name)}">
        <div class="row between"><div><h2>${esc(o.name)}</h2><p class="caption">${o.crews.length ? `Up to ${o.maxReferees} ${o.maxReferees === 1 ? 'referee' : 'referees'} on a game` : ''}${o.crews.length ? ' · ' : ''}${o.levels.length + o.divisions.length ? `${o.levels.length || o.divisions.length} ${o.levels.length ? (o.levels.length === 1 ? 'level' : 'levels') : (o.divisions.length === 1 ? 'division' : 'divisions')}` : 'no levels'}</p></div>
          <button type="button" class="btn btn-ghost" data-delete="${o.id}" data-name="${esc(o.name)}" aria-label="Delete ${esc(o.name)}">Delete</button></div>
        ${o.crews.length ? `<div class="table-wrap"><table><caption class="sr-only">Positions of ${esc(o.name)}</caption><thead><tr><th scope="col">Referees on the game</th><th scope="col">Positions</th></tr></thead><tbody>${o.crews.map((c, i) => `<tr><th scope="row">${i + 1}</th><td>${c.map(esc).join(', ')}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${o.levels.length ? `<div class="table-wrap"><table><caption class="sr-only">Levels of ${esc(o.name)}</caption><thead><tr><th scope="col">Level</th><th scope="col">Number</th></tr></thead><tbody>${o.levels.map((l) => `<tr><th scope="row">${esc(l.name)}</th><td>${l.rating}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${o.divisions.length ? `<div class="table-wrap"><table><caption class="sr-only">Divisions of ${esc(o.name)}</caption>
          <thead><tr><th scope="col">Division</th><th scope="col">Age</th><th scope="col">Gender</th><th scope="col">Game</th><th scope="col">Total</th></tr></thead>
          <tbody>${o.divisions.map((d) => `<tr><th scope="row">${esc(d.name)}</th><td>U${d.age}</td><td>${d.gender ? GENDER_TEXT[d.gender] : '<span class="muted">Any</span>'}</td><td>${d.periodType ? `${d.periodMinutes}-min ${d.periodType}` : '<span class="muted">—</span>'}</td><td>${d.totalMinutes ? `${d.totalMinutes} min` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      </section>`).join('')
    : `<div class="card empty"><h2>No organizations yet</h2><p class="muted">Add the clubs or competitions you assign for, and the levels of games each one has.</p><a class="btn btn-cta" href="/organizations/new">New organization</a></div>`;
}

async function main() {
  orgs = (await api.get('/api/organizations')).organizations;
  renderList();
  const flash = sessionStorage.getItem('whistle-flash');
  if (flash) { sessionStorage.removeItem('whistle-flash'); toast(flash); }
  $('#list').addEventListener('click', async (event) => {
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

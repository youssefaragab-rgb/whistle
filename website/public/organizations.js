// Assignor: Organizations page. An organization is a club or competition you assign for; its levels (a name and a difficulty number)
// are what pay is set by. Needs client.js, common.js and ui.js first.
let orgs = [];

// Each organization is one slim row: its name and a few details. Edit opens the same screens used to create it.
function details(o) {
  const parts = [];
  if (o.crews.length) parts.push(`Up to ${o.maxReferees} ${o.maxReferees === 1 ? 'referee' : 'referees'} on a game`);
  if (o.levels.length) parts.push(`${o.levels.length} ${o.levels.length === 1 ? 'level' : 'levels'}: ${o.levels.map((l) => esc(l.name)).join(', ')}`);
  else if (o.divisions.length) parts.push(`${o.divisions.length} older ${o.divisions.length === 1 ? 'division' : 'divisions'} (edit to switch to levels)`);
  if (!o.crews.length) parts.push('positions and pay not set yet');
  return parts.join(' · ');
}

function renderList() {
  $('#list').innerHTML = orgs.length
    ? `<ul class="org-list">${orgs.map((o) => `<li class="card org-row" aria-label="${esc(o.name)}">
        <div class="org-main"><h2>${esc(o.name)}</h2><p class="caption">${details(o)}</p></div>
        <a class="btn btn-secondary" href="/organizations/edit?id=${o.id}" aria-label="Edit ${esc(o.name)}">Edit</a>
        <button type="button" class="btn btn-ghost" data-delete="${o.id}" data-name="${esc(o.name)}" aria-label="Delete ${esc(o.name)}">Delete</button>
      </li>`).join('')}</ul>`
    : `<div class="card empty"><h2>No organizations yet</h2><p class="muted">Add the clubs or competitions you assign for, with the levels of games and what each pays.</p><a class="btn btn-cta" href="/organizations/new">New organization</a></div>`;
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

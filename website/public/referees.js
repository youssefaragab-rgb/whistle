// Assignor: Referees page. See who is in the league, invite referees by email, edit their details,
// send a password reset link, and deactivate or reactivate them.
let data = { referees: [], invites: [] };

async function load() {
  data = await api.get('/api/referees');
  render();
}

const expiry = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const refF = Filters.newRefereeFilters();

// Every column can be sorted. Click a header: ascending (top down), click again: descending (bottom up), a third click: no sort.
const COLUMNS = [
  { key: 'name', label: 'Name', words: ['A to Z', 'Z to A'] }, { key: 'email', label: 'Email', words: ['A to Z', 'Z to A'] },
  { key: 'phone', label: 'Phone', words: ['low to high', 'high to low'] }, { key: 'level', label: 'Level', words: ['Grassroots first', 'FIFA first'] },
  { key: 'rating', label: 'Rating', words: ['100 first', '400 first'] }, { key: 'holds', label: 'Games', words: ['fewest first', 'most first'] },
  { key: 'status', label: 'Status', words: ['active first', 'inactive first'] },
];
let sort = null;
const ARROWS = { asc: 'M6 15l6-6 6 6', desc: 'M6 9l6 6 6-6', none: 'M8 9l4-4 4 4M8 15l4 4 4-4' };
function sortHeader(column) {
  const mine = sort && sort.key === column.key ? sort.dir : 'none';
  const next = mine === 'none' ? 'ascending' : mine === 'asc' ? 'descending' : 'no sort';
  return `<th scope="col" aria-sort="${{ none: 'none', asc: 'ascending', desc: 'descending' }[mine]}"><button type="button" class="sort-button" data-sort="${column.key}" aria-label="${column.label}, sort: ${next} on click">${column.label}<svg class="sort-arrow sort-${mine}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ARROWS[mine]}"/></svg></button></th>`;
}
const sortNote = () => {
  if (!sort) return '';
  const column = COLUMNS.find((c) => c.key === sort.key);
  return ` · sorted by ${column.label}, ${column.words[sort.dir === 'asc' ? 0 : 1]}`;
};
function render() {
  const { invites } = data;
  const referees = Filters.sortReferees(Filters.filterReferees(data.referees, refF), sort);
  const anyFilter = refF.query || refF.status !== 'all' || refF.ratings.length || refF.levels.length || refF.ussf !== 'all' || refF.holds !== 'all';
  if ($('#ref-count')) $('#ref-count').textContent = data.referees.length ? `Showing ${referees.length} of ${data.referees.length} referees${sortNote()}` : '';
  $('#people').innerHTML = referees.length
    ? `<div class="card table-wrap"><table><caption class="sr-only">Referees in your league</caption>
        <thead><tr>${COLUMNS.map(sortHeader).join('')}<th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${referees.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td class="wrap">${esc(r.email)}</td><td>${esc(r.phone || '—')}</td><td>${esc(r.level || '—')}${r.ussfCheckedAt ? `<div class="caption fit-fit">${icon('check')} ID checked</div>` : r.ussfId ? '<div class="caption">ID not checked</div>' : ''}</td><td>${r.rating ? esc(r.rating) : '—'}</td>
          <td>${r.holds}</td>
          <td><span class="chip ${r.active ? 'chip-confirmed' : 'chip-open'}">${icon(r.active ? 'check' : 'plus')}${r.active ? 'Active' : 'Inactive'}</span></td>
          <td class="right"><button type="button" class="btn btn-secondary" data-manage="${r.id}" aria-label="Manage ${esc(r.name)}">Manage</button></td></tr>`).join('')}</tbody></table></div>`
    : anyFilter && data.referees.length ? '<div class="card empty"><h2>No referees match</h2><p class="muted">Try other filters.</p><button type="button" class="btn btn-primary" data-clear-ref>Clear filters</button></div>'
    : '<div class="card empty"><h2>No referees yet</h2><p class="muted">Invite your first referee by email. They create their own account from the link.</p></div>';

  $('#invites').innerHTML = invites.length
    ? `<h2>Waiting to join</h2><div class="card table-wrap"><table><caption class="sr-only">Invitations that have not been accepted</caption>
        <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Link expires</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${invites.map((i) => `<tr><th scope="row">${esc(i.name)}</th><td class="wrap">${esc(i.email)}</td><td>${expiry(i.expiresAt)}</td>
          <td class="right"><div class="row actions"><button type="button" class="btn btn-secondary" data-resend="${i.id}" aria-label="Send a new invitation to ${esc(i.name)}">Send again</button>
          <button type="button" class="btn btn-ghost" data-revoke="${i.id}" aria-label="Cancel the invitation for ${esc(i.name)}">Cancel</button></div></td></tr>`).join('')}</tbody></table></div>`
    : '';
}

// Shown after inviting. Until real email sending is connected, the link must be passed on by hand.
function showResult(result, name) {
  const holder = $('#result');
  if (result.emailSent) {
    holder.innerHTML = `<div class="card note" role="status">${icon('mail')}<p>We emailed an invitation to ${esc(name)}. The link works for 7 days.</p></div>`;
    return;
  }
  holder.innerHTML = `<div class="card note" role="status">${icon('mail')}<div class="stack">
    <p><strong>Email sending is not connected yet,</strong> so nothing was delivered. Copy this link and send it to ${esc(name)} yourself. It works once and expires in 7 days.</p>
    <div class="row"><label class="sr-only" for="link">Invitation link</label><input class="input link" id="link" readonly value="${esc(result.devLink)}">
    <button type="button" class="btn btn-secondary" id="copy">${icon('copy')}Copy link</button></div></div></div>`;
  $('#copy').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    try {
      await navigator.clipboard.writeText(result.devLink);
      button.textContent = 'Copied';
    } catch {
      $('#link').select(); // the browser blocked copying, so select it for the person to copy
      button.textContent = 'Press Copy on your keyboard';
    }
  });
}

// The side sheet for one referee: edit details, send a reset link, deactivate or reactivate.
function manage(id) {
  const person = data.referees.find((r) => r.id === id);
  const sheet = openSheet(person.name, person.email, `
    <form class="stack" id="edit-form" novalidate>
      <label class="field" for="edit-name">Name<input class="input" id="edit-name" name="name" type="text" maxlength="80" value="${esc(person.name)}" autocomplete="off"></label>
      ${pills({ name: 'level', legend: 'US Soccer license level', options: [['', 'Not set'], ...REF_LEVELS.map((l) => [l, l])], value: person.level })}
      <label class="field" for="edit-ussf">US Soccer ID<input class="input" id="edit-ussf" name="ussfId" type="text" inputmode="numeric" maxlength="40" value="${esc(person.ussfId)}" autocomplete="off" aria-describedby="ussf-help"></label>
      <label class="check"><input type="checkbox" name="ussfChecked"${person.ussfCheckedAt ? ' checked' : ''}> I checked this license${person.ussfCheckedAt ? ` (${new Date(person.ussfCheckedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })})` : ''}</label>
      <p class="caption" id="ussf-help">Whistle cannot look up a license from its ID. Look the ID up on US Soccer's own system, set the level to match, then tick this box.</p>
      ${pills({ name: 'rating', legend: 'Rating', numeric: true, options: [['', 'Not rated'], ...RATINGS.map((r) => [r, String(r)])], value: person.rating })}
      <p class="caption">The rating ranks who to offer games to. See the guide in Files.</p>
      <label class="field" for="edit-phone">Phone<input class="input" id="edit-phone" name="phone" type="tel" maxlength="30" value="${esc(person.phone)}" autocomplete="off"></label>
      <label class="field" for="edit-address">Home address<input class="input" id="edit-address" name="address" type="text" maxlength="200" value="${esc(person.address)}" autocomplete="off" aria-describedby="address-help"></label>
      <p class="caption" id="address-help">Street, city and state (for example 1600 Exposition Blvd, Sacramento, CA). Whistle finds it on the map once, to measure the distance to each park.${person.spot === 'ok' ? ' <strong>Found on the map.</strong>' : person.spot === 'unlocated' ? ' <strong class="error">Could not be found on the map. Check the spelling.</strong>' : ''}</p>
      <p class="error" id="edit-error" role="alert"></p>
      <button type="submit" class="btn btn-cta">Save changes</button>
    </form>
    <div class="stack"><h3>Closest parks</h3><div id="closest-parks"></div></div>
    <div class="stack" id="sheet-result" aria-live="polite"></div>
    <div class="stack">
      <h3>Password</h3>
      <p class="muted">${person.active ? 'Send them a link to choose a new password. It works once, for an hour.' : 'Reactivate this referee before sending a password link.'}</p>
      <button type="button" class="btn btn-secondary" id="send-reset"${person.active ? '' : ' disabled'}>${icon('mail')}Send reset link</button>
    </div>
    <div class="stack">
      <h3>${person.active ? 'Deactivate' : 'Reactivate'}</h3>
      <p class="muted">${person.active
        ? `They will not be able to sign in or be offered games. Their history stays.${person.holds ? ` They still hold ${person.holds} offered or confirmed game${person.holds === 1 ? '' : 's'}, so take ${person.holds === 1 ? 'it' : 'them'} off first.` : ''}`
        : 'They will be able to sign in and be offered games again.'}</p>
      <button type="button" class="btn btn-secondary" id="toggle-active">${person.active ? 'Deactivate referee' : 'Reactivate referee'}</button>
    </div>`);
  loadClosestParks(id, $('#closest-parks', sheet));
  const form = $('#edit-form', sheet);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = form.elements.name.value.trim();
    if (!name) { $('#edit-error', sheet).textContent = 'Enter a name.'; return form.elements.name.focus(); }
    $('#edit-error', sheet).textContent = '';
    await busy($('[type=submit]', form), async () => {
      try {
        const saved = await api.put(`/api/referees/${id}`, { name, level: form.elements.level.value, ussfId: form.elements.ussfId.value.trim(), ussfChecked: form.elements.ussfChecked.checked, phone: form.elements.phone.value.trim(), address: form.elements.address.value.trim(), rating: form.elements.rating.value === '' ? null : Number(form.elements.rating.value) });
        sheet.close();
        await load();
        toast(saved.referee.spot === 'unlocated' ? `Saved ${name}, but the address could not be found on the map. Check the spelling.` : `Saved ${name}.`);
      } catch (error) { $('#edit-error', sheet).textContent = error.message; }
    });
  });
  $('#send-reset', sheet).addEventListener('click', (event) => busy(event.currentTarget, async () => {
    try {
      const result = await api.post(`/api/referees/${id}/reset-link`);
      $('#sheet-result', sheet).innerHTML = result.emailSent
        ? `<div class="card note" role="status">${icon('mail')}<p>We emailed a reset link to ${esc(person.name)}.</p></div>`
        : `<div class="card note" role="status">${icon('mail')}<div class="stack"><p><strong>Email sending is not connected yet.</strong> Copy this link and send it to ${esc(person.name)} yourself. It works once, for an hour.</p>
            <div class="row"><input class="input link" aria-label="Password reset link" readonly value="${esc(result.devLink)}"></div></div></div>`;
    } catch (error) { fail(error); }
  }));
  $('#toggle-active', sheet).addEventListener('click', (event) => busy(event.currentTarget, async () => {
    if (person.active && !confirm(`Deactivate ${person.name}? They will be signed out and cannot sign in until you reactivate them.`)) return;
    try {
      await api.post(`/api/referees/${id}/${person.active ? 'deactivate' : 'reactivate'}`);
      sheet.close();
      await load();
      toast(`${person.name} is now ${person.active ? 'inactive' : 'active'}.`);
    } catch (error) { fail(error); }
  }));
}

function mountFilters() {
  $('#ref-filter-bar').innerHTML = `<form class="filter-bar" id="ref-filters" novalidate aria-label="Filter referees">
    <label class="sr-only" for="r-query">Search referees</label><input class="input filter-search" id="r-query" name="query" type="search" placeholder="Search name, email, phone, ID" autocomplete="off">
    <div class="dd-row">
      ${dd({ name: 'status', label: 'Status', single: true, options: [['active', 'Active'], ['inactive', 'Inactive']] })}
      ${dd({ name: 'ratings', label: 'Rating', options: [...RATINGS.map((r) => [r, String(r)]), ['none', 'Not rated']] })}
      ${dd({ name: 'levels', label: 'License', options: [...REF_LEVELS.map((l) => [l, l]), ['none', 'Not set']] })}
      ${dd({ name: 'ussf', label: 'US Soccer ID', single: true, options: [['checked', 'Checked'], ['unchecked', 'Not checked'], ['none', 'No ID']] })}
      ${dd({ name: 'holds', label: 'Games', single: true, options: [['has', 'Has games'], ['none', 'No games']] })}
      <button type="button" class="btn btn-ghost" data-clear-ref>Clear</button>
    </div><span class="caption" id="ref-count" role="status"></span></form>`;
  const form = $('#ref-filters');
  const read = () => {
    const many = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
    const one = (name) => (form.querySelector(`input[name="${name}"]:checked`) || { value: 'all' }).value;
    Object.assign(refF, { query: form.elements.query.value, status: one('status'), ratings: many('ratings'), levels: many('levels'), ussf: one('ussf'), holds: one('holds') });
    render();
  };
  form.addEventListener('input', read);
  form.addEventListener('change', read);
  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('click', (event) => { if (event.target.closest('[data-clear-ref]')) { form.reset(); ddRefreshAll(form); read(); } });
}

function main() {
  mountFilters();
  $('#people').addEventListener('click', (event) => {
    const header = event.target.closest('[data-sort]');
    if (!header) return;
    const key = header.dataset.sort;
    sort = Filters.nextSort(sort, key);
    render();
    const again = $(`[data-sort="${key}"]`);
    if (again) again.focus();
  });
  $('#people').addEventListener('click', (event) => { if (event.target.closest('[data-clear-ref]')) { $('#ref-filters').reset(); ddRefreshAll($('#ref-filters')); $('#ref-filters').dispatchEvent(new Event('change')); } });
  $('#people').addEventListener('click', (event) => {
    const button = event.target.closest('[data-manage]');
    if (button) manage(Number(button.dataset.manage));
  });

  $('#invite-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = form.elements.name.value.trim();
    const email = form.elements.email.value.trim();
    const inputs = [...form.querySelectorAll('input')];
    inputs.forEach((i) => i.setAttribute('aria-invalid', !i.value.trim()));
    const missing = inputs.find((i) => !i.value.trim());
    if (missing) {
      $('#form-error').textContent = 'Enter a name and an email address.';
      return missing.focus();
    }
    $('#form-error').textContent = '';
    await busy($('[type=submit]', form), async () => {
      try {
        showResult(await api.post('/api/invites', { name, email }), name);
        form.reset();
        await load();
      } catch (error) {
        $('#form-error').textContent = error.message;
      }
    });
  });

  $('#invites').addEventListener('click', async (event) => {
    const resend = event.target.closest('[data-resend]');
    const revoke = event.target.closest('[data-revoke]');
    if (resend) {
      const invite = data.invites.find((i) => i.id === Number(resend.dataset.resend));
      await busy(resend, async () => {
        try { showResult(await api.post(`/api/invites/${invite.id}/resend`), invite.name); await load(); } catch (error) { fail(error); }
      });
    } else if (revoke) {
      const invite = data.invites.find((i) => i.id === Number(revoke.dataset.revoke));
      if (!confirm(`Cancel the invitation for ${invite.name}? Their link will stop working.`)) return;
      await busy(revoke, async () => {
        try { await api.del(`/api/invites/${invite.id}`); await load(); toast(`Invitation for ${invite.name} cancelled.`); $('#name').focus(); } catch (error) { fail(error); }
      });
    }
  });
  return load();
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

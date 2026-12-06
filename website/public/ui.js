// The signed-in app frame: sidebar, side sheet, pop-up messages. Needs client.js and common.js first.
let ME = null; // the signed-in person
let SUMMARY = {}; // numbers shown on sidebar badges

const NAV = {
  assignor: [
    { items: [['Dashboard', 'home'], ['Games', 'cal', '/', 'openSlots']] },
    { label: 'People', items: [['Referees', 'users', '/referees'], ['Clubs & Leagues', 'trophy'], ['Messages', 'chat']] },
    { label: 'Money', items: [['Pay', 'dollar'], ['Reports', 'chart']] },
    { items: [['Files', 'file', '/files'], ['Settings', 'gear', '/settings']] },
  ],
  referee: [{ items: [['Home', 'home', '/home', 'offers'], ['Availability', 'cal', '/availability'], ['Pay', 'dollar', '/pay'], ['Profile', 'users', '/profile'], ['Inbox', 'chat']] }],
};
const BADGE_LABEL = { openSlots: 'open slots', offers: 'offers to answer' };

function renderNav() {
  const sidebar = $('.sidebar');
  const page = document.body.dataset.page;
  const groups = NAV[ME.role].map((group) => {
    const items = group.items.map(([label, glyph, href, countKey]) => {
      const count = countKey && SUMMARY[countKey];
      const badge = count ? `<span class="badge" aria-hidden="true">${count}</span><span class="sr-only">, ${count} ${BADGE_LABEL[countKey]}</span>` : '';
      // Pages that do not exist yet stay in the header, dimmed and not clickable (no "Soon" tag; a tooltip and screen reader text say why).
      if (!href) return `<span class="nav-item" aria-disabled="true" title="Coming soon">${icon(glyph)}<span class="grow">${esc(label)}</span><span class="sr-only"> (coming soon)</span></span>`;
      return `<a class="nav-item" href="${href}"${label === page ? ' aria-current="page"' : ''}>${icon(glyph)}<span class="grow">${esc(label)}</span>${badge}</a>`;
    }).join('');
    return items;
  }).join('');
  const open = sidebar.classList.contains('open');
  sidebar.innerHTML = `
    <div class="sidebar-top">
      <a class="brand-lockup" href="${ME.role === 'assignor' ? '/' : '/home'}"><img src="/logo.svg" alt="" width="34" height="34"><span>WHISTLE</span></a>
      <button type="button" class="menu-button" aria-expanded="${open}" aria-controls="nav-body">${icon('menu')}Menu</button>
    </div>
    <nav class="nav-body" id="nav-body" aria-label="Main">${groups}</nav>
    <div class="nav-foot">
      <div class="who"><strong>${esc(ME.name)}</strong><span>${ME.role === 'assignor' ? 'Assignor' : 'Referee'} · ${esc(ME.league)}</span></div>
      <button type="button" class="nav-switch" id="logout">Log out</button>
    </div>`;
  $('.menu-button', sidebar).addEventListener('click', (event) => {
    event.currentTarget.setAttribute('aria-expanded', sidebar.classList.toggle('open'));
  });
  $('#logout', sidebar).addEventListener('click', async () => {
    try { await api.post('/api/logout'); } finally { location.assign('/login'); }
  });
}

document.addEventListener('keydown', (event) => {
  const sidebar = $('.sidebar');
  if (event.key !== 'Escape' || !sidebar.classList.contains('open')) return;
  sidebar.classList.remove('open');
  $('.menu-button').setAttribute('aria-expanded', 'false');
  $('.menu-button').focus();
});

// Updates the numbers on the sidebar badges.
async function refreshSummary() {
  try { SUMMARY = await api.get('/api/summary'); } catch { /* the badges just keep their old numbers */ }
  renderNav();
}

// Every page starts here: find out who is signed in, then draw the frame.
async function boot() {
  ME = (await api.get('/api/me')).user;
  document.body.dataset.role = ME.role;
  await refreshSummary();
}

// If something fails while a page loads, say so plainly and offer another try.
function showLoadError(error, retry) {
  const holder = $('.page') || $('main');
  holder.innerHTML = `<div class="card empty" role="alert"><h2>Could not load this page</h2><p class="muted">${esc(error.message)}</p><button type="button" class="btn btn-primary" id="retry">Try again</button></div>`;
  $('#retry').addEventListener('click', () => location.reload());
  if (retry) $('#retry').onclick = retry;
}

/* ---------- Side sheet (Escape closes it and focus stays inside) ---------- */
function openSheet(title, subtitle, body) {
  const sheet = $('#sheet');
  sheet.onclick = sheet.onchange = sheet.oninput = null; // the last pop-up's handlers do not carry over
  sheet.innerHTML = `<div class="sheet-inner">
    <div class="sheet-head">
      <div><h2 id="sheet-title">${esc(title)}</h2><p class="muted">${esc(subtitle)}</p></div>
      <button type="button" class="btn btn-ghost btn-icon" data-close aria-label="Close">${icon('close')}</button>
    </div>${body}</div>`;
  sheet.setAttribute('aria-labelledby', 'sheet-title');
  sheet.showModal();
  return sheet;
}
document.addEventListener('click', (event) => {
  const sheet = $('#sheet');
  if (event.target === sheet || event.target.closest('[data-close]')) sheet.close();
});

// After a list is redrawn, put keyboard focus back on a sensible control.
function focusKey(...keys) {
  for (const key of keys) {
    const element = document.querySelector(`[data-key="${key}"]`);
    if (element) return element.focus();
  }
  $('main').focus();
}

/* ---------- Pop-up message with optional Undo ---------- */
let toastTimer;
function toast(message, undo) {
  const region = $('.toast-region');
  region.innerHTML = `<div class="toast"><span>${esc(message)}</span>${undo ? '<button type="button" class="btn" data-undo>Undo</button>' : ''}<button type="button" class="btn" data-dismiss aria-label="Dismiss message">${icon('close')}</button></div>`;
  const clear = () => { region.innerHTML = ''; };
  const wait = () => { clearTimeout(toastTimer); toastTimer = setTimeout(clear, undo ? 8000 : 5000); };
  // The message stays while someone is pointing at it or using it.
  region.onpointerenter = region.onfocusin = () => clearTimeout(toastTimer);
  region.onpointerleave = region.onfocusout = wait;
  $('[data-dismiss]', region).onclick = () => { clear(); $('main').focus(); };
  if (undo) $('[data-undo]', region).onclick = () => { clear(); undo(); };
  wait();
}

// Shows a failed request as a message instead of doing nothing.
const fail = (error) => toast(error.message || 'Something went wrong. Try again.');

// Stops double clicks: the button is off while the request runs.
async function busy(button, task) {
  if (button) button.disabled = true;
  try { return await task(); } finally { if (button) button.disabled = false; }
}

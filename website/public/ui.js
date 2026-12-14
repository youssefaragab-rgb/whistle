// The signed-in app frame: sidebar, side sheet, pop-up messages. Needs client.js and common.js first.
let ME = null; // the signed-in person
let SUMMARY = {}; // numbers shown on sidebar badges

// Files now live under Reports (the only thing there so far). Messages is the icon at the top right, not a menu item.
const NAV = {
  assignor: [
    { items: [['Dashboard', 'home'], ['Games', 'cal', '/'], ['Assign', 'cal', '/assign', 'openSlots'], ['Referees', 'users', '/referees'], ['Organizations', 'trophy', '/organizations'], ['Pay', 'dollar'], ['Reports', 'chart', '/files']] },
  ],
  referee: [{ items: [['Home', 'home', '/home', 'offers'], ['Availability', 'cal', '/availability'], ['Pay', 'dollar', '/pay'], ['Profile', 'users', '/profile']] }],
};
const BADGE_LABEL = { openSlots: 'open slots', offers: 'offers to answer' };

// The signed-in person: their picture with their first name under it. Pictures cannot be uploaded yet, so everyone gets the striped jersey.
const JERSEY = `<svg class="avatar-img" viewBox="0 0 40 40" aria-hidden="true"><defs><clipPath id="jersey-clip"><path d="M13 7l4-1.500c1 2 5 2 6 0L27 7l7 5-3.500 6L28 16.500V33H12V16.500L9.500 18 6 12z"/></clipPath></defs>
  <circle cx="20" cy="20" r="20" class="jersey-bg"/><g clip-path="url(#jersey-clip)"><rect x="4" y="4" width="32" height="32" class="jersey-main"/>
  <rect x="12" y="4" width="3.500" height="32" class="jersey-stripe"/><rect x="19" y="4" width="3.500" height="32" class="jersey-stripe"/><rect x="26" y="4" width="3.500" height="32" class="jersey-stripe"/></g></svg>`;
// The picture with the first name is a button that opens a small menu: Settings (assignors) or Profile (referees), and Log out.
function avatar() {
  const first = esc(String(ME.name).trim().split(/\s+/)[0]);
  const page = document.body.dataset.page;
  const items = ME.role === 'assignor' ? [['Settings', '/settings']] : [['Profile', '/profile']];
  return `<div class="avatar-menu"><button type="button" class="avatar" id="avatar-button" aria-haspopup="menu" aria-expanded="false" aria-controls="account-menu" aria-label="${esc(ME.name)}: account menu">${JERSEY}<span class="avatar-name">${first}</span></button>
    <div class="menu-panel" id="account-menu" role="menu" aria-label="Account" hidden>
      ${items.map(([label, href]) => `<a role="menuitem" class="menu-item" href="${href}"${label === page ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('')}
      <button type="button" role="menuitem" class="menu-item" id="logout">Log out</button>
    </div></div>`;
}

function renderNav() {
  const sidebar = $('.sidebar');
  const page = document.body.dataset.page;
  const groups = NAV[ME.role].map((group) => {
    const items = group.items.map(([label, glyph, href, countKey]) => {
      const count = countKey && SUMMARY[countKey];
      const badge = count ? `<span class="badge" aria-hidden="true">${count}</span><span class="sr-only">, ${count} ${BADGE_LABEL[countKey]}</span>` : '';
      // Pages that do not exist yet stay in the header, dimmed and not clickable (no "Soon" tag; a tooltip and screen reader text say why).
      if (!href) return `<span class="nav-item" aria-disabled="true" title="Coming soon"><span class="grow">${esc(label)}</span><span class="sr-only"> (coming soon)</span></span>`;
      return `<a class="nav-item" href="${href}"${label === page ? ' aria-current="page"' : ''}><span class="grow">${esc(label)}</span>${badge}</a>`;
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
      ${avatar()}
      <span class="nav-icon" aria-disabled="true" role="img" title="Messages: coming soon" aria-label="Messages (coming soon)">${icon('chat')}</span>
    </div>`;
  $('.menu-button', sidebar).addEventListener('click', (event) => {
    event.currentTarget.setAttribute('aria-expanded', sidebar.classList.toggle('open'));
  });
  const menu = $('#account-menu', sidebar);
  const button = $('#avatar-button', sidebar);
  const setMenu = (open) => { menu.hidden = !open; button.setAttribute('aria-expanded', String(open)); if (open) $('.menu-item', menu).focus(); };
  button.addEventListener('click', () => setMenu(menu.hidden));
  menu.addEventListener('keydown', (event) => {
    const items = [...menu.querySelectorAll('.menu-item')];
    const at = items.indexOf(document.activeElement);
    if (event.key === 'Escape') { setMenu(false); button.focus(); } else if (event.key === 'ArrowDown') { event.preventDefault(); items[(at + 1) % items.length].focus(); } else if (event.key === 'ArrowUp') { event.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
  });
  document.addEventListener('click', (event) => { if (!menu.hidden && !event.target.closest('.avatar-menu')) setMenu(false); });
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

/* ---------- Pop-up in the middle of the screen (everything behind it is dimmed) ---------- */
// askConfirm: a question with a Cancel and a confirm button. askText: the same with a box to type in.
// Both answer a promise: confirm gives true (or the typed text), Cancel, Escape or a click outside gives null.
function centerDialog({ title, message = '', detail = '', field = null, confirmText, danger = false }) {
  return new Promise((resolve) => {
    const box = document.createElement('dialog');
    box.className = 'confirm';
    box.setAttribute('aria-labelledby', 'confirm-title');
    box.innerHTML = `<form method="dialog" class="confirm-inner" novalidate>
      <h2 id="confirm-title">${esc(title)}</h2>
      ${message ? `<p class="confirm-message">${esc(message)}</p>` : ''}${detail ? `<p class="caption">${esc(detail)}</p>` : ''}
      ${field ? `<label class="field" for="confirm-field">${esc(field.label)}<input class="input" id="confirm-field" type="text" maxlength="${field.max || 80}" value="${esc(field.value || '')}" placeholder="${esc(field.placeholder || '')}" autocomplete="off"></label>
        <p class="caption" id="confirm-error" role="alert" hidden></p>` : ''}
      <div class="confirm-actions"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn ${danger ? 'btn-cta' : 'btn-primary'}" data-ok>${esc(confirmText)}</button></div></form>`;
    document.body.appendChild(box);
    let answer = null;
    const input = box.querySelector('#confirm-field');
    box.querySelector('[data-cancel]').addEventListener('click', () => box.close());
    box.querySelector('form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (input) {
        if (!input.value.trim()) { const e = box.querySelector('#confirm-error'); e.textContent = `${field.label} is required.`; e.hidden = false; input.focus(); return; }
        answer = input.value.trim();
      } else answer = true;
      box.close();
    });
    box.addEventListener('click', (event) => { if (event.target === box) box.close(); });
    box.addEventListener('close', () => { box.remove(); resolve(answer); });
    box.showModal();
    (input || box.querySelector('[data-cancel]')).focus();
  });
}
const askConfirm = (title, message, options = {}) => centerDialog({ title, message, ...options });
const askText = (title, message, field, options = {}) => centerDialog({ title, message, field, ...options });

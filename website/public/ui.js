// Shared helpers: icons, the sidebar, formatting, the side sheet and pop-up messages.
const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  users: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5a3 3 0 010 6M18 14c2 .6 3 2.5 3 6',
  whistle: 'M3 14a6 6 0 1012 0M9 8h12v4h-6.5M9 8a6 6 0 00-6 6',
  dollar: 'M12 3v18M16 7.5C15 6 13.800 5.700 12 5.700c-2.200 0-3.800 1-3.800 2.800 0 4 8 1.800 8 5.800 0 1.800-1.700 3-4.200 3-1.800 0-3.300-.7-4.200-2',
  chat: 'M4 5h16v11H9l-5 4z',
  chart: 'M4 20V4M4 20h16M8 16v-5M13 16V7M18 16v-8',
  gear: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  trophy: 'M7 4h10v5a5 5 0 01-10 0zM7 6H4v2a3 3 0 003 3M17 6h3v2a3 3 0 01-3 3M12 14v4M8 21h8',
  check: 'M5 12l5 5 9-10',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  warn: 'M12 4l10 17H2zM12 10v5M12 18v.5',
  plus: 'M12 5v14M5 12h14',
  pin: 'M12 21s7-6.5 7-12a7 7 0 10-14 0c0 5.500 7 12 7 12zM12 11a2 2 0 100-4 2 2 0 000 4z',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  close: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// Anything typed by a person goes through esc() before it is shown.
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (selector, root = document) => root.querySelector(selector);

const clock = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;
const hoursText = (m) => `${m / 60} ${m === 60 ? 'hour' : 'hours'}`;
const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const dayText = (iso, options = { weekday: 'short', month: 'short', day: 'numeric' }) => toDate(iso).toLocaleDateString('en-US', options).replace(',', '');
const longDay = (iso) => toDate(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const byTime = (a, b) => a.date.localeCompare(b.date) || a.start - b.start;
const teams = (game) => `${game.home} vs ${game.away}`;
const place = (game) => `${game.venue}, ${game.field}`;

const STATUS = { open: ['plus', 'Open'], offered: ['clock', 'Offered'], confirmed: ['check', 'Confirmed'], conflict: ['warn', 'Conflict'] };
const chip = (status) => `<span class="chip chip-${status}">${icon(STATUS[status][0])}${STATUS[status][1]}</span>`;

// Games where the signed-in referee holds a slot with the given status.
const myGames = (status) => Store.data.games.slice().sort(byTime)
  .flatMap((game) => game.slots.filter((s) => s.ref === ME && s.status === status).map((s) => ({ game, slot: s })));

/* ---------- Sidebar ---------- */
const NAV = {
  assignor: [
    { items: [['Dashboard', 'home'], ['Games', 'cal', '/'], ['Assign', 'whistle', '/?show=open', 'open']] },
    { label: 'People', items: [['Referees', 'users'], ['Clubs & Leagues', 'trophy'], ['Messages', 'chat']] },
    { label: 'Money', items: [['Pay', 'dollar'], ['Reports', 'chart']] },
    { items: [['Settings', 'gear']] },
  ],
  referee: [{ items: [['Home', 'home', '/home', 'offers'], ['Availability', 'cal', '/availability'], ['Pay', 'dollar', '/pay'], ['Inbox', 'chat']] }],
};

function navCounts() {
  return {
    open: Store.data.games.reduce((n, g) => n + g.slots.filter((s) => s.status === 'open').length, 0),
    offers: myGames('offered').length,
  };
}

function renderNav() {
  const sidebar = $('.sidebar');
  const { role, page } = document.body.dataset;
  const counts = navCounts();
  const countLabel = { open: 'open slots', offers: 'offers to answer' };
  const groups = NAV[role].map((group) => {
    const items = group.items.map(([label, glyph, href, count]) => {
      const badge = count && counts[count] ? `<span class="badge" aria-hidden="true">${counts[count]}</span><span class="sr-only">, ${counts[count]} ${countLabel[count]}</span>` : '';
      if (!href) return `<span class="nav-item" aria-disabled="true">${icon(glyph)}<span class="grow">${esc(label)}</span><span class="soon">Soon</span></span>`;
      const current = label === page ? ' aria-current="page"' : '';
      return `<a class="nav-item" href="${href}"${current}>${icon(glyph)}<span class="grow">${esc(label)}</span>${badge}</a>`;
    }).join('');
    return (group.label ? `<div class="nav-label">${group.label}</div>` : '') + items;
  }).join('');
  const open = sidebar.classList.contains('open');
  sidebar.innerHTML = `
    <div class="sidebar-top">
      <a class="brand-lockup" href="${role === 'assignor' ? '/' : '/home'}"><img src="/logo.svg" alt="" width="34" height="34"><span>WHISTLE</span></a>
      <button type="button" class="menu-button" aria-expanded="${open}" aria-controls="nav-body">${icon('menu')}Menu</button>
    </div>
    <nav class="nav-body" id="nav-body" aria-label="Main">${groups}</nav>
    <div class="nav-foot">
      <a class="nav-switch" href="${role === 'assignor' ? '/home' : '/'}">Open ${role === 'assignor' ? 'referee' : 'assignor'} view</a>
      <button type="button" class="nav-reset">Reset sample data</button>
    </div>`;
  $('.menu-button', sidebar).addEventListener('click', (event) => {
    event.currentTarget.setAttribute('aria-expanded', sidebar.classList.toggle('open'));
  });
  $('.nav-reset', sidebar).addEventListener('click', () => {
    if (confirm('Reset all sample data? Your changes on this computer will be removed.')) Store.reset();
  });
}

document.addEventListener('keydown', (event) => {
  const sidebar = $('.sidebar');
  if (event.key !== 'Escape' || !sidebar.classList.contains('open')) return;
  sidebar.classList.remove('open');
  $('.menu-button').setAttribute('aria-expanded', 'false');
  $('.menu-button').focus();
});

/* ---------- Side sheet (Escape closes it and focus stays inside) ---------- */
function openSheet(title, subtitle, body) {
  const sheet = $('#sheet');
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
  // The Close or Cancel button, or a click on the shaded area, closes the sheet.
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
  const wait = () => { clearTimeout(toastTimer); toastTimer = setTimeout(clear, undo ? 8000 : 4000); };
  // The message stays while someone is pointing at it or using it.
  region.onpointerenter = region.onfocusin = () => clearTimeout(toastTimer);
  region.onpointerleave = region.onfocusout = wait;
  $('[data-dismiss]', region).onclick = () => { clear(); $('main').focus(); };
  if (undo) $('[data-undo]', region).onclick = () => { clear(); undo(); };
  wait();
}

// Save, and say so plainly if the browser refuses.
function persist(message, undo) {
  const saved = Store.save();
  renderNav();
  toast(saved ? message : 'This browser blocked saving. Your change will be lost if you leave the page.', undo);
}

renderNav();

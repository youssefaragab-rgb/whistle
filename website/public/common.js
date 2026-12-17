// Small helpers used by every page: icons, safe text, dates and times.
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
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
  plus: 'M12 5v14M5 12h14',
  pin: 'M12 21s7-6.5 7-12a7 7 0 10-14 0c0 5.500 7 12 7 12zM12 11a2 2 0 100-4 2 2 0 000 4z',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  close: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  copy: 'M9 9h11v11H9zM5 15V5h10',
  chev: 'M6 9l6 6 6-6',
  trash: 'M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
};
// Referee ratings, 100 (the assignor's shortlist) to 400 (just starting out). See the Referee rating guide in Files.
const RATINGS = [100, 150, 200, 250, 300, 350, 400];
const ratingText = (rating) => (rating ? String(rating) : 'Not rated');
// A referee's US Soccer license level, lowest to highest.
const REF_LEVELS = ['Grassroots', 'Regional', 'State', 'National', 'Pro', 'FIFA'];
// A row of choice buttons in the same style as the Games filters. Only one can be chosen. Options are [value, label] pairs.
// It is a group of radio buttons underneath, so the keyboard (arrow keys) and screen readers work as they should.
const pills = ({ name, legend, options, value, numeric = false }) => `<fieldset class="pills${numeric ? ' pills-num' : ''}"><legend>${esc(legend)}</legend>${options.map(([v, label]) =>
  `<label class="pill"><input type="radio" name="${esc(name)}" value="${esc(v)}"${String(value ?? '') === String(v) ? ' checked' : ''}><span>${esc(label)}</span></label>`).join('')}</fieldset>`;
/* ---------- Filter dropdowns ----------
   A filter is a small button. Clicking it opens a menu; clicking an option ticks it, clicking it again un-ticks it.
   dd(...)       a list of options (several can be ticked, or just one with single: true)
   ddCustom(...) a menu with its own fields, such as a date range
   The button shows a short summary of what is chosen, and turns blue while something is. */
const CARET = '<svg class="dd-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const dd = ({ name, label, options, values = [], single = false }) => `<div class="dd" data-label="${esc(label)}"${single ? ' data-single' : ''}>
  <button type="button" class="dd-button" aria-haspopup="true" aria-expanded="false">${esc(label)}${CARET}</button>
  <div class="dd-menu" role="group" aria-label="${esc(label)}" hidden>${options.map(([v, text]) =>
    `<label class="dd-option"><input type="checkbox" name="${esc(name)}" value="${esc(v)}"${values.map(String).includes(String(v)) ? ' checked' : ''}><span class="tick" aria-hidden="true"></span><span>${esc(text)}</span></label>`).join('')}</div></div>`;
// For long lists (venues, referees): the menu starts with just a search box. Type to see matches, tick one, and it stays shown
// so it can be un-ticked. Click the same option again to remove it.
const ddSearch = ({ name, label, options, values = [], single = false, placeholder = 'Search' }) => `<div class="dd" data-label="${esc(label)}" data-search${single ? ' data-single' : ''}>
  <button type="button" class="dd-button" aria-haspopup="true" aria-expanded="false">${esc(label)}${CARET}</button>
  <div class="dd-menu" role="group" aria-label="${esc(label)}" hidden>
    <input class="input dd-search" type="search" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off">
    <p class="caption dd-hint"></p>${options.map(([v, text]) =>
    `<label class="dd-option" hidden><input type="checkbox" name="${esc(name)}" value="${esc(v)}"${values.map(String).includes(String(v)) ? ' checked' : ''}><span class="tick" aria-hidden="true"></span><span>${esc(text)}</span></label>`).join('')}</div></div>`;
// Tick-able pill buttons (several at once; click one again to untick it), used inside the Games Filters menu.
const pillChecks = ({ name, legend, options, values = [] }) => `<fieldset class="pills"><legend>${esc(legend)}</legend>${options.map(([v, label]) =>
  `<label class="pill"><input type="checkbox" name="${esc(name)}" value="${esc(v)}"${values.map(String).includes(String(v)) ? ' checked' : ''}><span>${esc(label)}</span></label>`).join('')}</fieldset>`;
// The same for a long list: a search box first, and only the matches (and anything ticked) appear as pills.
const pillSearch = ({ name, legend, options, values = [], single = false, placeholder = 'Search' }) => `<fieldset class="pills pills-search" data-search${single ? ' data-single' : ''}><legend>${esc(legend)}</legend>
  <input class="input dd-search" type="search" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off">
  <p class="caption dd-hint"></p>
  <div class="pill-results">${options.map(([v, text]) =>
    `<label class="pill" hidden><input type="checkbox" name="${esc(name)}" value="${esc(v)}"${values.map(String).includes(String(v)) ? ' checked' : ''}><span>${esc(text)}</span></label>`).join('')}</div></fieldset>`;
const ddCustom = ({ label, content, unit = '' }) => `<div class="dd" data-label="${esc(label)}" data-unit="${esc(unit)}">
  <button type="button" class="dd-button" aria-haspopup="true" aria-expanded="false">${esc(label)}${CARET}</button>
  <div class="dd-menu dd-menu-wide" role="group" aria-label="${esc(label)}" hidden>${content}</div></div>`;

// What the button says: the ticked option, how many are ticked, or the values typed into a custom menu.
function ddRefresh(box) {
  const ticked = [...box.querySelectorAll('.dd-menu input[type=checkbox]:checked')];
  let summary = '';
  if (ticked.length) {
    summary = ticked.length === 1 ? ticked[0].closest('label').innerText.trim() : `${ticked.length} chosen`;
  } else {
    const fields = [...box.querySelectorAll('.dd-menu input:not([type=checkbox]):not(.dd-search)')];
    const show = (input) => {
      if (!input.value) return '';
      if (input.type === 'date') return toDate(input.value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      if (input.type === 'time') { const [h, m] = input.value.split(':').map(Number); return clock(h * 60 + m); }
      return input.value;
    };
    const [first, second] = fields.map(show);
    if (fields.length === 2) summary = first && second ? `${first} – ${second}` : first ? `from ${first}` : second ? `until ${second}` : '';
    else summary = first ? `${first}${box.dataset.unit || ''}` : '';
  }
  box.querySelector('.dd-button').innerHTML = `${esc(box.dataset.label)}${summary ? `<span class="dd-summary">${esc(summary)}</span>` : ''}${CARET}`;
  box.classList.toggle('dd-on', Boolean(summary));
  ddSearchFilter(box);
}
// In a search dropdown only the ticked options and the best few matches are shown.
function ddSearchFilter(box) {
  const input = box.querySelector('.dd-search');
  if (!input) return;
  const query = input.value.trim().toLowerCase();
  let found = 0;
  let listed = 0;
  box.querySelectorAll('.dd-option, .pill').forEach((label) => {
    const ticked = label.querySelector('input').checked;
    const match = Boolean(query) && label.innerText.toLowerCase().includes(query);
    if (match) found += 1;
    let show = ticked;
    if (!ticked && match && listed < 8) { show = true; listed += 1; }
    label.hidden = !show;
  });
  const hint = box.querySelector('.dd-hint');
  hint.textContent = !query ? 'Type to search.' : found ? '' : 'No matches.';
  hint.hidden = Boolean(query) && found > 0;
}
const ddClose = (box) => { box.classList.remove('dd-open'); box.querySelector('.dd-menu').hidden = true; box.querySelector('.dd-button').setAttribute('aria-expanded', 'false'); };
function ddToggle(box) {
  const open = !box.classList.contains('dd-open');
  box.classList.toggle('dd-open', open);
  box.querySelector('.dd-menu').hidden = !open;
  box.querySelector('.dd-button').setAttribute('aria-expanded', String(open));
  const search = box.querySelector('.dd-search');
  if (open && search) search.focus();
}
document.addEventListener('click', (event) => {
  const inside = event.target.closest('.dd');
  document.querySelectorAll('.dd.dd-open').forEach((box) => { if (box !== inside) ddClose(box); });
  const button = event.target.closest('.dd-button');
  if (button) ddToggle(button.closest('.dd'));
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const open = document.querySelector('.dd.dd-open');
  if (open) { ddClose(open); open.querySelector('.dd-button').focus(); event.stopPropagation(); }
}, true);
document.addEventListener('focusin', (event) => {
  document.querySelectorAll('.dd.dd-open').forEach((box) => { if (!box.contains(event.target)) ddClose(box); });
});
// Runs before the page's own handlers (capture), so they see the final state: a "single" menu ticks one option at a time.
['change', 'input'].forEach((type) => document.addEventListener(type, (event) => {
  const box = event.target.closest && event.target.closest('.dd, [data-search]');
  if (!box) return;
  if (type === 'change' && box.hasAttribute('data-single') && event.target.checked) {
    box.querySelectorAll('input[type=checkbox]').forEach((other) => { if (other !== event.target) other.checked = false; });
  }
  if (box.classList.contains('dd')) ddRefresh(box); else ddSearchFilter(box);
}, true));
// After a form is reset or its values are set from code, call this to bring every button up to date.
const ddRefreshAll = (root = document) => {
  root.querySelectorAll('.dd').forEach(ddRefresh);
  root.querySelectorAll('[data-search]:not(.dd)').forEach(ddSearchFilter);
};

// Search, role and date filters for a referee's own games (Home and Pay). Returns the filter object it keeps up to date.
function mountMineFilters(container, { status = false } = {}, onChange) {
  const f = Filters.newMineFilters();
  container.innerHTML = `<form class="filter-bar" novalidate aria-label="Filter your games">
    <label class="sr-only" for="m-query">Search your games</label><input class="input filter-search" id="m-query" name="query" type="search" placeholder="Search teams, venue, level" autocomplete="off">
    <div class="dd-row">
      ${ddCustom({ label: 'Date', content: '<div class="two"><label class="field" for="m-from">From<input class="input" id="m-from" name="dateFrom" type="date"></label><label class="field" for="m-to">To<input class="input" id="m-to" name="dateTo" type="date"></label></div>' })}
      ${dd({ name: 'roles', label: 'Role', options: [['CR', 'Center'], ['AR', 'Assistant']] })}
      ${status ? dd({ name: 'status', label: 'Show', single: true, options: [['offered', 'Offers'], ['confirmed', 'Confirmed']] }) : ''}
      <button type="button" class="btn btn-ghost" data-clear-mine>Clear</button>
    </div><span class="caption" id="mine-count" role="status"></span></form>`;
  const form = container.querySelector('form');
  const update = () => {
    f.query = form.elements.query.value;
    f.dateFrom = form.elements.dateFrom.value;
    f.dateTo = form.elements.dateTo.value;
    f.roles = [...form.querySelectorAll('input[name=roles]:checked')].map((i) => i.value);
    f.status = (form.querySelector('input[name=status]:checked') || { value: 'all' }).value;
    onChange(f);
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('click', (event) => { if (event.target.closest('[data-clear-mine]')) { form.reset(); ddRefreshAll(form); update(); } });
  return f;
}
const FIT_TEXT = { fit: 'Good fit', stretch: 'Stretch', no: 'Not suited', unrated: 'Not rated' };
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// Anything typed by a person goes through esc() before it is shown on a page.
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (selector, root = document) => root.querySelector(selector);

const clock = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;
const hoursText = (m) => `${m / 60} ${m === 60 ? 'hour' : 'hours'}`;
const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const dayText = (iso) => toDate(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');
const longDay = (iso) => toDate(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const byTime = (a, b) => a.date.localeCompare(b.date) || a.start - b.start;
const teams = (game) => `${game.home} vs ${game.away}`;
// An address that opens a small choice: Google Maps or Apple Maps. Whistle does not draw routes; the person's own map app does.
const addressLink = (address, text) => (address ? `<button type="button" class="link-button" data-map="${esc(address)}" aria-haspopup="dialog">${esc(text === undefined ? address : text)}</button>` : '');
function openMapChoice(address) {
  let box = document.getElementById('map-choice');
  if (!box) {
    box = document.createElement('dialog');
    box.id = 'map-choice';
    box.className = 'map-choice';
    box.setAttribute('aria-labelledby', 'map-choice-title');
    document.body.appendChild(box);
    box.addEventListener('click', (event) => { if (event.target === box || event.target.closest('[data-map-close]')) box.close(); });
  }
  const q = encodeURIComponent(address);
  box.innerHTML = `<div class="stack"><h2 id="map-choice-title">Open in maps</h2><p>${esc(address)}</p>
    <a class="btn btn-primary" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener" data-map-close>${icon('pin')}Google Maps<span class="sr-only"> (opens in a new tab)</span></a>
    <a class="btn btn-secondary" href="https://maps.apple.com/?q=${q}" target="_blank" rel="noopener" data-map-close>${icon('pin')}Apple Maps<span class="sr-only"> (opens in a new tab)</span></a>
    <button type="button" class="btn btn-ghost" data-map-close>Cancel</button></div>`;
  box.showModal();
}
document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-map]');
  if (trigger) openMapChoice(trigger.dataset.map);
});
// Distances are straight-line miles from the referee's home to the park, found from the saved addresses.
// Whole miles, standard rounding: 9.6 shows as 10, 9.4 as 9. (The drive-time estimate still uses the exact distance.)
const milesText = (m) => (m === null || m === undefined ? '' : `${Math.round(m)} mi`);
const SPOT_HELP = { none: 'No address has been added yet.', unlocated: 'This address could not be found on the map. Check the street, city and state, then save it again.' };
// Draws one referee's closest parks into `holder`, nearest first.
async function loadClosestParks(refId, holder, { limit = 6 } = {}) {
  holder.innerHTML = '<p class="caption">Finding the closest parks...</p>';
  let data;
  try { data = await api.get(`/api/referees/${refId}/venues`); } catch (error) { holder.innerHTML = `<p class="error">${esc(error.message)}</p>`; return; }
  if (data.spot !== 'ok') { holder.innerHTML = `<p class="muted">${esc(SPOT_HELP[data.spot])}</p>`; return; }
  const shown = data.venues.slice(0, limit);
  holder.innerHTML = (shown.length
    ? `<ul class="people">${shown.map((v) => `<li class="person"><div><strong>${esc(v.name)}</strong><div class="caption">${addressLink(v.address)}${v.upcoming ? ` · ${v.upcoming} upcoming ${v.upcoming === 1 ? 'game' : 'games'}` : ''}</div></div><strong class="num">${milesText(v.miles)}</strong></li>`).join('')}</ul>`
    : '<p class="muted">No park has an address yet. Add park addresses in Settings.</p>')
    + (data.venues.length > limit ? `<p class="caption">Showing the ${limit} closest of ${data.venues.length} parks.</p>` : '')
    + (data.withoutAddress && shown.length ? `<p class="caption">${data.withoutAddress} ${data.withoutAddress === 1 ? 'park has' : 'parks have'} no address yet, so ${data.withoutAddress === 1 ? 'it is' : 'they are'} not listed. Add them in Settings.</p>` : '');
}
const place = (game) => [game.venue, game.field].filter(Boolean).join(', ');

const STATUS = { open: ['plus', 'Open'], offered: ['clock', 'Offered'], confirmed: ['check', 'Confirmed'], conflict: ['warn', 'Conflict'] };
const chip = (status) => `<span class="chip chip-${status}">${icon(STATUS[status][0])}${STATUS[status][1]}</span>`;

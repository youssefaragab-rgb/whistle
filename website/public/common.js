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
  plus: 'M12 5v14M5 12h14',
  pin: 'M12 21s7-6.5 7-12a7 7 0 10-14 0c0 5.500 7 12 7 12zM12 11a2 2 0 100-4 2 2 0 000 4z',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  close: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  copy: 'M9 9h11v11H9zM5 15V5h10',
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
// Like pills(), but several can be ticked at once. `values` are the ones ticked now (as text).
const pillChecks = ({ name, legend, options, values = [], scroll = false }) => `<fieldset class="pills${scroll ? ' pills-scroll' : ''}"><legend>${esc(legend)}</legend>${options.map(([v, label]) =>
  `<label class="pill"><input type="checkbox" name="${esc(name)}" value="${esc(v)}"${values.includes(String(v)) ? ' checked' : ''}><span>${esc(label)}</span></label>`).join('')}</fieldset>`;
// Search, role and date filters for a referee's own games (Home and Pay). Returns the filter object it keeps up to date.
function mountMineFilters(container, { status = false } = {}, onChange) {
  const f = Filters.newMineFilters();
  container.innerHTML = `<form class="card filter-panel" novalidate aria-label="Filter your games"><div class="filter-grid">
    <label class="field" for="m-query">Search<input class="input" id="m-query" name="query" type="search" placeholder="Teams, venue, level" autocomplete="off"></label>
    <div class="two"><label class="field" for="m-from">From date<input class="input" id="m-from" name="dateFrom" type="date"></label>
      <label class="field" for="m-to">To date<input class="input" id="m-to" name="dateTo" type="date"></label></div>
    ${pillChecks({ name: 'roles', legend: 'Your role', values: [], options: [['CR', 'Center'], ['AR', 'Assistant']] })}
    ${status ? pills({ name: 'status', legend: 'Show', value: 'all', options: [['all', 'All'], ['offered', 'Offers'], ['confirmed', 'Confirmed']] }) : ''}
    </div><div class="row"><button type="button" class="btn btn-secondary" data-clear-mine>Clear filters</button><span class="caption" id="mine-count" role="status"></span></div></form>`;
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
  form.addEventListener('click', (event) => { if (event.target.closest('[data-clear-mine]')) { form.reset(); update(); } });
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
const place = (game) => [game.venue, game.field].filter(Boolean).join(', ');

const STATUS = { open: ['plus', 'Open'], offered: ['clock', 'Offered'], confirmed: ['check', 'Confirmed'], conflict: ['warn', 'Conflict'] };
const chip = (status) => `<span class="chip chip-${status}">${icon(STATUS[status][0])}${STATUS[status][1]}</span>`;

// Referee: month calendar for availability, saved on the server.
const LABEL = { all: 'All day', partial: 'Partial', out: 'Not available' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const today = new Date();
const month = { year: today.getFullYear(), index: today.getMonth() };
let days = {}; // date -> { status, from, to } for the calendar being edited (all clubs, or one club)
let base = {}; // when one club's calendar is open: what the all-clubs calendar says, which that club uses for days it has not set
let clubs = []; // the leagues this referee works for
let scope = 0; // 0 = all my clubs, otherwise the id of one club
let confirmed = []; // my confirmed games, so a change can warn about them
let gameLength = 90; // minutes per game, set by the league's assignor

const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const shortHours = (day) => (day.status === 'all' ? 'All' : day.status === 'out' ? 'Off' : `${(day.to - day.from) / 60}h`);

function describe(day) {
  if (!day) return 'nothing set';
  if (day.status !== 'partial') return LABEL[day.status];
  return `Partial, ${clock(day.from)} to ${clock(day.to)}, ${hoursText(day.to - day.from)}`;
}

async function load() {
  const [availability, mine, league] = await Promise.all([api.get(`/api/availability?scope=${scope}`), api.get('/api/my/games'), api.get('/api/settings')]);
  gameLength = league.settings.gameLength;
  days = Object.fromEntries(availability.days.map((d) => [d.date, d]));
  base = Object.fromEntries(availability.base.map((d) => [d.date, d]));
  clubs = availability.clubs;
  confirmed = mine.games.filter((g) => g.slots[0].status === 'confirmed' && !g.cancelled);
  renderScope();
  render();
}

const scopeName = () => (scope ? `Only ${(clubs.find((c) => c.id === scope) || { name: 'this club' }).name}` : 'All my clubs');

// Only referees who work for more than one club see this: choose whether the calendar below is for every club (the default) or one.
function renderScope() {
  const bar = $('#scope-bar');
  bar.hidden = clubs.length < 2;
  if (clubs.length < 2) return;
  bar.innerHTML = `${pills({ name: 'scope', legend: 'Set availability for', value: String(scope), options: [['0', 'All my clubs'], ...clubs.map((c) => [String(c.id), `Only ${c.name}`])] })}
    <p class="caption">${scope ? `Days you set here apply to ${esc(scopeName().replace('Only ', ''))} only and replace what you set for all clubs on those days. Faded days come from your all-clubs calendar.`
      : 'What you set here applies to every club you work for, so you only enter it once. Pick one club above to set days for that club alone.'}</p>`;
}

function render() {
  const { year, index } = month;
  $('#month').textContent = new Date(year, index, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const lead = (new Date(year, index, 1).getDay() + 6) % 7; // weeks start on Monday
  const total = new Date(year, index + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((lead + total) / 7) * 7 }, (_, i) => {
    const n = i - lead + 1;
    if (n < 1 || n > total) return '<div class="blank"></div>';
    const key = iso(year, index, n);
    const own = days[key];
    const inherited = !own && scope ? base[key] : null;
    const day = own || inherited;
    // An empty day shows only its date.
    const inside = !day ? '' : `<b class="long">${LABEL[day.status]}</b>${day.status === 'partial'
      ? `<span class="long">${clock(day.from)} – ${clock(day.to)}</span><span class="long">${hoursText(day.to - day.from)}</span>` : ''}<span class="short" aria-hidden="true">${shortHours(day)}</span>`;
    return `<button type="button" class="day${day ? ` day-${day.status}` : ''}${inherited ? ' day-inherited' : ''}" data-day="${key}" data-key="day-${key}" aria-haspopup="dialog" aria-label="${longDay(key)}: ${describe(day)}${inherited ? ' (from all your clubs)' : ''}"><b class="date">${n}</b>${inside}</button>`;
  });
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(`<div class="week">${cells.slice(i, i + 7).join('')}</div>`);
  $('#calendar').innerHTML = `<div class="week weekdays" aria-hidden="true">${WEEKDAYS.map((d) => `<div>${d}</div>`).join('')}</div>${weeks.join('')}`;
}

function edit(key) {
  const current = days[key];
  const draft = { status: current?.status || '', from: current?.from ?? 540, to: current?.to ?? 1020 };
  const options = (first, last, chosen) => Array.from({ length: (last - first) / 30 + 1 }, (_, i) => first + i * 30)
    .map((m) => `<option value="${m}"${m === chosen ? ' selected' : ''}>${clock(m)}</option>`).join('');
  const choice = (value, label) => `<label class="choice choice-${value}"><input type="radio" name="status" value="${value}"${draft.status === value ? ' checked' : ''}>${label}</label>`;
  const booked = confirmed.filter((g) => g.date === key).sort(byTime);

  const sheet = openSheet(longDay(key), `Set your availability for this day. Applies to: ${scopeName()}.`, `
    <form class="stack grow" novalidate>
      ${scope && base[key] && !current ? `<p class="caption">Right now this club uses your all-clubs setting: ${esc(describe(base[key]))}.</p>` : ''}
      ${booked.map((g) => `<p class="caption"><strong>Confirmed game:</strong> ${clock(g.start)}, ${esc(teams(g))}</p>`).join('')}
      <fieldset class="choices"><legend>Availability</legend>${choice('all', 'Available all day')}${choice('partial', 'Partially available')}${choice('out', 'Not available')}</fieldset>
      <div id="times" class="stack">
        <div class="two">
          <label class="field" for="from">From<select class="input" id="from">${options(360, 1290, draft.from)}</select></label>
          <label class="field" for="to">To<select class="input" id="to"></select></label>
        </div>
        <p id="length" aria-live="polite"><b></b></p>
      </div>
      <p id="warning" class="error" role="status"></p>
      <p id="choose" class="error" role="alert"></p>
      <div class="sheet-actions">
        ${current ? '<button type="button" class="btn btn-ghost" id="clear">Clear day</button>' : '<button type="button" class="btn btn-secondary" data-close>Cancel</button>'}
        <button type="submit" class="btn btn-cta btn-block">Save availability</button>
      </div>
    </form>`);
  sheet.onclick = null;

  const update = () => {
    $('#times', sheet).hidden = draft.status !== 'partial';
    if (draft.to <= draft.from) draft.to = Math.min(draft.from + 60, 1320);
    $('#to', sheet).innerHTML = options(draft.from + 30, 1320, draft.to);
    $('#length b', sheet).textContent = `Available for ${hoursText(draft.to - draft.from)}`;
    const missed = booked.some((g) => draft.status === 'out' || (draft.status === 'partial' && (g.start < draft.from || g.start + (g.length ?? gameLength) > draft.to)));
    $('#warning', sheet).textContent = missed ? 'Heads up: this does not cover your confirmed game. Saving will not cancel it, so tell your assignor.' : '';
  };
  sheet.querySelectorAll('input[name="status"]').forEach((radio) => radio.addEventListener('change', () => {
    draft.status = radio.value;
    $('#choose', sheet).textContent = '';
    update();
  }));
  $('#from', sheet).addEventListener('change', (e) => { draft.from = Number(e.target.value); update(); });
  $('#to', sheet).addEventListener('change', (e) => { draft.to = Number(e.target.value); update(); });

  // Saves a value for the day (or clears it) and offers an Undo that puts back what was there before.
  const store = (value) => (value
    ? api.put(`/api/availability/${key}`, { ...(value.status === 'partial' ? { status: 'partial', from: value.from, to: value.to } : { status: value.status }), ...(scope ? { scope } : {}) })
    : api.del(`/api/availability/${key}${scope ? `?scope=${scope}` : ''}`));
  const commit = async (button, value, message) => {
    await busy(button, async () => {
      try {
        await store(value);
      } catch (error) {
        return $('#choose', sheet).textContent = error.message;
      }
      sheet.close();
      if (value) days[key] = { date: key, ...value }; else delete days[key];
      render();
      focusKey(`day-${key}`);
      toast(message, async () => {
        try { await store(current); } catch (error) { return fail(error); }
        if (current) days[key] = current; else delete days[key];
        render();
        focusKey(`day-${key}`);
      });
    });
  };
  $('#clear', sheet)?.addEventListener('click', (event) => commit(event.currentTarget, null, `Cleared ${dayText(key)}.`));
  $('form', sheet).addEventListener('submit', (event) => {
    event.preventDefault();
    if (!draft.status) {
      $('#choose', sheet).textContent = 'Choose an availability option first.';
      $('input[name="status"]', sheet).focus();
      return;
    }
    commit($('[type=submit]', sheet), draft.status === 'partial' ? { status: 'partial', from: draft.from, to: draft.to } : { status: draft.status }, `Availability saved for ${dayText(key)}.`);
  });
  update();
}

function step(by) {
  const next = new Date(month.year, month.index + by, 1);
  month.year = next.getFullYear();
  month.index = next.getMonth();
  render();
}

function main() {
  $('#scope-bar').addEventListener('change', (event) => {
    if (event.target.name !== 'scope') return;
    scope = Number(event.target.value);
    load().catch(fail);
  });
  $('#previous').addEventListener('click', () => step(-1));
  $('#next-month').addEventListener('click', () => step(1));
  $('#calendar').addEventListener('click', (event) => {
    const day = event.target.closest('[data-day]');
    if (day) edit(day.dataset.day);
  });
  return load();
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

// Filtering for every list in the app. These are plain functions that take the data and a filter object and return what matches,
// so they can be tested without a browser. The pages only collect what the person chose and draw the result.
// An empty filter (no dates, no ticked boxes, "all") means "do not filter by that".
(function (root) {
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const minutes = (hhmm) => { if (!/^\d{1,2}:\d{2}$/.test(hhmm || '')) return null; const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
  const has = (list, value) => !list.length || list.includes(String(value));
  const text = (...parts) => parts.filter((p) => p !== null && p !== undefined).join(' ').toLowerCase();
  const dayOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };

  // What a game's level text says: the age (the number after U), the gender and whether it is a top league.
  function gameTraits(game) {
    const level = String(game.level || '');
    const age = level.match(/\bU[- ]?(\d{1,2})\b/i);
    let gender = 'Not stated';
    if (/\b(girls?|women|womens|women's)\b/i.test(level)) gender = 'Girls';
    else if (/\b(boys?|men|mens|men's)\b/i.test(level)) gender = 'Boys';
    else if (/\b(co-?ed|mixed)\b/i.test(level)) gender = 'Coed';
    return { age: age ? Number(age[1]) : null, gender, top: /\b(n1|mls[ -]?next|ecnl(-?rl)?|top|elite)\b/i.test(level) };
  }

  /* ---------- games (assignor) ---------- */
  const newGameFilters = () => ({ status: 'all', query: '', dateFrom: '', dateTo: '', timeFrom: '', timeTo: '', days: [], venues: [], ages: [], genders: [], tiers: [],
    presets: [], staffing: [], referee: '', maxMiles: '' });

  // Staffing choices. A game matches when it fits ANY of the ticked ones.
  function matchesStaffing(game, kind) {
    const open = game.slots.filter((s) => s.status === 'open');
    if (kind === 'needs') return open.length > 0;
    if (kind === 'center') return open.some((s) => s.role === 'CR');
    if (kind === 'assistant') return open.some((s) => s.role !== 'CR');
    if (kind === 'full') return open.length === 0;
    if (kind === 'empty') return open.length === game.slots.length;
    return false;
  }

  // A slot counts as a conflict when the server found a clash; otherwise by its own status.
  const slotMatches = (slot, status) => (status === 'conflict' ? Boolean(slot.conflict) : slot.status === status);

  function filterGames(games, f) {
    const query = (f.query || '').trim().toLowerCase();
    const from = minutes(f.timeFrom);
    const to = minutes(f.timeTo);
    const maxMiles = f.maxMiles === '' || f.maxMiles === null || f.maxMiles === undefined ? null : Number(f.maxMiles);
    return games.filter((game) => {
      const traits = gameTraits(game);
      if (f.status && f.status !== 'all' && !game.slots.some((s) => slotMatches(s, f.status))) return false;
      if (query && !text(game.home, game.away, game.venue, game.field, game.level, game.preset && game.preset.name, ...game.slots.map((s) => s.ref && s.ref.name)).includes(query)) return false;
      if (f.dateFrom && game.date < f.dateFrom) return false;
      if (f.dateTo && game.date > f.dateTo) return false;
      if (from !== null && game.start < from) return false;
      if (to !== null && game.start > to) return false;
      if (f.days.length && !f.days.includes(String(dayOf(game.date)))) return false;
      if (!has(f.venues, game.venue)) return false;
      if (!has(f.ages, traits.age === null ? 'none' : traits.age)) return false;
      if (!has(f.genders, traits.gender)) return false;
      if (!has(f.tiers, traits.top ? 'top' : 'standard')) return false;
      if (!has(f.presets, game.preset ? game.preset.id : 'default')) return false;
      if (f.staffing.length && !f.staffing.some((kind) => matchesStaffing(game, kind))) return false;
      if (f.referee && !game.slots.some((s) => s.ref && String(s.ref.id) === String(f.referee))) return false;
      if (maxMiles !== null && !(game.miles !== null && game.miles !== undefined && game.miles <= maxMiles)) return false;
      return true;
    });
  }

  // The chips shown above the list for everything ticked in the filter panel (not the status chips or the search box).
  // ctx: { presetName(id), refereeName(id) }
  function activeGameFilters(f, ctx = {}) {
    const chips = [];
    const add = (key, value, label) => chips.push({ key, value: String(value), label });
    if (f.dateFrom) add('dateFrom', f.dateFrom, `From ${f.dateFrom}`);
    if (f.dateTo) add('dateTo', f.dateTo, `Until ${f.dateTo}`);
    if (f.timeFrom) add('timeFrom', f.timeFrom, `Starts after ${f.timeFrom}`);
    if (f.timeTo) add('timeTo', f.timeTo, `Starts before ${f.timeTo}`);
    f.days.forEach((d) => add('days', d, DAYS[Number(d)]));
    f.venues.forEach((v) => add('venues', v, v));
    f.ages.forEach((a) => add('ages', a, a === 'none' ? 'No age' : `U${a}`));
    f.genders.forEach((g) => add('genders', g, g));
    f.tiers.forEach((t) => add('tiers', t, t === 'top' ? 'Top league' : 'Standard level'));
    f.presets.forEach((p) => add('presets', p, p === 'default' ? 'Default preset' : (ctx.presetName ? ctx.presetName(p) : `Preset ${p}`)));
    f.staffing.forEach((k) => add('staffing', k, { needs: 'Needs referees', center: 'Needs a Center', assistant: 'Needs an assistant', full: 'Fully staffed', empty: 'No one assigned' }[k]));
    if (f.referee) add('referee', f.referee, `Referee: ${ctx.refereeName ? ctx.refereeName(f.referee) : f.referee}`);
    if (f.maxMiles !== '' && f.maxMiles !== null && f.maxMiles !== undefined) add('maxMiles', f.maxMiles, `Within ${f.maxMiles} miles`);
    return chips;
  }

  // Removes one chip's filter. Returns a new filter object.
  function withoutGameFilter(f, key, value) {
    const next = { ...f };
    if (Array.isArray(f[key])) next[key] = f[key].filter((v) => v !== String(value));
    else next[key] = '';
    return next;
  }

  /* ---------- referees (assignor) ---------- */
  const newRefereeFilters = () => ({ query: '', status: 'all', ratings: [], levels: [], ussf: 'all', holds: 'all' });

  function filterReferees(referees, f) {
    const query = (f.query || '').trim().toLowerCase();
    return referees.filter((r) => {
      if (query && !text(r.name, r.email, r.phone, r.address, r.ussfId, r.level).includes(query)) return false;
      if (f.status === 'active' && !r.active) return false;
      if (f.status === 'inactive' && r.active) return false;
      if (!has(f.ratings, r.rating ? r.rating : 'none')) return false;
      if (!has(f.levels, r.level ? r.level : 'none')) return false;
      if (f.ussf === 'checked' && !r.ussfCheckedAt) return false;
      if (f.ussf === 'unchecked' && !(r.ussfId && !r.ussfCheckedAt)) return false;
      if (f.ussf === 'none' && r.ussfId) return false;
      if (f.holds === 'has' && !(r.holds > 0)) return false;
      if (f.holds === 'none' && r.holds > 0) return false;
      return true;
    });
  }

  /* ---------- the Assign list (assignor) ---------- */
  const newCandidateFilters = () => ({ query: '', freeOnly: false, fits: [], ratings: [], levels: [] });

  function filterCandidates(candidates, f) {
    const query = (f.query || '').trim().toLowerCase();
    return candidates.filter((c) => {
      if (query && !text(c.name, c.level).includes(query)) return false;
      if (f.freeOnly && c.reason) return false;
      if (!has(f.fits, c.fit)) return false;
      if (!has(f.ratings, c.rating ? c.rating : 'none')) return false;
      if (!has(f.levels, c.level ? c.level : 'none')) return false;
      return true;
    });
  }

  /* ---------- Suggest assignments (assignor) ---------- */
  const newPickFilters = () => ({ query: '', roles: [], dateFrom: '', dateTo: '' });

  function filterPicks(picks, f) {
    const query = (f.query || '').trim().toLowerCase();
    return picks.filter((p) => {
      if (query && !text(p.name, p.home, p.away, p.venue, p.level).includes(query)) return false;
      if (f.roles.length && !f.roles.includes(p.role === 'CR' ? 'CR' : 'AR')) return false;
      if (f.dateFrom && p.date < f.dateFrom) return false;
      if (f.dateTo && p.date > f.dateTo) return false;
      return true;
    });
  }

  /* ---------- a referee's upcoming games (assignor pop-up) ---------- */
  const newUpcomingFilters = () => ({ status: 'all', dateFrom: '', dateTo: '' });
  const filterUpcoming = (list, f) => list.filter((a) => (f.status === 'all' || a.status === f.status) && (!f.dateFrom || a.date >= f.dateFrom) && (!f.dateTo || a.date <= f.dateTo));

  /* ---------- import review (assignor) ---------- */
  const filterImportRows = (rows, status) => (status === 'all' ? rows : rows.filter((r) => r.status === status));

  /* ---------- a referee's own games (Home and Pay) ---------- */
  // items are { game, slot }
  const newMineFilters = () => ({ query: '', status: 'all', roles: [], dateFrom: '', dateTo: '' });

  function filterMine(items, f) {
    const query = (f.query || '').trim().toLowerCase();
    return items.filter(({ game, slot }) => {
      if (query && !text(game.home, game.away, game.venue, game.field, game.level).includes(query)) return false;
      if (f.status !== 'all' && slot.status !== f.status) return false;
      if (f.roles.length && !f.roles.includes(slot.role === 'CR' ? 'CR' : 'AR')) return false;
      if (f.dateFrom && game.date < f.dateFrom) return false;
      if (f.dateTo && game.date > f.dateTo) return false;
      return true;
    });
  }

  /* ---------- Files and presets (assignor) ---------- */
  const filterByName = (list, query, field = 'name') => {
    const q = (query || '').trim().toLowerCase();
    return q ? list.filter((item) => String(item[field]).toLowerCase().includes(q)) : list;
  };

  const api = { DAYS, minutes, gameTraits, newGameFilters, filterGames, activeGameFilters, withoutGameFilter, newRefereeFilters, filterReferees,
    newCandidateFilters, filterCandidates, newPickFilters, filterPicks, newUpcomingFilters, filterUpcoming, filterImportRows, newMineFilters, filterMine, filterByName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Filters = api;
}(typeof self !== 'undefined' ? self : this));

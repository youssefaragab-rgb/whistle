// Referee: Pay page. Pay tracking is not built yet, so this shows only real numbers:
// the fees for games the referee has confirmed. The filters above change the list and the totals.
async function main() {
  const { games, clubs } = await api.get('/api/my/games');
  const all = games.filter((g) => g.slots[0].status === 'confirmed' && !g.cancelled).sort(byTime).map((game) => ({ game, slot: game.slots[0] }));

  const draw = (f) => {
    const rows = Filters.filterMine(all, f);
    const total = rows.reduce((sum, x) => sum + x.slot.fee, 0);
    const filtered = rows.length !== all.length;
    $('#stats').innerHTML = `<div class="card stat stat-teal"><strong class="num">$${total}</strong><span>${filtered ? 'Fees for the games shown' : 'Fees for confirmed games'}</span></div>
      <div class="card stat stat-blue"><strong class="num">${rows.length}</strong><span>${rows.length === 1 ? 'Confirmed game' : 'Confirmed games'}</span></div>`;
    $('#rows').innerHTML = rows.map(({ game, slot }) => `<tr>
      <th scope="row">${esc(teams(game))}${clubs.length > 1 ? `<div class="caption">${esc(game.club)}</div>` : ''}</th><td>${dayText(game.date)}</td><td>${slot.role}</td>
      <td><span class="chip chip-confirmed">${icon('check')}Confirmed</span></td>
      <td class="right num fee-cell"><b>$${slot.fee}</b></td></tr>`).join('');
    if ($('#mine-count')) $('#mine-count').textContent = `Showing ${rows.length} of ${all.length} confirmed games`;
    $('#empty').hidden = all.length > 0;
    $('#table').hidden = rows.length === 0;
    $('#none-match').hidden = !(all.length > 0 && rows.length === 0);
  };
  const filters = mountMineFilters($('#mine-bar'), {}, draw);
  draw(filters);
  $('#mine-bar').hidden = all.length === 0;
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

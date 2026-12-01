// Referee: Pay page. Pay tracking is not built yet, so this shows only real numbers:
// the fees for games the referee has confirmed.
async function main() {
  const { games } = await api.get('/api/my/games');
  const rows = games.filter((g) => g.slots[0].status === 'confirmed').sort(byTime);
  const total = rows.reduce((sum, g) => sum + g.slots[0].fee, 0);

  $('#stats').innerHTML = `<div class="card stat stat-teal"><strong class="num">$${total}</strong><span>Fees for confirmed games</span></div>
    <div class="card stat stat-blue"><strong class="num">${rows.length}</strong><span>${rows.length === 1 ? 'Confirmed game' : 'Confirmed games'}</span></div>`;
  $('#rows').innerHTML = rows.map((g) => `<tr>
    <th scope="row">${esc(teams(g))}</th><td>${dayText(g.date)}</td><td>${g.slots[0].role}</td>
    <td><span class="chip chip-confirmed">${icon('check')}Confirmed</span></td>
    <td class="right num fee-cell"><b>$${g.slots[0].fee}</b></td></tr>`).join('');
  $('#empty').hidden = rows.length > 0;
  $('#table').hidden = rows.length === 0;
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

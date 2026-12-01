// Referee: Pay page (sample records).
const PAYMENTS = [
  { game: 'Sac Rush vs Folsom FC', date: '2026-11-21', role: 'CR', fee: 85, status: 'pending' },
  { game: 'Stockton Heat vs Davis Storm', date: '2026-11-22', role: 'AR1', fee: 60, status: 'pending' },
  { game: 'Placer United vs Natomas FC', date: '2026-11-14', role: 'CR', fee: 85, status: 'paid' },
  { game: 'Roseville SC vs Lodi United', date: '2026-11-07', role: 'AR2', fee: 70, status: 'paid' },
];
const MILES = 132;
let filter = 'all';
const total = (status) => PAYMENTS.filter((p) => p.status === status).reduce((sum, p) => sum + p.fee, 0);

function render() {
  $('#stats').innerHTML = [[`$${total('paid')}`, 'Paid', 'stat-teal'], [`$${total('pending')}`, 'Pending', 'stat-blue'], [`${MILES} mi`, 'Mileage this month', 'stat-navy']]
    .map(([value, label, tone]) => `<div class="card stat ${tone}"><strong class="num">${value}</strong><span>${label}</span></div>`).join('');
  $('#filters').innerHTML = [['all', 'All games'], ['pending', 'Pending'], ['paid', 'Paid']]
    .map(([key, label]) => `<button type="button" class="filter" aria-pressed="${filter === key}" data-filter="${key}" data-key="filter-${key}">${label}</button>`).join('');
  const rows = PAYMENTS.filter((p) => filter === 'all' || p.status === filter).sort((a, b) => b.date.localeCompare(a.date));
  $('#rows').innerHTML = rows.map((p) => `<tr>
    <th scope="row">${esc(p.game)}</th><td>${dayText(p.date)}</td><td>${p.role}</td>
    <td><span class="chip chip-${p.status === 'paid' ? 'confirmed' : 'offered'}">${icon(p.status === 'paid' ? 'check' : 'clock')}${p.status === 'paid' ? 'Paid' : 'Pending'}</span></td>
    <td class="right num fee-cell"><b>$${p.fee}</b></td></tr>`).join('');
  $('#result-count').textContent = `${rows.length} ${rows.length === 1 ? 'game' : 'games'} shown`;
}

$('#filters').addEventListener('click', (event) => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  filter = button.dataset.filter;
  render();
  focusKey(`filter-${filter}`);
});
render();

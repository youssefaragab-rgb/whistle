// Referee: Home page.
const mapLink = (game) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${game.venue}, Sacramento CA`)}`;

function render() {
  const confirmed = myGames('confirmed');
  const offers = myGames('offered');
  $('#greeting').textContent = offers.length
    ? `Hi Youssef, you have ${offers.length} ${offers.length === 1 ? 'offer' : 'offers'} to answer.`
    : "Hi Youssef, you're all caught up.";

  const next = confirmed[0];
  $('#next').innerHTML = next
    ? `<div class="next-game">
        <div class="row"><span class="chip chip-confirmed">${icon('check')}Confirmed</span></div>
        <div class="game-time num">${dayText(next.game.date)}, ${clock(next.game.start)}</div>
        <h3>${esc(teams(next.game))}</h3>
        <div>${esc(next.game.level)} · ${esc(place(next.game))}</div>
        <div>$${FEES[next.slot.role]} as ${next.slot.role}${next.game.miles ? ` · ${next.game.miles} mi` : ''}</div>
        <a class="btn btn-secondary" href="${mapLink(next.game)}" target="_blank" rel="noopener">${icon('pin')}Directions<span class="sr-only"> (opens Google Maps in a new tab)</span></a>
      </div>`
    : '<div class="card empty"><h3>No confirmed games yet</h3><p class="muted">Accept an offer and it shows here.</p></div>';

  $('#later').innerHTML = confirmed.length > 1
    ? `<h2>Also confirmed</h2>${confirmed.slice(1).map(({ game, slot: s }) => `<div class="card offer"><div class="offer-top"><div><h3>${dayText(game.date)}, ${clock(game.start)}</h3><div>${esc(teams(game))}</div><div class="caption">${s.role} · ${esc(place(game))}</div></div>${chip('confirmed')}</div></div>`).join('')}`
    : '';

  $('#offer-count').textContent = offers.length;
  $('#offer-count').hidden = !offers.length;
  $('#offers').innerHTML = offers.length
    ? offers.map(({ game, slot: s }) => `<article class="card offer" data-offer="${game.id}:${s.role}">
        <div class="offer-top">
          <div><div class="game-time num">${dayText(game.date)}, ${clock(game.start)}</div><h3>${esc(teams(game))}</h3>
            <div class="caption">${esc(game.level)} · ${esc(place(game))} · ${s.role}</div></div>
          <div class="fee num">$${FEES[s.role]}</div>
        </div>
        <div class="row">
          <button type="button" class="btn btn-cta btn-block" data-answer="accept" data-key="accept-${game.id}">Accept<span class="sr-only"> ${esc(teams(game))}</span></button>
          <button type="button" class="btn btn-secondary btn-block" data-answer="decline">Decline<span class="sr-only"> ${esc(teams(game))}</span></button>
        </div>
      </article>`).join('')
    : '<div class="card empty"><h3>No offers waiting</h3><p class="muted">New offers from your assignor show up here.</p><a class="btn btn-primary" href="/availability">Update availability</a></div>';
}

$('#offers').addEventListener('click', (event) => {
  const button = event.target.closest('[data-answer]');
  if (!button) return;
  const [id, role] = button.closest('[data-offer]').dataset.offer.split(':');
  const game = Store.data.games.find((g) => g.id === Number(id));
  const target = game.slots.find((s) => s.role === role);
  const before = { ...target };
  const accepted = button.dataset.answer === 'accept';
  Object.assign(target, accepted ? { status: 'confirmed' } : { ref: '', status: 'open' });
  render();
  persist(accepted ? `Accepted: ${teams(game)}.` : `Declined: ${teams(game)}.`, () => {
    Object.assign(target, before);
    Store.save(); render(); renderNav(); focusKey(`accept-${game.id}`);
  });
  const nextOffer = $('#offers [data-answer="accept"]');
  (nextOffer || $('main')).focus();
});
render();

// Referee: Home page.
let mine = []; // { game, slot } for each game this referee has an offer or confirmation for
// Directions open a choice of Google Maps or Apple Maps, using the park's street address when it is known.
const mapTarget = (game) => game.venueAddress || game.venue;

let multiClub = false; // true when this referee works for more than one club, so each game says which
const where = (game) => [place(game), multiClub ? game.club : ''].filter(Boolean).join(' · ');

async function load() {
  const { games, clubs } = await api.get('/api/my/games');
  multiClub = clubs.length > 1;
  mine = games.map((game) => ({ game, slot: game.slots[0] })).sort((a, b) => byTime(a.game, b.game));
  render();
}

let mineF = null; // the filters above the lists

function render() {
  const visible = mineF ? Filters.filterMine(mine, mineF) : mine;
  const confirmed = visible.filter((x) => x.slot.status === 'confirmed');
  const offers = visible.filter((x) => x.slot.status === 'offered');
  const allOffers = mine.filter((x) => x.slot.status === 'offered').length; // the greeting and badge always count every offer
  if ($('#mine-count')) $('#mine-count').textContent = `Showing ${visible.length} of ${mine.length} games`;
  const first = ME.name.split(' ')[0];
  $('#greeting').textContent = allOffers
    ? `Hi ${first}, you have ${allOffers} ${allOffers === 1 ? 'offer' : 'offers'} to answer.`
    : `Hi ${first}, you're all caught up.`;

  const next = confirmed[0];
  $('#next').innerHTML = next
    ? `<div class="next-game">
        <div class="row"><span class="chip chip-confirmed">${icon('check')}Confirmed</span>${next.slot.conflict ? `<span class="chip chip-conflict">${icon('warn')}Conflict</span>` : ''}</div>
        <div class="game-time num">${dayText(next.game.date)}, ${clock(next.game.start)}</div>
        <h3>${esc(teams(next.game))}</h3>
        <div>${esc([next.game.level, where(next.game)].filter(Boolean).join(' · '))}</div>
        <div>$${next.slot.fee} as ${next.slot.role}${next.game.miles ? ` · ${next.game.miles} mi` : ''}</div>
        ${next.slot.conflict ? `<div>${esc(next.slot.conflict)}. Update your availability or tell your assignor.</div>` : ''}
        <button type="button" class="btn btn-secondary" data-map="${esc(mapTarget(next.game))}" aria-haspopup="dialog">${icon('pin')}Directions</button>
      </div>`
    : '<div class="card empty"><h3>No confirmed games yet</h3><p class="muted">Accept an offer and it shows here.</p></div>';

  $('#later').innerHTML = confirmed.length > 1
    ? `<h2>Also confirmed</h2>${confirmed.slice(1).map(({ game, slot: s }) => `<div class="card offer"><div class="offer-top"><div><h3>${dayText(game.date)}, ${clock(game.start)}</h3><div>${esc(teams(game))}</div><div class="caption">${s.role} · ${esc(where(game))}</div></div>${chip(s.conflict ? 'conflict' : 'confirmed')}</div></div>`).join('')}`
    : '';

  $('#offer-count').textContent = allOffers;
  $('#offer-count').hidden = !allOffers;
  $('#offers').innerHTML = offers.length
    ? offers.map(({ game, slot: s }) => `<article class="card offer" data-slot="${s.id}">
        <div class="offer-top">
          <div><div class="game-time num">${dayText(game.date)}, ${clock(game.start)}</div><h3>${esc(teams(game))}</h3>
            <div class="caption">${esc([game.level, where(game)].filter(Boolean).join(' · '))} · ${s.role}</div>
            ${s.conflict ? `<div class="error">${icon('warn')} ${esc(s.conflict)}</div>` : ''}</div>
          <div class="fee num">$${s.fee}</div>
        </div>
        <div class="row">
          <button type="button" class="btn btn-cta btn-block" data-answer="accept" data-key="accept-${s.id}">Accept<span class="sr-only"> ${esc(teams(game))}</span></button>
          <button type="button" class="btn btn-secondary btn-block" data-answer="decline">Decline<span class="sr-only"> ${esc(teams(game))}</span></button>
        </div>
      </article>`).join('')
    : '<div class="card empty"><h3>No offers waiting</h3><p class="muted">New offers from your assignor show up here.</p><a class="btn btn-primary" href="/availability">Update availability</a></div>';
}

async function myAddress() {
  const box = $('#my-address');
  const show = (data) => {
    $('#address-input').value = data.address;
    $('#address-note').textContent = data.spot === 'ok' ? 'Found on the map. Your assignor can see how far you live from each park.' : data.spot === 'unlocated' ? 'We could not find that address on the map. Check the street, city and state.' : 'Add your home address so your assignor can offer you games close to home.';
  };
  show(await api.get('/api/my/address'));
  $('#address-form', box).addEventListener('submit', async (event) => {
    event.preventDefault();
    await busy($('[type=submit]', box), async () => {
      try { const data = await api.put('/api/my/address', { address: $('#address-input').value.trim() }); show(data); toast(data.spot === 'unlocated' ? 'Saved, but the address could not be found.' : 'Address saved.'); } catch (error) { fail(error); }
    });
  });
}

function main() {
  myAddress().catch(fail);
  mineF = mountMineFilters($('#mine-bar'), { status: true }, render);
  $('#offers').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-answer]');
    if (!button) return;
    const slotId = Number(button.closest('[data-slot]').dataset.slot);
    const found = mine.find((x) => x.slot.id === slotId);
    const accepted = button.dataset.answer === 'accept';
    await busy(button, async () => {
      try {
        await api.post(`/api/slots/${slotId}/respond`, { answer: button.dataset.answer });
      } catch (error) {
        return fail(error);
      }
      await load();
      refreshSummary();
      ($('#offers [data-answer="accept"]') || $('main')).focus();
      toast(`${accepted ? 'Accepted' : 'Declined'}: ${teams(found.game)}.`, async () => {
        try { await api.post(`/api/slots/${slotId}/undo`); await load(); refreshSummary(); focusKey(`accept-${slotId}`); } catch (error) { fail(error); }
      });
    });
  });
  return load();
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

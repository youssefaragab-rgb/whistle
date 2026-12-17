// Offer page: the Accept / Decline link in an offer email brings people here. No sign-in needed.
const token = location.pathname.split('/').pop();
const holder = $('#offer');

function showOffer({ offer }) {
  const { game } = offer;
  holder.innerHTML = `<h1>Game offer</h1>
    <p class="muted">Hi ${esc(offer.name)}, you were offered a game in ${esc(offer.league)}.</p>
    <div class="stack">
      <h2>${esc(teams(game))}</h2>
      <p><strong>${esc(longDay(game.date))} at ${clock(game.start)}</strong><br>${esc(place(game))}${game.level ? `<br><span class="caption">${esc(game.level)}</span>` : ''}</p>
      <p>Role: <strong>${esc(offer.role)}</strong> &nbsp; Pay: <strong>$${offer.fee}</strong></p>
      ${offer.conflict ? `<p class="error" role="alert">${icon('warn')} ${esc(offer.conflict)}. You cannot accept this game unless you update your availability first.</p>` : ''}
      <p class="error" id="form-error" role="alert"></p>
      <div class="row">
        <button type="button" class="btn btn-cta" data-answer="accept"${offer.conflict ? ' disabled' : ''}>Accept game</button>
        <button type="button" class="btn btn-secondary" data-answer="decline">Decline</button>
      </div>
      <p class="caption">Changed your mind later? Contact your assignor.</p>
    </div>`;
}

function showDone(answer) {
  holder.innerHTML = answer === 'accept'
    ? '<h1>You are confirmed</h1><p class="muted">Thanks. The assignor can see that you accepted this game.</p><a class="btn btn-primary" href="/home">Go to your games</a>'
    : '<h1>You declined</h1><p class="muted">Thanks for letting us know. The assignor will offer the game to someone else.</p><a class="btn btn-primary" href="/home">Go to your games</a>';
}

holder.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-answer]');
  if (!button) return;
  const answer = button.dataset.answer;
  const buttons = [...holder.querySelectorAll('[data-answer]')];
  buttons.forEach((b) => { b.disabled = true; });
  try {
    await api.post(`/api/offer-links/${encodeURIComponent(token)}`, { answer });
    showDone(answer);
  } catch (error) {
    $('#form-error').textContent = error.message;
    buttons.forEach((b) => { b.disabled = false; });
  }
});

api.get(`/api/offer-links/${encodeURIComponent(token)}`).then(showOffer).catch((error) => {
  holder.innerHTML = `<h1>This link will not work</h1><p class="muted">${esc(error.message)}</p><a class="btn btn-primary" href="/home">Sign in to see your games</a>`;
});

// Assignor: Referees page. See who is in the league and invite new referees by email.
let data = { referees: [], invites: [] };

async function load() {
  data = await api.get('/api/referees');
  render();
}

const expiry = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function render() {
  const { referees, invites } = data;
  $('#people').innerHTML = referees.length
    ? `<div class="card table-wrap"><table><caption class="sr-only">Referees in your league</caption>
        <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Level</th><th scope="col">Status</th></tr></thead>
        <tbody>${referees.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td class="wrap">${esc(r.email)}</td><td>${esc(r.level || '—')}</td>
          <td><span class="chip ${r.active ? 'chip-confirmed' : 'chip-open'}">${icon(r.active ? 'check' : 'plus')}${r.active ? 'Active' : 'Inactive'}</span></td></tr>`).join('')}</tbody></table></div>`
    : '<div class="card empty"><h2>No referees yet</h2><p class="muted">Invite your first referee by email. They create their own account from the link.</p></div>';

  $('#invites').innerHTML = invites.length
    ? `<h2>Waiting to join</h2><div class="card table-wrap"><table><caption class="sr-only">Invitations that have not been accepted</caption>
        <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Link expires</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${invites.map((i) => `<tr><th scope="row">${esc(i.name)}</th><td class="wrap">${esc(i.email)}</td><td>${expiry(i.expiresAt)}</td>
          <td class="right"><div class="row actions"><button type="button" class="btn btn-secondary" data-resend="${i.id}" aria-label="Send a new invitation to ${esc(i.name)}">Send again</button>
          <button type="button" class="btn btn-ghost" data-revoke="${i.id}" aria-label="Cancel the invitation for ${esc(i.name)}">Cancel</button></div></td></tr>`).join('')}</tbody></table></div>`
    : '';
}

// Shown after inviting. Until real email sending is connected, the link must be passed on by hand.
function showResult(result, name) {
  const holder = $('#result');
  if (result.emailSent) {
    holder.innerHTML = `<div class="card note" role="status">${icon('mail')}<p>We emailed an invitation to ${esc(name)}. The link works for 7 days.</p></div>`;
    return;
  }
  holder.innerHTML = `<div class="card note" role="status">${icon('mail')}<div class="stack">
    <p><strong>Email sending is not connected yet,</strong> so nothing was delivered. Copy this link and send it to ${esc(name)} yourself. It works once and expires in 7 days.</p>
    <div class="row"><label class="sr-only" for="link">Invitation link</label><input class="input link" id="link" readonly value="${esc(result.devLink)}">
    <button type="button" class="btn btn-secondary" id="copy">${icon('copy')}Copy link</button></div></div></div>`;
  $('#copy').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    try {
      await navigator.clipboard.writeText(result.devLink);
      button.textContent = 'Copied';
    } catch {
      $('#link').select(); // the browser blocked copying, so select it for the person to copy
      button.textContent = 'Press Copy on your keyboard';
    }
  });
}

function main() {
  $('#invite-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = form.elements.name.value.trim();
    const email = form.elements.email.value.trim();
    const inputs = [...form.querySelectorAll('input')];
    inputs.forEach((i) => i.setAttribute('aria-invalid', !i.value.trim()));
    const missing = inputs.find((i) => !i.value.trim());
    if (missing) {
      $('#form-error').textContent = 'Enter a name and an email address.';
      return missing.focus();
    }
    $('#form-error').textContent = '';
    await busy($('[type=submit]', form), async () => {
      try {
        showResult(await api.post('/api/invites', { name, email }), name);
        form.reset();
        await load();
      } catch (error) {
        $('#form-error').textContent = error.message;
      }
    });
  });

  $('#invites').addEventListener('click', async (event) => {
    const resend = event.target.closest('[data-resend]');
    const revoke = event.target.closest('[data-revoke]');
    if (resend) {
      const invite = data.invites.find((i) => i.id === Number(resend.dataset.resend));
      await busy(resend, async () => {
        try { showResult(await api.post(`/api/invites/${invite.id}/resend`), invite.name); await load(); } catch (error) { fail(error); }
      });
    } else if (revoke) {
      const invite = data.invites.find((i) => i.id === Number(revoke.dataset.revoke));
      if (!confirm(`Cancel the invitation for ${invite.name}? Their link will stop working.`)) return;
      await busy(revoke, async () => {
        try { await api.del(`/api/invites/${invite.id}`); await load(); toast(`Invitation for ${invite.name} cancelled.`); $('#name').focus(); } catch (error) { fail(error); }
      });
    }
  });
  return load();
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

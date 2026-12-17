// Invitation page: the link in the email brings people here to create their account.
const token = location.pathname.split('/').pop();
const form = $('#join-form');
let existing = false;

async function main() {
  try {
    const { invite } = await api.get(`/api/invites/${encodeURIComponent(token)}`);
    $('#intro').textContent = `${invite.invitedBy ? `${invite.invitedBy} invited you` : 'You are invited'} to ${invite.league} on Whistle as ${invite.role === 'assignor' ? 'an assignor' : 'a referee'}.`;
    $('#email').textContent = invite.email;
    form.elements.name.value = invite.name;
    if (invite.existingAccount) { // already on Whistle: they join this league with the password they already have
      existing = true;
      $('#heading h1').textContent = 'Join this league';
      $('#intro').textContent = `${invite.invitedBy ? `${invite.invitedBy} invited you` : 'You are invited'} to ${invite.league} on Whistle. You already have a Whistle account, so enter your password to join. Your availability and details come with you, and each league keeps its own rating of you private.`;
      ['name', 'again'].forEach((n) => { form.elements[n].closest('label').hidden = true; });
      $('label[for=password]').firstChild.textContent = 'Your Whistle password';
      form.elements.password.autocomplete = 'current-password';
      $('#rule').hidden = true;
      $('#address-field').hidden = $('#address-help').hidden = true;
      $('[type=submit]', form).textContent = 'Join league';
    }
    $('#address-field').hidden = $('#address-help').hidden = invite.role !== 'referee';
    form.hidden = false;
    form.elements.password.focus();
  } catch (error) {
    $('#intro').textContent = '';
    $('#problem').innerHTML = `<h1>This link will not work</h1><p class="muted">${esc(error.message)}</p><p class="muted">Ask your league's assignor to send you a new invitation.</p><a class="btn btn-primary" href="/login">Go to sign in</a>`;
    $('#problem').hidden = false;
    $('#heading').hidden = true;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#form-error');
  const name = form.elements.name.value.trim();
  const password = form.elements.password.value;
  if (existing) {
    if (!password) { message.textContent = 'Enter your Whistle password.'; return form.elements.password.focus(); }
  } else {
    if (!name) { message.textContent = 'Enter your name.'; return form.elements.name.focus(); }
    if (password.length < 10) { message.textContent = 'Use at least 10 characters for your password.'; return form.elements.password.focus(); }
    if (password !== form.elements.again.value) { message.textContent = 'The two passwords do not match.'; return form.elements.again.focus(); }
  }
  message.textContent = '';
  const button = $('[type=submit]', form);
  button.disabled = true;
  button.textContent = existing ? 'Joining…' : 'Creating your account…';
  try {
    const { user } = await api.post(`/api/invites/${encodeURIComponent(token)}/accept`, { name, password, address: form.elements.address.value.trim() });
    location.assign(user.role === 'assignor' ? '/' : '/home');
  } catch (error) {
    message.textContent = error.message;
    button.disabled = false;
    button.textContent = existing ? 'Join league' : 'Create account';
  }
});

$('#show').addEventListener('change', (event) => {
  form.elements.password.type = form.elements.again.type = event.target.checked ? 'text' : 'password';
});

main();

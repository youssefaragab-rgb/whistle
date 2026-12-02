// Reset page: the link in the email brings people here to choose a new password.
const token = location.pathname.split('/').pop();
const form = $('#reset-form');

async function main() {
  try {
    const { email } = await api.get(`/api/password-reset/${encodeURIComponent(token)}`);
    $('#intro').textContent = 'Pick a password you do not use anywhere else.';
    $('#email').textContent = email;
    form.hidden = false;
    form.elements.password.focus();
  } catch (error) {
    $('#heading').hidden = true;
    $('#problem').innerHTML = `<h1>This link will not work</h1><p class="muted">${esc(error.message)}</p><a class="btn btn-primary" href="/forgot">Get a new link</a>`;
    $('#problem').hidden = false;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#form-error');
  const password = form.elements.password.value;
  if (password.length < 10) { message.textContent = 'Use at least 10 characters for your password.'; return form.elements.password.focus(); }
  if (password !== form.elements.again.value) { message.textContent = 'The two passwords do not match.'; return form.elements.again.focus(); }
  message.textContent = '';
  const button = $('[type=submit]', form);
  button.disabled = true;
  button.textContent = 'Saving…';
  try {
    await api.post(`/api/password-reset/${encodeURIComponent(token)}`, { password });
    form.hidden = true;
    $('#heading').hidden = true;
    $('#problem').innerHTML = '<h1>Password changed</h1><p class="muted">Use your new password to sign in.</p><a class="btn btn-cta" href="/login">Go to sign in</a>';
    $('#problem').hidden = false;
  } catch (error) {
    message.textContent = error.message;
    button.disabled = false;
    button.textContent = 'Save password';
  }
});

$('#show').addEventListener('change', (event) => {
  form.elements.password.type = form.elements.again.type = event.target.checked ? 'text' : 'password';
});

main();

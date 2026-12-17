// "Forgot password" page. The answer is the same whether or not the email has an account.
const form = $('#forgot-form');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = form.elements.email.value.trim();
  const message = $('#form-error');
  if (!email) {
    message.textContent = 'Enter your email.';
    form.elements.email.setAttribute('aria-invalid', 'true');
    return form.elements.email.focus();
  }
  message.textContent = '';
  const button = $('[type=submit]', form);
  button.disabled = true;
  button.textContent = 'Sending…';
  try {
    await api.post('/api/password-reset', { email });
    form.hidden = true;
    const done = $('#done');
    done.hidden = false;
    done.innerHTML = `<h2>Check your email</h2><p class="muted">If ${esc(email)} has a Whistle account, a reset link is on its way. It works once, for an hour.</p>`;
  } catch (error) {
    message.textContent = error.message;
    button.disabled = false;
    button.textContent = 'Send reset link';
  }
});

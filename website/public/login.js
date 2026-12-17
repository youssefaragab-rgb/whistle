// Sign-in page.
const form = $('#login-form');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = form.elements.email.value.trim();
  const password = form.elements.password.value;
  const message = $('#form-error');
  [...form.querySelectorAll('input')].forEach((i) => i.setAttribute('aria-invalid', 'false'));
  if (!email || !password) {
    message.textContent = 'Enter your email and password.';
    const empty = !email ? form.elements.email : form.elements.password;
    empty.setAttribute('aria-invalid', 'true');
    return empty.focus();
  }
  message.textContent = '';
  const button = $('[type=submit]', form);
  button.disabled = true;
  button.textContent = 'Signing in…';
  try {
    const { user } = await api.post('/api/login', { email, password });
    location.assign(user.role === 'assignor' ? '/' : '/home');
  } catch (error) {
    message.textContent = error.message;
    form.elements.password.value = '';
    form.elements.password.focus();
    button.disabled = false;
    button.textContent = 'Sign in';
  }
});

$('#show').addEventListener('change', (event) => {
  form.elements.password.type = event.target.checked ? 'text' : 'password';
});

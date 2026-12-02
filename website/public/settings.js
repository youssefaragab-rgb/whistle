// Assignor: Settings page. Game length and pay for the whole league.
const ROLES = ['CR', 'AR1', 'AR2'];

function fill(settings) {
  $('#length').value = settings.gameLength;
  ROLES.forEach((role) => { $(`#fee-${role}`).value = settings.fees[role]; });
}

function main() {
  const form = $('#settings-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const gameLength = Number($('#length').value);
    const fees = Object.fromEntries(ROLES.map((role) => [role, Number($(`#fee-${role}`).value)]));
    const inputs = [...form.querySelectorAll('input')];
    inputs.forEach((i) => i.setAttribute('aria-invalid', i.value.trim() === ''));
    const missing = inputs.find((i) => i.value.trim() === '');
    if (missing) {
      $('#form-error').textContent = 'Fill in every box.';
      return missing.focus();
    }
    $('#form-error').textContent = '';
    await busy($('[type=submit]', form), async () => {
      try {
        fill((await api.put('/api/settings', { gameLength, fees })).settings);
        toast('Settings saved.');
      } catch (error) {
        $('#form-error').textContent = error.message;
      }
    });
  });
  return api.get('/api/settings').then(({ settings }) => fill(settings));
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

// Referee: Profile page. A referee's own details. Only the referee can change these; assignors see them but cannot edit them.
const ADDRESS_NOTE = {
  none: 'Add your home address so assignors can offer you games close to home. Whistle finds it on the map once, to measure the distance to each park.',
  ok: 'Found on the map. Your assignors can see how far you live from each park.',
  unlocated: 'We could not find that address on the map. Check the street, city and state.',
};

function fill(profile) {
  const form = $('#profile-form');
  form.elements.name.value = profile.name;
  form.elements.phone.value = profile.phone;
  form.elements.address.value = profile.address;
  form.elements.ussfId.value = profile.ussfId;
  $('#p-email').textContent = profile.email;
  $('#p-level').innerHTML = pills({ name: 'level', legend: 'US Soccer license level', options: [['', 'Not set'], ...REF_LEVELS.map((l) => [l, l])], value: profile.level });
  $('#p-address-help').textContent = ADDRESS_NOTE[profile.spot];
}

function main() {
  const form = $('#profile-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = form.elements.name.value.trim();
    if (!name) { $('#form-error').textContent = 'Enter your name.'; return form.elements.name.focus(); }
    $('#form-error').textContent = '';
    await busy($('[type=submit]', form), async () => {
      try {
        const { profile } = await api.put('/api/my/profile', { name, phone: form.elements.phone.value.trim(), address: form.elements.address.value.trim(),
          level: form.elements.level.value, ussfId: form.elements.ussfId.value.trim() });
        fill(profile);
        toast(profile.spot === 'unlocated' ? 'Saved, but the address could not be found on the map. Check the spelling.' : 'Details saved.');
      } catch (error) { $('#form-error').textContent = error.message; }
    });
  });
  return api.get('/api/my/profile').then(({ profile }) => fill(profile));
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

// Assignor: Import schedule. Pick a CSV, review every row, then add the good ones.
// The server checks everything again when importing, so this page only displays.
let csvText = '';
let rowFilter = 'all';
let lastData = null;

function review(data) {
  lastData = data;
  const { rows, summary } = data;
  const shownRows = Filters.filterImportRows(rows, rowFilter);
  const parts = [`<strong>${summary.ok}</strong> ${summary.ok === 1 ? 'game' : 'games'} ready to add`];
  if (summary.duplicates) parts.push(`${summary.duplicates} already in your schedule or repeated (skipped)`);
  if (summary.errors) parts.push(`${summary.errors} with problems (skipped)`);
  $('#review').innerHTML = `<h2>2. Check the rows</h2>
    <div class="card note" role="status"><p>${parts.join(' · ')}</p></div>
    <div class="dd-row">${dd({ name: 'rowstatus', label: 'Show rows', single: true, values: rowFilter === 'all' ? [] : [rowFilter],
      options: [['ok', `Will add (${summary.ok})`], ['duplicate', `Skipped (${summary.duplicates})`], ['error', `Problems (${summary.errors})`]] })}</div>
    <div class="card table-wrap"><table><caption class="sr-only">Rows found in your file</caption>
      <thead><tr><th scope="col">Row</th><th scope="col">Date</th><th scope="col">Time</th><th scope="col">Game</th><th scope="col">Where</th><th scope="col">Result</th></tr></thead>
      <tbody>${shownRows.map((r) => {
        const g = r.game;
        const chip = r.status === 'ok' ? `<span class="chip chip-confirmed">${icon('check')}Will add</span>`
          : `<span class="chip ${r.status === 'error' ? 'chip-conflict' : 'chip-open'}">${icon(r.status === 'error' ? 'warn' : 'plus')}${r.status === 'error' ? 'Problem' : 'Skipped'}</span><div class="caption">${esc(r.error)}</div>`;
        return `<tr><td>${r.line}</td><td>${g.date ? esc(dayText(g.date)) : '—'}</td><td>${g.start >= 0 ? clock(g.start) : '—'}</td>
          <td>${esc(`${g.home || '?'} vs ${g.away || '?'}`)}<div class="caption">${esc([g.level, g.preset].filter(Boolean).join(' · '))}</div></td>
          <td>${esc([g.venue, g.field].filter(Boolean).join(', ') || '—')}</td><td>${chip}</td></tr>`;
      }).join('')}</tbody></table></div>
    <div class="row">
      <button type="button" class="btn btn-cta" id="commit"${summary.ok ? '' : ' disabled'}>Add ${summary.ok} ${summary.ok === 1 ? 'game' : 'games'}</button>
      <a class="btn btn-ghost" href="/">Cancel</a>
    </div>`;
  $('#review').onchange = (event) => {
    if (event.target.name !== 'rowstatus') return;
    rowFilter = event.target.checked ? event.target.value : 'all';
    review(lastData);
    const again = $('#review .dd-button');
    if (again) again.focus();
  };
  $('#commit').addEventListener('click', (event) => busy(event.currentTarget, async () => {
    try {
      const result = await api.post('/api/games/import', { csv: csvText });
      $('#review').innerHTML = `<div class="card note" role="status">${icon('check')}<div class="stack"><p><strong>Added ${result.imported} ${result.imported === 1 ? 'game' : 'games'}.</strong> Every slot is open and ready to assign.</p>
        <div class="row"><a class="btn btn-cta" href="/">Go to Games</a></div></div></div>`;
      $('#file-name').textContent = 'No file chosen';
      $('#file').value = '';
      csvText = '';
    } catch (error) { fail(error); }
  }));
}

async function main() {
  $('#file').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    $('#review').innerHTML = '';
    rowFilter = 'all';
    $('#form-error').textContent = '';
    if (!file) return;
    $('#file-name').textContent = file.name;
    if (file.size > 90000) { $('#form-error').textContent = 'That file is too large. Import up to 500 games at a time.'; return; }
    csvText = await file.text();
    try {
      review(await api.post('/api/games/import/preview', { csv: csvText }));
      $('#review').focus();
    } catch (error) {
      $('#form-error').textContent = error.message;
    }
  });
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

// Assignor: Files page. Saved documents for the league, such as the referee rating guide.
let files = [];

const when = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// Shows the few kinds of formatting the files use: # and ## headings, - bullets, 1. numbers, **bold** and paragraphs.
// Everything typed is escaped first, so a file can never run code.
function inline(text) { return esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'); }
function renderDoc(body) {
  const out = [];
  let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of body.split('\n')) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { close(); } else if ((m = line.match(/^## (.+)/))) { close(); out.push(`<h3>${inline(m[1])}</h3>`); } else if ((m = line.match(/^# (.+)/))) { close(); out.push(`<h2>${inline(m[1])}</h2>`); } else if ((m = line.match(/^- (.+)/))) {
      if (list !== 'ul') { close(); out.push('<ul class="doc-list">'); list = 'ul'; }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^\d+\. (.+)/))) {
      if (list !== 'ol') { close(); out.push('<ol class="doc-list">'); list = 'ol'; }
      out.push(`<li>${inline(m[1])}</li>`);
    } else { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close();
  return out.join('');
}

let fileQuery = '';
function renderList() {
  const shown = Filters.filterByName(files, fileQuery, 'title');
  $('#list').innerHTML = shown.length
    ? `<div class="card table-wrap"><table><caption class="sr-only">Saved files</caption>
        <thead><tr><th scope="col">Name</th><th scope="col">Last changed</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${shown.map((f) => `<tr><th scope="row">${icon('file')} ${esc(f.title)}</th><td>${when(f.updatedAt)}</td>
          <td class="right"><button type="button" class="btn btn-secondary" data-open="${esc(f.slug)}" aria-label="Open ${esc(f.title)}">Open</button></td></tr>`).join('')}</tbody></table></div>`
    : `<div class="card empty"><h2>${files.length ? 'No files match' : 'No files yet'}</h2></div>`;
}

async function openFile(slug) {
  let file;
  try { file = (await api.get(`/api/files/${encodeURIComponent(slug)}`)).file; } catch (error) { return fail(error); }
  show(file);
  $('#viewer').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function show(file) {
  $('#viewer').innerHTML = `<div class="card stack doc">
    <div class="row between"><p class="caption">${esc(file.title)} · changed ${when(file.updatedAt)}</p>
      <div class="row"><button type="button" class="btn btn-secondary" id="download">Download</button><button type="button" class="btn btn-secondary" id="edit">Edit</button></div></div>
    ${renderDoc(file.body)}</div>`;
  $('#download').addEventListener('click', () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([file.body], { type: 'text/plain' }));
    link.download = `${file.slug}.txt`;
    link.click();
    URL.revokeObjectURL(link.href);
  });
  $('#edit').addEventListener('click', () => edit(file));
}

function edit(file) {
  $('#viewer').innerHTML = `<form class="card stack doc" id="edit-form" novalidate>
    <label class="field" for="body">${esc(file.title)}<textarea class="input doc-editor" id="body" name="body" maxlength="30000" spellcheck="true">${esc(file.body)}</textarea></label>
    <p class="caption">Use # for a heading, ## for a smaller heading, - for a bullet, and **bold** for emphasis.</p>
    <p class="error" id="form-error" role="alert"></p>
    <div class="row"><button type="submit" class="btn btn-cta">Save</button><button type="button" class="btn btn-ghost" id="cancel">Cancel</button></div></form>`;
  $('#body').focus();
  $('#cancel').addEventListener('click', () => show(file));
  $('#edit-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = $('#body').value;
    if (!body.trim()) { $('#form-error').textContent = 'A file cannot be empty.'; return; }
    await busy($('[type=submit]', event.target), async () => {
      try {
        const saved = (await api.put(`/api/files/${encodeURIComponent(file.slug)}`, { body })).file;
        files = (await api.get('/api/files')).files;
        renderList();
        show(saved);
        toast('File saved.');
      } catch (error) { $('#form-error').textContent = error.message; }
    });
  });
}

async function main() {
  files = (await api.get('/api/files')).files;
  renderList();
  $('#file-search').addEventListener('input', (event) => { fileQuery = event.target.value; renderList(); });
  $('#list').addEventListener('click', (event) => {
    const open = event.target.closest('[data-open]');
    if (open) openFile(open.dataset.open);
  });
  const first = new URLSearchParams(location.search).get('open');
  if (first) openFile(first);
}

boot().then(main).catch((error) => showLoadError(error, () => location.reload()));

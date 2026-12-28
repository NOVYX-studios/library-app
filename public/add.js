// The window behind the + tile: choose, drop or paste, check the names, save.
import { icon } from './icons.js';
import { groupFiles, slug, typesFor, UPLOADS } from './files.js';
import { waveOf } from './media.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const accept = UPLOADS.map(e => `.${e}`).join(',');
let rows = [], busy = false, assets = () => [], saved = () => {};

const existing = r => assets().find(a => slug(a.name) === slug(r.name) && slug(a.game || '') === slug($('a-game').value.trim()));
const problem = r => {
  if (!r.name.trim()) return 'Give it a name.';
  if (rows.some(o => o !== r && slug(o.name) === slug(r.name))) return 'Two rows have this name.';
  if (r.code !== undefined && !r.code.trim()) return 'Paste the code first.';
  const a = existing(r);
  return a && a.type !== r.type ? `"${a.name}" is already saved as ${a.type}. Choose another name.` : '';
};

function check() {
  for (const r of rows) {
    const a = existing(r), bad = r.error || problem(r);
    r.hint.textContent = bad || (a ? `Adds version ${Math.max(...a.versions.map(v => v.v)) + 1} to "${a.name}". The old one stays.` : '');
    r.hint.className = bad ? 'bad' : '';
  }
  $('a-save').disabled = busy || !rows.length || rows.some(problem);
  $('a-save').textContent = busy ? 'Saving…' : rows.length > 1 ? `Save ${rows.length} assets` : 'Save';
  $('a-close').disabled = busy;
}

function row(r) {
  const roles = Object.keys(r.roles), image = r.roles.image, kinds = typesFor(roles, r.name);
  r.type = existing(r)?.type || kinds[0]; if (!kinds.includes(r.type)) r.type = kinds[0];
  r.hint = el('small');
  const type = el('select', { onchange: () => { r.type = type.value; r.error = ''; check(); } }, ...kinds.map(k => el('option', { value: k, textContent: k })));
  type.value = r.type; type.setAttribute('aria-label', 'Type');
  const name = el('input', { value: r.name, oninput: () => { r.name = name.value; r.error = ''; check(); } }); name.setAttribute('aria-label', 'Name');
  const face = el('div', { className: 'face' });
  if (image) { r.url ??= URL.createObjectURL(image); face.append(el('img', { src: r.url, alt: '' })); } else face.innerHTML = icon(kinds[0]);
  const files = el('small', { textContent: roles.filter(k => r.roles[k].name).map(k => r.roles[k].name).join(' + ') });
  const out = el('button', { textContent: 'Remove', onclick: () => { drop(r); draw(); } });
  const code = r.code === undefined ? [] : [el('textarea', { value: r.code, placeholder: 'Paste the code here', rows: 8, spellcheck: false, oninput: e => { r.code = e.target.value; check(); } })];
  code[0]?.setAttribute('aria-label', 'Code');
  return el('li', {}, face, el('div', {}, el('div', { className: 'line' }, name, type, out), ...code, files, r.hint));
}
function drop(r) { if (r.url) URL.revokeObjectURL(r.url); rows = rows.filter(o => o !== r); }
function draw() { $('a-rows').replaceChildren(...rows.map(row)); $('a-start').hidden = !!rows.length; check(); }

function take(files) {
  if (busy) return;
  const had = new Set(rows), { refused } = groupFiles(files, rows);
  $('a-refused').textContent = refused.length ? `Not added: ${refused.join(', ')}. This kind of file is not supported.` : '';
  for (const r of rows) if (!had.has(r) && r.roles.sound) { // the length tells music from sound effects
    const url = URL.createObjectURL(r.roles.sound);
    r.wait = waveOf(url).then(w => { r.seconds = w.seconds; }, () => {}).finally(() => URL.revokeObjectURL(url));
  }
  draw();
}

function show() {
  if (!window.desktop) return false;
  $('a-games').replaceChildren(...[...new Set(assets().map(a => a.game).filter(Boolean))].map(g => el('option', { value: g })));
  const counts = Object.entries(Object.groupBy(assets().filter(a => a.game), a => a.game)).sort((a, b) => b[1].length - a[1].length);
  $('a-game').value ||= counts[0]?.[0] || ''; // the game with the most assets, until you type another
  if (!$('add').open) { $('add').showModal(); draw(); }
  return true;
}

async function save() {
  if (busy || rows.some(problem)) return;
  busy = true; check();
  let done = 0; const game = $('a-game').value, notes = $('a-notes').value;
  for (const r of [...rows]) {
    try {
      const solid = r.roles.shape || r.roles.blend;
      r.hint.className = ''; r.hint.textContent = solid ? 'Blender is saving this one. It can take a minute…' : 'Saving…';
      await r.wait;
      const files = Object.values(r.roles).filter(f => f.name).map(f => window.desktop.pathOf(f));
      await window.desktop.add({ name: r.name, type: r.type, game, notes, files, code: r.code, seconds: r.seconds, solid: !!solid });
      drop(r); done++;
    } catch (e) { r.error = e.message.replace(/^Error invoking remote method 'add': (Error: )?/, ''); }
  }
  busy = false; draw();
  if (!rows.length) { $('add').close(); $('a-notes').value = ''; }
  if (done) saved(done);
}

export function setupAdd(o) {
  ({ assets, saved } = o);
  $('a-files').accept = accept;
  $('a-files').onchange = e => { take([...e.target.files]); e.target.value = ''; };
  $('a-choose').onclick = () => $('a-files').click();
  $('a-paste').onclick = () => { if (busy) return; let n = 'New script', i = 1; while (rows.some(r => r.name === n)) n = `New script ${++i}`; rows.push({ name: n, roles: { code: {} }, code: '' }); draw(); $('a-rows').lastChild.querySelector('input').select(); };
  $('a-game').oninput = check;
  $('a-save').onclick = save;
  $('a-close').onclick = () => $('add').close();
  $('add').oncancel = e => { if (busy) e.preventDefault(); };
  $('add').onclose = () => { [...rows].forEach(drop); $('a-refused').textContent = ''; };
  addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); document.body.classList.add('dropping'); } });
  addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('dropping'); const files = [...e.dataTransfer.files]; if (files.length && !$('settings').open && show()) take(files); });
  return show;
}

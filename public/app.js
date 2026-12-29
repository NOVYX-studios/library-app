import { icon } from './icons.js';
import { Viewer, LAYERS } from './viewer.js';
import { GROUPS, LOCKED } from './sort.js';
import { setupLayout, COLOR } from './folders.js';
import { setupAdd } from './add.js';
import { clock, codeText, colored, drawWave, waveOf } from './media.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const AURA = { Model: '#8ccbf5', Animation: '#ffb95c', Thumbnail: '#ff8fd0', Cutscene: '#ff7a45', Map: '#5fe0a2', Effect: '#c65bff', Image: '#f4d35e', UI: '#8f9bff', Sound: '#ff4668', Script: '#45dcea' };
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const TILE_YAW = .5, WIDE = 900;

document.querySelectorAll('[data-i]').forEach(b => b.innerHTML = icon(b.dataset.i, b.textContent));
const viewer = new Viewer($('big'));
let library = { assets: [], broken: [], library: '', groups: GROUPS };
let kind = 'All', group = '', scrolled = 0, list = [], tiles = [], cur = 0, shown = null, model = null, hover = null;
let clip = null, time = 0, playing = !calm, layer = 3, night = false, wire = false, film = true, panel = 'notes';

const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').hidden = true, 3500); };
const tint = t => document.documentElement.style.setProperty('--aura', AURA[t] || AURA.Model);
// The newest finished version, or the newest step while an asset is still being made.
const latest = a => a.versions.findLast(v => !v.step) || a.versions.at(-1);
const file = (a, v, name) => `/library/${encodeURIComponent(a.id)}/v${v.v}/${encodeURIComponent(name)}`;
const idle = v => { const c = v.clips || []; return c.find(k => /idle/i.test(k.id)) || c[0] || null; };

// Animations sit under their model, everything else under its group.
const typed = () => $('q').value.trim().toLowerCase();
const sectionOf = e => kind === 'Animation' ? e.asset.name : e.asset.group;
const inOrder = es => kind === 'Animation' ? es : es.sort((a, b) => library.groups.indexOf(a.asset.group) - library.groups.indexOf(b.asset.group));
// One entry per tile: an asset, or a single clip of a model in the Animations tab.
function entries() {
  if (kind !== 'Animation') return inOrder(library.assets.filter(a => kind === 'All' || a.type === kind).map(a => ({ asset: a, type: a.type, name: a.name, clip: idle(latest(a)) })));
  return library.assets.filter(a => a.type !== 'Cutscene').flatMap(a => (latest(a).clips || []).map(c => ({ asset: a, type: 'Animation', name: c.name, clip: c })));
}

const seen = new IntersectionObserver(es => es.forEach(e => { const t = tiles.find(t => t.canvas === e.target); if (t) t.live = e.isIntersecting && !!latest(t.e.asset).model; if (e.isIntersecting) { e.target.fill?.(); e.target.fill = null; } }), { rootMargin: '100px' });

// What the page shows now: a type or a folder, or everything that matches the search.
function view() {
  const q = typed(), text = e => `${e.name} ${e.asset.name} ${e.asset.group} ${e.asset.game} ${e.type} ${(e.asset.tags || []).join(' ')} ${e.asset.own || ''} ${e.asset.versions.map(v => v.notes || '').join(' ')} ${kind === 'Animation' ? '' : (latest(e.asset).clips || []).map(c => c.name).join(' ')}`.toLowerCase();
  return entries().filter(e => q ? text(e).includes(q) : !group || e.asset.group === group);
}
function go(k, g = '') { kind = k; group = g; $('q').value = ''; showLibrary(); $('grid').scrollTop = 0; }

const plural = k => k === 'All' ? 'All assets' : k === 'UI' ? 'UI' : k + 's';
// Every folder always shows, even empty. Animations live inside their model, and Not sorted only matters when something is in it.
const folders = () => library.groups.filter(g => g !== 'Animations' && g !== 'Not sorted' || library.assets.some(a => a.group === g));
function showMenu() {
  const item = (name, text, count, color, on, act) => {
    const b = el('button', { innerHTML: `${icon(name)}<span>${text}</span><small>${count}</small>`, onclick: act });
    b.style.setProperty('--c', color); if (on) b.setAttribute('aria-current', 'page'); return b;
  };
  const count = k => k === 'All' ? library.assets.length : k === 'Animation' ? library.assets.reduce((n, a) => n + (a.type === 'Cutscene' ? 0 : latest(a).clips?.length || 0), 0) : library.assets.filter(a => a.type === k).length;
  $('types').replaceChildren(...['All', ...Object.keys(AURA)].map(k => item(k, plural(k), count(k), AURA[k] || '#f3f4f8', k === kind && !group, () => go(k))));
  const types = Object.keys(AURA).map(plural); // these already have their own button above
  $('folders').replaceChildren(...folders().filter(g => !types.includes(g)).map(g => item(g, g, library.assets.filter(a => a.group === g).length, COLOR(g), g === group, () => go('All', g))));
}

function tileFor(e, i) {
  const v = latest(e.asset), canvas = v.model ? el('canvas') : flat(e.asset, v), n = (v.clips || []).length;
  const b = el('button', { className: 'tile', onclick: () => open(i) }, canvas,
    el('div', {}, el('b', { textContent: e.name }), el('span', { textContent: e.type === 'Animation' ? '' : n && e.type !== 'Cutscene' ? `▶ ${n}` : '', title: n ? `${n} animations` : '' })));
  b.style.setProperty('--aura', AURA[e.type]);
  b.onpointerenter = b.onfocus = () => { hover = canvas; canvas.play?.().catch(() => {}); };
  b.onpointerleave = b.onblur = () => { canvas.pause?.(); if (hover === canvas) hover = null; };
  return { b, canvas, e, dirty: true, live: false };
}

// A folder with pictures of what is inside.
function folder(g, all) {
  const moves = a => latest(a).clips?.length || 0, best = [...all].sort((a, b) => moves(b.asset) - moves(a.asset)); // characters that move go in front
  const shots = !best.length ? [] : [...new Set([best.length - 1, Math.floor(best.length / 2), 0])].map(i => best[i]).map(e => {
    const v = latest(e.asset), pic = v.picture || v.image;
    if (pic) return el('img', { src: file(e.asset, v, pic), alt: '', loading: 'lazy' });
    if (!v.model) return flat(e.asset, v);
    const canvas = el('canvas'); tiles.push({ canvas, e, dirty: true, live: false }); return canvas; // no picture saved: drawn from the model
  });
  shots.forEach((s, i) => s.classList.add('shot', `shot${i + 1 + 3 - shots.length}`));
  const b = el('button', { className: 'folder', onclick: () => go('All', g) }, el('i', { className: 'back' }),
    ...shots,
    el('div', { className: 'flap', innerHTML: icon(g) }, el('b', { textContent: g }), el('small', { textContent: all.length ? `${all.length} asset${all.length > 1 ? 's' : ''}` : 'Empty' })));
  b.style.setProperty('--c', COLOR(g)); return b;
}

function showLibrary() {
  const q = typed(), home = kind === 'All' && !group && !q, rows = home && look.all === 'rows', top = $('grid').scrollTop;
  $('one').hidden = true; $('lib').hidden = false;
  $('media').replaceChildren(); // stops a sound or video that is still playing
  tint(kind); showMenu();
  list = view(); seen.disconnect(); hover = null; tiles = [];
  $('title').replaceChildren(q ? 'Search results' : group || plural(kind), el('small', { textContent: list.length }));
  $('back').hidden = home; $('q').placeholder = kind === 'Animation' ? 'Search animations' : 'Search everything';
  $('newfolder').hidden = !window.desktop || !home;
  $('delfolder').hidden = !window.desktop || !group || !!q || LOCKED.includes(group);
  $('grid').className = `grid${home && !rows ? ' shelf-of-folders' : rows ? ' in-rows' : ''}`;
  const add = el('button', { className: 'tile add', innerHTML: '<b>+</b>Add an asset', onclick: () => showAdd() || toast('Adding files only works in the Library app.') });
  const extra = library.broken.map(b => el('p', { className: 'warn', textContent: `"${b.id}" could not be read: ${b.why}` }));
  if (!list.length) extra.push(el('p', { className: 'empty', textContent: q ? 'Nothing matches. Try another word.' : 'Nothing here yet.' }));
  const sections = new Map(home ? folders().map(g => [g, []]) : []);
  list.forEach((e, i) => { const s = sectionOf(e); sections.set(s, [...(sections.get(s) || []), i]); });
  const make = i => { const t = tileFor(list[i], i); tiles.push(t); return t.b; };
  const shown = [];
  if (home && !rows) shown.push(...[...sections].map(([g, all]) => folder(g, all.map(i => list[i]))));
  else for (const [s, all] of sections) {
    if (rows) shown.push(el('h2', {}, s, el('small', { textContent: all.length }), el('button', { className: 'more', textContent: 'See all', onclick: () => go('All', s) })), el('div', { className: 'row' }, ...(all.length ? all.slice(0, 12).map(make) : [el('p', { className: 'empty', textContent: 'Nothing here yet.' })])));
    else shown.push(...(sections.size > 1 ? [el('h2', {}, s, el('small', { textContent: all.length }))] : []), ...all.map(make));
  }
  if (rows && shown[1]) shown[1].prepend(add); else if (!q) shown.splice(shown[0]?.tagName === 'H2' ? 1 : 0, 0, add); // first tile, under the first title
  $('grid').replaceChildren(...shown, ...extra);
  $('grid').scrollTop = top;
  tiles.forEach(t => { if (latest(t.e.asset).model || t.canvas.fill) seen.observe(t.canvas); });
}

// A tile gets its model when it has something to draw, so tiles that are off screen cost nothing.
function fetchModel(t) {
  if (t.waiting) return;
  t.waiting = true;
  const v = latest(t.e.asset);
  viewer.load(file(t.e.asset, v, v.model)).then(m => { t.model = m; t.waiting = false; }, () => { if (t.b) t.b.querySelector('span').textContent = '3D file missing'; }); // stays waiting: no endless retries
}

// What stands for an asset that has no 3D file: its video, its picture, or its icon.
function flat(a, v, big) {
  if (v.video) return el('video', { src: file(a, v, v.video), preload: 'metadata', muted: !big, loop: !big, controls: !!big, playsInline: true });
  if (v.image || v.picture) return el('img', { src: file(a, v, v.image || v.picture), alt: big ? a.name : '' });
  if (v.sound) return big ? player(file(a, v, v.sound)) : wave(file(a, v, v.sound));
  if (v.code) return script(file(a, v, v.code), big);
  return el('div', { className: 'none', innerHTML: icon(a.type) });
}

function wave(url) {
  const c = el('canvas', { width: 480, height: 330 });
  c.fill = () => waveOf(url).then(w => drawWave(c, w.bars), () => {});
  return c;
}
function player(url) {
  const c = el('canvas', { width: 1400, height: 420 }), audio = el('audio', { src: url, controls: true });
  let bars;
  const draw = () => bars && drawWave(c, bars, audio.currentTime / audio.duration || 0), run = () => { draw(); if (!audio.paused) requestAnimationFrame(run); };
  waveOf(url).then(w => { bars = w.bars; draw(); }, () => toast('This sound could not be read.'));
  audio.onplay = run; audio.onseeked = audio.onended = draw;
  c.onclick = e => { if (audio.duration) { audio.currentTime = e.offsetX / c.clientWidth * audio.duration; audio.play(); } };
  const loop = el('button', { innerHTML: icon('spin', 'Loop'), onclick: () => { audio.loop = !audio.loop; loop.setAttribute('aria-pressed', audio.loop); } }); loop.setAttribute('aria-pressed', false);
  return el('div', { className: 'sound' }, c, el('div', { className: 'line' }, audio, loop));
}
function script(url, big) {
  const pre = el('pre', { className: big ? 'script' : 'script none-text' });
  const fill = () => codeText(url).then(t => pre.replaceChildren(...colored(big ? t : t.slice(0, 900))), () => { pre.textContent = 'The code file could not be read.'; });
  if (big) { pre.tabIndex = 0; fill(); } else pre.fill = fill;
  return pre;
}

const finalLayer = v => v.step ? LAYERS.indexOf(v.step) : 3;
// The file saved at the chosen step, up to the version on screen. Without one, the layer is made from that version.
const stepOf = () => list[cur].asset.versions.findLast(v => v.step === LAYERS[layer] && v.v <= shown.v) || shown;

function open(i) {
  if (!list.length) return;
  if ($('one').hidden) scrolled = $('grid').scrollTop;
  cur = (i + list.length) % list.length;
  const e = list[cur];
  shown = latest(e.asset); clip = e.clip; time = 0; playing = !calm; layer = finalLayer(shown); night = false; wire = false; film = true; model = null;
  if ($('one').hidden) panel = 'notes'; // closed by hand, it stays closed until you go back to the library
  if (clip?.cuts) panel = ''; // a cutscene opens as a full picture
  $('lib').hidden = true; $('one').hidden = false; menu(false); showRow(); refresh();
  return show(true);
}

// The row of small pictures: the open asset in the middle, its neighbours smaller on both sides.
const minis = new Map(); // drawn once, then kept
let row = [];
function mini(e, i) {
  const v = latest(e.asset), key = `${e.asset.id} ${v.v} ${e.type} ${e.clip?.id}`;
  let t = minis.get(key);
  if (!t) {
    const canvas = v.model ? el('canvas') : flat(e.asset, v);
    canvas.fill?.(); canvas.fill = null;
    minis.set(key, t = { canvas, e, dirty: !!v.model, box: el('button', { className: 'mini', title: e.name }, canvas) });
    t.box.setAttribute('aria-label', e.name);
  }
  t.box.onclick = () => i === cur || open(i);
  return t;
}
function showRow() {
  const around = [0, 1, -1, 2, -2, 3, -3].slice(0, list.length).sort((a, b) => a - b), before = row.findIndex(t => t.box.dataset.far === '0');
  const was = row[before]?.box, next = around.map(d => { const i = (cur + d + list.length) % list.length; return [mini(list[i], i), d]; });
  const from = next.findIndex(([t]) => t.box === was);
  row = next.map(([t, d]) => { t.box.dataset.far = Math.abs(d); if (d) t.box.removeAttribute('aria-current'); else t.box.setAttribute('aria-current', 'true'); return t; });
  $('minis').replaceChildren(...row.map(t => t.box));
  $('prev').disabled = $('next').disabled = list.length < 2;
  const slide = from < 0 ? 0 : Math.sign(from - around.indexOf(0));
  if (slide && !calm) $('minis').animate([{ transform: `translateX(${-slide * 70}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
}
// One picture per frame, once the open asset itself is there.
function drawRow() {
  if (!model && !$('big').hidden) return;
  const left = row.filter(t => t.dirty);
  left.forEach(t => { if (!t.model || t.model.gone) fetchModel(t); });
  const t = left.find(t => t.model && !t.model.gone);
  if (!t) return;
  viewer.mini(t.canvas, t.model, t.e.clip, t.e.clip?.cuts ? t.e.clip.seconds / 2 : 0, DAY, t.e.type === 'Animation' ? .85 : TILE_YAW); t.dirty = false;
  t.box.replaceChildren(el('img', { src: t.canvas.toDataURL('image/webp', .9), alt: '' })); // a canvas went blank when the window changed size
}

const full = () => !!document.fullscreenElement;
function toggleFull() { (full() ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => toast('Full screen is not available here.')); }
// In full screen the buttons leave when the mouse rests.
function wake() { $('one').classList.remove('rest'); clearTimeout(wake.t); if (full()) wake.t = setTimeout(() => $('one').classList.add('rest'), 2500); }

async function show(reframe) {
  const ask = show.ask = Symbol(), v = stepOf(), a = list[cur].asset;
  $('big').hidden = !v.model; $('media').hidden = !!v.model;
  $('media').replaceChildren(...(v.model ? [] : [flat(a, v, true)]));
  if (!v.model) { model = null; return; }
  try {
    const m = await viewer.load(file(a, v, v.model));
    if (show.ask !== ask) return; // moved on while it was loading
    model = m; viewer.use(m); if (reframe) aim(); refresh();
  } catch { if (show.ask === ask) toast('The 3D file of this version could not be opened.'); }
}

function pickVersion(v) {
  shown = v; layer = finalLayer(v); time = 0;
  clip = (v.clips || []).find(c => c.id === clip?.id) || idle(v);
  refresh(); show(true);
}

const codes = new Map(); // a saved version never changes, so its code is read once
function codePanel(a) {
  const v = a.versions.findLast(v => v.code && v.v <= shown.v), title = el('h2', { textContent: 'Code' });
  if (!v) return [title, el('p', { textContent: 'No code is saved for this asset yet.' })];
  const url = file(a, v, v.code), text = codes.get(url);
  if (text === undefined) {
    fetch(url).then(r => { if (!r.ok) throw 0; return r.text(); }).then(t => { codes.set(url, t); if (panel === 'code' && !$('one').hidden) refresh(); }, () => toast('The code file could not be read.'));
    return [title, el('p', { textContent: 'Loading…' })];
  }
  const copy = el('button', { textContent: 'Copy', onclick: () => navigator.clipboard.writeText(text).then(() => toast('Code copied.'), () => toast('Copying was blocked. Select the text instead.')) });
  return [title, el('p', { textContent: `Saved with version ${v.v}. ` }, copy), el('pre', { textContent: text })];
}

function aim() { viewer.frame(model, { yaw: list[cur].type === 'Animation' ? .85 : TILE_YAW, zoom: innerWidth > WIDE ? .92 : .8 }); place(); }
// Centres the asset in the room the panel and the row leave free, without touching the angle.
function place() { const wide = innerWidth > WIDE; viewer.shift = wide && panel && !full() ? .13 : 0; viewer.lift = wide ? .08 : .12; }
function menu(on) { $('menu').hidden = !on; $('exp').setAttribute('aria-expanded', on); }
function press(id, on) { $(id).setAttribute('aria-pressed', on); }

function refresh() {
  const { asset: a, type } = list[cur], v = shown, clips = v.clips || [], step = stepOf();
  tint(type); place();
  $('one').classList.toggle('noside', !panel);
  press('spin', viewer.controls.autoRotate); press('wire', wire); press('notes', panel === 'notes'); press('code', panel === 'code');
  const solid = !!step.model;
  $('film').hidden = !clip?.cuts; $('film').innerHTML = icon('film', film ? 'Film' : 'Free'); press('film', film);
  $('spin').hidden = $('wire').hidden = $('layers').hidden = !solid; $('sky').hidden = !solid || !!clip?.lights;
  $('sky').disabled = layer < 3; $('sky').innerHTML = icon('sky', night ? 'Night' : 'Day');
  $('play').hidden = !clip || !solid; $('pp').innerHTML = playing ? icon('pause', 'Pause') : icon('play', 'Play'); $('clip').textContent = clip?.name || '';
  $('place').replaceChildren(el('b', { textContent: list[cur].name }), ` ${cur + 1} of ${list.length}`);
  $('layers').replaceChildren(...LAYERS.map((n, i) => {
    const b = el('button', { innerHTML: icon(n, n), onclick: () => { layer = i; refresh(); show(); $('layers').children[i].firstChild.focus(); } });
    b.setAttribute('aria-pressed', i === layer); b.setAttribute('aria-label', n + ' layer');
    return el('li', { className: i <= layer ? 'on' : '' }, b);
  }));
  $('side').hidden = !panel;
  const top = $('side').scrollTop;
  if (panel === 'code') $('side').replaceChildren(...codePanel(a));
  else if (panel) {
    const dl = el('dl');
    for (const [k, t] of [['Type', a.type], ['Game', a.game], ['Version', v.v], ['Saved', v.date], ['From', v.from], ['Length', v.seconds && (v.seconds < 10 ? `${v.seconds.toFixed(1)} s` : clock(v.seconds))], ['Roblox file', v.roblox && 'Export it, then drop it into Studio'], ['Triangles', v.triangles?.toLocaleString('en')], ['Layer', step.step ? `saved in version ${step.v}` : layer < 2 ? 'made from the final model' : ''], ['Tags', (a.tags || []).join(', ')], ['Notes', v.notes], ['Your notes', a.own]]) if (t) dl.append(el('dt', { textContent: k }), el('dd', { textContent: t }));
    const chips = el('div', { className: 'clips' }, ...clips.map(c => { const b = el('button', { textContent: c.name, onclick: () => { clip = c; time = 0; playing = true; refresh(); } }); b.setAttribute('aria-pressed', c.id === clip?.id); return b; }));
    const versions = el('div', { className: 'clips' }, ...a.versions.toReversed().map(x => { const b = el('button', { textContent: `${x.v}${x.step ? ' ' + x.step : ''}`, onclick: () => pickVersion(x) }); b.setAttribute('aria-pressed', x.v === v.v); b.setAttribute('aria-label', `Version ${x.v} ${x.step || ''}`); return b; }));
    const pick = el('select', { onchange: () => window.desktop.group(a.id, pick.value).then(() => sync()).then(() => toast(pick.value ? `Moved to ${pick.value}.` : 'Sorted automatically again.'), () => toast('The group could not be changed.')) },
      el('option', { value: '', textContent: a.chosen ? 'Automatic' : `${a.group} (automatic)` }), ...library.groups.map(g => el('option', { value: g, textContent: g })));
    pick.value = a.chosen ? a.group : ''; pick.setAttribute('aria-label', 'Group');
    dl.prepend(el('dt', { textContent: 'Group' }), el('dd', {}, window.desktop ? pick : a.group)); // only the standalone app can write
    $('side').replaceChildren(el('h2', { textContent: a.name }), dl, ...(a.versions.length > 1 ? [el('h3', { textContent: `${a.versions.length} versions` }), versions] : []), ...(a.note ? [el('a', { className: 'note', href: `obsidian://open?path=${encodeURIComponent(a.note)}`, target: '_blank', innerHTML: icon('gem', 'Open in Obsidian') })] : []), ...(clips.length && a.type !== 'Cutscene' ? [el('h3', { textContent: `${clips.length} animations` }), chips] : []));
    $('side').scrollTop = top;
  }
  $('menu').replaceChildren(...[['Save as .glb', v.model], ['Save the picture', v.image], ['Save the video', v.video], ['Save the sound', v.sound], ['Save the Roblox file', v.roblox], ['Save the Blender file', v.blend], ['Save the code', v.code]].filter(x => x[1])
    .map(([t, f]) => el('a', { href: file(a, v, f), download: a.name + f.slice(f.lastIndexOf('.')), innerHTML: icon('save', t), onclick: () => menu(false) })));
}

let last = 0, turn = 0;
const DAY = { layer: 3, night: false, wire: false };
function frame(ms) {
  requestAnimationFrame(frame);
  const dt = Math.min(.1, (ms - last) / 1000); last = ms;
  if (!$('one').hidden) {
    drawRow();
    if (!model) return;
    if (playing && clip) time = (time + dt * $('speed').value) % clip.seconds;
    viewer.pose(model, clip?.id, time); viewer.direct(model, clip, time, film); viewer.setLook({ layer, night, wire });
    viewer.size($('big').clientWidth, $('big').clientHeight, Math.min(devicePixelRatio || 1, 2));
    viewer.controls.update(dt); viewer.render();
    if (clip) { if (document.activeElement !== $('seek') || playing) $('seek').value = time / clip.seconds * 1000; $('time').textContent = `${time.toFixed(2)} / ${clip.seconds.toFixed(2)} s`; }
    return;
  }
  // Tiles share one renderer. Still ones are drawn once; moving ones take turns so the grid stays smooth.
  const moves = t => t.canvas === hover || (!calm && kind === 'Animation'), wanted = tiles.filter(t => t.live && (t.dirty || moves(t)));
  const ready = wanted.filter(t => t.model && !t.model.gone), moving = ready.filter(moves);
  wanted.forEach(t => { if (!t.model || t.model.gone) fetchModel(t); });
  const batch = ready.filter(t => t.dirty).slice(0, 4);
  for (let i = 0; i < Math.min(8, moving.length); i++) batch.push(moving[turn++ % moving.length]);
  for (const t of new Set(batch)) {
    const s = moving.includes(t) ? ms / 1000 % t.e.clip?.seconds || 0 : t.e.clip?.cuts ? t.e.clip.seconds / 2 : 0;
    viewer.tile(t.canvas, t.model, t.e.clip, s, DAY, t.e.type === 'Animation' ? .85 : TILE_YAW, true); t.dirty = false;
  }
}

$('upload').onclick = () => showAdd() || toast('Adding files only works in the Library app.');
const home = () => { if (full()) document.exitFullscreen(); showLibrary(); $('grid').scrollTop = scrolled; }; // back to where you were
$('q').oninput = () => { if (kind !== 'Animation' && typed()) { kind = 'All'; group = ''; } showLibrary(); $('grid').scrollTop = 0; }; $('home').onclick = home; $('back').onclick = () => go('All');
$('prev').onclick = () => open(cur - 1); $('next').onclick = () => open(cur + 1);
$('film').onclick = () => { film = !film; if (!film) viewer.stepOut(); refresh(); };
$('spin').onclick = () => { viewer.controls.autoRotate = !viewer.controls.autoRotate; refresh(); };
$('wire').onclick = () => { wire = !wire; refresh(); };
$('sky').onclick = () => { night = !night; refresh(); };
$('notes').onclick = () => { panel = panel === 'notes' ? '' : 'notes'; refresh(); };
$('code').onclick = () => { panel = panel === 'code' ? '' : 'code'; refresh(); };
$('pp').onclick = () => { playing = !playing; refresh(); };
$('seek').oninput = e => { playing = false; time = Math.min(.9999, e.target.value / 1000) * clip.seconds; $('pp').innerHTML = icon('play', 'Play'); };
$('exp').onclick = () => menu($('menu').hidden);
document.querySelectorAll('[data-settings]').forEach(b => b.onclick = () => $('settings').showModal());
// Only the standalone app can open a folder picker.
document.querySelectorAll('[data-choose]').forEach(b => { b.hidden = !window.desktop; b.onclick = async () => { if (await window.desktop.choose(b.dataset.choose)) location.reload(); }; });
$('w-create').onclick = async () => { try { await window.desktop.create(); location.reload(); } catch (e) { $('w-bad').textContent = `The folder could not be created: ${e.message.replace(/^.*?Error: /, '')}`; } };
if (window.desktop) {
  const show = link => { $('c-open').hidden = !link; if (link) $('c-open').href = link; $('c-link').value = link; };
  window.desktop.chat().then(show);
  $('c-link').onchange = async () => {
    const link = await window.desktop.chat($('c-link').value.trim());
    if (link === null) $('c-done').textContent = 'That is not a claude.ai link.';
    else { $('c-done').textContent = ''; show(link); }
  };
  $('c-copy').onclick = async () => { await window.desktop.copyClaude(); $('c-done').textContent = 'Copied. Paste it in a terminal.'; };
}
$('close').onclick = () => $('settings').close();
// One small window both names a new folder and confirms a deletion.
function askFolder(add) {
  $('f-title').textContent = add ? 'New folder' : `Delete "${group}"?`;
  $('f-text').textContent = add ? '' : 'Only the folder goes. Its assets are kept and move to another folder or to Not sorted.';
  $('f-name').hidden = !add; $('f-name').value = add ? '' : group; $('f-ok').textContent = add ? 'Create' : 'Delete folder';
  $('f-ok').onclick = async () => {
    try { await window.desktop.folder($('f-name').value, add); } catch (e) { $('f-text').textContent = e.message.replace(/^.*?Error: /, ''); return; }
    $('f').close(); if (!add) go('All'); await sync();
  };
  $('f').showModal();
}
$('newfolder').onclick = () => askFolder(true); $('delfolder').onclick = () => askFolder(false);
$('f-cancel').onclick = () => $('f').close();
addEventListener('keydown', e => {
  if ($('one').hidden || document.querySelector('dialog[open]') || /INPUT|SELECT|AUDIO|VIDEO/.test(e.target.tagName)) return;
  const audio = $('media').querySelector('audio');
  if (e.key === 'ArrowLeft') open(cur - 1); else if (e.key === 'ArrowRight') open(cur + 1); else if (e.key === 'Escape') full() ? toggleFull() : home();
  else if (e.key.toLowerCase() === 'f' && !e.ctrlKey) toggleFull();
  else if (e.key === ' ' && e.target.tagName !== 'BUTTON' && audio) { e.preventDefault(); audio.paused ? audio.play() : audio.pause(); }
  else if (e.key === ' ' && e.target.tagName !== 'BUTTON' && clip) { e.preventDefault(); $('pp').click(); }
});
addEventListener('resize', () => { if ($('one').hidden) tiles.forEach(t => t.dirty = true); else place(); });
$('full').onclick = toggleFull;
addEventListener('fullscreenchange', () => { $('one').classList.toggle('full', full()); $('full').innerHTML = icon(full() ? 'small' : 'full'); $('full').setAttribute('aria-label', full() ? 'Leave full screen' : 'Full screen'); place(); wake(); });
for (const e of ['pointermove', 'pointerdown', 'keydown']) addEventListener(e, wake);

const showAdd = setupAdd({ assets: () => library.assets, saved: n => sync().then(() => toast(n > 1 ? `${n} assets saved.` : 'Saved.')) });

const look = await setupLayout(() => { if ($('one').hidden) showLibrary(); });

let known = '';
async function sync() {
  const text = await (await fetch('/api/assets')).text();
  if (text === known) return;
  library = JSON.parse(text); known = text; // parse first: an error page must not replace the library
  $('folder').textContent = $('w-folder').textContent = library.library;
  if (library.missing && window.desktop && !$('welcome').open) $('welcome').showModal();
  $('vault').textContent = library.notesError ? `The notes could not be written: ${library.notesError}` : library.notes ? `One note per asset in ${library.notes}` : 'Choose a folder in your vault to get one note per asset.';
  if ($('one').hidden) return showLibrary();
  // An asset is open: keep it on screen, with its new versions in the list.
  const now = list[cur], next = view(), at = next.findIndex(e => e.asset.id === now.asset.id && (kind !== 'Animation' || e.clip.id === now.clip.id));
  if (at < 0) return showLibrary();
  list = next; cur = at; showRow(); shown = list[cur].asset.versions.find(v => v.v === shown.v) || latest(list[cur].asset);
  refresh();
}
try {
  await sync(); requestAnimationFrame(frame);
  setInterval(() => document.hidden || sync().catch(() => {}), 3000); // new saves from Blender appear by themselves
} catch { $('grid').append(el('p', { className: 'warn', textContent: 'The library could not be read. Close the app and open it again.' })); }

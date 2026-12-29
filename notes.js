// One Obsidian note per asset, and the note "Assets" that links them all. The app writes only between its two markers; the rest of the note is yours.
import fs from 'node:fs/promises';
import path from 'node:path';
import { GROUPS } from './public/sort.js';
import { slug } from './store.js';

const START = '%% library : partie écrite par l\'app %%', END = '%% fin library %%';
const FR = { Model: 'Modèle', Animation: 'Animation', Thumbnail: 'Miniature', Cutscene: 'Cinématique', Map: 'Map', Effect: 'Effet', Image: 'Image', UI: 'Interface', Sound: 'Son', Script: 'Script' };
const line = t => String(t).replace(/\s+/g, ' ').replaceAll('%%', '%').replaceAll('|', '\\|');

function block(a, picture) {
  const v = a.versions.findLast(v => !v.step) || a.versions.at(-1), clips = v.clips || [];
  const facts = [`Version ${v.v} du ${v.date}`, a.type !== 'Cutscene' && clips.length && `${clips.length} animation${clips.length > 1 ? 's' : ''}`, v.triangles && `${v.triangles.toLocaleString('fr')} triangles`].filter(Boolean);
  return [START, `> [!abstract] ${FR[a.type] || a.type}${a.game ? ` · ${line(a.game)}` : ''}`, `> ${facts.join(' · ')}`, `> Rangé dans : ${a.group} #library/${slug(a.group)}`, '',
    ...(picture ? [`![[${picture}|500]]`, ''] : []),
    '| Version | Date | Étape | Notes |', '|---|---|---|---|', ...a.versions.toReversed().map(x => `| ${x.v} | ${x.date} | ${x.step || 'Fini'} | ${line(x.notes || '')} |`),
    ...(a.type !== 'Cutscene' && clips.length ? ['', `**Animations** : ${clips.map(c => line(c.name)).join(', ')}`] : []), END].join('\n');
}

function parse(text) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text), head = front?.[1] || '';
  const list = /^tags:[ \t]*(.*)((?:\r?\n[ \t]*- .*)*)/m.exec(head), at = text.indexOf(START), end = text.indexOf(END);
  const tags = list ? [...list[1].replace(/[[\]]/g, '').split(','), ...list[2].split('\n').map(t => t.replace(/^\s*- /, ''))].map(t => t.trim().replace(/^["'#]+|["']$/g, '')).filter(Boolean) : [];
  const own = at >= 0 && end > at ? text.slice(front?.[0].length || 0, at) + text.slice(end + END.length) : text.slice(front?.[0].length || 0);
  return { id: /^library:[ \t]*["']?([^"'\r\n]+)/m.exec(head)?.[1].trim(), tags, own: own.replace(/^## Mes notes\s*$/m, '').trim(), at, end };
}

// Every asset under its group. The links hold the folder, because other notes of the vault can have the same name.
async function writeIndex(file, assets) {
  let root = path.dirname(file);
  while (!await fs.stat(path.join(root, '.obsidian')).catch(() => null)) {
    if (root === path.dirname(root)) { root = path.dirname(path.dirname(file)); break; }
    root = path.dirname(root);
  }
  const link = a => `- [[${path.relative(root, a.note).replaceAll('\\', '/').replace(/\.md$/, '')}|${a.name.replace(/[[\]|\s]+/g, ' ')}]]`;
  const linked = assets.filter(a => a.note), groups = [...new Set([...GROUPS, ...linked.map(a => a.group)])].map(g => [g, linked.filter(a => a.group === g)]).filter(([, all]) => all.length);
  const body = [START, '> [!abstract] 📦 Assets', `> Les ${linked.length} assets de Library, rangés par groupe.`, ...groups.flatMap(([g, all]) => ['', `## ${g} (${all.length})`, '', ...all.map(link)]), END].join('\n');
  const old = await fs.readFile(file, 'utf8').catch(e => { if (e.code === 'ENOENT') return null; throw e; });
  if (old === null) return put(file, `---\ntags:\n  - index\n---\n${body}\n`);
  const { id, at, end } = parse(old);
  if (id || at < 0 || end < at) return; // a note of yours with this name stays as it is
  if (old.slice(at, end + END.length) !== body) await put(file, old.slice(0, at) + body + old.slice(end + END.length));
}

async function put(file, data) { // Obsidian ignores files that start with a dot
  const tmp = path.join(path.dirname(file), `.${process.pid}-${path.basename(file)}.tmp`);
  await fs.writeFile(tmp, data); await fs.rename(tmp, file);
}

// Creates and refreshes the notes, and gives each asset its tags, its notes and the path of its note.
export async function syncNotes(folder, library, assets) {
  await fs.mkdir(path.join(folder, 'Images'), { recursive: true });
  const index = path.join(folder, 'Assets.md'), found = new Map(), names = new Set([index.toLowerCase()]);
  const files = (await fs.readdir(folder, { recursive: true, withFileTypes: true })).filter(f => f.isFile() && !f.name.startsWith('.') && f.name.endsWith('.md')).map(f => path.join(f.parentPath, f.name));
  const texts = await Promise.all(files.map(f => fs.readFile(f, 'utf8')));
  for (const [i, file] of files.entries()) {
    const text = texts[i], note = parse(text);
    names.add(file.toLowerCase());
    if (note.id) found.set(note.id, { file, text, ...note });
  }
  const image = a => { const v = a.versions.findLast(v => !v.step) || a.versions.at(-1), source = v.picture || v.image; return { v, source, picture: source && `asset-${a.id}${path.extname(source)}` }; };
  await Promise.all(assets.map(async a => {
    const { v, source, picture } = image(a);
    if (picture) {
      const from = path.join(library, a.id, `v${v.v}`, source), to = path.join(folder, 'Images', picture);
      const [x, y] = await Promise.all([from, to].map(p => fs.stat(p).catch(() => null)));
      if (x && (x.size !== y?.size || x.mtimeMs > y.mtimeMs)) await put(to, await fs.readFile(from));
    }
  }));
  for (const a of assets) {
    const body = block(a, image(a).picture);
    let note = found.get(a.id);
    if (!note) {
      const name = a.name.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '') || a.id;
      const file = [name, `${name} (${slug(a.game || a.type)})`, a.id, `${a.id} (library)`].map(n => path.join(folder, `${n}.md`)).find(f => !names.has(f.toLowerCase()));
      if (!file) continue;
      const tags = ['asset', slug(FR[a.type] || a.type), ...(a.game ? [slug(a.game)] : [])];
      const text = `---\ntags:\n${tags.map(t => `  - ${t}\n`).join('')}categorie: "[[Assets]]"\nlibrary: ${a.id}\n---\n${body}\n\n## Mes notes\n\n`;
      await put(file, text); names.add(file.toLowerCase());
      note = { file, tags, own: '' };
    } else {
      let text = note.at >= 0 && note.end > note.at ? note.text.slice(0, note.at) + body + note.text.slice(note.end + END.length) : note.text;
      if (!/^categorie:/m.test(/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)[1])) text = text.replace(/^---(\r?\n)/, '---$1categorie: "[[Assets]]"$1');
      if (text !== note.text) await put(note.file, text);
    }
    Object.assign(a, { tags: note.tags, own: note.own, note: note.file });
  }
  await writeIndex(index, assets);
}

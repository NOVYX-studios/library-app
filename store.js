// Saves files (thumbnails, videos, code...) into the library. Same rules as blender/library_addon.py.
import fs from 'node:fs/promises';
import path from 'node:path';
import { roleOf, slug, TYPES } from './public/files.js';
import { GROUPS, groupsWith, LOCKED } from './public/sort.js';

export { slug, TYPES };
export const STEPS = ['Grey', 'Color', 'Shading', 'Background'];

async function readMeta(dir) {
  try { return JSON.parse(await fs.readFile(path.join(dir, 'asset.json'), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`${dir}: asset.json is damaged`); }
}

async function writeMeta(dir, meta) {
  await fs.writeFile(path.join(dir, 'asset.json.tmp'), JSON.stringify(meta, null, 1));
  await fs.rename(path.join(dir, 'asset.json.tmp'), path.join(dir, 'asset.json'));
}

// Your own folders are listed in folders.json, beside the assets. No asset is ever touched.
export async function readFolders(library) {
  try { const { added = [], removed = [] } = JSON.parse(await fs.readFile(path.join(library, 'folders.json'), 'utf8')); return { added, removed }; }
  catch (e) { if (e.code === 'ENOENT') return { added: [], removed: [] }; throw e; }
}

export async function editFolder(library, name, add) {
  name = String(name).trim();
  let { added, removed } = await readFolders(library);
  const now = groupsWith({ added, removed }), same = [...GROUPS, ...added].find(g => g.toLowerCase() === name.toLowerCase());
  if (add) {
    if (!/^[\p{L}\p{N} '&-]{1,30}$/u.test(name)) throw new Error('Use 1 to 30 letters, numbers or spaces');
    if (same && now.includes(same)) throw new Error('That folder already exists');
    if (same) removed = removed.filter(g => g !== same); else added.push(name);
  } else {
    if (!now.includes(name) || LOCKED.includes(name)) throw new Error('That folder cannot be deleted');
    if (added.includes(name)) added = added.filter(g => g !== name); else removed.push(name);
  }
  await fs.writeFile(path.join(library, 'folders.json'), JSON.stringify({ added, removed }));
}

// Puts an asset in the group you choose. An empty group gives it back to the automatic sorting.
export async function setGroup(library, id, group) {
  if (!id || path.basename(id) !== id || id.startsWith('.')) throw new Error(`Not an asset id: ${id}`);
  const groups = groupsWith(await readFolders(library));
  if (group && !groups.includes(group)) throw new Error(`Unknown group: ${group}. Use one of: ${groups.join(', ')}`);
  const dir = path.join(library, id), { group: _, ...meta } = await readMeta(dir) || {};
  if (!meta.versions) throw new Error(`No asset has the id "${id}"`);
  await writeMeta(dir, group ? { ...meta, group } : meta);
}

export async function saveFiles(library, { name, type, game = '', files = [], step = '', notes = '', code = '', seconds }) {
  name = name.trim(); game = game.trim();
  if (!name) throw new Error('Give the asset a name');
  if (!TYPES.includes(type) || !['', ...STEPS].includes(step)) throw new Error(`Unknown type or step: ${type}, ${step}`);
  const roles = {};
  for (const file of files) {
    const ext = path.extname(file).slice(1).toLowerCase(), role = roleOf(file);
    if (!role) throw new Error(`This kind of file cannot be saved: ${file}`);
    if (roles[role] || (role === 'code' && code)) throw new Error(`Only one ${role} per version: ${file}`);
    if (!(await fs.stat(file).catch(() => null))?.size) throw new Error(`Missing or empty file: ${file}`);
    roles[role] = { file, as: role === 'blend' ? 'source.blend' : `${role}.${ext}` };
  }
  if (!files.length && !code) throw new Error('Nothing to save: give at least one file, or code');
  if (!(await fs.stat(library).catch(() => null))?.isDirectory()) throw new Error(`The library folder does not exist: ${library}`);

  let dir = path.join(library, slug(name)), meta = await readMeta(dir);
  if (meta && slug(meta.game || '') !== slug(game)) { dir = path.join(library, `${slug(name)}-${slug(game)}`); meta = await readMeta(dir); }
  if (meta && meta.type !== type) throw new Error(`"${name}" is already saved as ${meta.type}. Use that type, or another name`);

  await fs.mkdir(dir, { recursive: true });
  const draft = await fs.mkdtemp(path.join(dir, '.saving-'));
  let v;
  try {
    const now = new Date(), entry = { date: new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) };
    if (files.length) entry.from = path.basename(files[0]);
    for (const [role, { file, as }] of Object.entries(roles)) { await fs.copyFile(file, path.join(draft, as)); entry[role] = as; }
    if (code) { entry.code = 'code.txt'; await fs.writeFile(path.join(draft, 'code.txt'), code); }
    if (seconds > 0 && Number.isFinite(seconds)) entry.seconds = Math.round(seconds * 100) / 100;
    if (step) entry.step = step;
    if (notes.trim()) entry.notes = notes.trim();
    v = Math.max(0, ...(await fs.readdir(dir)).map(d => Number(/^v(\d+)$/.exec(d)?.[1] || 0))) + 1;
    await fs.rename(draft, path.join(dir, `v${v}`)); // fails rather than replace a version
    meta = { versions: [], ...meta, name, type, game };
    meta.versions.push({ v, ...entry });
  } catch (e) {
    await fs.rm(draft, { recursive: true, force: true });
    if (!(await fs.readdir(dir)).length) await fs.rmdir(dir);
    throw e;
  }
  await writeMeta(dir, meta);
  return { id: path.basename(dir), v, folder: path.join(dir, `v${v}`) };
}

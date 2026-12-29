import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig } from './config.js';
import { syncNotes } from './notes.js';
import { groupOf, groupsWith } from './public/sort.js';
import { readFolders } from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.gif': 'image/gif' };

export async function listAssets(library) {
  const folders = await fs.readdir(library, { withFileTypes: true }).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
  if (!folders) return { library, assets: [], broken: [], missing: true };
  const assets = [], broken = [];
  const own = await readFolders(library).catch(e => { broken.push({ id: 'folders.json', why: e.message }); return {}; });
  await Promise.all(folders.filter(f => f.isDirectory()).map(async f => {
    try {
      const meta = JSON.parse(await fs.readFile(path.join(library, f.name, 'asset.json'), 'utf8'));
      if (!meta.name || !meta.versions?.length) throw new Error('no name or version');
      assets.push({ ...meta, id: f.name, group: groupOf(meta, own), chosen: !!meta.group });
    } catch (e) { broken.push({ id: f.name, why: e.message }); }
  }));
  assets.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { library, assets, broken, groups: groupsWith(own) };
}

// Resolve a URL path inside root, or null when it points outside.
function inside(root, rel) {
  const full = path.resolve(root, '.' + path.sep + rel);
  return full.startsWith(path.resolve(root) + path.sep) ? full : null;
}

// Both can be functions, because the folders can change while the app runs.
export function createServer(library, notes = '') {
  const folder = typeof library === 'function' ? library : () => library, vault = typeof notes === 'function' ? notes : () => notes;
  const roots = { get library() { return folder(); }, three: path.join(HERE, 'node_modules', 'three') };
  return http.createServer(async (req, res) => {
    const end = (code, body, type = 'text/plain') => res.writeHead(code, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
    try {
      // Refuse other host names, so a website cannot reach the library through DNS tricks.
      if (!/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || '')) return end(403, 'Local use only');
      if (req.method !== 'GET') return end(405, 'Read only');
      const url = decodeURIComponent(req.url.split('?')[0]);
      if (url === '/api/assets') {
        const all = await listAssets(folder());
        all.notes = vault();
        if (all.notes) await syncNotes(all.notes, all.library, all.assets).catch(e => { all.notesError = e.message; });
        return end(200, JSON.stringify(all), 'application/json');
      }
      const [, first, ...rest] = url.split('/');
      const file = roots[first] ? inside(roots[first], rest.join('/')) : inside(path.join(HERE, 'public'), url === '/' ? 'index.html' : url.slice(1));
      const stat = file && await fs.stat(file).catch(() => null);
      if (!stat?.isFile()) return end(404, 'Not found');
      const head = { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache', 'accept-ranges': 'bytes' };
      // Videos ask for a part of the file when you move through them.
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), start = range ? Number(range[1]) : 0, last = Math.min(range?.[2] ? Number(range[2]) : Infinity, stat.size - 1);
      if (range && start > last) return res.writeHead(416, { 'content-range': `bytes */${stat.size}` }).end();
      res.writeHead(range ? 206 : 200, { ...head, 'content-length': last - start + 1, ...(range && { 'content-range': `bytes ${start}-${last}/${stat.size}` }) });
      createReadStream(file, { start, end: Math.max(last, 0) }).on('error', () => res.destroy()).pipe(res);
    } catch (e) { end(e instanceof URIError ? 400 : 500, e.message); }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Development only: the app itself starts this server from main.js.
  const { library, notes } = readConfig(process.env.LIBRARY_DATA), port = Number(process.env.PORT) || 4870;
  createServer(library, notes).listen(port, '127.0.0.1', () => console.log(`Library: http://127.0.0.1:${port}/`));
}

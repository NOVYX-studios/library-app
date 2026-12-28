// Carries a model between the library and Roblox Studio on this PC. Nothing is uploaded to Roblox.
// Studio fetches from, or sends to, a one-time address that only this PC can reach.
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const HERE = import.meta.dirname, LIMIT = 2e6, WAIT = 10 * 60e3;
const lua = text => `"${[...text].map(c => /[\w .,()&'-]/.test(c) ? c : [...Buffer.from(c)].map(b => `\\${String(b).padStart(3, '0')}`).join('')).join('')}"`;

async function findBlender() {
  const home = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Blender Foundation');
  const found = (await fs.readdir(home).catch(() => [])).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  for (const f of found) { const exe = path.join(home, f, 'blender.exe'); if (await fs.stat(exe).catch(() => null)) return exe; }
  throw new Error('Blender was not found');
}

export async function runBlender(job, minutes = 5) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'library-studio-')), input = path.join(dir, 'job.json'), output = path.join(dir, 'done.json');
  try {
    await fs.writeFile(input, JSON.stringify(job));
    const log = await new Promise(async (ok, no) => execFile(await findBlender().catch(e => { no(e); throw e; }), ['-b', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1', '--python', path.join(HERE, 'blender', 'studio.py'), '--', input, output],
      { env: { ...process.env, TEMP: dir, TMP: dir }, windowsHide: true, timeout: minutes * 60e3, maxBuffer: 1e8 }, (e, out, err) => ok(out + err)));
    const done = await fs.readFile(output, 'utf8').catch(() => null);
    if (!done) throw new Error(log.split('\n').filter(l => /^\w+Error: /.test(l)).at(-1)?.trim().replace(/^(Runtime|Value)?Error: /, '') || 'Blender stopped before it was done');
    return JSON.parse(done);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

// Studio only accepts "localhost" without a port, so this has to be port 80. Transfers share it, each with its own address.
// An address closes after use, or after ten minutes; the port closes with the last one.
const open = new Map();
let servers = [], starting;
function closeOne(key) {
  clearTimeout(open.get(key)?.timer); open.delete(key);
  if (!open.size) { servers.forEach(s => s.close()); servers = []; starting = null; }
}
async function handler(req, res) {
  const [, key, step = ''] = req.url.split('/'), one = open.get(key);
  if (!/^localhost(:\d+)?$/.test(req.headers.host || '') || !one) return res.writeHead(404).end();
  try {
    let size = 0; const parts = [];
    for await (const p of req) { if ((size += p.length) > LIMIT) throw new Error('This piece is too big'); parts.push(p); }
    const { body, last } = await one.answer(step, req.method, Buffer.concat(parts).toString('utf8'));
    res.writeHead(200, { connection: 'close' }).end(body); if (last) closeOne(key);
  } catch (e) { res.writeHead(500, { connection: 'close' }).end(e.message); }
}
async function listen(port) {
  for (const host of ['127.0.0.1', '::1']) {
    const s = http.createServer(handler);
    try { await new Promise((ok, no) => s.on('error', no).listen(port, host, ok)); servers.push(s); }
    catch (e) { if (host === '127.0.0.1') throw new Error(e.code === 'EADDRINUSE' ? 'Another program uses port 80 on this PC, or another Claude session has a transfer open. Try again in a few minutes' : e.message); }
  }
}
export async function serveOnce(answer, port = 80) {
  const key = randomUUID(), close = () => closeOne(key), timer = setTimeout(close, WAIT); timer.unref();
  open.set(key, { answer, timer });
  try { await (starting ??= listen(port)); } catch (e) { close(); throw e; }
  return { url: `http://localhost${port === 80 ? '' : `:${port}`}/${key}`, close };
}

// What runs in Studio: it fetches the real code from this PC, so only a few lines have to be passed on.
const starter = url => `local module = Instance.new("ModuleScript")
module.Source = game:GetService("HttpService"):GetAsync(${lua(`${url}/code`)})
return require(module)()`;
const script = async (file, values) => Object.entries(values).map(([k, v]) => `local ${k} = ${v}\n`).join('') + `return function()\n${await fs.readFile(path.join(HERE, 'studio', file), 'utf8')}\nend\n`;

export async function toStudio(blend, name) {
  const { text, lost } = await runBlender({ do: 'out', blend });
  const plain = name.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('');
  const { url } = await serveOnce(async step => step === 'code' ? { body: await script('build.luau', { URL: lua(url), NAME: lua(`Mesh_${plain || 'Model'}`) }) } : { body: text, last: true });
  return { luau: starter(url), lost };
}

export async function fromStudio(library, { path: where, name, game, notes }, port) {
  const pieces = [];
  const steps = where.replace(/^game\./i, '').split('.').map(s => s.toLowerCase() === 'workspace' ? 'Workspace' : s);
  const { url, close } = await serveOnce(async (step, method, body) => {
    if (step === 'code') return { body: await script('read.luau', { URL: lua(url), PATH: `{ ${steps.map(lua).join(', ')} }` }) };
    if (method !== 'POST') throw new Error('Send the model here');
    if (step === 'piece') { pieces.push(JSON.parse(body)); return { body: 'ok' }; }
    const result = await runBlender({ do: 'in', library, pieces, name, game, notes: notes || `From Roblox Studio: ${where}` });
    return { body: JSON.stringify(result), last: true };
  }, port);
  return { luau: starter(url), close, url };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createServer, listAssets } from '../server.js';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lib été '));
const library = path.join(root, 'library');
await fs.mkdir(path.join(library, 'van', 'v1'), { recursive: true });
await fs.mkdir(path.join(library, 'cassé'));
await fs.writeFile(path.join(root, 'secret.txt'), 'secret');
await fs.writeFile(path.join(library, 'van', 'v1', 'model.glb'), 'glb');
await fs.writeFile(path.join(library, 'van', 'asset.json'), JSON.stringify({ name: 'Van', versions: [{ v: 1 }] }));
await fs.writeFile(path.join(library, 'cassé', 'asset.json'), '{ broken');
const server = createServer(library);
await new Promise(r => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
// raw http: fetch would tidy up "../" before sending it
const get = (url, host = `127.0.0.1:${port}`, method = 'GET') => new Promise((ok, no) => http.request({ port, host: '127.0.0.1', path: url, method, headers: { host } }, r => {
  let body = ''; r.on('data', d => body += d).on('end', () => ok({ status: r.statusCode, body }));
}).on('error', no).end());
test.after(async () => { server.close(); await fs.rm(root, { recursive: true }); });

test('lists good assets and reports broken ones instead of failing', async () => {
  const r = JSON.parse((await get('/api/assets')).body);
  assert.deepEqual(r.assets.map(a => a.id), ['van']);
  assert.deepEqual(r.broken.map(b => b.id), ['cassé']);
});
test('a missing library is an empty one', async () => { const none = await listAssets(path.join(root, 'nope')); assert.deepEqual(none.assets, []); assert.equal(none.missing, true); });
test('serves asset files', async () => assert.equal((await get('/library/van/v1/model.glb')).body, 'glb'));
test('sends the part of a video that is asked for', async () => {
  const part = range => fetch(`http://127.0.0.1:${port}/library/van/v1/model.glb`, { headers: { range } });
  const r = await part('bytes=1-1'); assert.equal(r.status, 206); assert.equal(await r.text(), 'l'); assert.equal(r.headers.get('content-range'), 'bytes 1-1/3');
  assert.equal(await (await part('bytes=1-')).text(), 'lb'); assert.equal((await part('bytes=9-')).status, 416);
});
test('never serves files outside its folders', async () => {
  for (const u of ['/library/../secret.txt', '/library/..%2fsecret.txt', '/library/..%5csecret.txt', '/../server.js', '/%2e%2e/package.json', '/library/', '/library/van'])
    assert.equal((await get(u)).status, 404, u);
  assert.equal((await get('/%E0%A4%A')).status, 400);
});
test('refuses other host names and anything but reading', async () => {
  assert.equal((await get('/api/assets', 'evil.example')).status, 403);
  assert.equal((await get('/api/assets', undefined, 'POST')).status, 405);
});

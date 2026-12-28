import test from 'node:test';
import assert from 'node:assert/strict';
import { fromStudio, serveOnce } from '../studio.js';

const PORT = 48731;
test('only answers its one-time address, and closes after use', async () => {
  const { url } = await serveOnce(async () => ({ body: 'data', last: true }), PORT);
  assert.equal((await fetch(`http://localhost:${PORT}/other`)).status, 404);
  assert.equal((await fetch(url.replace('localhost', '127.0.0.1'))).status, 404);
  assert.equal(await (await fetch(url)).text(), 'data');
  await assert.rejects(fetch(url));
});
test('a transfer nobody fetched does not block the next one', async () => {
  const a = await serveOnce(async () => ({ body: 'a', last: true }), PORT), b = await serveOnce(async () => ({ body: 'b', last: true }), PORT);
  assert.equal(await (await fetch(b.url)).text(), 'b');
  assert.equal(await (await fetch(a.url)).text(), 'a');
  await assert.rejects(fetch(a.url));
});
test('names from Studio cannot break out of the code', async () => {
  const { url, close } = await fromStudio('x', { path: 'game.Workspace.a"]] os.exit() --\n', name: 'x', game: '' }, PORT + 1), code = await (await fetch(`${url}/code`)).text(); close();
  assert.match(code.split('\n')[1], /^local PATH = \{ "Workspace", "a\\034\\093\\093 os", "exit\(\) --\\010" \}$/);
});

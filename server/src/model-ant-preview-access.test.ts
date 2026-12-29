import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import express from 'express';
import { previewPages } from './model-ant-preview-access';

test('only the standalone game and its assets load without preview credentials', async t => {
  const dist = await mkdtemp(join(tmpdir(), 'preview-pages-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await mkdir(join(dist, 'super-ant/assets'), { recursive: true });
  await writeFile(join(dist, 'super-ant/index.html'), 'game');
  await writeFile(join(dist, 'super-ant/assets/game.js'), 'script');
  const app = express();
  const password = 'local-test-password';
  app.use(previewPages(dist, password));
  app.use((_req, res) => res.send('private'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await new Promise<void>(resolve => server.once('listening', resolve));
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  for (const path of ['/super-ant', '/super-ant/', '/super-ant/index.html', '/super-ant/assets/game.js']) {
    const response = await fetch(url + path, { redirect: 'manual' });
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.has('www-authenticate'), false);
    assert.equal(await response.text(), path.endsWith('.js') ? 'script' : 'game');
  }
  for (const path of ['/', '/levels', '/classroom', '/assets/main.js', '/super-ant-extra', '/api/model-ant', '/api/maze-memory', '/api/model-war', '/api/swarm-ant']) {
    const response = await fetch(url + path);
    assert.equal(response.status, 401, path);
    assert.match(response.headers.get('www-authenticate') ?? '', /^Basic /);
  }
  const headers = { authorization: 'Basic ' + Buffer.from('preview:' + password).toString('base64') };
  assert.equal(await (await fetch(url + '/levels', { headers })).text(), 'private');
});

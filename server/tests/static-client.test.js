import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';

// Static files never touch the database, so a stub pool is enough here.
let server, base, html;
before(async () => {
  const { app } = createApp({ pool: { query: async () => ({ rows: [] }) }, bundle: true });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  html = await (await fetch(base + '/')).text();
});
after(() => server.close());

test('production page uses one hashed script and stylesheet, cached forever and compressed', async () => {
  const js = html.match(/\/app\.[0-9a-f]{12}\.js/)[0], css = html.match(/\/app\.[0-9a-f]{12}\.css/)[0];
  assert.doesNotMatch(html, /defer src="js\/|href="css\//);
  for (const url of [js, css]) {
    const r = await fetch(base + url, { headers: { 'accept-encoding': 'br' } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('cache-control'), /immutable/);
    assert.equal(r.headers.get('content-encoding'), 'br');
  }
  const body = await (await fetch(base + js)).text();
  for (const f of fs.readFileSync(path.join(config.clientDir, 'index.html'), 'utf8').matchAll(/defer src="([^"]+)"/g))
    assert.ok(body.includes(fs.readFileSync(path.join(config.clientDir, f[1]), 'utf8')), f[1] + ' is in the bundle');
});

test('page and service worker are revalidated, and every cached shell file exists', async () => {
  const page = await fetch(base + '/');
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.equal((await fetch(base + '/', { headers: { 'if-none-match': page.headers.get('etag'), 'cache-control': 'max-age=0' } })).status, 304);
  const sw = await (await fetch(base + '/sw.js')).text();
  const shell = JSON.parse(sw.match(/const SHELL = (\[.*?\]);/)[1]);
  assert.ok(shell.length > 5 && !shell.some((u) => u.startsWith('/api')));
  for (const u of shell) assert.equal((await fetch(base + u)).status, 200, u);
});

test('manifest icons exist and missing files are not answered with the page', async () => {
  const m = await (await fetch(base + '/manifest.webmanifest')).json();
  for (const i of m.icons) assert.equal((await fetch(base + i.src)).status, 200, i.src);
  assert.equal((await fetch(base + '/js/missing.js')).status, 404);
});

test('content security policy blocks inline script, and the client has none', async () => {
  const csp = (await fetch(base + '/')).headers.get('content-security-policy');
  assert.match(csp, /script-src 'self';/);
  const files = fs.readdirSync(path.join(config.clientDir, 'js'), { recursive: true }).filter((f) => String(f).endsWith('.js'));
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(config.clientDir, 'js', String(f)), 'utf8'), /[\s"]on(click|submit|change|input|load|error)="|javascript:/, String(f));
});

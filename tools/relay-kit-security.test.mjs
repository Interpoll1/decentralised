// Regression: the community relay kit must not serve files from disk.
// Gun.serve's `/gun/<path>` branch did, with no `..` filtering (arbitrary file read
// and directory listing on every operator's machine).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 5390 + Math.floor(Math.random() * 50);
let relay, dataDir;

// Raw request so `..` reaches the server unnormalized, exactly as an attacker sends it.
function get(path) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: PORT, path, method: 'GET' }, res => {
      let body = ''; res.on('data', c => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject); req.end();
  });
}

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'relay-kit-sec-'));
  relay = spawn(process.execPath, [fileURLToPath(new URL('../community-relay/kit/relay.js', import.meta.url))], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(PORT), UPSTREAM_PEERS: '', GUN_DATA_DIR: dataDir }, stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await get('/health')).status === 200) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('relay did not start');
});
after(() => { relay?.kill(); rmSync(dataDir, { recursive: true, force: true }); });

test('path traversal under /gun/ cannot read files', async () => {
  const res = await get('/gun/../../../../../../../../../etc/passwd');
  assert.equal(res.status, 404);
  assert.doesNotMatch(res.body, /root:/);
});

test('directories are not listed', async () => {
  const res = await get('/gun/../../../../../../../../');
  assert.equal(res.status, 404);
  assert.doesNotMatch(res.body, /\b(etc|usr|bin),/);
});

test('the relay still serves gun.js and health', async () => {
  const js = await get('/gun.js');
  assert.equal(js.status, 200);
  assert.ok(js.body.length > 10_000);
  assert.equal(JSON.parse((await get('/health')).body).status, 'ok');
});

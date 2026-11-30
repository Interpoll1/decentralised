import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { inlineScriptHashes, injectCsp } from './csp.mjs';

const sha = s => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;

test('hashes executable inline scripts only', () => {
  const html = `<head></head><script>a()</script><script type="module">b()</script>
    <script type="application/ld+json">{"x":1}</script><script src="/x.js"></script>`;
  assert.deepEqual(inlineScriptHashes(html), [sha('a()'), sha('b()')]);
});

test('injects one policy at the top of head and never twice', () => {
  const html = '<html><head><title>t</title></head><body><script>go()</script></body></html>';
  const once = injectCsp(html);
  assert.match(once, /<head>\n\s+<meta http-equiv="Content-Security-Policy"/);
  assert.ok(once.includes(sha('go()')));
  assert.ok(once.includes("object-src 'none'"));
  assert.doesNotMatch(once, /unsafe-inline'[^;]*;?\s*(?=.*script-src)/, 'no unsafe-inline for scripts');
  assert.equal(injectCsp(once), once);
});

test('script-src never allows unsafe-inline or unsafe-eval', () => {
  const policy = injectCsp('<head></head>').match(/script-src [^;]*/)[0];
  assert.doesNotMatch(policy, /unsafe-inline|'unsafe-eval'/);
});

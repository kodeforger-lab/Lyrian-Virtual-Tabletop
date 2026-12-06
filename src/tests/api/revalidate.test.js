// Big read-only lists: ETag, "unchanged" replies and gzip. Never stale, never shared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { startApp } from './helpers.js';

// node:http does not unpack gzip for us, so what is on the wire can be inspected.
const wire = (base, p, headers = {}) => new Promise((resolve, reject) => {
  http.get(base + p, { headers }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(chunks) }));
  }).on('error', reject);
});
const text = (r) => (r.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(r.raw) : r.raw).toString('utf8');

test('a big list is sent compressed with an ETag, and a repeat visit gets a 304 with no body', async () => {
  const t = await startApp();
  try {
    const first = await wire(t.base, '/api/official/items', { 'accept-encoding': 'gzip' });
    assert.equal(first.status, 200);
    assert.equal(first.headers['content-encoding'], 'gzip');
    assert.match(first.headers.etag, /^"[A-Za-z0-9_-]+-gzip"$/);
    assert.equal(first.headers['cache-control'], 'private, no-cache');
    assert.ok(first.headers['x-api-version'], 'the usual API headers are still there');
    assert.match(first.headers['x-content-type-options'], /nosniff/i);
    assert.match(first.headers.vary, /Accept-Encoding/);
    const items = JSON.parse(text(first)).items;
    assert.ok(Array.isArray(items) && items.length > 100);
    const plain = await wire(t.base, '/api/official/items', { 'accept-encoding': 'identity' });
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.ok(first.raw.length < plain.raw.length / 3, `gzip ${first.raw.length} vs ${plain.raw.length}`);
    assert.deepEqual(JSON.parse(text(plain)), JSON.parse(text(first)), 'same content either way');
    assert.doesNotMatch(plain.headers.etag, /gzip/, 'the two forms have different ETags');

    const again = await wire(t.base, '/api/official/items', { 'accept-encoding': 'gzip', 'if-none-match': first.headers.etag });
    assert.equal(again.status, 304);
    assert.equal(again.raw.length, 0);
    assert.equal(again.headers.etag, first.headers.etag);
    const weak = await wire(t.base, '/api/official/items', { 'accept-encoding': 'gzip', 'if-none-match': `W/${first.headers.etag}` });
    assert.equal(weak.status, 304, 'a weak validator from a proxy still matches');
    const cross = await wire(t.base, '/api/official/items', { 'accept-encoding': 'identity', 'if-none-match': first.headers.etag });
    assert.equal(cross.status, 200, 'a gzip validator does not answer for the uncompressed form');
  } finally { await t.stop(); }
});

test('a changed answer always has a new ETag, so nothing stale is ever shown', async () => {
  const t = await startApp();
  try {
    const a = await wire(t.base, '/api/compendium?q=a', { 'accept-encoding': 'gzip' });
    const b = await wire(t.base, '/api/compendium?q=zzzzzz', { 'accept-encoding': 'gzip' });
    assert.notEqual(a.headers.etag, b.headers.etag);
    const stale = await wire(t.base, '/api/compendium?q=zzzzzz', { 'accept-encoding': 'gzip', 'if-none-match': a.headers.etag });
    assert.equal(stale.status, 200);
    assert.equal(JSON.parse(text(stale)).total, 0);
  } finally { await t.stop(); }
});

test('small answers are not compressed, and ordinary routes keep no-store with no ETag', async () => {
  const t = await startApp();
  try {
    const small = await wire(t.base, '/api/rulebook?q=zzzzzzzz', { 'accept-encoding': 'gzip' });
    assert.equal(small.status, 200);
    assert.equal(small.headers['content-encoding'], undefined);
    assert.ok(small.headers.etag);
    const me = await wire(t.base, '/api/me', { 'accept-encoding': 'gzip' });
    assert.equal(me.headers['cache-control'], 'no-store');
    assert.equal(me.headers.etag, undefined);
    assert.equal(me.headers['content-encoding'], undefined);
  } finally { await t.stop(); }
});

test('errors on a list route are still plain JSON errors', async () => {
  const t = await startApp();
  try {
    const r = await wire(t.base, '/api/official/class/nosuchclassatall', { 'accept-encoding': 'gzip' });
    assert.equal(r.status, 404);
    assert.equal(JSON.parse(text(r)).error.code, 'not_found');
    assert.equal(r.headers['cache-control'], 'no-store');
  } finally { await t.stop(); }
});

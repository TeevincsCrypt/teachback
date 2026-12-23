// Checks our requests against a local stand-in built from the published docs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTranslator } from '../src/signspeak.js';

async function setup(t, replies) {
  const log = [];
  const server = createServer(async (req, res) => {
    const body = Buffer.concat(await req.toArray()).toString();
    const key = `${req.method} ${req.url}`;
    log.push({ key, headers: req.headers, body });
    const queue = replies[key] ?? [[404, { error: { code: 'not_found' } }]];
    const [status, json] = queue.length > 1 ? queue.shift() : queue[0];
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => { server.once('listening', r); });
  const dir = mkdtempSync(path.join(tmpdir(), 'tb-'));
  t.after(() => { server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true }); });
  const file = path.join(dir, 'v.webm');
  writeFileSync(file, 'VIDEO');
  return { log, video: { path: file, type: 'video/webm' }, api: createTranslator({ apiKey: 'k', baseUrl: `http://127.0.0.1:${server.address().port}`, waitMs: 1 }) };
}

test('uploads, waits until ready, then starts iris.5.glance', async (t) => {
  const { log, video, api } = await setup(t, {
    'POST /files': [[503, { error: { code: 'overloaded' } }], [201, { id: 'file_1', status: 'processing' }]],
    'GET /files/file_1': [[200, { id: 'file_1', status: 'processing' }], [200, { id: 'file_1', status: 'ready' }]],
    'POST /sign/translations': [[202, { id: 'slrtx_1', status: 'queued' }]],
  });
  assert.deepEqual(await api.submit(video), { jobId: 'slrtx_1', fileId: 'file_1' });
  const upload = log[1];
  assert.equal(upload.headers.authorization, 'Bearer k');
  assert.ok(upload.body.indexOf('name="purpose"') < upload.body.indexOf('name="file"'));
  assert.match(upload.body, /VIDEO/);
  const create = log.at(-1);
  assert.deepEqual(JSON.parse(create.body), { model: 'iris.5.glance', input: { file_id: 'file_1' }, response_format: 'json' });
  assert.ok(create.headers['idempotency-key']);
});

test('reads every job state', async (t) => {
  const { api } = await setup(t, {
    'GET /sign/translations/a': [[200, { status: 'queued' }], [200, { status: 'in_progress' }],
      [200, { status: 'completed', model: 'snap', text: 'Hi.', confidence: 0.8, segments: [{ id: 's', start: 0, end: 1, text: 'Hi.' }] }]],
    'GET /sign/translations/b': [[200, { status: 'failed', error: { code: 'processing_failed', message: 'x' } }]],
  });
  assert.equal((await api.check('a')).status, 'queued');
  assert.equal((await api.check('a')).status, 'processing');
  assert.deepEqual((await api.check('a')).translation, { model: 'snap', text: 'Hi.', confidence: 0.8, segments: [{ start: 0, end: 1, text: 'Hi.' }] });
  await assert.rejects(api.check('b'), (e) => /sign again/.test(e.userMessage));
});

test('a rejected file and a bad key give clear messages, and the upload is deleted', async (t) => {
  const a = await setup(t, { 'POST /files': [[201, { id: 'f', status: 'rejected', error: { message: 'bad' } }]], 'DELETE /files/f': [[200, {}]] });
  await assert.rejects(a.api.submit(a.video), (e) => /could not read this video/.test(e.userMessage));
  assert.equal(a.log.at(-1).key, 'DELETE /files/f');
  const b = await setup(t, { 'POST /files': [[401, { error: { code: 'invalid_api_key' } }]] });
  await assert.rejects(b.api.submit(b.video), (e) => /API key/.test(e.userMessage));
  assert.equal(b.log.length, 1);
});

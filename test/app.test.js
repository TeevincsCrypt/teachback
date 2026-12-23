import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { Store } from '../src/store.js';

const TEXT = 'I take amoxicillin, two tablets, twice a day.';
const instructions = { medicines: [{ name: 'Amoxicillin', dose: '1 tablet', timing: '2 times a day' }], warnings: [], followUp: '' };

/** A stand-in translator, used by tests only. */
const fake = (over = {}) => ({
  configured: true, model: 'fake', maxBytes: 1000, maxSeconds: 60, accept: ['video/webm', 'video/mp4'],
  submit: async () => ({ jobId: 'job1', fileId: 'file1' }),
  forget: async () => {},
  check: async () => ({ status: 'completed', translation: { text: TEXT, confidence: 0.4, segments: [{ text: TEXT, start: 1.5, end: 6 }] } }),
  ...over,
});

async function start(t, translator, options = {}) {
  const forgotten = [];
  translator.forget = async (id) => { forgotten.push(id); };
  const dir = mkdtempSync(path.join(tmpdir(), 'teachback-'));
  const store = new Store(dir);
  const server = createApp({ store, translator, clips: [], pollMs: 5, ...options }).listen(0);
  await new Promise((r) => { server.once('listening', r); });
  t.after(() => { server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true }); });
  const call = async (url, method = 'GET', body, type = 'application/json') => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, body: type === 'application/json' && body ? JSON.stringify(body) : body, headers: body ? { 'Content-Type': type } : {} });
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
  };
  const visit = (await call('/api/visits', 'POST', { instructions, visitDate: '2026-12-28', sample: 'antibiotic' })).body;
  const settled = async () => {
    for (;;) {
      const { body } = await call(`/api/visits/${visit.id}`);
      if (['completed', 'failed'].includes(body.translation?.status)) return body;
      await new Promise((r) => { setTimeout(r, 5); });
    }
  };
  return { call, visit, settled, store, dir, forgotten };
}
const upload = (s, body = 'video', type = 'video/webm') => s.call(`/api/patient/${s.visit.patientToken}/video`, 'POST', body, type);

test('sign, flag, clarify, record', async (t) => {
  const s = await start(t, fake());
  assert.equal((await upload(s)).status, 202);
  const done = await s.settled();
  const dose = done.result.items.find((i) => i.type === 'dose');
  assert.equal(dose.status, 'different');
  assert.equal(dose.time, 1.5);
  assert.equal(done.translation.weak, true);
  assert.deepEqual(s.forgotten, ['file1']);
  const marked = await s.call(`/api/visits/${s.visit.id}/items/m0-dose`, 'POST', { clarified: true, note: 'One tablet' });
  assert.equal(marked.body.clarified['m0-dose'].note, 'One tablet');
  const end = await s.call(`/api/visits/${s.visit.id}/finish`, 'POST');
  assert.ok(end.body.finishedAt);
  assert.equal((await upload(s)).status, 409);
});

test('the patient link never exposes flags, the translation or the clinician id', async (t) => {
  const s = await start(t, fake());
  await upload(s);
  await s.settled();
  const { body } = await s.call(`/api/patient/${s.visit.patientToken}`);
  assert.deepEqual(Object.keys(body).sort(), ['finished', 'followUpText', 'instructions', 'sent']);
  assert.equal((await s.call(`/api/visits/${s.visit.patientToken}`)).status, 404);
});

test('a failed translation can be retried', async (t) => {
  let fail = true;
  const s = await start(t, fake({ submit: async () => { if (fail) throw Object.assign(new Error('x'), { userMessage: 'Sign-Speak is busy.' }); return { jobId: 'b' }; } }));
  await upload(s);
  assert.equal((await s.settled()).translation.error, 'Sign-Speak is busy.');
  fail = false;
  await s.call(`/api/visits/${s.visit.id}/retry`, 'POST');
  assert.equal((await s.settled()).translation.status, 'completed');
});

test('a video with no signing asks for another try, with no flags', async (t) => {
  const s = await start(t, fake({ check: async () => ({ status: 'completed', translation: { text: ' ', confidence: null, segments: [] } }) }));
  await upload(s);
  const v = await s.settled();
  assert.equal(v.translation.status, 'failed');
  assert.match(v.translation.error, /did not pick up any signing/);
  assert.equal(v.result, null);
});

test('uploads are checked and leave no files behind', async (t) => {
  const s = await start(t, fake());
  assert.equal((await upload(s, 'x', 'text/html')).status, 415);
  assert.equal((await upload(s, 'x'.repeat(2000))).status, 413);
  assert.deepEqual(readdirSync(s.store.videos), []);
  await upload(s);
  assert.equal(readdirSync(s.store.videos).length, 1);
  await s.call(`/api/visits/${s.visit.id}`, 'DELETE');
  assert.deepEqual(readdirSync(s.store.videos), []);
});

test('no API key and hourly limit both fail clearly', async (t) => {
  const a = await start(t, fake({ configured: false }));
  await upload(a);
  assert.match((await a.settled()).translation.error, /no Sign-Speak API key/);
  const b = await start(t, fake(), { translationsPerHour: 1 });
  await upload(b);
  await b.settled();
  await upload(b);
  assert.match((await b.settled()).translation.error, /limit/);
});

test('mocked examples are marked as mocked', async (t) => {
  const s = await start(t, fake());
  const { body } = await s.call(`/api/visits/${s.visit.id}/example`, 'POST', { example: 'wrong-dose' });
  assert.equal(body.translation.source, 'mock');
  assert.equal(body.video, null);
});

test('bad instructions are refused', async (t) => {
  const s = await start(t, fake());
  for (const i of [{}, { medicines: [{ dose: '1 tablet' }] }, { warnings: ['x'], followUp: '2027-02-30' }]) {
    assert.equal((await s.call('/api/visits', 'POST', { instructions: i })).status, 400);
  }
});

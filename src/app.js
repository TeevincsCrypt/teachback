import express from 'express';
import { createWriteStream, existsSync, readFileSync, statSync, rmSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compare, itemsFor, longDate } from './compare.js';
import { addTimes, isWeak } from './segments.js';
import { cleanInstructions, isoDate } from './instructions.js';
import { samplesFor } from './samples.js';
import { newId } from './store.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const EXTENSIONS = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
const now = () => new Date().toISOString();

/** Demo clips are only offered when their entry records the signer's consent. */
export function loadClips(dir = path.join(ROOT, 'demo-clips')) {
  try {
    return JSON.parse(readFileSync(path.join(dir, 'clips.json'), 'utf8'))
      .filter((c) => c.consent === true && c.file === path.basename(c.file) && existsSync(path.join(dir, c.file)))
      .map((c, i) => ({ id: String(i), title: c.title, sample: c.sample, path: path.join(dir, c.file), type: c.file.endsWith('.webm') ? 'video/webm' : c.file.endsWith('.mov') ? 'video/quicktime' : 'video/mp4' }));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('demo-clips/clips.json could not be read:', err.message);
    return [];
  }
}

export function createApp({ store, translator, clips = loadClips(), translationsPerHour = 60, retentionHours = 24, pollMs = 3000, timeoutMs = 15 * 60_000 }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; media-src 'self' blob:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'Permissions-Policy': 'camera=(self), microphone=()',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });
  const json = express.json({ limit: '64kb' });

  /* ----- translation jobs ----- */

  const recent = [];
  const overLimit = () => {
    while (recent.length && Date.now() - recent[0] > 3600_000) recent.shift();
    return recent.length >= translationsPerHour;
  };

  const finish = (visit, translation, source) => {
    const { items, extras } = compare(visit.instructions, translation.text, visit.visitDate);
    visit.translation = { ...translation, weak: isWeak(translation), status: 'completed', source, completedAt: now() };
    visit.result = { items: addTimes(items, translation), extras };
    store.save();
  };

  /** Submits the visit's video (or resumes a known job) and polls to the end. */
  async function runTranslation(visit) {
    const run = visit.translation.run;
    const current = () => store.get(visit.id) === visit && visit.translation.run === run;
    let { fileId } = visit.translation;
    try {
      if (!visit.translation.jobId) {
        const job = await translator.submit({ path: videoFile(visit), type: visit.video.type });
        fileId = job.fileId;
        if (!current()) return;
        Object.assign(visit.translation, { jobId: job.jobId, fileId, status: 'queued' });
        store.save();
      }
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const job = await translator.check(visit.translation.jobId);
        if (!current()) return;
        // Nothing picked up is not the same as a patient who left everything out.
        if (job.status === 'completed' && !job.translation.text.trim()) {
          throw Object.assign(new Error('empty translation'), { userMessage: 'Sign-Speak did not pick up any signing in this video. Ask the patient to sign again, with hands and face in view and good light.' });
        }
        if (job.status === 'completed') return finish(visit, { jobId: visit.translation.jobId, model: translator.model, ...job.translation }, 'api');
        if (job.status !== visit.translation.status) { visit.translation.status = job.status; store.save(); }
        if (Date.now() > deadline) throw Object.assign(new Error('timeout'), { userMessage: 'The translation is taking too long. Try again.' });
        await new Promise((r) => { setTimeout(r, pollMs).unref?.(); });
        if (!current()) return;
      }
    } catch (err) {
      if (!current()) return;
      console.error(`translation failed: ${err.message}`);
      visit.translation = { ...visit.translation, status: 'failed', error: err.userMessage ?? 'The translation did not finish. Try again.' };
      store.save();
    } finally {
      if (fileId) translator.forget(fileId);
    }
  }

  const videoFile = (visit) => (visit.video.demo ? clips.find((c) => c.id === visit.video.demo)?.path : store.videoPath(visit.video.file));

  function startTranslation(visit) {
    visit.result = null;
    visit.clarified = {};
    visit.finishedAt = null;
    if (!translator.configured) {
      visit.translation = { status: 'failed', error: 'This server has no Sign-Speak API key yet, so the video could not be translated.' };
    } else if (overLimit()) {
      visit.translation = { status: 'failed', error: 'This demo has reached its translation limit for the hour. Try again later.' };
    } else {
      recent.push(Date.now());
      visit.translation = { status: 'sending', run: newId() };
      runTranslation(visit);
    }
    store.save();
  }

  for (const v of store.visits.values()) {
    if (['sending', 'queued', 'processing'].includes(v.translation?.status)) runTranslation(v);
  }

  /* ----- helpers ----- */

  const byId = (req, res, next) => {
    req.visit = store.get(req.params.id);
    return req.visit ? next() : res.status(404).json({ error: 'This visit was not found. It may have been deleted.' });
  };
  const byToken = (req, res, next) => {
    req.visit = store.byPatient(req.params.token);
    return req.visit ? next() : res.status(404).json({ error: 'This link does not work any more. Please ask your clinic for a new one.' });
  };
  const publicTranslation = (t) => {
    if (!t) return null;
    const { run, fileId, ...rest } = t;
    return rest;
  };
  const clinicianView = (v) => ({
    id: v.id, patientToken: v.patientToken, createdAt: v.createdAt, visitDate: v.visitDate, label: v.label, attempt: v.attempt,
    instructions: v.instructions, planned: itemsFor(v.instructions), followUpText: v.instructions.followUp ? longDate(v.instructions.followUp) : null,
    video: v.video && { type: v.video.type, at: v.video.at, demo: Boolean(v.video.demo) },
    translation: publicTranslation(v.translation), result: v.result, clarified: v.clarified, finishedAt: v.finishedAt,
    examples: v.sample ? samplesFor(v.visitDate).find((s) => s.id === v.sample)?.examples.map(({ id, title }) => ({ id, title })) ?? [] : [],
  });
  // The patient never sees flags or the translation, only their instructions.
  const patientView = (v) => ({
    instructions: v.instructions, followUpText: v.instructions.followUp ? longDate(v.instructions.followUp) : null,
    sent: Boolean(v.video), finished: Boolean(v.finishedAt),
  });
  const sendVideo = (req, res) => {
    const file = req.visit.video && videoFile(req.visit);
    if (!file || !existsSync(file)) return res.status(404).json({ error: 'There is no video for this visit.' });
    return res.sendFile(file, { headers: { 'Content-Type': req.visit.video.type, 'Cache-Control': 'private, no-store' }, dotfiles: 'allow' });
  };
  const notFinished = (req, res, next) =>
    (req.visit.finishedAt ? res.status(409).json({ error: 'This visit is already finished.' }) : next());

  /* ----- clinician ----- */

  app.get('/api/config', (req, res) => res.json({
    apiReady: translator.configured, model: translator.model, maxBytes: translator.maxBytes, maxSeconds: translator.maxSeconds, accept: translator.accept, retentionHours,
    clips: clips.map(({ id, title, sample }) => ({ id, title, sample })),
  }));
  app.get('/api/samples', (req, res) => res.json(samplesFor(isoDate(req.query.today))));

  app.post('/api/visits', json, (req, res) => {
    const { instructions, errors } = cleanInstructions(req.body?.instructions);
    if (errors.length) return res.status(400).json({ error: errors.join(' ') });
    const visit = store.add({
      id: newId(), patientToken: newId(), createdAt: now(), visitDate: isoDate(req.body.visitDate), label: String(req.body.label ?? '').trim().slice(0, 60),
      sample: samplesFor('2026-01-01').some((s) => s.id === req.body.sample) ? req.body.sample : null,
      instructions, video: null, attempt: 0, translation: null, result: null, clarified: {}, finishedAt: null,
    });
    return res.status(201).json(clinicianView(visit));
  });

  app.get('/api/visits/:id', byId, (req, res) => res.json(clinicianView(req.visit)));
  app.get('/api/visits/:id/video', byId, sendVideo);
  app.delete('/api/visits/:id', byId, (req, res) => { store.remove(req.visit); res.status(204).end(); });

  app.post('/api/visits/:id/retry', byId, notFinished, (req, res) => {
    if (!req.visit.video) return res.status(409).json({ error: 'There is no video to translate yet.' });
    if (req.visit.translation?.status !== 'failed') return res.status(409).json({ error: 'This video is already being translated.' });
    startTranslation(req.visit);
    return res.json(clinicianView(req.visit));
  });

  app.post('/api/visits/:id/clip', json, byId, notFinished, (req, res) => {
    const clip = clips.find((c) => c.id === req.body?.clip);
    if (!clip) return res.status(404).json({ error: 'That demo clip was not found.' });
    store.removeVideo(req.visit);
    req.visit.video = { demo: clip.id, type: clip.type, at: now() };
    req.visit.attempt++;
    startTranslation(req.visit);
    return res.json(clinicianView(req.visit));
  });

  // Mocked path: runs the real comparison on text we typed. Always labelled.
  app.post('/api/visits/:id/example', json, byId, notFinished, (req, res) => {
    const example = samplesFor(req.visit.visitDate).find((s) => s.id === req.visit.sample)?.examples.find((e) => e.id === req.body?.example);
    if (!example) return res.status(404).json({ error: 'That example was not found.' });
    store.removeVideo(req.visit);
    Object.assign(req.visit, { attempt: req.visit.attempt + 1, clarified: {}, finishedAt: null });
    finish(req.visit, { text: example.text, confidence: null, segments: [] }, 'mock');
    return res.json(clinicianView(req.visit));
  });

  app.post('/api/visits/:id/items/:item', json, byId, notFinished, (req, res) => {
    if (!req.visit.result?.items.some((i) => i.id === req.params.item)) return res.status(404).json({ error: 'That item was not found.' });
    if (req.body?.clarified) req.visit.clarified[req.params.item] = { at: now(), note: String(req.body.note ?? '').trim().slice(0, 300) };
    else delete req.visit.clarified[req.params.item];
    store.save();
    return res.json(clinicianView(req.visit));
  });

  app.post('/api/visits/:id/finish', byId, notFinished, (req, res) => {
    if (!req.visit.result) return res.status(409).json({ error: 'There is nothing to record yet.' });
    req.visit.finishedAt = now();
    store.save();
    return res.json(clinicianView(req.visit));
  });

  /* ----- patient ----- */

  app.get('/api/patient/:token', byToken, (req, res) => res.json(patientView(req.visit)));

  app.post('/api/patient/:token/video', byToken, notFinished, async (req, res) => {
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!translator.accept.includes(type) || !EXTENSIONS[type]) {
      return res.status(415).json({ error: 'That file type does not work. Please choose a different video.' });
    }
    const tooBig = () => Object.assign(new Error('too big'), { tooBig: true });
    const file = `${newId()}.${EXTENSIONS[type]}`;
    let size = 0;
    const counter = new Transform({
      transform(chunk, _enc, done) {
        size += chunk.length;
        done(size > translator.maxBytes ? tooBig() : null, chunk);
      },
    });
    try {
      if (Number(req.headers['content-length']) > translator.maxBytes) throw tooBig();
      await pipeline(req, counter, createWriteStream(store.videoPath(file)));
      if (!statSync(store.videoPath(file)).size) throw new Error('empty upload');
    } catch (err) {
      rmSync(store.videoPath(file), { force: true });
      if (res.destroyed) return undefined;
      return err.tooBig
        ? res.status(413).set('Connection', 'close').json({ error: 'This video is too long. Please make a shorter one.' })
        : res.status(400).json({ error: 'The video did not arrive. Please send it again.' });
    }
    const visit = store.byPatient(req.params.token);
    if (!visit || visit.finishedAt) { // deleted or finished while uploading
      rmSync(store.videoPath(file), { force: true });
      return res.status(409).json({ error: 'This visit is already finished.' });
    }
    store.removeVideo(visit);
    visit.video = { file, type, at: now() };
    visit.attempt++;
    startTranslation(visit);
    return res.status(202).json(patientView(visit));
  });

  /* ----- pages ----- */

  const page = (name) => (req, res) => res.sendFile(path.join(ROOT, 'public', name));
  app.get('/healthz', (req, res) => res.json({ ok: true }));
  app.get('/patient/:token', page('patient.html'));
  app.get('/review/:id', page('review.html'));
  app.use('/fonts', express.static(path.join(ROOT, 'node_modules/@fontsource/atkinson-hyperlegible/files'), { maxAge: '30d' }));
  app.use(express.static(path.join(ROOT, 'public')));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (!err.status || err.status >= 500) console.error(err);
    return res.status(err.status || 500).json({ error: err.status === 400 ? 'That request could not be read.' : 'Something went wrong. Try again.' });
  });
  return app;
}

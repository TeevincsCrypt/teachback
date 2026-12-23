import { h, api, $, clock, plural } from '/lib.js';

const id = location.pathname.split('/').pop();
const base = `/api/visits/${id}`;
const main = $('main');
let visit;
let config;
let timer;

const TAGS = { matched: '✓ Matched', different: '≠ Different', missing: '? Missing' };
const PROGRESS = {
  sending: 'Sending the video to Sign-Speak…',
  queued: 'The video is waiting in line at Sign-Speak…',
  processing: 'Sign-Speak is translating the video…',
};
const button = (label, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, label);
const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const tag = (s) => h('span', { class: `tag ${s}` }, TAGS[s]);

/** Runs a change, redraws, and reports a problem next to the page title. */
async function act(url, options, focus) {
  try {
    visit = await api(url, options);
    draw();
    if (focus) $(focus)?.focus();
  } catch (err) {
    $('problem').textContent = err.message;
    $('problem').scrollIntoView({ block: 'center' });
  }
}

/* ----- getting a sign-back ----- */

function handOver() {
  const link = `${location.origin}/patient/${visit.patientToken}`;
  const copied = h('span', { role: 'status' });
  return h('section', { class: 'stack' },
    h('h2', {}, visit.video ? 'Ask the patient to sign again' : 'Next: the patient signs back'),
    h('p', {}, 'Open the patient screen on this device, or send the link to a phone or tablet with a camera. Results appear here by themselves.'),
    h('div', { class: 'row' },
      h('a', { class: 'button main', href: link, target: '_blank', rel: 'noopener' }, 'Open the patient screen'),
      button('Copy the patient link', async () => {
        try { await navigator.clipboard.writeText(link); copied.textContent = 'Copied'; } catch { copied.textContent = link; }
      }), copied),
    !config.apiReady && h('p', { class: 'notice' }, 'This server has no Sign-Speak API key yet. Videos can be recorded, but not translated.'),
    demoTools());
}

function demoTools() {
  const clips = config.clips.filter((c) => !c.sample || c.sample === visit.sample);
  return [
    clips.length > 0 && h('section', { class: 'samples stack' }, h('h3', {}, 'Try a recorded clip'),
      h('p', {}, 'Signed for this demo with the signer’s consent, and translated live by Sign-Speak.'),
      h('div', { class: 'row' }, clips.map((c) => button(c.title, () => act(`${base}/clip`, { method: 'POST', body: { clip: c.id } }))))),
    visit.examples.length > 0 && h('details', {}, h('summary', {}, 'No camera or signer? Try a mocked example'),
      h('div', { class: 'stack' },
        h('p', {}, 'These skip the video and the Sign-Speak API. They run the real comparison on a translation we typed ourselves.'),
        h('div', { class: 'row' }, visit.examples.map((e) => button(`Mocked: ${e.title}`, () => act(`${base}/example`, { method: 'POST', body: { example: e.id } })))))),
  ];
}

/* ----- translation with highlights ----- */

function highlighted() {
  const { text } = visit.translation;
  if (!text) return h('p', { class: 'words' }, 'The translation came back empty. The signing may not have been picked up.');
  const spans = visit.result.items.flatMap((i) => i.evidence.map((e) => ({ ...e, item: i.id, status: i.status })))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  let at = 0;
  for (const s of spans) {
    if (s.start < at) continue; // overlaps one already drawn
    out.push(text.slice(at, s.start), h('mark', { class: s.status, 'data-item': s.item }, text.slice(s.start, s.end)));
    at = s.end;
  }
  return h('p', { class: 'words' }, out, text.slice(at));
}

const point = (item, on) => document.querySelectorAll(`mark[data-item="${item}"]`).forEach((m) => m.classList.toggle('on', on));

function videoPanel() {
  const t = visit.translation;
  const mock = t.source === 'mock';
  return h('div', { class: 'left stack' },
    mock ? h('div', { class: 'novideo' }, 'No video. This is a mocked example.')
      : h('video', { id: 'video', src: `${base}/video?${visit.attempt}`, controls: true, muted: true, playsInline: true, preload: 'metadata', 'aria-label': 'The patient’s signed video. It has no sound. The English translation is below.' }),
    h('h2', {}, mock ? 'Example translation (mocked)' : 'English translation'),
    highlighted(),
    !mock && h('p', { class: 'hint' }, `Translated by Sign-Speak (${t.model}).`, typeof t.confidence === 'number' && ` Confidence score for the whole video: ${t.confidence.toFixed(2)} out of 1.`));
}

/* ----- items ----- */

function clarify(item) {
  const done = visit.clarified[item.id];
  if (visit.finishedAt) return done ? h('p', {}, `Clarified at ${time(done.at)}${done.note ? `: ${done.note}` : ''}`) : h('p', { class: 'weak' }, 'Not clarified');
  if (done) {
    return h('div', { class: 'row' }, h('strong', {}, `✓ Clarified at ${time(done.at)}`), done.note && h('span', {}, done.note),
      button('Undo', () => act(`${base}/items/${item.id}`, { method: 'POST', body: { clarified: false } }, `clarify-${item.id}`), { id: `undo-${item.id}`, class: 'plain', 'aria-label': `Undo clarified for ${item.group}: ${item.label}` }));
  }
  const note = h('input', { id: `note-${item.id}`, maxlength: '300', autocomplete: 'off' });
  return h('div', { class: 'stack' },
    h('label', {}, 'What you clarified ', h('span', { class: 'hint' }, '(optional)'), note),
    h('div', {}, button('Mark as clarified', () => act(`${base}/items/${item.id}`, { method: 'POST', body: { clarified: true, note: note.value } }, `undo-${item.id}`),
      { id: `clarify-${item.id}`, class: 'main', 'aria-label': `Mark as clarified: ${item.group}, ${item.label}` })));
}

const watch = (item) => typeof item.time === 'number' && visit.translation.source === 'api'
  && button(`Watch at ${clock(item.time)}`, () => {
    const v = $('video');
    v.currentTime = Math.max(0, item.time - 0.5);
    v.play();
    v.scrollIntoView({ block: 'nearest' });
  }, { 'aria-label': `Watch the signing at ${clock(item.time)} for ${item.group}: ${item.label}` });

const flagCard = (item) => h('li', {
  class: `item ${item.status} ${visit.clarified[item.id] ? 'done' : ''}`, onmouseenter: () => point(item.id, true), onmouseleave: () => point(item.id, false), onfocusin: () => point(item.id, true), onfocusout: () => point(item.id, false),
},
h('div', { class: 'head' }, h('h3', {}, item.type === 'warning' || item.type === 'followup' ? item.label : `${item.group}: ${item.label.toLowerCase()}`), tag(item.status)),
h('dl', { class: 'pair' },
  h('div', {}, h('dt', {}, 'Instruction'), h('dd', {}, item.expected)),
  h('div', {}, h('dt', {}, 'Signed back'), h('dd', {}, item.heard ?? (item.status === 'missing' ? 'Not found' : '')))),
h('p', {}, item.reason), item.note && h('p', {}, item.note),
h('div', { class: 'row' }, watch(item)), clarify(item));

const matchedRow = (item) => h('li', {},
  h('div', { class: 'row' }, tag('matched'), h('strong', {}, item.type === 'warning' ? item.expected : `${item.label}: ${item.expected}`), item.heard && h('span', {}, `signed “${item.heard}”`), watch(item)),
  item.note && h('p', {}, `Check: ${item.note}`));

/* ----- record ----- */

function record() {
  const { items } = visit.result;
  const flagged = items.filter((i) => i.status !== 'matched');
  const outcome = (i) => (i.status === 'matched' ? 'Nothing to clarify' : visit.clarified[i.id] ? `Clarified ${time(visit.clarified[i.id].at)}${visit.clarified[i.id].note ? `: ${visit.clarified[i.id].note}` : ''}` : 'Not clarified');
  return h('section', { class: 'stack', 'aria-labelledby': 'rec' },
    h('h1', { id: 'rec', tabindex: '-1' }, 'Visit record'),
    visit.translation.source === 'mock' && h('p', { class: 'mocked' }, 'Mocked example. No video was signed or translated.'),
    h('p', {}, `${visit.label ? `${visit.label}. ` : ''}Visit date ${visit.visitDate}. Finished ${new Date(visit.finishedAt).toLocaleString()}. Sign-back attempt ${visit.attempt}.`),
    h('p', { class: 'big' }, `${plural(items.length, 'item')} checked, ${flagged.length} flagged, ${flagged.filter((i) => visit.clarified[i.id]).length} clarified.`),
    h('div', { class: 'table' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Instruction', 'Result', 'Outcome'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, items.map((i) => h('tr', {}, h('td', {}, h('strong', {}, i.type === 'warning' || i.type === 'followup' ? i.label : `${i.group}: ${i.label.toLowerCase()}`), h('br'), i.expected),
        h('td', {}, tag(i.status), i.heard && i.status !== 'matched' && h('div', {}, `Signed “${i.heard}”`)), h('td', {}, outcome(i))))))),
    visit.translation.weak && h('p', { class: 'weak' }, `Weak translation: Sign-Speak scored it ${visit.translation.confidence.toFixed(2)} out of 1.`),
    h('p', {}, h('strong', {}, 'Translation: '), visit.translation.text || '(empty)'),
    h('p', { class: 'hint' }, 'Flags are a prompt for a clinician to review, not a medical judgment and not medical advice.'),
    h('div', { class: 'row noprint' }, button('Print or save as PDF', () => print(), { class: 'main' }), h('a', { class: 'button', href: '/' }, 'Start a new visit'), deleter()));
}

function deleter() {
  const b = button('Delete this visit', async () => {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Delete the video and record now?'; return; }
    try { await api(base, { method: 'DELETE' }); location.href = '/'; } catch (err) { $('problem').textContent = err.message; }
  }, { class: 'plain' });
  return b;
}

/* ----- page ----- */

function results() {
  const { items, extras } = visit.result;
  const flags = items.filter((i) => i.status !== 'matched');
  const ok = items.filter((i) => i.status === 'matched');
  const open = flags.filter((i) => !visit.clarified[i.id]).length;
  return [
    visit.translation.source === 'mock' && h('p', { class: 'mocked' }, 'Mocked example. The translation was typed by us, not returned by Sign-Speak. The comparison is real.'),
    h('div', { class: 'review' }, videoPanel(), h('div', { class: 'stack' },
      h('h2', {}, flags.length ? `${plural(flags.length, 'item')} to go over` : 'Nothing was flagged'),
      h('p', { class: 'hint' }, 'A prompt for you to review, not a medical judgment and not medical advice.'),
      visit.translation.weak && h('p', { class: 'bad weak' }, `Weak translation: Sign-Speak scored it ${visit.translation.confidence.toFixed(2)} out of 1. Any result below may be wrong, including matches. Watch the video or ask the patient again.`),
      extras.map((x) => h('p', { class: 'notice' }, x)),
      h('ul', { class: 'items' }, flags.map(flagCard)),
      ok.length > 0 && [h('h2', {}, `${plural(ok.length, 'item')} matched`), h('ul', { class: 'compact' }, ok.map(matchedRow))],
      h('div', { class: 'stack' },
        open > 0 && h('p', {}, `${plural(open, 'flag')} not marked as clarified. If you finish now, the record will say so.`),
        h('div', { class: 'row' }, button('Finish and make the record', () => act(`${base}/finish`, { method: 'POST' }, 'rec'), { class: open ? '' : 'main' }))))),
    h('details', {}, h('summary', {}, 'Sign again or try another example'), handOver()),
  ];
}

function draw() {
  const t = visit.translation;
  const status = t?.status;
  const problem = h('p', { id: 'problem', class: 'error', role: 'alert' });
  if (visit.finishedAt) { main.replaceChildren(...[problem, record(), h('details', { class: 'noprint' }, h('summary', {}, 'See the video and flags again'), h('div', { class: 'review' }, videoPanel(), h('ul', { class: 'items' }, visit.result.items.filter((i) => i.status !== 'matched').map(flagCard))))]); return; }
  main.replaceChildren(...[
    h('div', { class: 'stack' }, h('h1', {}, visit.label || 'Sign-back review'), problem),
    PROGRESS[status] && h('div', { class: 'row notice' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('strong', {}, PROGRESS[status])),
    status === 'failed' && h('section', { class: 'bad stack' }, h('h2', {}, 'The video was not translated'), h('p', {}, t.error), h('p', {}, 'The video is saved. You can still watch it below.'),
      h('div', { class: 'row' }, button('Try the translation again', () => act(`${base}/retry`, { method: 'POST' }), { class: 'main' }))),
    status && status !== 'completed' && visit.video && h('video', { class: 'w-l', src: `${base}/video?${visit.attempt}`, controls: true, muted: true, playsInline: true, 'aria-label': 'The patient’s signed video. It has no sound.' }),
    ...(status === 'completed' ? results() : []),
    (!status || status === 'failed') && handOver(),
    !status && h('section', { class: 'stack' }, h('h2', {}, `${plural(visit.planned.length, 'item')} will be checked`),
      h('ul', { class: 'compact' }, visit.planned.map((i) => h('li', {}, h('span', {}, `${i.type === 'warning' || i.type === 'followup' ? i.label : `${i.group}, ${i.label.toLowerCase()}`}: `, h('strong', {}, i.expected)))))),
    h('div', { class: 'row' }, deleter()),
  ].filter(Boolean));
}

// Redraws only when the sign-back itself moved on, so typing a note is safe.
const stage = (v) => [v.attempt, v.translation?.status, v.finishedAt].join();
async function poll() {
  clearTimeout(timer);
  try {
    const next = await api(base);
    if (stage(next) !== stage(visit)) {
      visit = next;
      draw();
      const s = visit.translation?.status;
      $('live').textContent = PROGRESS[s] ?? (s === 'completed' ? 'The translation is ready.' : s === 'failed' ? 'The video was not translated.' : '');
    }
  } catch (err) {
    if (err.status === 404) { main.replaceChildren(h('h1', {}, 'Visit deleted'), h('p', {}, err.message)); return; }
  }
  timer = setTimeout(poll, visit.finishedAt ? 30_000 : 2500);
}

try {
  [visit, config] = await Promise.all([api(base), api('/api/config')]);
  draw();
  timer = setTimeout(poll, 2500);
} catch (err) {
  main.replaceChildren(h('h1', {}, 'This visit did not open'), h('p', {}, err.message), h('a', { href: '/' }, 'Start a new visit'));
}

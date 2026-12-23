import { h, api, $, clock } from '/lib.js';

const token = location.pathname.split('/').pop();
const main = $('main');
let visit;
let config;
let stream = null;

/** Shows a screen and moves focus to its heading, so it is announced. */
function show(...children) {
  main.replaceChildren(...children.flat().filter(Boolean));
  const title = main.querySelector('h1');
  if (title) { title.tabIndex = -1; title.style.outline = 'none'; title.focus(); }
  scrollTo(0, 0);
}
const button = (label, onclick, cls = '') => h('button', { type: 'button', class: cls, onclick }, label);
const stopCamera = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };

/* ----- 1. read ----- */

function readScreen() {
  stopCamera();
  const { medicines, warnings } = visit.instructions;
  show(
    h('h1', {}, 'Your care instructions'),
    h('p', {}, 'Read these. Take your time. Next, you will sign them back in ASL.'),
    medicines.map((m) => h('section', { class: 'block' },
      h('h2', {}, `Take ${m.name}`),
      m.aka && h('p', { class: 'hint' }, `Also called: ${m.aka}`),
      h('dl', {},
        m.dose && [h('dt', {}, 'How much'), h('dd', {}, m.dose)],
        m.timing && [h('dt', {}, 'When'), h('dd', {}, m.timing)],
        m.duration && [h('dt', {}, 'How long'), h('dd', {}, m.duration)]))),
    warnings.length > 0 && h('section', { class: 'block' }, h('h2', {}, 'Get help if you have'), h('ul', {}, warnings.map((w) => h('li', {}, w)))),
    visit.followUpText && h('section', { class: 'block' }, h('h2', {}, 'Come back on'), h('p', { class: 'big' }, visit.followUpText)),
    h('div', { class: 'row' }, button('I’m ready to sign', consentScreen, 'main')),
    h('p', { class: 'hint' }, 'Something not clear? You can ask for an interpreter at any time.'));
}

/* ----- 2. agree ----- */

function consentScreen() {
  const box = h('input', { type: 'checkbox', id: 'agree' });
  const next = button('Continue', signScreen, 'main');
  next.disabled = true;
  box.onchange = () => { next.disabled = !box.checked; };
  show(
    h('h1', {}, 'Before you sign'),
    h('p', {}, 'This is not a test of you. It checks that we explained things clearly.'),
    h('label', { class: 'agree' }, box, h('span', {},
      `I agree to make a video of me signing. It will go to a company called Sign-Speak, to be changed into English. My clinician will see the video and the English. This clinic page deletes the video after ${config.retentionHours} hours.`)),
    h('div', { class: 'row' }, next, button('Back', readScreen)),
    h('p', { class: 'hint' }, 'You can say no and ask for an interpreter.'));
}

/* ----- 3. sign ----- */

const topics = () => h('ul', { class: 'topics', 'aria-label': 'Things to sign about' }, [
  visit.instructions.medicines.length > 0 && ['Your medicine', visit.instructions.medicines.some((m) => m.dose) && 'How much', visit.instructions.medicines.some((m) => m.timing) && 'When', visit.instructions.medicines.some((m) => m.duration) && 'How long'],
  visit.instructions.warnings.length > 0 && 'When to get help',
  visit.instructions.followUp && 'When to come back',
].flat().filter(Boolean).map((t) => h('li', {}, t)));

function chooseFile() {
  const input = h('input', { type: 'file', accept: config.accept.join(','), 'aria-label': 'Use a video I already have' });
  input.onchange = () => { if (input.files[0]) checkScreen(input.files[0], input.files[0].type); };
  return h('span', { class: 'button file' }, 'Use a video I already have', input);
}

// Record in a type the translation service accepts.
const recordType = () => ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm']
  .find((t) => config.accept.includes(t.split(';')[0]) && globalThis.MediaRecorder?.isTypeSupported(t));

async function signScreen(problem) {
  stopCamera();
  const type = recordType();
  const message = h('p', { class: 'error', role: 'alert' }, typeof problem === 'string' ? problem : '');
  const video = h('video', { class: 'mirror', muted: true, autoplay: true, playsInline: true, 'aria-label': 'Your camera' });
  const camera = h('div', { class: 'camera' }, video);
  const start = button('Start', () => record(type), 'main');
  start.disabled = true;
  show(
    h('h1', {}, 'Sign what you will do'),
    h('p', {}, 'Use your own words. Sign about:'),
    topics(), message, camera,
    h('div', { class: 'row' }, start, chooseFile(), button('See my instructions again', readScreen)));
  if (!type || !navigator.mediaDevices?.getUserMedia) {
    camera.hidden = start.hidden = true;
    message.textContent = 'This browser can’t record video. Please choose a video you already have.';
    return;
  }
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
    if (!camera.isConnected) { s.getTracks().forEach((t) => t.stop()); return; }
    stream = s;
    video.srcObject = s;
    start.disabled = false;
  } catch {
    camera.hidden = start.hidden = true;
    message.textContent = 'The camera did not open. Allow the camera in your browser, or choose a video you already have.';
  }
}

async function record(mimeType) {
  const camera = main.querySelector('.camera');
  main.querySelector('.row').replaceChildren();
  const count = h('div', { class: 'count', 'aria-hidden': 'true' });
  camera.append(count);
  for (let n = 3; n > 0; n--) {
    count.textContent = n;
    await new Promise((r) => { setTimeout(r, 900); });
  }
  count.remove();
  if (!stream) return;

  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 });
  const chunks = [];
  const began = Date.now();
  const badge = h('div', { class: 'rec' });
  const tick = () => {
    const s = (Date.now() - began) / 1000;
    badge.textContent = `Recording ${clock(s)} of ${clock(config.maxSeconds)}`;
    if (s >= config.maxSeconds && recorder.state === 'recording') recorder.stop();
  };
  tick();
  const timer = setInterval(tick, 250);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    clearInterval(timer);
    stopCamera();
    const type = mimeType.split(';')[0];
    checkScreen(new Blob(chunks, { type }), type);
  };
  recorder.start();
  camera.append(badge);
  const done = button('Stop', () => { if (recorder.state === 'recording') recorder.stop(); }, 'main');
  main.querySelector('.row').append(done);
  done.focus();
}

/* ----- 4. check and send ----- */

function checkScreen(blob, type) {
  stopCamera();
  if (blob.size > config.maxBytes) return signScreen('This video is too long. Please make a shorter one.');
  if (!config.accept.includes(type)) return signScreen('That file type does not work. Please choose a different video.');
  const url = URL.createObjectURL(blob);
  return show(
    h('h1', {}, 'Is this OK?'),
    h('p', {}, 'Watch your video. Can you see your hands and face?'),
    h('video', { src: url, controls: true, muted: true, playsInline: true, 'aria-label': 'The video you made. It has no sound.' }),
    h('div', { class: 'row' }, button('Send it', () => { URL.revokeObjectURL(url); send(blob, type); }, 'main'), button('Sign again', () => signScreen())));
}

function send(blob, type) {
  const bar = h('progress', { max: '1', value: '0', 'aria-label': 'Sending your video' });
  show(h('h1', {}, 'Sending your video'), bar, h('p', {}, 'Please keep this page open.'));
  const req = new XMLHttpRequest();
  req.open('POST', `/api/patient/${token}/video`);
  req.setRequestHeader('Content-Type', type);
  req.upload.onprogress = (e) => { if (e.lengthComputable) bar.value = e.loaded / e.total; };
  const failed = (text) => show(h('h1', {}, 'The video was not sent'), h('p', { class: 'error', role: 'alert' }, text),
    h('div', { class: 'row' }, button('Send again', () => send(blob, type), 'main'), button('Sign again', () => signScreen())));
  req.onerror = () => failed('The connection stopped. Please send it again.');
  req.onload = () => {
    if (req.status === 202) return doneScreen();
    let text = 'Something went wrong. Please send it again.';
    try { text = JSON.parse(req.responseText).error || text; } catch { /* keep the default */ }
    return failed(text);
  };
  req.send(blob);
}

/* ----- 5. done ----- */

function doneScreen() {
  stopCamera();
  show(
    h('h1', {}, 'Thank you'),
    h('p', { class: 'big' }, 'Your clinician has your video. They will go over anything that needs more explaining.'),
    h('p', {}, 'If this is the clinic’s device, you can give it back now.'),
    h('div', { class: 'row' }, button('See my instructions', readScreen), button('Sign again', () => signScreen())));
}

const message = (title, text) => show(h('h1', {}, title), h('p', {}, text));

addEventListener('pagehide', stopCamera);
try {
  [visit, config] = await Promise.all([api(`/api/patient/${token}`), api('/api/config')]);
  if (visit.finished) message('This visit is finished', 'Your clinician has finished this check. Ask them if you have questions.');
  else if (visit.sent) doneScreen();
  else readScreen();
} catch (err) {
  message('This page did not open', err.message);
}

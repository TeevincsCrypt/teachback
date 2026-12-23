import { h, api, $, localToday } from '/lib.js';

let sample = null;
let count = 0;

function addMedicine(m = {}) {
  const id = ++count;
  const field = (key, label, hint, placeholder) =>
    h('label', {}, label, hint && h('span', { class: 'hint' }, ` ${hint}`), h('input', { name: key, value: m[key] ?? '', placeholder, autocomplete: 'off' }));
  const box = h('div', { class: 'med', role: 'group', 'aria-label': `Medicine ${id}` },
    field('name', 'Medicine name', '', 'Amoxicillin'),
    field('dose', 'Dose', '', '1 tablet (500 mg)'),
    field('timing', 'When to take it', '', '2 times a day'),
    field('duration', 'How long', '(optional)', '7 days'),
    h('div', { class: 'row' },
      h('label', { style: 'flex:1 1 260px' }, 'Also called ', h('span', { class: 'hint' }, '(optional: other names the patient may sign)'), h('input', { name: 'aka', value: m.aka ?? '', autocomplete: 'off' })),
      h('button', { type: 'button', class: 'plain', 'aria-label': `Remove medicine ${id}`, onclick: () => { box.remove(); $('add-med').focus(); } }, 'Remove')));
  $('meds').append(box);
  return box;
}

function addSign(value = '') {
  const id = ++count;
  const row = h('div', { class: 'sign' },
    h('label', { 'aria-label': `Warning sign ${id}` }, h('input', { name: 'sign', value, autocomplete: 'off' })),
    h('button', { type: 'button', class: 'plain', 'aria-label': `Remove warning sign ${value || id}`, onclick: () => { row.remove(); $('add-sign').focus(); } }, 'Remove'));
  $('signs').append(row);
  return row;
}

function fill(instructions) {
  count = 0;
  $('meds').replaceChildren();
  $('signs').replaceChildren();
  instructions.medicines.forEach(addMedicine);
  instructions.warnings.forEach(addSign);
  $('follow').value = instructions.followUp ?? '';
}

const read = () => ({
  medicines: [...document.querySelectorAll('.med')].map((box) =>
    Object.fromEntries([...box.querySelectorAll('input')].map((i) => [i.name, i.value]))),
  warnings: [...document.querySelectorAll('[name=sign]')].map((i) => i.value),
  followUp: $('follow').value,
});

$('add-med').onclick = () => addMedicine().querySelector('input').focus();
$('add-sign').onclick = () => addSign().querySelector('input').focus();

// Example translations only make sense while the sample is unchanged.
$('form').addEventListener('input', (e) => { if (e.target.id !== 'label') sample = null; });
$('form').addEventListener('click', (e) => { if (e.target.closest('button') && e.target.id !== 'go') sample = null; });

$('form').onsubmit = async (e) => {
  e.preventDefault();
  $('error').textContent = '';
  $('go').disabled = true;
  try {
    const visit = await api('/api/visits', { method: 'POST', body: { instructions: read(), visitDate: localToday(), label: $('label').value, sample } });
    location.href = `/review/${visit.id}`;
  } catch (err) {
    $('error').textContent = err.message;
    $('go').disabled = false;
  }
};
addEventListener('pageshow', () => { $('go').disabled = false; });

fill({ medicines: [{}], warnings: [''], followUp: '' });
try {
  const [samples, config] = await Promise.all([api(`/api/samples?today=${localToday()}`), api('/api/config')]);
  $('samples').append(...samples.map((s) => h('button', { type: 'button', onclick: () => {
    fill(s.instructions);
    sample = s.id;
    $('loaded').textContent = `Loaded “${s.title}”. You can change anything below.`;
  } }, s.title)));
  $('foot').textContent = `Prototype. Visits and videos are deleted from this server after ${config.retentionHours} hours, or sooner if you delete them. Sample instructions are fictional.`;
} catch (err) {
  $('error').textContent = err.message;
}

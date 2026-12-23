import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../src/compare.js';
import { normalize } from '../src/normalize.js';
import { samplesFor } from '../src/samples.js';

const VISIT = '2026-12-28';
const base = {
  medicines: [{ name: 'Amoxicillin', dose: '1 tablet (500 mg)', timing: '2 times a day', duration: '7 days' }],
  warnings: ['Fever over 101 °F', 'Trouble breathing'],
  followUp: '2027-01-11',
};
const GOOD = 'I take amoxicillin, one tablet, two times a day for seven days. If I have a fever over 101 or trouble breathing I call the doctor. I come back on January 11.';
const run = (text, over = {}) => {
  const r = compare({ ...base, ...over }, text, VISIT);
  return { ...r, by: Object.fromEntries(r.items.map((i) => [i.id, i])) };
};
const flags = (r) => r.items.filter((i) => i.status !== 'matched').map((i) => `${i.id}:${i.status}`);
const med = (m) => ({ medicines: [{ name: 'Amoxicillin', dose: '', timing: '', duration: '', ...m }], warnings: [], followUp: null });
const status = (instr, text, id) => run(text, instr).by[id].status;

/* ----- the demo cases ----- */

test('correct teach-back flags nothing', () => {
  assert.deepEqual(flags(run(GOOD)), []);
});

test('wrong dose is different and shows both values', () => {
  const r = run(GOOD.replace('one tablet', 'two tablets'));
  assert.deepEqual(flags(r), ['m0-dose:different']);
  assert.match(r.by['m0-dose'].reason, /1 tablet \(500 mg\).*two tablets/);
  const [e] = r.by['m0-dose'].evidence;
  assert.equal(GOOD.replace('one tablet', 'two tablets').slice(e.start, e.end), 'two tablets');
});

test('missing warning sign and wrong follow-up date', () => {
  const r = run('I take amoxicillin, one pill, twice a day for a week. I call if I have a fever over 101. I come back on January 18.');
  assert.deepEqual(flags(r), ['w1:missing', 'followup:different']);
  assert.match(r.by.followup.reason, /January 11, 2027.*January 18/);
});

test('empty or unrelated translation: everything missing', () => {
  for (const t of ['', 'Hello, how are you?']) assert.ok(run(t).items.every((i) => i.status === 'missing'));
});

test('sample examples behave as titled', () => {
  for (const today of ['2026-12-28', '2027-01-31', '2027-04-24']) {
    for (const s of samplesFor(today)) for (const e of s.examples) {
      const r = compare(s.instructions, e.text, today);
      const got = r.items.filter((i) => i.status !== 'matched').map((i) => `${i.id}:${i.status}`);
      const want = { correct: [], 'missing-warning': ['w2:missing', 'followup:different'] }[e.id]
        ?? (s.id === 'two-medicines' ? ['m0-timing:different', 'm1-timing:different'] : ['m0-dose:different']);
      assert.deepEqual(got, want, `${s.id}/${e.id}`);
      assert.deepEqual(r.extras, []);
    }
  }
});

/* ----- number words ----- */

test('normalizes number words and keeps positions', () => {
  for (const [a, b] of [['twenty-one', '21'], ['five hundred', '500'], ['one hundred and one', '101'], ['one hundred point four', '100.4'],
    ['one and a half', '1.5'], ['January twenty first', 'january 21st'], ['twenty twenty-seven', '2027'], ['half a tablet', '0.5 tablet'],
    ['1,000 mg', '1000 mg'], ['A-M-O-X', 'amox'], ['8 a.m.', '8 am  '], ['constructor', 'constructor']]) assert.equal(normalize(a).text, b);
  const n = normalize('take twenty-one now');
  const at = n.text.indexOf('21');
  assert.deepEqual(n.span(at, at + 2), { start: 5, end: 15 });
});

/* ----- doses ----- */

const doses = [
  ['1 tablet', 'I take one pill', 'matched'], ['1 tablet', 'I take a tablet', 'matched'], ['1 tablet', 'I take one', 'matched'],
  ['1 tablet', 'I take two', 'different'], ['1 tablet', 'I take 1/2 tablet', 'different'], ['1/2 tablet', 'I take half a pill', 'matched'],
  ['1.5 tablets', 'one and a half tablets', 'matched'], ['500 mg', 'five hundred milligrams', 'matched'], ['1 g', '1000 mg', 'matched'],
  ['500 mg', '250 mg', 'different'], ['500 mg', '5000 mg', 'different'], ['5 mL', 'one teaspoon', 'matched'], ['5 mL', 'one tablespoon', 'different'],
  ['1 to 2 tablets', 'one or two tablets', 'matched'], ['1-2 tablets', 'two tablets', 'matched'], ['1-2 tablets', 'three tablets', 'different'],
  ['1 tablet', 'one or two tablets', 'different'], ['2 puffs', 'two puffs', 'matched'], ['2 puffs', 'I take 2', 'matched'],
  ['2 tablets', 'two 500 mg tablets', 'matched'], ['1 tablet', 'I take 500 mg', 'different'],
  ['1 tablet', "not two tablets, one tablet", 'matched'], ['1 tablet', 'one tablet, no more than 4 tablets', 'matched'],
  ['1 tablet', "Don't forget to take one tablet", 'matched'], ['1 tablet', 'I take one tablet or maybe two tablets', 'different'],
  ['1 tablet', 'I take it twice a day for 10 days', 'missing'], ['1 tablet', 'I take medicine every 8 hours', 'missing'],
  ['2 tablets', 'I take amoxicillin 2 times a day', 'missing'], ['1 tablet', 'every day I take 2 amoxicillin', 'different'],
  ['Thin layer on skin', 'put a thin layer on my skin', 'matched'], ['Thin layer on skin', 'I drink water', 'missing'],
];
for (const [want, text, expected] of doses) {
  test(`dose ${want} / ${text}`, () => assert.equal(status(med({ dose: want }), text, 'm0-dose'), expected));
}

/* ----- timing and duration ----- */

const timings = [
  ['2 times a day', 'twice a day', 'matched'], ['2 times a day', 'two times every day', 'matched'], ['2 times a day', 'every 12 hours', 'matched'],
  ['2 times a day', 'in the morning and at night', 'matched'], ['2 times a day', 'with breakfast and dinner', 'matched'],
  ['2 times a day', 'once a day', 'different'], ['2 times a day', 'three times a day', 'different'], ['2 times a day', 'every morning', 'different'],
  ['2 times a day', 'every day', 'missing'], ['Once a day', 'every day', 'matched'], ['Once a day', 'daily', 'matched'], ['Once a week', 'every day', 'different'],
  ['Once a week', 'weekly', 'matched'], ['Once a day', 'once a week', 'different'], ['Every 4 to 6 hours', 'every six hours', 'matched'],
  ['Every 4-6 hours', 'every 2 hours', 'different'], ['Every 8 hours', 'three times a day', 'matched'], ['Every other day', 'every day', 'different'],
  ['At bedtime', 'before bed', 'matched'], ['At bedtime', 'in the morning', 'different'], ['Every morning', 'at 8 a.m.', 'matched'],
  ['2 times a day with food', 'twice a day on an empty stomach', 'different'], ['Twice a day', 'I finish it at once', 'missing'],
  ['Every 6 hours as needed', 'if needed', 'missing'], ['As needed', 'when I have pain', 'matched'],
];
for (const [want, text, expected] of timings) {
  test(`timing ${want} / ${text}`, () => assert.equal(status(med({ timing: want }), `I take amoxicillin ${text}`, 'm0-timing'), expected));
}

test('a missing detail is noted without being flagged', () => {
  const r = run('I take amoxicillin twice a day', med({ timing: '2 times a day with food' }));
  assert.equal(r.by['m0-timing'].status, 'matched');
  assert.match(r.by['m0-timing'].note, /with food/);
});

test('duration', () => {
  const s = (want, t) => status(med({ duration: want }), t, 'm0-duration');
  assert.equal(s('7 days', 'take amoxicillin for one week'), 'matched');
  assert.equal(s('For 7 days', 'take amoxicillin for ten days'), 'different');
  assert.equal(s('7 days', 'amoxicillin one pill, morning, night, seven days'), 'matched');
  assert.equal(s('7 days', 'I stop taking amoxicillin after seven days'), 'matched');
  assert.equal(s('7 days', 'I stop taking amoxicillin after three days'), 'different');
  assert.equal(s('7 days', 'take amoxicillin every 2 days'), 'missing');
  assert.equal(s('7 days', 'take amoxicillin'), 'missing');
  assert.equal(s('7 days', 'take amoxicillin. If fever for 2 days I call the doctor'), 'missing');
  assert.equal(s('7 days', 'take amoxicillin for 7 days and call if I have fever for 2 days and come back in 2 weeks'), 'matched');
});

/* ----- medicine names ----- */

test('medicine names', () => {
  const s = (t, m = {}) => run(t, med(m)).by['m0-medicine'];
  assert.equal(s('I take amoxicilin').status, 'matched');
  assert.match(s('I take amoxicilin').note, /spelling/);
  assert.equal(s('I take A-M-O-X-I-C-I-L-L-I-N').status, 'matched');
  assert.equal(s('I take ibuprofen').status, 'different');
  assert.equal(s('I take my medicine').status, 'missing');
  assert.equal(s("I don't take amoxicillin").status, 'different');
  assert.equal(s('I stop taking amoxicillin').status, 'different');
  assert.equal(s('I stop taking amoxicillin after 7 days').status, 'matched');
  assert.equal(s('I take the pink pill', { aka: 'pink pill' }).status, 'matched');
  assert.equal(s('I take Tylenol', { name: 'Acetaminophen 500 mg' }).status, 'matched');
  // Look-alike names are a different medicine, not a typo.
  assert.equal(s('I take prednisolone', { name: 'Prednisone' }).status, 'different');
});

test('doses go to the right medicine', () => {
  const two = {
    medicines: [{ name: 'Ibuprofen', dose: '2 tablets', timing: 'Every 6 hours' }, { name: 'Amoxicillin', dose: '1 tablet', timing: '2 times a day' }],
    warnings: [], followUp: null,
  };
  for (const t of ['Ibuprofen two tablets every 6 hours. Amoxicillin one tablet twice a day.',
    'I take two tablets of ibuprofen every six hours and one tablet of amoxicillin twice a day.',
    'Take 2 ibuprofen every 6 hours, 1 amoxicillin 2 times a day',
    'First, amoxicillin. I take one tablet twice a day. Then ibuprofen. I take two tablets every six hours.']) assert.deepEqual(flags(run(t, two)), [], t);
  assert.deepEqual(flags(run('Ibuprofen one tablet every 6 hours. Amoxicillin two tablets twice a day.', two)), ['m0-dose:different', 'm1-dose:different']);
  const unclear = run('I take two tablets. Ibuprofen and amoxicillin twice a day', two);
  assert.match(unclear.by['m0-dose'].reason, /isn't clear/);
});

test('an unexpected extra medicine is pointed out', () => {
  assert.match(run(`${GOOD} I also take ibuprofen.`).extras[0], /ibuprofen/);
});

/* ----- warning signs ----- */

const warnings = [
  ['Trouble breathing', "if I can't breathe", 'matched'], ['Trouble breathing', 'short of breath', 'matched'], ['Trouble breathing', 'breathing is hard', 'matched'],
  ['Fever over 101 °F', 'if fever over one hundred and one', 'matched'], ['Fever over 101 °F', 'fever above 103', 'different'], ['Fever over 100.4 °F', 'fever over 38 C', 'matched'],
  ['Fever', 'no fever', 'different'], ['Fever', "I don't need to call the doctor if I have a fever", 'different'], ['Fever', 'A fever is normal', 'different'], ['Fever', "don't wait, call if fever", 'matched'], ['Swelling of the face or lips', 'my lips are swollen', 'matched'],
  ['Swelling of the face', 'my leg is swollen', 'different'], ['Rash or trouble breathing', 'call if rash', 'missing'], ['Vomiting', 'throwing up', 'matched'],
  ['Chest pain', 'pain in my chest', 'matched'], ['Chest pain', 'take ibuprofen for pain', 'missing'], ['Bleeding that does not stop', 'check my blood pressure', 'missing'],
  ['Bleeding that does not stop', "bleeding doesn't stop", 'matched'], ['Loss of balance', 'if I lose my balance or have loss of balance', 'matched'],
];
for (const [want, text, expected] of warnings) {
  test(`warning ${want} / ${text}`, () => assert.equal(status({ medicines: [], warnings: [want], followUp: null }, text, 'w0'), expected));
}

/* ----- follow-up dates ----- */

const dates = [
  ['January 11', 'matched'], ['Jan 11th', 'matched'], ['January eleventh', 'matched'], ['11 January 2027', 'matched'], ['the 11th of January', 'matched'],
  ['1/11', 'matched'], ['01/11/2027', 'matched'], ['2027-01-11', 'matched'], ['Monday January 11', 'matched'], ['the 11th', 'matched'],
  ['January 12', 'different'], ['February 11', 'different'], ['January 11, 2028', 'different'], ['the 12th', 'different'], ['1/12', 'different'], ['Friday', 'different'],
  ['Monday', 'missing'],
];
for (const [text, expected] of dates) {
  test(`follow-up on ${text}`, () => assert.equal(status({ medicines: [], warnings: [] }, `My appointment is on ${text}`, 'followup'), expected));
}
test('relative follow-up and unrelated times', () => {
  const s = (t) => status({ medicines: [], warnings: [] }, t, 'followup');
  assert.equal(s('I come back in two weeks'), 'matched');
  assert.equal(s('I come back in one month'), 'different');
  assert.equal(s('I see the doctor next week'), 'missing');
  assert.equal(s('Call if the fever is not better in 2 days'), 'missing');
  assert.equal(s('Not January 18, I come back January 11'), 'matched');
});

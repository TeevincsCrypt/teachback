// Fictional instruction sets, plus example translations that are typed by us and
// always shown as MOCKED. They let anyone try the comparison without a video.
export const SAMPLES = [
  {
    id: 'antibiotic',
    title: 'Antibiotic for an infection',
    instructions: {
      medicines: [{ name: 'Amoxicillin', aka: '', dose: '1 tablet (500 mg)', timing: '2 times a day', duration: '7 days' }],
      warnings: ['Fever over 101 °F', 'Rash or hives', 'Trouble breathing'],
      followUpInDays: 14,
    },
    examples: [
      { id: 'correct', title: 'Correct teach-back', text: 'I take amoxicillin, one tablet, two times a day for seven days. If I have a fever over 101, a rash, or trouble breathing, I call the doctor. My follow-up appointment is on {date}.' },
      { id: 'wrong-dose', title: 'Wrong dose', text: 'I take amoxicillin, two tablets, twice a day for one week. If I get a fever over 101 or a rash or it is hard to breathe, I call. I come back on {date}.' },
      { id: 'missing-warning', title: 'Missing warning sign and wrong date', text: 'I take one pill of amoxicillin in the morning and one at night for 7 days. I call the doctor if I have a fever over 101 or a rash. My next appointment is {wrongDate}.' },
    ],
  },
  {
    id: 'two-medicines',
    title: 'Two daily medicines',
    instructions: {
      medicines: [
        { name: 'Metformin', aka: 'diabetes medicine', dose: '1 tablet (500 mg)', timing: '2 times a day with food', duration: '' },
        { name: 'Lisinopril', aka: 'blood pressure medicine', dose: '1 tablet (10 mg)', timing: 'Once a day in the morning', duration: '' },
      ],
      warnings: ['Swelling of the face or lips', 'Dizziness or fainting'],
      followUpInDays: 30,
    },
    examples: [
      { id: 'correct', title: 'Correct teach-back', text: 'Metformin, I take one tablet twice a day with food. Lisinopril, I take one tablet every morning. If my face or lips swell up, or I feel dizzy, I call. I see the doctor again on {date}.' },
      { id: 'wrong-dose', title: 'Timing swapped', text: 'I take one tablet of metformin once a day with food. Lisinopril, one tablet twice a day. If my face is swollen or I faint, I call. I come back on {date}.' },
    ],
  },
  {
    id: 'child-fever',
    title: 'Liquid medicine for a child',
    instructions: {
      medicines: [{ name: 'Acetaminophen', aka: 'Tylenol', dose: '5 mL', timing: 'Every 6 hours as needed', duration: '' }],
      warnings: ['Fever that lasts more than 3 days', 'Vomiting'],
      followUpInDays: 3,
    },
    examples: [
      { id: 'correct', title: 'Correct teach-back', text: 'I give Tylenol, one teaspoon, every six hours if needed. If the fever lasts more than three days or my child is throwing up, I call. We come back in three days.' },
      { id: 'wrong-dose', title: 'Wrong dose', text: 'I give Tylenol, 15 mL, every 6 hours when needed. If the fever stays longer than 3 days or vomiting, call. Come back on {date}.' },
    ],
  },
];

const shift = (iso, days) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
};
const spoken = (d) => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

/** Samples use dates relative to today so they never go stale. */
export function samplesFor(today) {
  return SAMPLES.map(({ id, title, instructions: { followUpInDays, ...rest }, examples }) => ({
    id, title,
    instructions: { ...rest, followUp: shift(today, followUpInDays).toISOString().slice(0, 10) },
    examples: examples.map((e) => ({
      ...e,
      text: e.text.replace('{date}', spoken(shift(today, followUpInDays))).replace('{wrongDate}', spoken(shift(today, followUpInDays + 7))),
    })),
  }));
}

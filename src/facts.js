// Finds comparable facts (doses, timing, lengths, dates) in normalized text.
// Each finder returns facts with { start, end } into the normalized text and
// blanks out what it used, so "every 8 hours" is never also read as a dose.

const NUM = '\\d+(?:\\.\\d+)?';
const RANGE = `(?<!\\d|\\d[./])(${NUM})(?:\\s*(?:-|to|or)\\s*(${NUM}))?`;

function scan(state, source, make) {
  const re = new RegExp(source, 'g');
  const found = [];
  for (let m; (m = re.exec(state.text)); ) {
    if (!m[0]) { re.lastIndex++; continue; }
    const fact = make(m);
    if (!fact) continue;
    const lead = m[0].length - m[0].trimStart().length;
    found.push({ start: m.index + lead, end: m.index + m[0].trimEnd().length, ...fact });
  }
  for (const f of found) {
    state.text = state.text.slice(0, f.start) + '\u0000'.repeat(f.end - f.start) + state.text.slice(f.end);
  }
  return found;
}

/* ---------- dates ---------- */

export const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december'];
export const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?\\b';
const YEAR = '(?:,?\\s*(20\\d\\d)\\b)?';
const NOT_UNIT = '(?!\\s*(?:mg|ml|mcg|g|tab|pill|cap|puff|drop|teasp|tbsp|tsp|times|days|weeks|hours))';

const monthNumber = (s) => MONTHS.findIndex((m) => m.startsWith(s.slice(0, 3))) + 1;
const date = (y, m, d) =>
  m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y || 2028, m, 0)).getUTCDate()
    ? { kind: 'date', y: y || null, m, d } : null;

function findDates(state) {
  return [
    ...scan(state, `\\b(20\\d\\d)-(\\d{1,2})-(\\d{1,2})\\b`, (m) => date(+m[1], +m[2], +m[3])),
    ...scan(state, `\\b${MONTH}\\s*(?:the\\s+)?${DAY}${NOT_UNIT}${YEAR}`, (m) => date(+m[3], monthNumber(m[1]), +m[2])),
    ...scan(state, `\\b${DAY}\\s+(?:day\\s+)?(?:of\\s+)?${MONTH}${YEAR}`, (m) => date(+m[3], monthNumber(m[2]), +m[1])),
    ...scan(state, `(?<![\\d/])(\\d{1,2})/(\\d{1,2})(?:/(20\\d\\d|\\d\\d))?(?![\\d/])(?!\\s*(?:of\\s+)?(?:an?\\s+)?(?:tab|pill|cap|tea|tbsp|tsp|dose))`,
      (m) => date(m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : 0, +m[1], +m[2])),
    ...scan(state, `\\b(?:on|by|until)\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)\\b`, (m) => ({ kind: 'dayOnly', d: +m[1] })),
    ...scan(state, `\\b(?:in|(?<!\\bstop\\b[^.]*)after)\\s+(\\d+|an?)\\s+(day|week|month)s?\\b|\\b(\\d+|an?)\\s+(day|week|month)s?\\s+(?:from\\s+(?:now|today)|later)\\b`, (m) => {
      const n = +(m[1] ?? m[3]) || 1;
      return { kind: 'relative', n, unit: m[2] ?? m[4] };
    }),
    ...scan(state, `\\btomorrow\\b`, () => ({ kind: 'relative', n: 1, unit: 'day' })),
    ...scan(state, `\\bnext\\s+(week|month)\\b`, (m) => ({ kind: 'vague', unit: m[1] })),
    ...scan(state, `\\b(${WEEKDAYS.join('|')})\\b`, (m) => ({ kind: 'weekday', w: WEEKDAYS.indexOf(m[1]) })),
  ];
}

/* ---------- timing ---------- */

const PERIOD = '(?:\\s*(?:(?:a|an|per|each|every|in an?|in|1)\\s+)?(day|daily|week|weekly|month|monthly)\\b)';
const perDay = (n, period) => (/^week/.test(period) ? n / 7 : /^month/.test(period) ? n / 30 : n);
const freq = (min, max = min) => ({ kind: 'freq', min: Math.min(min, max), max: Math.max(min, max) });
const COUNT_WORDS = { once: 1, twice: 2, thrice: 3 };
const LATIN = { qd: 1, bid: 2, tid: 3, qid: 4 };

function findDurations(state) {
  return [
    ...scan(state, `\\b(?:for|take(?:\\s+it)?|full|all|next)\\s+(?:(?:the|a|full|all|about|only|just|another|next)\\s+)*?(\\d+|an?)(?:\\s+|-)(?:full\\s+|more\\s+)?(day|week|month)s?\\b(?!\\s*(?:later|from))`, (m) => ({
      kind: 'duration', days: (+m[1] || 1) * { day: 1, week: 7, month: 30 }[m[2]],
    })),
    // "stop after 7 days", and a bare "7 days" as in sign order.
    ...scan(state, `(?:(?<=\\bstop\\b[^.]*)\\bafter\\s+|(?<!\\b(?:in|after|every|than|lasts?|other|next|within|or|-|to)\\s+|[\\d/.-]))(?<!\\d)(\\d+)\\s+(day|week|month)s?\\b(?!\\s*(?:later|from|a\\b|per\\b|old))`, (m) => ({
      kind: 'duration', days: +m[1] * { day: 1, week: 7, month: 30 }[m[2]],
    })),
    ...scan(state, `\\buntil\\s+(?:it is|it's|they are|they're|all|the bottle is)\\s+(?:\\w+\\s+)?(?:finished|gone|done|empty)\\b|\\bfinish\\s+(?:all|the|every)\\b`, () => ({ kind: 'finish' })),
  ];
}

function findTiming(state) {
  return [
    ...scan(state, `\\bevery\\s+${RANGE}\\s*(?:hours?|hrs?|h)\\b`, (m) => freq(24 / +m[1], 24 / +(m[2] ?? m[1]))),
    ...scan(state, `\\bevery\\s+other\\s+day\\b|\\bevery\\s+2\\s+days\\b`, () => freq(0.5)),
    ...scan(state, `${RANGE}\\s*times?\\b${PERIOD}?`, (m) =>
      freq(perDay(+m[1], m[3]), perDay(+(m[2] ?? m[1]), m[3]))),
    ...scan(state, `${RANGE}\\s*x${PERIOD}`, (m) => freq(perDay(+m[1], m[3]), perDay(+(m[2] ?? m[1]), m[3]))),
    ...scan(state, `\\b(once|twice|thrice)\\b(?:\\s+or\\s+(twice|thrice)\\b)?${PERIOD}?`, (m) => {
      if (m[1] === 'once' && !m[3]) return null; // "once I finish", "at once"
      return freq(perDay(COUNT_WORDS[m[1]], m[3]), perDay(COUNT_WORDS[m[2] ?? m[1]], m[3]));
    }),
    ...scan(state, `\\b(qd|bid|tid|qid)\\b`, (m) => freq(LATIN[m[1]])),
    ...scan(state, `\\b(?:every|each|per|a)\\s+week\\b|\\bweekly\\b`, () => freq(1 / 7)),
    ...scan(state, `\\bdaily\\b|\\b(?:every|each|per|a)\\s+day\\b|\\beveryday\\b`, () => ({ kind: 'daily' })),
    ...scan(state, `\\b(?:as|if|when|only when)\\s+(?:needed|necessary)\\b|\\b(?:if|when)\\s+(?:i|you)\\s+(?:need|(?:have|feel|am in)\\s+pain)\\b|\\bprn\\b`, () => ({ kind: 'prn' })),
    ...scan(state, `\\bempty\\s+stomach\\b|\\bwithout\\s+(?:food|eating)\\b|\\bbefore\\s+(?:i eat|you eat|eating|food|meals?|breakfast|lunch|dinner)\\b`, (m) => ({ kind: 'meal', v: 'before', part: mealPart(m[0]) })),
    ...scan(state, `\\b(?:with|after)\\s+(?:(?:a|my|your|the|some)\\s+)?(?:food|eating|i eat|you eat|meals?|breakfast|lunch|dinner|supper)\\b`, (m) => ({ kind: 'meal', v: 'with', part: mealPart(m[0]) })),
    ...scan(state, `(?:\\bat\\s+)?\\b(\\d{1,2})(?::\\d\\d)?\\s*(am|pm)\\b`, (m) => ({
      kind: 'part', v: m[2] === 'am' ? 'morning' : +m[1] === 12 ? 'midday' : +m[1] < 5 ? 'afternoon' : 'night',
    })),
    ...scan(state, `\\b(?:(?:every|each|in the|at)\\s+)?(morning|mornings|breakfast|wake up|noon|midday|lunch|lunchtime|afternoon|evening|dinner|supper|nights?|bedtime|before bed|go to bed|before sleep|go to sleep)\\b`, (m) => ({
      kind: 'part',
      v: /morning|breakfast|wake/.test(m[1]) ? 'morning' : /noon$|midday|lunch/.test(m[1]) && m[1] !== 'afternoon' ? 'midday'
        : m[1] === 'afternoon' ? 'afternoon' : 'night',
    })),
  ];
}

const mealPart = (s) => (/breakfast/.test(s) ? 'morning' : /lunch/.test(s) ? 'midday' : /dinner|supper/.test(s) ? 'night' : null);

/* ---------- doses ---------- */

// kind -> [pattern, multiplier]. Facts are only compared within one kind.
const MASS = [['mg', '(?:mg|milligrams?|milligrammes?)', 1], ['mg', '(?:mcg|µg|micrograms?)', 0.001], ['mg', '(?:g|grams?)', 1000]];
const VOLUME = [['ml', '(?:ml|milliliters?|millilitres?|cc)', 1], ['ml', '(?:tsp|teaspoons?|teaspoonfuls?)', 5], ['ml', '(?:tbsp|tablespoons?|tablespoonfuls?)', 15]];
const COUNTED = [
  ['tablet', '(?:tablets?|tabs?|pills?|capsules?|caps?|caplets?)'], ['puff', '(?:puffs?|inhalations?)'],
  ['drop', '(?:drops?)'], ['spray', '(?:sprays?|squirts?)'], ['patch', '(?:patch|patches)'], ['unit', '(?:units?)'],
  ['spoon', '(?:spoons?|spoonfuls?)'], ['injection', '(?:injections?|shots?)'],
];
export const UNIT_NAMES = { mg: 'mg', ml: 'mL', tablet: 'tablet or pill', count: 'number to take', puff: 'puff', drop: 'drop', spray: 'spray', patch: 'patch', unit: 'unit', spoon: 'spoon', injection: 'injection' };

function findDoses(state, isMedicineAt = () => false) {
  // 1/2 tablet -> fraction; done here because a date also looks like 1/2.
  const value = (a, b) => {
    const lo = +a;
    const hi = b === undefined ? lo : +b;
    return { min: Math.min(lo, hi), max: Math.max(lo, hi) };
  };
  const out = scan(state, `(?:(\\d+)\\s+)?\\b(\\d)/(\\d)\\s*(?:of\\s+)?(?:an?\\s+)?(tablets?|pills?|teaspoons?|tsp|tablespoons?)\\b`, (m) => {
    const n = (+m[1] || 0) + +m[2] / +m[3];
    const factor = /^tea|tsp/.test(m[4]) ? 5 : /^tables/.test(m[4]) ? 15 : 0;
    return factor ? { kind: 'ml', min: n * factor, max: n * factor } : { kind: 'tablet', min: n, max: n };
  });
  for (const [kind, unit, factor] of [...MASS, ...VOLUME]) {
    out.push(...scan(state, `${RANGE}\\s*-?${unit}(?![a-z])`, (m) => {
      const v = value(m[1], m[2]);
      return { kind, min: v.min * factor, max: v.max * factor };
    }));
    if (kind === 'ml') out.push(...scan(state, `\\b(?:a|an)\\s+${unit}\\b`, () => ({ kind, min: factor, max: factor })));
  }
  for (const [kind, unit] of COUNTED) {
    // \u0000 is an already-read strength: "two [500 mg] tablets"
    const filler = '[\\s\\u0000-]*(?:(?:small|big|white|pink|blue|yellow|red|more|full|whole|single|x|of)\\s+)*(?:a\\s+)?';
    out.push(...scan(state, `${RANGE}${filler}${unit}(?![a-z])`, (m) => ({ kind, ...value(m[1], m[2]) })));
    out.push(...scan(state, `\\b(?:a|an|single)\\s+${unit}(?![a-z])`, () => ({ kind, min: 1, max: 1 })));
  }
  // "take two", "only one", or a number right before the medicine's name.
  out.push(...scan(state, `(?<=\\b(?:take|takes|taking|took|only|just|swallow|use)\\s+)${RANGE}(?![\\d/.]*\\d|\\s*(?:days?|weeks?|months?|hours?|times?|medicines?|medications?|kinds?|o'clock|%))`,
    (m) => ({ kind: 'count', ...value(m[1], m[2]) })));
  out.push(...scan(state, `${RANGE}(?=\\s)`, (m) =>
    isMedicineAt(m.index + m[0].length + 1) ? { kind: 'count', ...value(m[1], m[2]) } : null));
  return out;
}

/** Reads every fact out of one normalized string. */
export function findFacts(text, isMedicineAt) {
  const state = { text };
  const dates = findDates(state);
  const durations = findDurations(state);
  const timing = findTiming(state);
  const doses = findDoses(state, isMedicineAt);
  const order = (a, b) => a.start - b.start;
  return { dates: dates.sort(order), durations: durations.sort(order), timing: timing.sort(order), doses: doses.sort(order) };
}

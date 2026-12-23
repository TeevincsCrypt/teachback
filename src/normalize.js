// Turns a translation into a lower-case string with digits instead of number
// words, while remembering where every character came from. That lets the
// comparison quote and highlight the patient's original words.

const lookup = (entries) => Object.assign(Object.create(null), Object.fromEntries(entries));
const UNITS = lookup(
  ('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen ' +
    'fifteen sixteen seventeen eighteen nineteen').split(' ').map((w, i) => [w, i]));
const TENS = lookup('twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').map((w, i) => [w, (i + 2) * 10]));
const ORDINALS = lookup(
  ('first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth ' +
    'fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth')
    .split(' ').map((w, i) => [w, i + 1]));
ORDINALS.thirtieth = 30;

const suffix = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

export function normalize(original) {
  // Same-length replacements first, so positions stay correct.
  const src = String(original ?? '')
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\b([ap])\.\s?m\./gi, (m, l) => `${l}m`.padEnd(m.length))
    .replace(/[A-Z]/g, (c) => c.toLowerCase());

  const tokens = [];
  const re = /[a-z](?:-[a-z]){2,}(?![a-z])|[a-z]+(?:'[a-z]+)?|\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\s+|[^]/g;
  for (let m; (m = re.exec(src)); ) tokens.push({ t: m[0], s: m.index, e: m.index + m[0].length });

  // Index of the next word, skipping one gap (spaces or a single hyphen).
  const nextWord = (i) => {
    if (i < 0) return -1;
    const gap = tokens[i + 1]?.t;
    if (gap === undefined) return -1;
    return /^\s+$/.test(gap) || gap === '-' ? (i + 2 < tokens.length ? i + 2 : -1) : -1;
  };
  const word = (i) => (i >= 0 ? tokens[i].t : undefined);

  // Reads a number of up to 99 starting at token i: { value, last, ordinal }.
  const small = (i) => {
    const w = word(i);
    if (w in UNITS) return { value: UNITS[w], last: i };
    if (w in ORDINALS) return { value: ORDINALS[w], last: i, ordinal: true };
    if (w in TENS) {
      const j = nextWord(i);
      const u = word(j);
      if (UNITS[u] >= 1 && UNITS[u] <= 9) return { value: TENS[w] + UNITS[u], last: j };
      if (ORDINALS[u] <= 9) return { value: TENS[w] + ORDINALS[u], last: j, ordinal: true };
      return { value: TENS[w], last: i };
    }
    return null;
  };

  const readNumber = (i) => {
    // "twenty twenty-seven" is a year.
    if (word(i) === 'twenty' && word(nextWord(i)) === 'twenty') {
      const tail = small(nextWord(i));
      if (tail && tail.value > 20 && !tail.ordinal) return { value: 2000 + tail.value, last: tail.last };
    }
    let n = small(i);
    if (!n && /^\d+$/.test(word(i)) && word(nextWord(i)) === 'hundred') n = { value: +word(i), last: i };
    if (!n && word(i) === 'a' && word(nextWord(i)) === 'hundred') n = { value: 1, last: i };
    if (!n || n.ordinal) return n;
    const scale = nextWord(n.last);
    if (word(scale) === 'hundred' || word(scale) === 'thousand') {
      n = { value: n.value * (word(scale) === 'hundred' ? 100 : 1000), last: scale };
      let j = nextWord(scale);
      const hadAnd = word(j) === 'and';
      if (hadAnd) j = nextWord(j);
      const tail = j >= 0 ? small(j) : null;
      if (tail && !tail.ordinal) n = { value: n.value + tail.value, last: tail.last };
    }
    return n;
  };

  let text = '';
  const starts = [];
  const ends = [];
  const push = (str, s, e, exact) => {
    for (let k = 0; k < str.length; k++) {
      text += str[k];
      starts.push(exact ? s + k : s);
      ends.push(exact ? s + k + 1 : e);
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const { t, s, e } = tokens[i];
    if (/^[a-z](-[a-z]){2,}$/.test(t)) { // fingerspelled: A-M-O-X...
      push(t.replace(/-/g, ''), s, e);
      continue;
    }
    if (t === '½') { push('0.5', s, e); continue; }
    if (t === 'half') {
      // "half", "half a", "half of a" all become 0.5
      let last = i;
      let j = nextWord(i);
      if (word(j) === 'of') j = nextWord(j);
      if (word(j) === 'a' || word(j) === 'an') last = j;
      push('0.5', s, tokens[last].e);
      i = last;
      continue;
    }
    let n = readNumber(i);
    if (!n && /^\d[\d,]*(\.\d+)?$/.test(t)) n = { value: +t.replace(/,/g, ''), last: i, literal: !t.includes(',') };
    if (!n) { push(t, s, e, true); continue; }
    if (!n.ordinal) {
      // "one and a half", "100 point 4"
      const a = nextWord(n.last);
      const b = nextWord(a);
      const c = nextWord(b);
      if (a > 0 && b > 0 && word(a) === 'and' && word(b) === 'a' && word(c) === 'half') {
        n = { value: n.value + 0.5, last: c };
      } else if (a > 0 && b > 0 && word(a) === 'point') {
        const d = UNITS[word(b)] ?? (/^\d$/.test(word(b)) ? +word(b) : undefined);
        if (d <= 9) n = { value: Number(`${n.value}.${d}`), last: b };
      }
    }
    if (n.literal && n.last === i) push(t, s, e, true);
    else push(String(n.value) + (n.ordinal ? suffix(n.value) : ''), s, tokens[n.last].e);
    i = n.last;
  }

  return {
    original: String(original ?? ''),
    text,
    /** Maps a span of the normalized text back to the original text. */
    span: (start, end) => ({ start: starts[start] ?? 0, end: ends[end - 1] ?? 0 }),
  };
}

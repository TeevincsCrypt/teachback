// The TEACHBACK comparison. Plain rules, no model: every flag can be traced to
// a fact in the instructions and the words (or lack of them) in the translation.
import { normalize } from './normalize.js';
import { findFacts, MONTHS, WEEKDAYS, UNIT_NAMES } from './facts.js';
import { MEDICINE_GROUPS } from './medicines.js';
import { SIGNS, PLACES, PLACE_MATTERS } from './warnings.js';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const quote = (s) => `“${s}”`;
const list = (items, word = 'and') =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${word} ${items.at(-1)}`;
const unique = (items) => [...new Set(items)];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- splitting the translation up ---------- */

// "Don't forget to take one" is not a "no".
const HARMLESS_NO = /\b(?:don't|do not|never|not|can't|cannot)\s+(?:forget|miss|skip|ignore|wait|hesitate|worry|stop)\b/g;
const NO = /\b(?:not|don't|doesn't|never|no|isn't|shouldn't|without|stop|avoid|won't|instead of)\b/;

function sentencesOf(text) {
  const out = [];
  const re = /(?:[^.!?;\n]|\.(?=\d))+/g;
  for (let m; (m = re.exec(text)); ) {
    // Translations may run on, so also break before a change of topic.
    let from = m.index;
    const topic = /(?:,\s*|\b(?:and|then|also|but)\s+)(?=(?:then\s+)?(?:if (?!needed|necessary|i (?:need|have pain|feel pain|am in pain))|call\b|come back\b|go back\b|return\b|see (?:the|my|a) doctor|(?:my |the )?(?:next |follow))|(?:my |the )?appointment)/g;
    for (let t; (t = topic.exec(m[0])); ) {
      const at = m.index + t.index;
      if (at > from) out.push({ start: from, end: at });
      from = at;
    }
    out.push({ start: from, end: m.index + m[0].length });
  }
  return out;
}

function isNegated(text, sentence, start) {
  // "I stop taking it after 7 days" is a length of treatment, not a refusal.
  const stopsLater = /\bstop\b[^.]*\bafter\b/.test(text.slice(sentence.start, sentence.end));
  const before = text.slice(sentence.start, start).replace(HARMLESS_NO, ' ').replace(stopsLater ? /\bstop\b/g : /$^/, ' ');
  const clause = before.split(/,|\bbut\b/).at(-1);
  return NO.test(clause.split(/\s+/).slice(-7).join(' ')) || /\b(?:more than|maximum(?: of)?|max|up to|limit(?: of)?)\s*$/.test(clause);
}

/** "I don't need to call if I have a fever" or "a fever is normal". */
function isDismissed(text, hit) {
  const from = Math.max(...['.', '!', '?', ';'].map((c) => text.lastIndexOf(c, hit.start))) + 1;
  const rest = text.slice(hit.start).search(/[!?;]|\.(?!\d)/);
  const whole = text.slice(from, rest < 0 ? text.length : hit.start + rest);
  return /\b(?:don't|do not|not|no|never|won't)\s+(?:(?:have|need|want|going)\s+(?:to\s+)?)?(?:call|go|tell|see|come|contact)\b/.test(whole)
    || /^[^.,;!?]{0,12}\b(?:is|are) (?:fine|ok|okay|normal|not a problem|no problem)\b/.test(text.slice(hit.end));
}

/* ---------- medicines ---------- */

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

const KNOWN = new Set(MEDICINE_GROUPS.flat());
const cleanName = (s) => normalize(s).text.replace(/\(.*?\)/g, ' ').replace(/\b\d[\d.,/]*\s*(?:mg|mcg|ml|g|%)?(?![a-z])/g, ' ').replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim();

function namesFor(medicine) {
  const own = unique([medicine.name, ...String(medicine.aka ?? '').split(/[,;/]/)].map(cleanName).filter(Boolean));
  const group = MEDICINE_GROUPS.filter((g) => g.some((n) => own.some((o) => o.split(' ').includes(n)))).flat();
  return unique([...own, ...group]);
}

function findMedicines(text, medicines) {
  const mentions = [];
  const expected = medicines.map(namesFor);
  const taken = (s, e) => mentions.some((m) => s < m.end && e > m.start);
  expected.forEach((names, index) => {
    for (const name of [...names].sort((a, b) => b.length - a.length)) {
      const re = new RegExp(`\\b${escape(name)}\\b`, 'g');
      for (let m; (m = re.exec(text)); ) {
        if (!taken(m.index, m.index + name.length)) mentions.push({ index, start: m.index, end: m.index + name.length });
      }
    }
  });
  const re = /[a-z]{4,}/g;
  for (let m; (m = re.exec(text)); ) {
    const span = { start: m.index, end: m.index + m[0].length };
    if (taken(span.start, span.end)) continue;
    if (KNOWN.has(m[0])) { mentions.push({ index: -1, name: m[0], ...span }); continue; }
    let best = null;
    expected.forEach((names, index) => {
      for (const name of names.flatMap((n) => n.split(' '))) {
        const allowed = name.length >= 9 ? 2 : name.length >= 6 ? 1 : 0;
        const d = allowed ? editDistance(m[0], name) : 99;
        if (d <= allowed && (!best || d < best.d)) best = { index, d, fuzzy: name };
      }
    });
    if (best) mentions.push({ index: best.index, fuzzy: best.fuzzy, ...span });
  }
  return mentions.sort((a, b) => a.start - b.start);
}

/** Which medicines does a dose or time belong to? Indexes, or [] when unclear. */
function ownersOf(fact, ctx) {
  const { mentions, sentences, text, medicines } = ctx;
  const named = mentions.some((m) => m.index >= 0);
  if (medicines.length === 1 && !named) return [0];
  const s = sentences.find((x) => fact.start >= x.start && fact.start < x.end) ?? { start: 0, end: text.length };
  const here = mentions.filter((m) => m.start >= s.start && m.start < s.end);
  const before = here.filter((m) => m.end <= fact.start).at(-1);
  const after = here.find((m) => m.start >= fact.end);
  let pick;
  if (after && /^\s*(?:of|x)\s+(?:the\s+|my\s+)?$/.test(text.slice(fact.end, after.start))) pick = after;
  else if (after && fact.kind === 'count' && !text.slice(fact.end, after.start).trim()) pick = after;
  else pick = before ?? after ?? mentions.filter((m) => m.end <= fact.start).at(-1);
  if (!pick) return medicines.length === 1 ? [0] : [];
  // "metformin and lisinopril every morning" applies to both.
  const owners = [pick.index];
  if (pick === before) {
    for (let i = mentions.indexOf(pick); i > 0; i--) {
      if (!/^\s*(?:,|and|,\s*and|&|\+)\s*(?:the\s+|my\s+)?$/.test(text.slice(mentions[i - 1].end, mentions[i].start))) break;
      owners.push(mentions[i - 1].index);
    }
  }
  return owners;
}

/* ---------- comparing each kind of item ---------- */

const matched = (reason, extra = {}) => ({ status: 'matched', reason, ...extra });
const missing = (reason, extra = {}) => ({ status: 'missing', reason, ...extra });
const different = (reason, extra = {}) => ({ status: 'different', reason, ...extra });

function compareName(medicine, index, ctx) {
  const mine = ctx.mentions.filter((m) => m.index === index);
  const yes = mine.filter((m) => !ctx.negated(m));
  if (yes.length) {
    const close = yes.every((m) => m.fuzzy) ? ctx.say(yes[0]) : null;
    return matched(`The translation names ${medicine.name}.`, {
      heard: ctx.say(yes[0]), at: yes.slice(0, 1),
      note: close ? `The spelling is close but not exact (${quote(close)}). Check it is the right medicine.` : undefined,
    });
  }
  if (mine.length) {
    return different(`The translation mentions ${medicine.name}, but seems to say not to take it.`, { heard: `not ${ctx.say(mine[0])}`, at: mine.slice(0, 1) });
  }
  const others = ctx.mentions.filter((m) => m.index === -1 && !ctx.negated(m));
  if (others.length) {
    return different(`The instruction is ${medicine.name}. The translation names ${ctx.say(others[0])} instead.`, { heard: ctx.say(others[0]), at: others.slice(0, 1) });
  }
  return missing(/\b(?:medicines?|medications?|antibiotics?)\b/.test(ctx.text)
    ? `The translation talks about medicine but never names ${medicine.name}.`
    : `${medicine.name} is not mentioned in the translation.`);
}

const same = (want, got) => got.min >= want.min - 1e-6 && got.max <= want.max + 1e-6;
const amount = (f) => {
  const n = (v) => String(+v.toFixed(3));
  return `${n(f.min)}${f.max !== f.min ? ` to ${n(f.max)}` : ''}`;
};

function compareDose(medicine, index, ctx) {
  const want = findFacts(normalize(medicine.dose).text).doses;
  const bare = /^\s*(\d+(?:\.\d+)?)\s*$/.exec(normalize(medicine.dose).text);
  if (bare) want.push({ kind: 'count', min: +bare[1], max: +bare[1] });
  if (!want.length) return comparePhrase(medicine.dose, ctx, 'dose');

  const mine = ctx.doses.filter((f) => f.owners.includes(index) && !ctx.negated(f));
  const isCount = (k) => !['mg', 'ml'].includes(k);
  const comparable = (w, g) => w.kind === g.kind || (isCount(w.kind) && g.kind === 'count') || (w.kind === 'count' && isCount(g.kind));
  const good = [];
  const bad = [];
  for (const got of mine) {
    const kin = want.filter((w) => comparable(w, got));
    if (kin.length) (kin.some((w) => same(w, got)) ? good : bad).push(got);
  }
  if (bad.length) {
    return different(
      good.length
        ? `The instruction says ${medicine.dose}. The translation says both ${quote(ctx.say(good[0]))} and ${quote(ctx.say(bad[0]))}.`
        : `The instruction says ${medicine.dose}. The translation says ${quote(ctx.say(bad[0]))}.`,
      { heard: ctx.say(bad[0]), at: bad.slice(0, 1) });
  }
  if (good.length) {
    const unsaid = want.filter((w) => !good.some((g) => comparable(w, g) && same(w, g)));
    return matched('The dose in the translation matches.', {
      heard: ctx.say(good[0]), at: good.slice(0, 1),
      note: unsaid.length ? `The translation did not mention ${list(unsaid.map((w) => `${amount(w)} ${UNIT_NAMES[w.kind]}`))}.` : undefined,
    });
  }
  if (mine.length) {
    return different(`The instruction says ${medicine.dose}. The translation says ${quote(ctx.say(mine[0]))}, which uses a different unit and can't be compared directly.`, { heard: ctx.say(mine[0]), at: mine.slice(0, 1) });
  }
  const loose = ctx.doses.find((f) => !f.owners.length);
  if (loose) return missing(`The translation says ${quote(ctx.say(loose))}, but it isn't clear that it is about ${medicine.name}.`, { at: [loose] });
  return missing(`No dose for ${medicine.name} was found in the translation.`);
}

const freqWords = (f) => {
  const one = (n) => {
    if (n >= 1) return `${+n.toFixed(1)} time${n === 1 ? '' : 's'} a day`;
    if (Math.abs(n - 0.5) < 0.01) return 'every other day';
    const weekly = n * 7;
    return weekly >= 0.99 ? `${+weekly.toFixed(1)} time${Math.abs(weekly - 1) < 0.01 ? '' : 's'} a week` : 'less than once a week';
  };
  return f.min === f.max ? one(f.min) : `${+f.min.toFixed(1)} to ${one(f.max)}`;
};
const PART_WORDS = { morning: 'morning', midday: 'midday', afternoon: 'afternoon', night: 'evening or night' };
const partsOf = (facts) => unique(facts.map((f) => (f.kind === 'part' ? f.v : f.kind === 'meal' ? f.part : null)).filter(Boolean));

function compareTiming(medicine, index, ctx) {
  const want = findFacts(normalize(medicine.timing).text).timing;
  if (!want.length) return comparePhrase(medicine.timing, ctx, 'timing');
  const mine = ctx.timing.filter((f) => f.owners.includes(index) && !ctx.negated(f));

  const wantParts = partsOf(want);
  const wantFreq = want.find((f) => f.kind === 'freq')
    ?? (want.some((f) => f.kind === 'daily') && wantParts.length < 2 ? { min: 1, max: 1 } : null)
    ?? (wantParts.length ? { min: wantParts.length, max: wantParts.length, implied: true } : null);
  const gotFreq = mine.filter((f) => f.kind === 'freq');
  const gotParts = partsOf(mine);
  const partFacts = mine.filter((f) => f.kind === 'part' || (f.kind === 'meal' && f.part));
  const daily = mine.find((f) => f.kind === 'daily');
  const notes = [];
  const ok = [];
  const clash = (f, why) => different(`The instruction says ${quote(medicine.timing)}. ${why}`, { heard: ctx.say(f), at: [f] });

  if (wantFreq) {
    const wrong = gotFreq.find((f) => !same(wantFreq, f));
    if (wrong) return clash(wrong, `The translation says ${quote(ctx.say(wrong))} (${freqWords(wrong)}).`);
    if (gotFreq.length) ok.push(gotFreq[0]);
    else if (gotParts.length) {
      const n = gotParts.length;
      if (!same(wantFreq, { min: n, max: n })) {
        return clash(partFacts[0], `The translation only gives ${list(gotParts.map((p) => PART_WORDS[p]))}, which is ${freqWords({ min: n, max: n })}.`);
      }
      ok.push(...partFacts);
    } else if (daily) {
      if (wantFreq.max < 1) return clash(daily, `The translation says ${quote(ctx.say(daily))}.`);
      if (wantFreq.min > 1) return missing(`The translation says ${quote(ctx.say(daily))} but not how many times a day.`, { heard: ctx.say(daily), at: [daily] });
      ok.push(daily);
    }
  }
  if (wantParts.length && gotParts.length) {
    const extra = partFacts.find((f) => !wantParts.includes(f.kind === 'part' ? f.v : f.part));
    if (extra) return clash(extra, `The translation says ${quote(ctx.say(extra))}.`);
    const left = wantParts.filter((p) => !gotParts.includes(p));
    if (left.length) notes.push(`${list(left.map((p) => PART_WORDS[p]))}`);
  } else if (wantParts.length) notes.push(`the time of day (${list(wantParts.map((p) => PART_WORDS[p]))})`);

  const wantMeal = want.find((f) => f.kind === 'meal');
  const gotMeal = mine.filter((f) => f.kind === 'meal');
  if (wantMeal) {
    const wrong = gotMeal.find((f) => f.v !== wantMeal.v);
    if (wrong) return clash(wrong, `The translation says ${quote(ctx.say(wrong))}.`);
    if (gotMeal.length) ok.push(gotMeal[0]);
    else notes.push(wantMeal.v === 'with' ? 'taking it with food' : 'taking it on an empty stomach');
  }
  if (want.some((f) => f.kind === 'prn')) {
    const prn = mine.find((f) => f.kind === 'prn');
    if (prn) ok.push(prn);
    else notes.push('taking it only when needed');
  }
  // "As needed" or "with food" alone doesn't answer "how often".
  const answered = wantFreq ? ok.some((f) => ['freq', 'part', 'daily'].includes(f.kind) || f.part) : ok.length;
  if (!answered) {
    const loose = ctx.timing.find((f) => !f.owners.length);
    if (loose) return missing(`The translation says ${quote(ctx.say(loose))}, but it isn't clear that it is about ${medicine.name}.`, { at: [loose] });
    return missing(`How often to take ${medicine.name} was not found in the translation.`, { at: ok });
  }
  return matched('The timing in the translation matches.', {
    heard: unique(ok.map(ctx.say)).join(', '), at: ok,
    note: notes.length ? `The translation did not mention ${list(notes)}.` : undefined,
  });
}

function compareDuration(medicine, index, ctx) {
  const text = normalize(medicine.duration).text;
  const facts = findFacts(`for ${text.replace(/^\s*for\s+/, '')}`).durations;
  const want = facts.find((f) => f.kind === 'duration');
  const finish = facts.some((f) => f.kind === 'finish');
  if (!want && !finish) return comparePhrase(medicine.duration, ctx, 'length of treatment');
  const mine = ctx.durations.filter((f) => f.owners.includes(index) && !ctx.negated(f));
  const days = mine.filter((f) => f.kind === 'duration');
  const wrong = want && days.find((f) => f.days !== want.days);
  if (wrong) return different(`The instruction says ${quote(medicine.duration)}. The translation says ${quote(ctx.say(wrong))}.`, { heard: ctx.say(wrong), at: [wrong] });
  const good = want ? days[0] : mine.find((f) => f.kind === 'finish');
  if (good) return matched('The length of treatment matches.', { heard: ctx.say(good), at: [good] });
  if (mine.length) return missing(`The translation says ${quote(ctx.say(mine[0]))} but does not confirm ${quote(medicine.duration)}.`, { heard: ctx.say(mine[0]), at: [mine[0]] });
  return missing(`How long to take ${medicine.name} was not found in the translation.`);
}

const temperatures = (text) => {
  const out = [];
  const re = /(?<![\d.])(\d{2,3}(?:\.\d+)?)(?![\d.]*\d)\s*(?:°|degrees?)?\s*([fc]\b)?/g;
  for (let m; (m = re.exec(text)); ) {
    const n = +m[1];
    const f = n >= 95 && n <= 108 && m[2] !== 'c' ? n : n >= 35 && n <= 42 && m[2] !== 'f' ? n * 1.8 + 32 : null;
    if (f) out.push({ f, start: m.index, end: m.index + m[0].trimEnd().length });
  }
  return out;
};

function findSigns(text) {
  const out = [];
  for (const sign of SIGNS) {
    const re = new RegExp(sign.pattern.source, 'g');
    for (let m; (m = re.exec(text)); ) out.push({ sign, start: m.index, end: m.index + m[0].length });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Body places near a sign, not reaching past the next sign or sentence. */
function placesNear(hit, hits, text, sentence) {
  const prev = hits.filter((h) => h.sign !== hit.sign && h.end <= hit.start).at(-1);
  const next = hits.find((h) => h.sign !== hit.sign && h.start >= hit.end);
  const before = text.slice(Math.max(sentence.start, prev?.end ?? 0), hit.start).split(/\s+/).slice(-4).join(' ').split(',').at(-1);
  const after = text.slice(hit.end, Math.min(sentence.end, next?.start ?? Infinity)).split(/\s+/).slice(0, 9).join(' ');
  return PLACES.filter(([, re]) => re.test(before) || re.test(` ${after}`) || re.test(text.slice(hit.start, hit.end))).map(([p]) => p);
}

function compareWarning(phrase, ctx) {
  const want = normalize(phrase).text;
  const wantHits = findSigns(want);
  const wantSigns = unique(wantHits.map((h) => h.sign));
  if (!wantSigns.length) return comparePhrase(phrase, ctx, 'warning sign');

  const all = { start: 0, end: want.length };
  const found = [];
  const absent = [];
  const notes = [];
  for (const sign of wantSigns) {
    const hits = ctx.signs.filter((h) => h.sign === sign);
    const kept = hits.filter((h) => !ctx.negated(h));
    const yes = kept.filter((h) => !isDismissed(ctx.text, h));
    if (kept.length && !yes.length) {
      return different(`The translation mentions ${sign.label}, but seems to say it is not a reason to get help.`, { heard: ctx.sayWide(kept[0]), at: [kept[0]] });
    }
    if (!hits.length) { absent.push(sign.label); continue; }
    if (!yes.length) {
      return different(`The translation mentions ${sign.label}, but with a “no” or “not” before it.`, { heard: ctx.sayWide(hits[0]), at: [hits[0]] });
    }
    let hit = yes[0];
    if (PLACE_MATTERS.has(sign.id)) {
      const places = placesNear(wantHits.find((h) => h.sign === sign), wantHits, want, all);
      if (places.length) {
        const near = yes.map((h) => ({ h, p: placesNear(h, ctx.signs, ctx.text, ctx.sentenceAt(h.start)) }));
        const right = near.find((n) => n.p.some((p) => places.includes(p)));
        const vague = near.find((n) => !n.p.length);
        if (right) hit = right.h;
        else if (vague) {
          hit = vague.h;
          notes.push(`where on the body (${list(places, 'or')})`);
        } else {
          return different(`The instruction is about the ${list(places, 'or')}. The translation says ${list(near[0].p)}.`, { heard: ctx.sayWide(near[0].h), at: [near[0].h] });
        }
      }
    }
    if (sign.id === 'fever') {
      const limit = temperatures(want)[0];
      if (limit) {
        const heard = yes.flatMap((h) => {
          const s = ctx.sentenceAt(h.start);
          return ctx.temps.filter((t) => t.start >= s.start && t.start < s.end);
        });
        const wrong = heard.find((t) => Math.abs(t.f - limit.f) > 0.35);
        if (wrong) return different(`The instruction says ${quote(phrase)}. The translation gives a different temperature, ${quote(ctx.say(wrong))}.`, { heard: ctx.say(wrong), at: [wrong] });
        if (!heard.length) notes.push('the temperature');
      }
    }
    found.push(hit);
  }
  if (absent.length) {
    return missing(found.length
      ? `The translation mentions ${ctx.say(found[0])}, but not ${list(absent, 'or')}.`
      : `This warning sign was not found in the translation.`, { at: found, heard: found.length ? ctx.say(found[0]) : undefined });
  }
  return matched('The translation mentions this warning sign.', {
    heard: unique(found.map(ctx.say)).join(', '), at: found,
    note: notes.length ? `The translation did not mention ${list(notes)}.` : undefined,
  });
}

const STOP = new Set(('the and or with that this your you for any from are is was were not does don have has had get gets getting ' +
  'more than into over when then will can call doctor clinic hospital go away after before take using use very').split(' '));
const stem = (w) => w.replace(/'s$/, '').replace(/(?:ing|ed|es|s|ly|ness)$/, '').slice(0, 7);

/** Fallback for wording we have no rule for: do the main words turn up together? */
function comparePhrase(phrase, ctx, what) {
  const words = unique((normalize(phrase).text.match(/[a-z']{3,}|\d+(?:\.\d+)?/g) ?? []).filter((w) => !STOP.has(w)).map(stem));
  const note = `TEACHBACK has no specific rule for this ${what}, so it only looked for the same words. Check it by eye.`;
  let best = { hits: [], n: 0 };
  for (const s of ctx.sentences) {
    const hits = [];
    const re = /[a-z']{3,}|\d+(?:\.\d+)?/g;
    const part = ctx.text.slice(s.start, s.end);
    for (let m; (m = re.exec(part)); ) {
      if (words.includes(stem(m[0]))) hits.push({ w: stem(m[0]), start: s.start + m.index, end: s.start + m.index + m[0].length });
    }
    const n = unique(hits.map((h) => h.w)).length;
    if (n > best.n) best = { hits, n };
  }
  if (words.length && best.n / words.length >= 0.6) {
    const span = { start: best.hits[0].start, end: best.hits.at(-1).end };
    if (ctx.negated(span)) return different(`The translation mentions this, but with a “no” or “not” before it.`, { heard: ctx.sayWide(span), at: [span], note });
    return matched('Most of the same words are in the translation.', { heard: ctx.say(span), at: best.hits, note });
  }
  return missing(`This was not found in the translation.`, { note });
}

/* ---------- follow-up date ---------- */

const utc = (iso) => new Date(`${iso}T00:00:00Z`);
export const longDate = (iso) => {
  const d = utc(iso);
  return `${cap(WEEKDAYS[d.getUTCDay()])}, ${cap(MONTHS[d.getUTCMonth()])} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
};

function compareFollowUp(iso, visitDate, ctx) {
  const target = utc(iso);
  const [y, m, d] = iso.split('-').map(Number);
  const daysAway = Math.round((target - utc(visitDate)) / 864e5);
  const topic = /\b(?:follow|appointment|come back|coming back|go back|return|see|visit|check-?\s?up|next|meet)\b/;
  const inTopic = (f) => {
    const s = ctx.sentenceAt(f.start);
    const text = ctx.text.slice(s.start, s.end);
    return topic.test(text) && !/\bif\b/.test(text);
  };
  let facts = ctx.dates.filter((f) => !ctx.negated(f));
  if (facts.some(inTopic)) facts = facts.filter(inTopic);
  else facts = facts.filter((f) => f.kind === 'date');

  const say = `The instruction says ${longDate(iso)}.`;
  const full = facts.filter((f) => f.kind === 'date');
  const wrongDate = full.find((f) => f.m !== m || f.d !== d || (f.y && f.y !== y));
  if (wrongDate) return different(`${say} The translation says ${quote(ctx.say(wrongDate))}.`, { heard: ctx.say(wrongDate), at: [wrongDate] });
  if (full.length) {
    const day = facts.find((f) => f.kind === 'weekday' && f.w !== target.getUTCDay());
    return matched('The follow-up date in the translation matches.', {
      heard: ctx.say(full[0]), at: full.slice(0, 1),
      note: day ? `The translation also says ${quote(ctx.say(day))}, but that date is a ${cap(WEEKDAYS[target.getUTCDay()])}.` : undefined,
    });
  }
  const only = facts.find((f) => f.kind === 'dayOnly');
  if (only) {
    return only.d === d
      ? matched('The day of the month matches.', { heard: ctx.say(only), at: [only], note: 'The translation did not mention the month.' })
      : different(`${say} The translation says ${quote(ctx.say(only))}.`, { heard: ctx.say(only), at: [only] });
  }
  const rel = facts.find((f) => f.kind === 'relative');
  if (rel) {
    const days = rel.n * { day: 1, week: 7, month: 30 }[rel.unit];
    const slack = { day: 0, week: 2, month: 5 }[rel.unit];
    const off = Math.abs(days - daysAway);
    return off <= slack
      ? matched('The timing of the follow-up matches.', { heard: ctx.say(rel), at: [rel], note: 'The translation gave the time from now, not the exact date.' })
      : different(`${say} That is ${daysAway} day${daysAway === 1 ? '' : 's'} after the visit. The translation says ${quote(ctx.say(rel))}.`, { heard: ctx.say(rel), at: [rel] });
  }
  const weekday = facts.find((f) => f.kind === 'weekday');
  if (weekday) {
    if (weekday.w !== target.getUTCDay()) return different(`${say} The translation says ${quote(ctx.say(weekday))}.`, { heard: ctx.say(weekday), at: [weekday] });
    return missing(`The translation says ${quote(ctx.say(weekday))}, which is the right day of the week, but not the date.`, { heard: ctx.say(weekday), at: [weekday] });
  }
  const vague = facts.find((f) => f.kind === 'vague');
  if (vague) return missing(`The translation says ${quote(ctx.say(vague))} but not the date.`, { heard: ctx.say(vague), at: [vague] });
  return missing('No follow-up date was found in the translation.');
}

/* ---------- public API ---------- */

/** Splits instructions into the items that get checked one by one. */
export function itemsFor(instructions) {
  const items = [];
  instructions.medicines.forEach((m, i) => {
    const add = (part, label, expected) => expected && items.push({ id: `m${i}-${part}`, type: part, medicine: i, group: m.name, label, expected });
    add('medicine', 'Medicine', m.name);
    add('dose', 'Dose', m.dose);
    add('timing', 'When to take it', m.timing);
    add('duration', 'How long', m.duration);
  });
  instructions.warnings.forEach((w, i) => items.push({ id: `w${i}`, type: 'warning', group: 'Warning signs', label: 'Warning sign', expected: w }));
  if (instructions.followUp) items.push({ id: 'followup', type: 'followup', group: 'Follow-up', label: 'Follow-up date', expected: longDate(instructions.followUp) });
  return items;
}

/**
 * Compares a translation with the instructions.
 * @returns {{ items: object[], extras: string[] }} each item has status, reason,
 *   optional heard/note, and evidence spans into the original translation.
 */
export function compare(instructions, translation, visitDate = new Date().toISOString().slice(0, 10)) {
  const norm = normalize(translation);
  const { text } = norm;
  const { medicines } = instructions;
  const sentences = sentencesOf(text);
  const sentenceAt = (pos) => sentences.find((s) => pos >= s.start && pos < s.end) ?? { start: 0, end: text.length };
  const mentions = findMedicines(text, medicines);
  const original = (start, end) => {
    const s = norm.span(start, end);
    return norm.original.slice(s.start, s.end).trim();
  };
  const ctx = {
    text, sentences, sentenceAt, mentions, medicines,
    signs: findSigns(text),
    temps: temperatures(text),
    negated: (f) => isNegated(text, sentenceAt(f.start), f.start),
    say: (f) => original(f.start, f.end),
    sayWide: (f) => original(Math.max(sentenceAt(f.start).start, text.lastIndexOf(' ', Math.max(0, f.start - 14)) + 1), f.end),
  };
  const facts = findFacts(text, (pos) => mentions.some((m) => m.start === pos));
  // Leave out "if the fever lasts 3 days, call": that isn't how to take a medicine.
  const aboutTaking = (f) => {
    const s = sentenceAt(f.start);
    const t = text.slice(s.start, s.end);
    return mentions.some((m) => m.start >= s.start && m.start < s.end)
      || /\b(?:take|takes|taking|took|tablets?|pills?|capsules?|medicines?|medications?|doses?|drops?|puffs?|spray|antibiotics?|ml|mg|teaspoons?)\b/.test(t)
      || !(/\b(?:if|call|doctor|hospital|emergency|clinic|appointment|follow|come back|return|visit|see)\b/.test(t) || ctx.signs.some((h) => h.start >= s.start && h.start < s.end));
  };
  for (const kind of ['doses', 'timing', 'durations']) {
    ctx[kind] = facts[kind].filter(aboutTaking).map((f) => ({ ...f, owners: ownersOf(f, ctx) }));
  }
  ctx.dates = facts.dates;

  const items = itemsFor(instructions).map((item) => {
    const med = medicines[item.medicine];
    const r = item.type === 'medicine' ? compareName(med, item.medicine, ctx)
      : item.type === 'dose' ? compareDose(med, item.medicine, ctx)
      : item.type === 'timing' ? compareTiming(med, item.medicine, ctx)
      : item.type === 'duration' ? compareDuration(med, item.medicine, ctx)
      : item.type === 'warning' ? compareWarning(item.expected, ctx)
      : compareFollowUp(instructions.followUp, visitDate, ctx);
    const { at = [], ...rest } = r;
    return { ...item, ...rest, evidence: at.map((f) => norm.span(f.start, f.end)) };
  });

  const extras = unique(mentions.filter((m) => m.index === -1 && !ctx.negated(m)).map(ctx.say))
    .map((name) => `The translation also mentions ${name}, which is not in these instructions.`);
  return { items, extras: medicines.length ? extras : [] };
}

// Warning signs, described as small groups of phrases that mean the same thing.
// Patterns run on normalized (lower-case, digits) text.
export const SIGNS = [
  ['fever', 'fever', /\b(?:fevers?|feverish|(?:high|higher|raised) temperature|temperature (?:is |goes |gets )?(?:above|over|high|higher|more than|up))\b/],
  ['breathing', 'trouble breathing', /\b(?:(?:trouble|difficulty|difficult|hard|problems?|struggl\w+|short|shortness)\b[^.!?,]{0,14}\bbreath\w*|(?:can't|cannot|can not|couldn't) (?:\w+ )?breath\w*|breathing (?:is |feels |becomes |gets )?(?:hard|difficult|trouble|problems?|bad|worse)|breathless|wheez\w+|not breathing (?:well|right))\b/],
  ['chest pain', 'chest pain', /\bchest\b[^.!?,]{0,14}\b(?:pain\w*|hurt\w*|pressure|tight\w*|aches?)\b|\b(?:pain|hurts?|pressure|tightness|ache)\b[^.!?,]{0,16}\bchest\b/],
  ['stomach pain', 'stomach pain', /\b(?:stomach|belly|abdom\w+|tummy)\b[^.!?,]{0,14}\b(?:pain\w*|hurt\w*|cramp\w*|aches?)\b|\bstomachache\b|\b(?:pain|hurts?|cramps?|ache)\b[^.!?,]{0,16}\b(?:stomach|belly|abdom\w+|tummy)\b/],
  ['headache', 'headache', /\bheadaches?\b|\bhead\b[^.!?,]{0,10}\b(?:pain\w*|hurt\w*|aches?)\b/],
  ['worse pain', 'pain that is severe or getting worse', /\b(?:pain|hurts?)\b[^.!?,]{0,26}\b(?:worse|worsen\w*|severe|bad|strong\w*|increas\w+|more)\b|\b(?:worse|worsening|severe|bad|strong|more|increas\w+) (?:pain|hurt)\b/],
  ['rash', 'rash or hives', /\b(?:rash(?:es)?|hives|skin (?:bumps|spots|reaction)|itch\w*)\b/],
  ['swelling', 'swelling', /\b(?:swell\w*|swollen|puff(?:y|iness)|swole)\b/],
  ['redness', 'redness', /\b(?:redness|(?:is|gets?|getting|turns?|turning|becomes?|skin|more|looks?) red|red (?:skin|streaks?|area|around))\b/],
  ['pus', 'pus or drainage', /\b(?:pus|discharge|drain(?:age|ing)|ooz\w+|leak\w*|yellow (?:fluid|liquid))\b/],
  ['bleeding', 'bleeding', /\b(?:bleed\w*|blood|bloody)\b(?! (?:pressure|sugar|test|thinner))/],
  ['vomiting', 'vomiting', /\b(?:vomit\w*|throw(?:ing|s)? up|threw up|puk(?:e|es|ing))\b/],
  ['nausea', 'nausea', /\b(?:nausea|nauseous|sick to my stomach|upset stomach)\b/],
  ['diarrhea', 'diarrhea', /\b(?:diarrh\w+|loose stools?|watery stools?)\b/],
  ['dizziness', 'dizziness or fainting', /\b(?:dizz\w+|faint\w*|light-?headed\w*|pass(?:ed|es|ing)? out)\b/],
  ['confusion', 'confusion', /\b(?:confus\w+|can't think)\b/],
  ['numbness', 'numbness or tingling', /\b(?:numb\w*|tingl\w+|no feeling)\b/],
  ['weakness', 'weakness', /\b(?:weak(?:ness)?)\b/],
  ['vision', 'vision changes', /\b(?:blurr\w+|vision|can't see|trouble seeing)\b/],
  ['low sugar', 'low blood sugar', /\b(?:low (?:blood )?sugar|blood sugar (?:is |gets |goes )?(?:too )?low|sugar (?:is |gets )?low)\b/],
  ['high sugar', 'high blood sugar', /\b(?:high (?:blood )?sugar|blood sugar (?:is |gets |goes )?(?:too )?high|sugar (?:is |gets )?high)\b/],
].map(([id, label, pattern]) => ({ id, label, pattern }));

// Signs where *where on the body* changes the meaning.
export const PLACE_MATTERS = new Set(['rash', 'swelling', 'redness', 'pus', 'bleeding', 'numbness', 'weakness']);
export const PLACES = [
  ['face', /\bface\b/], ['lips', /\blips?\b/], ['mouth', /\bmouth\b/], ['tongue', /\btongue\b/], ['throat', /\bthroat\b/],
  ['eye', /\beyes?\b/], ['leg', /\blegs?\b/], ['ankle', /\bankles?\b/], ['foot', /\b(?:foot|feet)\b/], ['arm', /\barms?\b/],
  ['hand', /\bhands?\b/], ['finger', /\bfingers?\b/], ['toe', /\btoes?\b/], ['wound', /\b(?:wound|cut|incision|stitches)\b/], ['stomach', /\b(?:stomach|belly|abdomen)\b/],
  ['back', /\bmy back\b|\blower back\b/], ['knee', /\bknees?\b/], ['nose', /\bnose\b/], ['gums', /\bgums?\b/], ['stool', /\b(?:stool|poop)\b/], ['urine', /\b(?:urine|pee)\b/],
];

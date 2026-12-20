// The grammar mirrors generator/vocab_checker.py. No DOM, timers or storage.
const wordPattern = /[a-z0-9]+(?:['’-][a-z0-9]+)*/gi;
export const normalize = s => s.trim().toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ');
const irregular = new Map((
  "am:be are:be is:be was:be were:be been:be being:be went:go gone:go did:do done:do does:do has:have had:have made:make took:take taken:take came:come became:become got:get gotten:get ran:run wrote:write written:write read:read drove:drive driven:drive saw:see seen:see knew:know known:know found:find thought:think told:tell gave:give given:give felt:feel left:leave kept:keep grew:grow grown:grow built:build bought:buy brought:bring caught:catch chose:choose chosen:choose broke:break broken:break fell:fall fallen:fall drew:draw drawn:draw stood:stand lost:lose sent:send said:say heard:hear meant:mean set:set hit:hit cut:cut put:put held:hold paid:pay sat:sit spoke:speak spoken:speak ate:eat eaten:eat began:begin begun:begin taught:teach slept:sleep spent:spend won:win wore:wear worn:wear better:good best:good worse:bad worst:bad children:child men:man women:woman people:person mice:mouse feet:foot teeth:tooth leaves:leave lying:lie dying:die uses:use using:use used:use hidden:hide"
).split(' ').map(pair => pair.split(':')));

export function* candidates(term) {
  const word = normalize(term);
  yield word;
  if (irregular.has(word)) yield irregular.get(word);
  if (word.endsWith("'s")) yield word.slice(0, -2);
  for (const suffix of ['ies', 'ied', 'iest', 'ier', 'ily']) {
    if (word.endsWith(suffix) && word.length > suffix.length + 1)
      yield word.slice(0, -suffix.length) + 'y';
  }
  for (const suffix of ['ing', 'ed', 'er', 'est', 'ly']) {
    if (!word.endsWith(suffix) || word.length < suffix.length + 2) continue;
    const stem = word.slice(0, -suffix.length);
    if (/([bdgmnprt])\1$/.test(stem)) yield stem.slice(0, -1);
    yield stem;
    yield stem + 'e';
  }
  if (/(ses|xes|zes|ches|shes|oes)$/.test(word)) yield word.slice(0, -2);
  if (/s$/.test(word) && !/(ss|us|is)$/.test(word)) yield word.slice(0, -1);
}

export function lookup(text, glossary = {}, phrases = {}) {
  const key = normalize(text);
  if (Object.hasOwn(phrases, key)) {
    const p = phrases[key];
    return {lemma: key, pos: 'phrase', ...p};
  }
  for (const candidate of candidates(key)) {
    if (Object.hasOwn(glossary, candidate)) return glossary[candidate];
  }
  return null;
}

// Prefer today's contextual note, then reuse exact phrase forms from older reads.
export function articlePhrases(phrases, book) {
  const remembered = Object.create(null);
  for (const entry of Object.values(book)) {
    if (entry.pos !== 'phrase') continue;
    const {lemma, zh, note} = entry;
    for (const form of [normalize(entry.text), normalize(lemma)]) {
      if (form.includes(' ')) remembered[form] = {lemma, zh, note};
    }
  }
  return {...remembered, ...phrases};
}

// Only whitespace may separate phrase words. Preserve the original slices for selection.
export function tokenize(text, phrases = {}) {
  const tokens = [];
  const matches = [...text.matchAll(wordPattern)];
  const max = Math.max(1, ...Object.keys(phrases).map(p => p.split(/\s+/).length));
  let cursor = 0;
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index;
    if (start > cursor) tokens.push({type:'text', text:text.slice(cursor, start)});
    let end = start + matches[i][0].length;
    let type = 'word';
    for (let j = Math.min(matches.length, i + max) - 1; j > i; j--) {
      const last = matches[j];
      const stop = last.index + last[0].length;
      if (Object.hasOwn(phrases, normalize(text.slice(start, stop)))) {
        end = stop;
        type = 'phrase';
        i = j;
        break;
      }
    }
    tokens.push({type, text:text.slice(start, end)});
    cursor = end;
  }
  if (cursor < text.length) tokens.push({type:'text', text:text.slice(cursor)});
  return tokens;
}

export function selectMeaning(text, article, sentence) {
  const clean = text.trim().replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '');
  const entry = lookup(clean, article.glossary, article.phrases);
  if (entry) return {text:clean, entry};
  const match = sentence || article.sentences.find(s => normalize(s.en).includes(normalize(clean)));
  if (match) return {text:match.en, entry:{lemma:'', pos:'sentence', zh:match.zh}};
  return null;
}

export function recordTap(book, text, entry, sentence, now = new Date().toISOString()) {
  const key = normalize(entry.lemma || text);
  const old = Object.hasOwn(book, key) ? book[key] : null;
  return {...book, [key]:{...entry, text, example:sentence.en, lastSeen:now,
    count:(old?.count || 0) + 1, status:old?.status === 'known' ? 'known' : 'learning'}};
}

export function toggleKnown(book, key) {
  if (!Object.hasOwn(book, key)) return book;
  const status = book[key].status === 'known' ? 'learning' : 'known';
  return {...book, [key]:{...book[key], status}};
}

export function importBook(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid backup');
  const pairs = Object.entries(value);
  for (const [k, row] of pairs) {
    if (!k || !row || !['text','lemma','zh','pos','example','lastSeen'].every(p =>
      typeof row[p] === 'string' && row[p].trim()) || normalize(row.lemma) !== k ||
      !['known','learning'].includes(row.status) || !Number.isSafeInteger(row.count) ||
      row.count < 1 || !Number.isFinite(Date.parse(row.lastSeen))) throw Error('Invalid entry');
  }
  return Object.fromEntries(pairs);
}

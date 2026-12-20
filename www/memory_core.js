// Pure ES module for Daily Read v2 memory loop (1/3/7/14-day SRS), cloze recall,
// Word Time Machine timeline, topic-weighted random picker, and pasted-text parser.
import { candidates, lookup, normalize, tokenize } from './reader_core.js';

export const SRS_DAYS = [1, 3, 7, 14];
const DAY_MS = 86400_000;

function toMs(isoOrMs, fallbackMs) {
  if (typeof isoOrMs === 'number' && Number.isFinite(isoOrMs)) return isoOrMs;
  if (typeof isoOrMs === 'string') {
    const t = Date.parse(isoOrMs);
    if (Number.isFinite(t)) return t;
  }
  return fallbackMs;
}

export function normalizeReviewEntry(entry, nowMs = Date.now()) {
  const stage = Number.isInteger(entry?.srsStage) && entry.srsStage >= 0 ? entry.srsStage : 0;
  const lastMs = toMs(entry?.lastSeen, nowMs);
  const defaultNext = lastMs + SRS_DAYS[Math.min(stage, SRS_DAYS.length - 1)] * DAY_MS;
  const nextMs = toMs(entry?.nextReviewAt, defaultNext);
  return {
    ...entry,
    srsStage: stage,
    nextReviewAt: new Date(nextMs).toISOString(),
  };
}

/**
 * Update a wordbook entry after a non-stressful 2-button recall ('fuzzy' | 'clear').
 * - 'fuzzy': resets stage to 0 and schedules +1 day.
 * - 'clear': advances stage (1d -> 3d -> 7d -> 14d); after 14d stage graduates to 'known'.
 */
export function scheduleReview(book, key, quality, nowMs = Date.now()) {
  if (!Object.hasOwn(book, key)) return book;
  if (quality !== 'fuzzy' && quality !== 'clear') return book;
  const base = normalizeReviewEntry(book[key], nowMs);
  const nowIso = new Date(nowMs).toISOString();
  if (quality === 'fuzzy') {
    return {
      ...book,
      [key]: {
        ...base,
        status: 'learning',
        srsStage: 0,
        lastReviewed: nowIso,
        nextReviewAt: new Date(nowMs + SRS_DAYS[0] * DAY_MS).toISOString(),
      },
    };
  }
  const nextStage = base.srsStage + 1;
  if (nextStage >= SRS_DAYS.length) {
    return {
      ...book,
      [key]: {
        ...base,
        status: 'known',
        srsStage: nextStage,
        lastReviewed: nowIso,
        nextReviewAt: new Date(nowMs + 30 * DAY_MS).toISOString(),
      },
    };
  }
  return {
    ...book,
    [key]: {
      ...base,
      status: 'learning',
      srsStage: nextStage,
      lastReviewed: nowIso,
      nextReviewAt: new Date(nowMs + SRS_DAYS[nextStage] * DAY_MS).toISOString(),
    },
  };
}

/**
 * Build a clean word-boundary cloze mask without touching substrings inside other words.
 */
export function buildClozeSentence(sentenceEn, targetText) {
  const src = String(sentenceEn || '');
  const target = String(targetText || '').trim();
  if (!src || !target) return { masked: src, answer: target, matched: false };
  const escaped = target
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+');
  const re = new RegExp(`(?<![A-Za-z0-9'’\\-])(${escaped})(?![A-Za-z0-9'’\\-])`, 'i');
  const match = re.exec(src);
  if (!match) return { masked: src, answer: target, matched: false };
  const masked = src.slice(0, match.index) + '____' + src.slice(match.index + match[0].length);
  return { masked, answer: match[0], matched: true };
}

export function buildPostReadPractice(article, book, maxItems = 3) {
  const lines = (article?.sentences || []).filter(s => s?.en?.trim());
  if (!lines.length || maxItems < 1) return [];
  const pool = new Map();
  const fromArticle = w => w && ((article.id && w.lastTappedArticle === article.id) ||
    (article.date && w.sourceDate === article.date) || lines.some(s => s.en === w.example));
  function add(text, entry, rank) {
    const form = normalize(text);
    if (!form || pool.has(form) || !entry?.zh) return;
    const key = normalize(entry.lemma || form);
    const saved = Object.hasOwn(book || {}, key) && book[key];
    pool.set(form, {form, key, entry, rank: fromArticle(saved) ? 0 : rank});
  }
  for (const [form, p] of Object.entries(article.phrases || {})) add(form, {...p, pos:'phrase'}, 1);
  for (const [form, w] of Object.entries(article.glossary || {})) {
    add(form, w, /^(n|v|adj|adv)\b/.test(w?.pos) || form.length >= 5 ? 2 : 3);
  }
  // A saved selection may have no dictionary entry in this article.
  for (const [key, w] of Object.entries(book || {})) {
    if (fromArticle(w) && lines.some(s => buildClozeSentence(s.en, w.text || key).matched)) {
      add(w.text || key, w, 0);
    }
  }
  const terms = [...pool.values()].sort((a,b) => a.rank - b.rank);
  const items = [];
  for (const term of terms) {
    if (items.length >= Math.min(2, maxItems)) break;
    if (items.some(i => i.key === term.key)) continue;
    const line = lines.find(s => buildClozeSentence(s.en, term.form).matched);
    if (!line) continue;
    const {masked, answer} = buildClozeSentence(line.en, term.form);
    if (buildClozeSentence(masked, answer).matched) continue;
    const penalty = t => (t.entry.pos === term.entry.pos ? 0 : 10) +
      (items.some(i => i.choices.some(c => normalize(c) === t.form)) ? 6 : 0) +
      (masked.toLowerCase().includes(t.form) ? 5 : 0) + Math.abs(t.form.length - answer.length);
    const others = terms.filter(t => t.key !== term.key && t.entry.zh !== term.entry.zh)
      .sort((a,b) => penalty(a) - penalty(b));
    const second = others.find(t => t.key !== others[0].key);
    if (!second) continue;
    const option = t => /^[A-Z]/.test(answer) ? t.form[0].toUpperCase() + t.form.slice(1) : t.form;
    const choices = [answer, option(others[0]), option(second)];
    // Stable shuffle so the helper stays pure.
    let seed = 0;
    for (const c of line.en + answer) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
    for (let i = 2; i > 0; i--) {
      const j = seed % (i + 1);
      [choices[i], choices[j]] = [choices[j], choices[i]];
      seed = Math.floor(seed / (i + 1));
    }
    items.push({kind:'cloze', sentenceEn:line.en, sentenceZh:line.zh || '', masked,
      answer, answerZh:term.entry.zh, key:term.key, choices});
  }
  const score = s => (items.some(i => i.sentenceEn === s.en) ? -30 : 0) +
    (/[!?]|\b(hear|see|feel|imagine|suddenly|you)\b/i.test(s.en) ? 5 : 0) -
    Math.abs(9 - s.en.trim().split(/\s+/).length);
  const line = lines.sort((a,b) => score(b) - score(a))[0];
  items.push({kind:'listen', sentenceEn:line.en, sentenceZh:line.zh || '', simpleEn:line.simple_en || line.en});
  return items.slice(0, maxItems);
}

/**
 * Return up to maxCards due 'learning' review cards (most overdue first).
 * Stage 0 (Day 1) uses 'recognize' (English sentence -> recall Chinese).
 * Stage >= 1 (Day 3/7/14) uses 'cloze' (Chinese + blanked sentence -> recall English).
 */
export function getDueReviews(book, nowMs = Date.now(), maxCards = 3) {
  const due = [];
  for (const [key, raw] of Object.entries(book || {})) {
    if (!raw || raw.status !== 'learning' || !raw.example) continue;
    const entry = normalizeReviewEntry(raw, nowMs);
    const nextMs = toMs(entry.nextReviewAt, nowMs + DAY_MS);
    if (nextMs > nowMs) continue;
    const target = entry.text || entry.lemma || key;
    const cloze = buildClozeSentence(entry.example, target);
    const mode = entry.srsStage >= 1 && cloze.matched && entry.exampleZh ? 'cloze' : 'recognize';
    due.push({
      key,
      entry,
      overdueMs: nowMs - nextMs,
      mode,
      cloze,
    });
  }
  due.sort((a, b) => b.overdueMs - a.overdueMs);
  return due.slice(0, Math.max(0, maxCards));
}

/**
 * Word Time Machine: find every sentence across loaded articles where `key` (or its inflected form)
 * appears, capturing its contextual meaning in each article.
 */
export function buildWordTimeline(key, articles = []) {
  const targetKey = normalize(key);
  if (!targetKey) return [];
  const hits = [];
  for (const article of articles) {
    if (!article || !Array.isArray(article.sentences)) continue;
    const phrases = article.phrases || {};
    const glossary = article.glossary || {};
    for (const s of article.sentences) {
      const tokens = tokenize(s.en || '', phrases);
      const matchedTok = tokens.find(t => {
        if (t.type === 'text') return false;
        const norm = normalize(t.text);
        if (norm === targetKey) return true;
        const found = lookup(t.text, glossary, phrases);
        if (found && normalize(found.lemma || '') === targetKey) return true;
        for (const c of candidates(norm)) {
          if (c === targetKey) return true;
        }
        return false;
      });
      if (!matchedTok) continue;
      const found = lookup(matchedTok.text, glossary, phrases);
      hits.push({
        date: article.date || '',
        title: article.title || '',
        category: article.category || '',
        matchedText: matchedTok.text,
        zh: found?.zh || '',
        en: s.en || '',
        sentenceZh: s.zh || '',
      });
    }
  }
  hits.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return hits;
}

/**
 * Pick an unread article (preferring categories the user liked with 👍), or fallback to any other article.
 */
export function pickRandomUnread(indexList = [], readIds = new Set(), topicPrefs = {}, currentId = '', rng = Math.random) {
  if (!indexList.length) return null;
  const unread = indexList.filter(a => !readIds.has(a.id) && a.id !== currentId);
  const pool = unread.length ? unread : indexList.filter(a => a.id !== currentId);
  const candidatesList = pool.length ? pool : indexList;
  const weights = candidatesList.map(a => {
    const likes = Number(topicPrefs?.[a.category]);
    return 1 + (Number.isFinite(likes) ? Math.max(0, Math.min(5, likes)) : 0);
  });
  const total = weights.reduce((acc, w) => acc + w, 0);
  let r = rng() * total;
  for (let i = 0; i < candidatesList.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidatesList[i];
  }
  return candidatesList[candidatesList.length - 1];
}

/**
 * Parse arbitrary pasted English text (game error, guide snippet, tweet) into a lightweight
 * article object usable by the same reader & TTS engine.
 */
export function parseCustomEnglish(rawText) {
  const cleaned = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\n+/).map(p => p.trim()).filter(Boolean);
  const sentences = [];
  for (const para of paragraphs) {
    const parts = para.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/).map(x => x.trim()).filter(Boolean);
    for (const en of parts) {
      sentences.push({ en, zh: '', simple_en: en });
    }
  }
  return sentences;
}

const CLAUSE_HEADS = [
  { re: /^(if|when|while|unless|until|before|after|once|whenever)\b/i, role: 'condition', label: '條件／時間' },
  { re: /^(because|since|so that|in order to)\b/i, role: 'reason', label: '原因／目的' },
  { re: /^(but|however|although|though|yet|instead|even though)\b/i, role: 'contrast', label: '轉折／對比' },
  { re: /^(which|who|that|where|whose)\b/i, role: 'modifier', label: '補充子句' },
  { re: /^(and|so|then|or)\b/i, role: 'connector', label: '接續' },
];

/**
 * Break an English sentence into clean visual skeleton chunks (core vs condition/contrast/modifier/prep)
 * so learners can immediately see who-did-what in longer 15-30 word real-world sentences.
 */
export function analyzeSentenceSkeleton(sentenceEn) {
  const raw = String(sentenceEn || '').trim();
  if (!raw) return [];
  // First split on commas/semicolons/em-dashes while preserving punctuation on the preceding chunk,
  // then split overly long chunks before clear clause/preposition markers.
  const rough = raw
    .split(/(?<=[,;—:])\s+/)
    .map(s => s.trim())
    .filter(Boolean);

  const pieces = [];
  for (const part of rough) {
    const words = part.split(/\s+/);
    if (words.length >= 11) {
      const sub = part
        .split(/\s+(?=(?:because|although|though|while|unless|until|which|where|without|instead of|in order to)\b)/i)
        .map(s => s.trim())
        .filter(Boolean);
      pieces.push(...sub);
    } else {
      pieces.push(part);
    }
  }

  let hasCore = false;
  const chunks = pieces.map((text, idx) => {
    for (const rule of CLAUSE_HEADS) {
      if (rule.re.test(text)) {
        return { text, role: rule.role, label: rule.label };
      }
    }
    if (/^(in|on|at|with|from|for|by|during|under|over|between|through)\b/i.test(text) && pieces.length > 1) {
      return { text, role: 'prep', label: '背景／細節' };
    }
    if (!hasCore) {
      hasCore = true;
      return { text, role: 'core', label: '核心主幹' };
    }
    return { text, role: idx === 0 ? 'core' : 'modifier', label: idx === 0 ? '核心主幹' : '補充說明' };
  });

  if (!hasCore && chunks.length) {
    const coreIdx = chunks.length > 1 ? 1 : 0;
    chunks[coreIdx] = { ...chunks[coreIdx], role: 'core', label: '核心主幹' };
  }
  return chunks;
}

/**
 * Gradual scaffolding removal: once a word has been seen >= 2 times (or reached SRS stage >= 1)
 * and the user has gradual scaffolding enabled, show a Simple English hint first before Chinese.
 */
export function shouldShowEnglishFirst(entry, enabled = true) {
  if (!enabled || !entry) return false;
  const count = Number(entry.count || 0);
  const stage = Number(entry.srsStage || 0);
  return count >= 2 || stage >= 1;
}

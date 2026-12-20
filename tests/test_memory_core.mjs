import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SRS_DAYS,
  analyzeSentenceSkeleton,
  buildClozeSentence,
  buildPostReadPractice,
  buildWordTimeline,
  getDueReviews,
  normalizeReviewEntry,
  parseCustomEnglish,
  pickRandomUnread,
  scheduleReview,
  shouldShowEnglishFirst,
} from '../www/memory_core.js';

const NOW = Date.parse('2026-12-20T10:00:00.000Z');
const DAY = 86400_000;

const practiceArticle = {
  id:'today', date:'2026-12-20',
  sentences:[
    {en:'Stay away from the fire.', zh:'離火遠一點。'},
    {en:'You hear a hiss!', zh:'你聽見嘶嘶聲！', simple_en:'It hisses.'},
    {en:'The wind shakes the trees.', zh:'風吹得樹木搖晃。'},
  ],
  phrases:{'stay away':{zh:'遠離'}},
  glossary:{fire:{zh:'火'}, hiss:{zh:'嘶嘶聲'}, wind:{zh:'風'}, trees:{lemma:'tree', zh:'樹木'}},
};

test('practice prioritizes taps in this article and preserves lemma keys', () => {
  const book = {fire:{sourceDate:'yesterday'}, tree:{lastTappedArticle:'today'}, hiss:{sourceDate:practiceArticle.date}};
  const items = buildPostReadPractice(practiceArticle, book);
  assert.deepEqual(items.slice(0,2).map(i => i.key), ['hiss','tree']);
  assert.equal(items[1].masked,'The wind shakes the ____.');
  assert.equal(items[1].answerZh,'樹木');
});

test('practice has two distinct three-way clozes and a listening check', () => {
  const items = buildPostReadPractice(practiceArticle, {});
  assert.deepEqual(items.map(i => i.kind), ['cloze','cloze','listen']);
  assert.equal(items[0].answer,'Stay away');
  for (const i of items.slice(0,2)) {
    assert.equal(i.choices.length,3);
    assert.equal(new Set(i.choices.map(c => c.toLowerCase())).size,3);
    assert.ok(i.choices.includes(i.answer));
  }
  assert.equal(items[2].simpleEn,'It hisses.');
  assert.equal(items[2].sentenceZh,'你聽見嘶嘶聲！');
});

test('practice safely scales down for short reads and respects limits', () => {
  assert.deepEqual(buildPostReadPractice(null), []);
  assert.deepEqual(buildPostReadPractice({sentences:[]}), []);
  assert.deepEqual(buildPostReadPractice({sentences:[{en:'Hi!'}]}).map(i=>i.kind), ['listen']);
  assert.equal(buildPostReadPractice(practiceArticle, {}, 1).length,1);
  assert.deepEqual(buildPostReadPractice(practiceArticle, {}, 0), []);
});

test('SRS scheduleReview progresses 1d -> 3d -> 7d -> 14d -> known, and fuzzy resets to 1d', () => {
  let book = {
    hiss: { text: 'hiss', lemma: 'hiss', zh: '嘶嘶聲', example: 'You hear a soft hiss.', status: 'learning', lastSeen: new Date(NOW - 2 * DAY).toISOString() },
  };
  book = scheduleReview(book, 'hiss', 'clear', NOW);
  assert.equal(book.hiss.srsStage, 1);
  assert.equal(book.hiss.status, 'learning');
  assert.equal(Date.parse(book.hiss.nextReviewAt), NOW + SRS_DAYS[1] * DAY);

  book = scheduleReview(book, 'hiss', 'fuzzy', NOW);
  assert.equal(book.hiss.srsStage, 0);
  assert.equal(book.hiss.status, 'learning');
  assert.equal(Date.parse(book.hiss.nextReviewAt), NOW + SRS_DAYS[0] * DAY);

  for (let i = 0; i < SRS_DAYS.length; i++) {
    book = scheduleReview(book, 'hiss', 'clear', NOW);
  }
  assert.equal(book.hiss.status, 'known');
});

test('getDueReviews respects maxCards, sorts most overdue first, and selects cloze at stage >= 1', () => {
  const book = {
    a: { text: 'run out', lemma: 'run out', zh: '用完', example: 'GPUs can run out of memory.', exampleZh: '顯卡可能會用完記憶體。', status: 'learning', srsStage: 1, nextReviewAt: new Date(NOW - 3 * DAY).toISOString() },
    b: { text: 'hiss', lemma: 'hiss', zh: '嘶嘶聲', example: 'You hear a soft hiss.', exampleZh: '你聽到輕微嘶嘶聲。', status: 'learning', srsStage: 0, nextReviewAt: new Date(NOW - 1 * DAY).toISOString() },
    c: { text: 'future', lemma: 'future', zh: '未來', example: 'In the future.', status: 'learning', srsStage: 0, nextReviewAt: new Date(NOW + 2 * DAY).toISOString() },
    d: { text: 'known', lemma: 'known', zh: '已知', example: 'Already known.', status: 'known', srsStage: 0, nextReviewAt: new Date(NOW - 5 * DAY).toISOString() },
  };
  const due = getDueReviews(book, NOW, 3);
  assert.equal(due.length, 2);
  assert.equal(due[0].key, 'a');
  assert.equal(due[0].mode, 'cloze');
  assert.equal(due[0].cloze.masked, 'GPUs can ____ of memory.');
  assert.equal(due[1].key, 'b');
  assert.equal(due[1].mode, 'recognize');
});

test('buildClozeSentence avoids partial-word replacement', () => {
  const res = buildClozeSentence('The cat caught a caterpillar.', 'cat');
  assert.equal(res.matched, true);
  assert.equal(res.masked, 'The ____ caught a caterpillar.');
});

test('buildWordTimeline collects inflected occurrences across articles sorted newest first', () => {
  const articles = [
    {
      date: '2026-12-10', title: 'GPU Cores', category: 'Hardware',
      sentences: [{ en: 'GPUs run thousands of small tasks.', zh: 'GPU 同時執行數千個小任務。' }],
      glossary: { run: { lemma: 'run', zh: '執行', pos: 'v.' } }, phrases: {},
    },
    {
      date: '2026-12-18', title: 'Game Loop', category: 'Gaming',
      sentences: [{ en: 'The loop was running smoothly.', zh: '迴圈運作得很順暢。' }],
      glossary: { run: { lemma: 'run', zh: '運作', pos: 'v.' } }, phrases: {},
    },
  ];
  const timeline = buildWordTimeline('run', articles);
  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].date, '2026-12-18');
  assert.equal(timeline[0].matchedText, 'running');
  assert.equal(timeline[1].date, '2026-12-10');
});

test('pickRandomUnread prefers unread and respects topic weights', () => {
  const idx = [
    { id: '1', category: 'Gaming' },
    { id: '2', category: 'AI' },
    { id: '3', category: 'Hardware' },
  ];
  const pick = pickRandomUnread(idx, new Set(['1']), { AI: 3 }, '1', () => 0.1);
  assert.equal(pick.id, '2');
});

test('parseCustomEnglish splits pasted paragraphs into clean sentences', () => {
  const s = parseCustomEnglish('Error: VRAM is full. Try lowering batch size!\nNext line here.');
  assert.equal(s.length, 3);
  assert.equal(s[0].en, 'Error: VRAM is full.');
  assert.equal(s[2].en, 'Next line here.');
});

test('normalizeReviewEntry safely handles missing timestamps', () => {
  const e = normalizeReviewEntry({ text: 'test' }, NOW);
  assert.equal(e.srsStage, 0);
  assert.ok(Date.parse(e.nextReviewAt) > NOW);
});

test('analyzeSentenceSkeleton splits long sentences into labeled core and modifier chunks', () => {
  const chunks = analyzeSentenceSkeleton('When VRAM fills up, the GPU falls back to system memory, which causes sudden frame drops.');
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].role, 'condition');
  assert.equal(chunks[1].role, 'core');
  assert.equal(chunks[2].role, 'modifier');
});

test('shouldShowEnglishFirst enables gradual scaffolding only for familiar words', () => {
  assert.equal(shouldShowEnglishFirst({ count: 1, srsStage: 0 }, true), false);
  assert.equal(shouldShowEnglishFirst({ count: 2, srsStage: 0 }, true), true);
  assert.equal(shouldShowEnglishFirst({ count: 1, srsStage: 1 }, true), true);
  assert.equal(shouldShowEnglishFirst({ count: 5, srsStage: 2 }, false), false);
});

import { analyzeSentenceSkeleton, shouldShowEnglishFirst, normalizeReviewEntry, scheduleReview, getDueReviews, buildWordTimeline, pickRandomUnread, parseCustomEnglish, buildPostReadPractice } from './memory_core.js';
import { tokenize, lookup, normalize, recordTap, toggleKnown, selectMeaning, importBook, articlePhrases } from './reader_core.js';
import { landscape } from './landscape.js';

const $ = s => document.querySelector(s);
const all = s => [...document.querySelectorAll(s)];
const esc = value => String(value).replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c]);
const paths = {
  paste:'M9 5H5v16h14V5h-4M9 3h6v4H9zM9 12h6m-6 4h4',
  settings:'M10 2h4l.7 2.5 2.1 1.2 2.5-.6 2 3.5-1.8 1.9v3l1.8 1.9-2 3.5-2.5-.6-2.1 1.2L14 22h-4l-.7-2.5-2.1-1.2-2.5.6-2-3.5 1.8-1.9v-3L2.7 8.6l2-3.5 2.5.6 2.1-1.2z M15.5 12a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  bookmark:'M5 5q0-2 2-2h10q2 0 2 2v16l-7-4-7 4z',
  close:'M6 6l12 12M18 6 6 18', play:'M6 4v16l13-8z', stop:'M5 5h14v14H5z',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  touch:'M8 10a6 6 0 1 1 10 0M10 15V7a2 2 0 0 1 4 0v5l4 1q3 1 2 5l-1 4h-8l-6-7q-1-3 2-2z',
  speak:'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q6 7 0 14',
  Challenge:'M5 21V3m0 1h14l-4 5 4 5H5',
  Gaming:'M7 6h10q3 0 4 6l1 6q-1 4-6-1H8q-5 5-6 1l1-6q1-6 4-6zM6 11.5h4M8 9.5v4M15 12.5h.2M17 10.5h.2',
  AI:'M11 3q0 8 9 9-9 1-9 10-1-9-9-10 8-1 9-9zM19 2v5m-2.5-2.5h5',
  Hardware:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  Tech:'M3 12h3l3-9 6 18 3-9h3', done:'M4 12l5 5L20 6', next:'M9 6l6 6-6 6',
};
function icon(id) {
  return `<svg viewBox="0 0 24 24" fill="${['play','stop'].includes(id)?'currentColor':'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${Object.hasOwn(paths, id) ? paths[id] : ''}"/></svg>`;
}
all('[data-icon]').forEach(b => b.insertAdjacentHTML('afterbegin', icon(b.dataset.icon)));
const dialog = $('dialog'), panel = $('#panel'), reading = $('#reading');
let noticeTimer;
function notice(msg) {
  clearTimeout(noticeTimer);
  const target = dialog.open ? $('#notice') : $('#toast');
  target.textContent = msg;
  noticeTimer = setTimeout(() => target.textContent = '', 4200);
}
function get(key, fallback) {
  try { return JSON.parse(localStorage.getItem('daily.'+key)) ?? fallback; }
  catch { return fallback; }
}
function save(key, data) {
  try { localStorage.setItem('daily.'+key, JSON.stringify(data)); }
  catch { notice('Storage unavailable. Changes will last for this session.'); }
}
const speeds = [0.75,0.9,1], sizes = {S:18,M:20,L:22,XL:25};
function loadSettings() {
  const saved = get('settings',{});
  let worker = '';
  try {
    if (typeof saved.worker === 'string' && new URL(saved.worker).protocol === 'https:')
      worker = saved.worker;
  } catch { /* Ignore an invalid saved URL. */ }
  return {
    theme: ['dark','sepia','light'].includes(saved.theme) ? saved.theme : 'dark',
    size: Object.keys(sizes).includes(saved.size) ? saved.size : 'M',
    speed: speeds.includes(saved.speed) ? saved.speed : 0.9,
    tap: typeof saved.tap === 'boolean' ? saved.tap : true,
    gradualScaffolding: saved.gradualScaffolding !== false,
    bilingual: saved.bilingual === true,
    worker,
    passcode: worker && typeof saved.passcode === 'string' ? saved.passcode : ''
  };
}
const prefs = loadSettings();
let book;
try { book = importBook(get('words',{})); }
catch { book = {}; }
const savedRead = get('read',{});
const read = typeof savedRead === 'object' && !Array.isArray(savedRead) ? savedRead : {};
function loadArticleTaps() {
  const saved = get('articleTaps', {});
  const counts = Object.create(null);
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    for (const [id, n] of Object.entries(saved)) {
      if (/^\d{4}-\d\d-\d\d$/.test(id) && Number.isSafeInteger(n) && n >= 0) counts[id] = n;
    }
  }
  return counts;
}
const articleTaps = loadArticleTaps();
function updateTapBadge() {
  const badge = $('#articleTaps');
  if (badge && current) badge.textContent = `本篇查詞 ${articleTaps[current.id] ?? 0} 次`;
}
let articles = [], current, requestId = 0, remote = '', listening = false;
const isNative = window.Capacitor?.isNativePlatform?.();
const nativeCall = (method, options={}) => window.Capacitor.nativePromise('Reader', method, options);
const dateLabel = id => new Date(id + 'T12:00:00').toLocaleDateString('en-US',
  {year:'numeric',month:'short',day:'numeric'});
const categoryLabel = category => category === 'Challenge' ? '真實攻略挑戰' : esc(category);
const pill = a => `<span class="pill">${icon(a.category)} ${categoryLabel(a.category)}</span>`;
const markNav = id => all('nav button').forEach(b => {
  if (b.id === id) b.setAttribute('aria-current','page');
  else b.removeAttribute('aria-current');
});
function updateAppearance() {
  const html = document.documentElement;
  html.dataset.theme = prefs.theme;
  html.dataset.tap = prefs.tap;
  html.style.setProperty('--body',sizes[prefs.size]+'px');
  $('meta[name=theme-color]').content = getComputedStyle(html).getPropertyValue('--bg').trim();
  $('#tap').setAttribute('aria-checked', prefs.tap);
  $('#tap').innerHTML = icon('touch') + (prefs.tap ? 'Tap to translate' : 'Tap lookup off');
  $('#rate').value = prefs.speed;
  all('#reading .zh').forEach(el => el.hidden = !prefs.bilingual);
}
function change(key, value) {
  prefs[key] = value;
  save('settings', prefs);
  updateAppearance();
  if (key === 'speed' && listening) playArticle(speakingIndex);
}
$('#tap').onclick = () => change('tap', !prefs.tap);
$('#rate').onchange = e => change('speed',Number(e.target.value));
updateAppearance();

function show(title, html, nav) {
  stopAudio();
  $('#selection').hidden = true;
  $('#heading').textContent = title;
  $('#notice').textContent = $('#toast').textContent = '';
  panel.onclick = null;
  panel.innerHTML = html;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  if (nav) markNav(nav);
}
function dismiss() { if (dialog.open) dialog.close(); }
$('#close').onclick = dismiss;
dialog.onclick = e => {
  if (e.target === dialog && e.clientY < dialog.getBoundingClientRect().top) dismiss();
};
const activeNav = () => current?.id === 'paste' ? 'paste' : articles[0]?.id === current?.id ? 'today':'archive';
dialog.onclose = () => {
  stopAudio();
  $('.selected')?.classList.remove('selected');
  markNav(activeNav());
};
let drag;
$('.handle').addEventListener('touchstart',e => drag = e.touches[0].clientY);
$('.handle').addEventListener('touchend',e => { if(e.changedTouches[0].clientY - drag > 40) dismiss(); });

let speakingIndex = 0, audioId = 0;
function setPlaying(on) {
  listening = on;
  $('#listen').innerHTML = icon(on?'stop':'play') + (on?'Stop':'Listen');
  $('.speaking')?.classList.remove('speaking');
}
function stopAudio() {
  audioId++;
  if (isNative) nativeCall('stop').catch(()=>{});
  window.speechSynthesis?.cancel();
  setPlaying(false);
}
function speak(text, done, speed=prefs.speed, localOnly=false) {
  const id = audioId;
  if (isNative) {
    nativeCall('speak',{text, speed})
      .then(()=>{ if(id === audioId) done?.(); })
      .catch(()=>{ if(id === audioId) { setPlaying(false); notice('請安裝英文語音並開啟文字轉語音。'); } });
    return;
  }
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
    setPlaying(false);
    return notice('Speech unavailable. Try Chrome with an English voice installed.');
  }
  const utterance = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang));
  const local = voices.find(v => v.localService && v.lang === 'en-US') ||
    voices.find(v => v.localService);
  if (localOnly && !local) return notice('請先安裝裝置的離線英文語音。');
  utterance.voice = local || voices[0] || null;
  utterance.lang = utterance.voice?.lang || 'en-US';
  utterance.rate = speed;
  utterance.onend = () => { if(id === audioId) done?.(); };
  utterance.onerror = () => {
    if(id !== audioId) return;
    setPlaying(false);
    notice('Could not play speech. Check your English voice settings.');
  };
  speechSynthesis.speak(utterance);
}
function pronounce(text) { stopAudio(); speak(text); }
function playArticle(i=0) {
  stopAudio();
  const next = () => {
    const s = current.sentences[i];
    setPlaying(!!s);
    if (!s) return;
    speakingIndex = i;
    const el = $('[data-sentence="'+i+'"]');
    el.classList.add('speaking');
    el.scrollIntoView({block:'center',behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    i++;
    speak(visibleSentence(s).en, next);
  };
  next();
}
setPlaying(false);
$('#listen').onclick = () => listening ? stopAudio() : playArticle();

let skipped = false, reviewed = 0, todayArticle, dueTimer;
let reviewDay = new Date().toDateString();
try {
  skipped = sessionStorage.getItem('daily.skip') === 'yes';
  if (sessionStorage.getItem('daily.reviewDay') === reviewDay)
    reviewed = Number(sessionStorage.getItem('daily.reviewed')) || 0;
} catch { /* Session storage may be disabled. */ }

async function syncWidget(card) {
  const today = todayArticle || articles[0];
  if (!card && !today) return;
  try {
    const payload = card ? {
      badge:'今日回味', headline:card.mode === 'cloze' ? card.cloze.masked : card.entry.example,
      subtext:card.mode === 'cloze' ? card.entry.exampleZh : '還記得這個詞嗎？'
    } : {badge:today.category, headline:today.title, subtext:today.hook_zh || ''};
    const reader = window.Capacitor?.Plugins?.Reader;
    if (reader?.updateWidget) await reader.updateWidget(payload);
    else if (isNative) await nativeCall('updateWidget',payload);
  } catch { /* Older native builds may not support widgets. */ }
}

function highlight(example, cloze) {
  const i = cloze.matched ? cloze.masked.indexOf('____') : -1;
  if (i < 0) return esc(example);
  return esc(example.slice(0,i))+'<mark>'+esc(cloze.answer)+'</mark>'+esc(example.slice(i+cloze.answer.length));
}

function reviews() {
  clearTimeout(dueTimer);
  const now = Date.now();
  const date = new Date(now);
  if (reviewDay !== date.toDateString()) {
    reviewDay = date.toDateString();
    reviewed = 0;
  }
  const due = getDueReviews(book, now, 3);
  syncWidget(due[0]);
  let next = reviewed >= 3 ? date.setHours(24,0,0,0) : Infinity;
  for (const w of Object.values(book)) {
    if (w.status !== 'learning') continue;
    const at = Date.parse(normalizeReviewEntry(w,now).nextReviewAt);
    if (at > now) next = Math.min(next,at);
  }
  if (Number.isFinite(next)) dueTimer = setTimeout(reviews, Math.min(next-now, 2147483647));
  const count = Math.min(due.length, 3-reviewed);
  const section = $('#review');
  section.hidden = skipped || count <= 0 || !current || current.id !== articles[0]?.id;
  if (section.hidden) return;
  const {key, entry, mode, cloze} = due[0];
  const blank = mode === 'cloze';
  const full = highlight(entry.example,cloze);
  $('#reviewTitle').textContent = `今日回味 · 剩 ${count} 張（約 20 秒）`;
  $('#card').innerHTML = `
    ${blank ? '<p>'+esc(entry.exampleZh)+'</p>' : '<small>想一想，給自己 3 秒</small>'}
    <p lang="en" id="prompt">${blank ? esc(cloze.masked) : full}</p>
    <button class="secondary" id="reveal">${blank?'揭曉答案':'看答案'}</button>
    <div id="answer" hidden>
      <div class="row"><p>${esc(entry.zh)}</p><button id="again" aria-label="再聽一次">🔊</button></div>
      <div class="pair"><button class="secondary" id="fuzzy">模糊（明天再見）</button>
      <button class="primary" id="clear">秒懂（拉長間隔）</button></div>
    </div>`;
  $('#again').onclick = () => pronounce(blank ? entry.example : entry.text);
  $('#reveal').onclick = () => {
    $('#prompt').innerHTML = full;
    $('#reveal').hidden = true;
    $('#answer').hidden = false;
    $('#again').click();
  };
  for (const quality of ['fuzzy','clear']) {
    $('#'+quality).onclick = () => {
      stopAudio();
      book = scheduleReview(book,key,quality);
      reviewed++;
      try {
        sessionStorage.setItem('daily.reviewDay',reviewDay);
        sessionStorage.setItem('daily.reviewed',String(reviewed));
      } catch {}
      refreshBook();
    };
  }
}
$('#reviewTitle').onclick = e => {
  $('#card').hidden = !$('#card').hidden;
  e.currentTarget.setAttribute('aria-expanded',!$('#card').hidden);
};
$('#skip').onclick = () => {
  stopAudio();
  skipped = true;
  try { sessionStorage.setItem('daily.skip','yes'); } catch {}
  $('#review').hidden = true;
};

function rememberTap(text,entry,sentence) {
  const key = normalize(entry.lemma || text);
  const old = Object.hasOwn(book,key) ? normalizeReviewEntry(book[key]) : null;
  const {lemma,zh,pos,note} = entry;
  const updated = recordTap(book,text,{lemma,zh,pos,note},sentence);
  const {count,lastSeen} = updated[key];
  // Keep the original example, meaning and schedule together across encounters.
  updated[key] = old?.sourceDate ? {...old,count,lastSeen} : normalizeReviewEntry({
    ...updated[key], exampleZh:sentence.zh, sourceTitle:current.title, sourceDate:current.date,
    srsStage:old?.srsStage ?? 0, nextReviewAt:old?.nextReviewAt, lastReviewed:old?.lastReviewed
  });
  updated[key].lastTappedArticle = current.id;
  book = updated;
  return old?.status === 'learning' && old.sourceDate && old.sourceDate !== current.date
    ? String(old.sourceTitle || old.sourceDate) : '';
}

function refreshBook() {
  save('words',book);
  reviews();
  all('.term').forEach(el => el.classList.toggle('learning', book[el.dataset.key]?.status === 'learning'));
}
function skeletonHtml(en) {
  const chunks = analyzeSentenceSkeleton(en);
  if (chunks.length < 2) return '';
  return `<div class="skeleton" aria-label="拆解句子骨架">${chunks.map(chunk =>
    `<div class="chunk${chunk.role === 'core' ? ' core' : ''}"><span lang="zh-Hant">${esc(chunk.label)}</span>${esc(chunk.text)}</div>`
  ).join('')}</div>`;
}

function translated(text, entry, sentence, target) {
  const key = normalize(entry.lemma || text);
  const saveable = entry.pos !== 'sentence' && entry.pos !== 'selection';
  const englishFirst = saveable && shouldShowEnglishFirst(book[key], prefs.gradualScaffolding);
  const prior = saveable ? rememberTap(text,entry,sentence) : '';
  const hint = prior ? `你在《${esc(prior)}》查過這個詞，還記得嗎？`
    : englishFirst ? `<div class="englishHint" lang="en">${esc(sentence.simple_en || sentence.en)}</div>` : '';
  if (saveable) refreshBook();
  target?.classList.add('selected');
  show(text, `<div class="row">
    <div class="lemma">${esc(entry.lemma)} ${entry.lemma?' · ':''}${esc(entry.pos)}</div>
    <button class="circle" id="speak" aria-label="Pronounce">${icon('speak')}</button></div>
    <button id="slow" aria-label="慢速重播整句">${icon('speak')} 0.75×</button>
    ${hint ? `<div id="guess">${hint}<button class="secondary" id="guessShow">顯示中文</button></div>` : ''}
    <div id="definition" ${hint?'hidden':''}>
    <p class="meaning" lang="zh-Hant">${esc(entry.zh)}</p>
    ${entry.note?`<p class="fine" lang="zh-Hant">${esc(entry.note)}</p>`:''}
    <div class="explain" hidden>${skeletonHtml(sentence.en)}<p lang="zh-Hant">${esc(sentence.zh)}</p>
    <small>Simpler English</small><p>${esc(sentence.simple_en)}</p></div>
    <div class="pair" lang="zh-Hant">
    <button class="secondary" id="explain" aria-expanded="false">看整句解析</button>
    ${saveable?'<button class="primary" id="known"></button>':''}</div></div>`);
  $('#slow').onclick = () => { stopAudio(); speak(sentence.en,null,0.75); };
  if (hint) $('#guessShow').onclick = () => {
    $('#guess').hidden = true;
    $('#definition').hidden = false;
  };
  $('#speak').onclick = () => pronounce(text);
  $('#explain').onclick = e => {
    const area = $('.explain');
    area.hidden = !area.hidden;
    e.target.setAttribute('aria-expanded',!area.hidden);
    e.target.textContent = area.hidden?'看整句解析':'收起整句解析';
  };
  if(saveable) {
    const toggle = $('#known');
    const label = () => toggle.textContent = book[key].status === 'known' ? '留在生字本':'標記已會 ✓';
    toggle.onclick = () => { book = toggleKnown(book,key); refreshBook(); label(); };
    label();
  }
}
function wordTap(e) {
  const el = e.target.closest('.term');
  if (!prefs.tap || !el || !getSelection().isCollapsed) return;
  const line = el.closest('[data-sentence]');
  const s = line ? visibleSentence(current.sentences[line.dataset.sentence]) : {
    en: current.title, zh: current.hook_zh || current.title, simple_en: current.title
  };
  const result = selectMeaning(el.textContent,contextFor(el.textContent),s);
  if (current.id === 'paste' && result?.entry.pos === 'sentence') {
    show(el.textContent,`<p class="fine">字庫裡還沒有這個詞。設定 Worker 後，可選取文字翻譯。</p>
      <div class="pair"><button class="secondary" id="speak">聽發音</button>
      <button class="secondary" id="slow">整句 0.75×</button></div>`);
    $('#speak').onclick = () => pronounce(el.textContent);
    $('#slow').onclick = () => { stopAudio(); speak(s.en,null,0.75); };
    return pronounce(el.textContent);
  }
  if (!result) return;
  if (current.id !== 'paste') {
    articleTaps[current.id] = Math.min(Number.MAX_SAFE_INTEGER, (articleTaps[current.id] ?? 0) + 1);
    save('articleTaps', articleTaps);
    updateTapBadge();
  }
  translated(result.text,result.entry,s,el);
}
$('article').onclick = wordTap;
$('article').onkeydown = e => {
  if (prefs.tap && e.target.matches('.term') && ['Enter',' '].includes(e.key)) {
    e.preventDefault(); wordTap(e);
  }
};

let selection;
document.addEventListener('selectionchange', () => {
  const sel = getSelection();
  const valid = !dialog.open && sel?.toString().trim() && reading.contains(sel.anchorNode) && reading.contains(sel.focusNode);
  $('#selection').hidden = !valid;
  if(!valid) return;
  const range = sel.getRangeAt(0);
  const selected = all('.sentence').filter(node => range.intersectsNode(node))
    .map(node => visibleSentence(current.sentences[node.dataset.sentence]));
  if (!selected.length) { $('#selection').hidden = true; return; }
  const sentence = Object.fromEntries(['en','zh','simple_en'].map(k=>[k,selected.map(s=>s[k]).join(' ')]));
  selection = {text:sel.toString().trim(),sentence};
});
$('#selection').onpointerdown = e => e.preventDefault();
$('#selection').onclick = async () => {
  if(!selection) return;
  const {text,sentence} = selection;
  const local = selectMeaning(text,contextFor(text),sentence);
  getSelection().removeAllRanges();
  if (!local.entry.zh) local.entry.zh = '請設定 Worker 並選取 1000 字元以內的文字翻譯。';
  if(local.entry.pos !== 'sentence' || !prefs.worker || text.length > 1000)
    return translated(local.text,local.entry,sentence);
  translated(local.text,local.entry,sentence);
  const heading = $('#speak');
  try {
    const url = new URL(prefs.worker);
    if(url.protocol !== 'https:') throw Error();
    const {zh} = await json(url,6000,{method:'POST', headers:{'Content-Type':'application/json'},
      redirect:'error', body:JSON.stringify({text,passcode:prefs.passcode})});
    if(typeof zh !== 'string' || !zh.trim()) throw Error();
    if(dialog.open && heading.isConnected) translated(text,{lemma:'',zh,pos:'selection'},sentence);
  } catch { if(dialog.open && heading.isConnected) notice('連線失敗，請稍後重試。'); }
};

// Additional vocabulary used only in the simplified starter sentences.
const simpleGlossary = Object.fromEntries(`
something:某件事 player:玩家 will:將會 happen:發生 first:首先 come:來自 from:從 game:遊戲
maker:製作者 try:嘗試 make:製作 blocky:方塊狀的 stand:站立 on:在…上 small:小的 and:和
destroy:摧毀 home:家 tell:告訴 draw:畫 begin:開始 random:隨機的 yet:然而 noisy:吵雜的
spot:位置 slowly:慢慢地 build:建造 text:文字 shape:形狀 new:新的 change:改變 think:想
person:人 paint:畫 together:一起 share:分享 do:做 similar:相似的 each:每個 core:核心
area:區域 well:好 more:更多 cannot:不能 much:許多 they:他們 must:必須 take:拿取
turn:輪次 side:側面 move:移動 different:不同的 trick:技巧 work:運作 show:顯示 match:配對
both:兩者 seem:似乎 look:看 at:在 picture:圖片 up:向上 stop:停止 give:給予
use:使用 less:較少 brightness:亮度 affect:影響 result:結果 you:你 little:少量 indoors:在室內
sun:太陽 an:一個 sound:聲音 graphics:圖形 limited:有限的 full:完整的 learn:學習 keep:保持
original:原本的 number:數字 fixed:固定的 extra:額外的 part:部分 may:可能 now:現在 fit:符合
save:儲存 one:一個 very:非常 back:回到 with:和 also:也 of:的 follow:跟隨
around:周圍 be:是 wait:等待 get:取得 front:前面 check:檢查 near:附近 go:前往
own:自己的 it:它 ai:人工智慧 write:寫 in:在…裡 step:步驟 choose:選擇 repeat:重複
some:一些 k:鍵 means:表示 key:鍵 v:值 value:值 grow:增長 lot:大量
engine:引擎 plane:平面 this:這個 surprise:驚喜 another:另一個 hear:聽見 way:方式 regular:一般的
quick:快速的 forget:忘記 ps1:初代PlayStation need:需要 space:空間 split:分割 read:讀取 disc:光碟
he:他 place:地方 see:看見 single:單一的 problem:問題 many:許多 rule:規則 help:幫助
handle:處理 hold:容納 choice:選擇 exact:精確的 short:短的 code:程式碼 we:我們 call:稱為
have:有 enough:足夠 stay:保持 same:相同的 size:大小 face:面 other:其他的 view:視野
too:也 big:大的 name:名字 easy:容易的 narrow:狹窄的 piece:部分 angle:角度 to:到
location:位置 not:不 matter:重要 image:影像 far:遠的
`.trim().split(/\s+/).map(pair=>{
  const [lemma,zh] = pair.split(':');
  return [lemma,{lemma,zh,pos:'word'}];
}));

function contextFor(text) {
  if (lookup(text,current.glossary,current.phrases)) return current;
  const fallback = lookup(text,book) || lookup(text,simpleGlossary);
  return fallback ? {glossary:{[normalize(text)]:fallback}} : current;
}

function marked(text) {
  return tokenize(text,current.phrases).map(t => {
    if(t.type === 'text') return esc(t.text);
    const ctx = contextFor(t.text);
    const entry = lookup(t.text,ctx.glossary,ctx.phrases);
    const key = normalize(entry?.lemma || t.text);
    return `<span class="term${book[key]?.status==='learning'?' learning':''}" data-key="${esc(key)}" tabindex="0" role="button">${esc(t.text)}</span>`;
  }).join('');
}

const observer = new IntersectionObserver(entries => {
  if (current && current.id !== 'paste' && entries.some(e=>e.isIntersecting && e.intersectionRatio >= 0.5)) {
    read[current.id] = true; save('read', read);
  }
},{rootMargin:'0px 0px -73px 0px',threshold:0.5});
let simple = false;
function visibleSentence(s) {
  return simple && s.simple_en ? {...s,en:s.simple_en} : s;
}
function renderText() {
  all('#difficulty button').forEach((b,i)=>b.setAttribute('aria-pressed',simple === (i===1)));
  const paragraphs = [];
  let count = 0;
  current.sentences.forEach((original,i) => {
    const s = visibleSentence(original);
    if (!i || (count >= 24 && current.sentences.length-i >= 2)) { paragraphs.push([]); count=0; }
    paragraphs.at(-1).push(`<span class="sentence" data-sentence="${i}">${marked(s.en)}</span>`+
      (s.zh ? `<span lang="zh-Hant" class="zh" hidden>${esc(s.zh)}</span>` : ''));
    count += s.en.split(/\s+/).length;
  });
  reading.innerHTML = paragraphs.map(p=>'<p>'+p.join(' ')+'</p>').join('');
  updateAppearance();
}
all('#difficulty button').forEach((button,i)=>button.onclick = () => {
  if (simple === (i===1)) return;
  stopAudio();
  simple = i===1;
  renderText();
});

function setupPractice(article) {
  const card = $('#practice');
  let items = buildPostReadPractice(article, book);
  card.hidden = !items.length;
  if (!items.length) return;
  let index = 0;
  const heading = () => `<h2>🎯 讀完 30 秒小練習<small>（${items.length} 題免打字）</small></h2>`;
  card.innerHTML = heading() + '<button class="primary">開始練習</button>';
  card.querySelector('button').onclick = () => {
    stopAudio();
    items = buildPostReadPractice(article, book);
    show();
    card.scrollIntoView({block:'nearest'});
  };
  function advance() {
    stopAudio();
    index++;
    show();
  }
  function show() {
    const item = items[index];
    if (!item) {
      card.innerHTML = '<strong>✨ 完成這篇的 30 秒鞏固！</strong><button class="primary">🎲 馬上讀下一篇</button>';
      card.querySelector('button').onclick = () => {
        const next = pickRandomUnread(articles, new Set(articles.filter(a => read[a.id]).map(a => a.id)), topicPrefs, current.id);
        if (next) loadArticle(next.id);
      };
      return;
    }
    const play = () => { stopAudio(); speak(item.sentenceEn, undefined, 0.9, true); };
    const original = `<p lang="en">${esc(item.sentenceEn)}</p><p>${esc(item.sentenceZh)}</p>`;
    const header = heading() + `<progress max="${items.length}" value="${index+1}" aria-label="第 ${index+1} 題"></progress>`;
    if (item.kind === 'listen') {
      card.innerHTML = header + '<button class="primary">🔊 先盲聽這一句</button><button class="secondary">揭曉原文與中文</button>';
      card.querySelector('.primary').onclick = play;
      card.querySelector('.secondary').onclick = () => {
        card.innerHTML = header + original + '<div class="practiceRow"><button class="primary">聽懂了 ✓</button><button class="secondary">再聽一次</button></div>';
        card.querySelector('.primary').onclick = advance;
        card.querySelector('.secondary').onclick = play;
      };
      return;
    }
    card.innerHTML = header + `<p>${esc(item.sentenceZh)}</p><p lang="en">${esc(item.masked)}</p>
      <div class="practiceRow" lang="en">${item.choices.map(c => `<button class="secondary">${esc(c)}</button>`).join('')}</div>
      <small></small><div class="practiceRow"><button class="audio">🔊 聽原句</button><button class="primary" hidden>下一題 →</button></div>`;
    card.querySelector('.audio').onclick = play;
    const next = card.querySelector('.primary');
    next.onclick = advance;
    const hint = card.querySelector('small:empty');
    const pills = card.querySelectorAll('.secondary');
    let saved = false;
    pills.forEach((pill,i) => pill.onclick = () => {
      if (item.choices[i] === item.answer) {
        pills.forEach(b => b.disabled = true);
        pill.classList.add('correct');
        hint.textContent = item.answer + ' · ' + item.answerZh;
        next.hidden = false;
        play();
      } else {
        pill.classList.add('retry');
        pill.onanimationend = () => pill.classList.remove('retry');
        hint.textContent = '提示是「' + item.answerZh + '」，再試一次吧！';
        if (saved) return;
        const entry = lookup(item.answer, article.glossary, article.phrases) || book[item.key];
        rememberTap(item.answer, { ...entry, lemma:item.key, zh:item.answerZh, pos:entry?.pos || 'word' },
          {en:item.sentenceEn, zh:item.sentenceZh});
        book = scheduleReview(book, item.key, 'fuzzy');
        refreshBook();
        saved = true;
      }
    });
  }
}

function render(article) {
  observer.disconnect();
  stopAudio();
  const pasted = article.id === 'paste';
  current = {...article,phrases:articlePhrases(article.phrases,book)};
  if (article.id === articles[0]?.id) todayArticle = article;
  document.title = current.title + ' · Daily Read';
  for (const selector of ['.cover','.meta','#difficulty','#like','#source','#articleTaps']) {
    const node = $(selector);
    if (node) node.hidden = pasted;
  }
  if (!pasted) {
    updateTapBadge();
    $('#cover').src = article.cover === 'creeper' ? './art/creeper.png' : landscape(article);
    $('#category').innerHTML = icon(article.category)+' '+categoryLabel(article.category);
    $('time').textContent = dateLabel(article.date);
    $('time').dateTime = article.date;
    $('#duration').innerHTML = icon('clock')+'~'+Number(article.reading_seconds)+'s';
    $('#source').href = /^https:\/\//.test(article.source_url) ? article.source_url : '#';
    $('#source').title = article.source_title;
    $('#like').setAttribute('aria-pressed',!!topicPrefs[article.category]);
    observer.observe($('#like'));
  }
  $('h1').innerHTML = marked(article.title);
  setupPractice(article);
  renderText();
  reviews();
  $('article').hidden = false;
  $('#loading').hidden = true;
  markNav(activeNav());
  window.scrollTo(0,0);
}

const categories = ['全部','Challenge','Gaming','AI','Hardware','Tech'];
let topicPrefs = {};
try {
  const saved = JSON.parse(localStorage.getItem('topicPrefs'));
  for (const topic of categories.slice(1)) if (saved?.[topic] > 0) topicPrefs[topic] = 1;
} catch {}
$('#like').onclick = () => {
  const topic = current.category;
  if (!categories.slice(1).includes(topic)) return;
  topicPrefs[topic] = topicPrefs[topic] ? 0 : 1;
  $('#like').setAttribute('aria-pressed',!!topicPrefs[topic]);
  try { localStorage.setItem('topicPrefs', JSON.stringify(topicPrefs)); }
  catch { notice('偏好僅保留至本次閱讀結束。'); }
};

$('#paste').onclick = () => {
  show('貼上英文急救箱',`<textarea id="snippet" rows="7" aria-label="貼上英文" placeholder="貼上遊戲訊息、攻略或貼文…"></textarea>
    <p class="fine">點字聽發音、查看字庫釋義。設定 Worker 後，可選取文字再按「翻譯選取內容」送出翻譯。</p>
    <button id="startPaste" class="primary">開始閱讀</button>`,'paste');
  $('#startPaste').onclick = () => {
    const sentences = parseCustomEnglish($('#snippet').value);
    if (!sentences.length) return notice('請先貼上英文。');
    requestId++;
    dismiss();
    render({id:'paste',date:'paste',title:'貼上英文',sentences,glossary:{},phrases:{}});
  };
};

function archive(filter='全部') {
  const list = articles.filter(a=>filter==='全部' || a.category===filter);
  show('Archive',`<div id="categories" class="line">${categories.map(c=>
    `<button data-category="${c}" aria-pressed="${filter===c}">${c === 'Challenge' ? '真實挑戰' : c}</button>`).join('')}</div>
    <button id="random" class="secondary" ${list.length?'':'disabled'}>🎲 隨機來一篇</button>`+
    list.map(a=>`<button class="row archiveItem ${a.id===current?.id?'current':''}" data-id="${esc(a.id)}">
    <span><span class="line">${pill(a)}<small>${dateLabel(a.date)} · ~${Number(a.reading_seconds)}s</small>
    <small>${read[a.id] ? `✓ Read · 查詞 ${articleTaps[a.id] ?? 0} 次` : 'Unread'}</small></span>
    <strong>${esc(a.title)}</strong></span>${icon('next')}</button>`).join(''),'archive');
  panel.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.category) return archive(b.dataset.category);
    const id = b.id === 'random'
      ? pickRandomUnread(list,new Set(list.filter(a=>read[a.id]).map(a=>a.id)),topicPrefs,current?.id)?.id
      : b.dataset.id;
    if (id) { dismiss(); loadArticle(id); }
  };
}
$('#archive').onclick = () => archive();

const loaded = new Map();
let historyLoad;
async function timeline(button,key) {
  const area = button.closest('.entry').querySelector('.timeline');
  area.hidden = !area.hidden;
  button.setAttribute('aria-expanded',!area.hidden);
  if (area.hidden) return;
  area.textContent = '正在尋找例句…';
  if (!historyLoad) {
    const queue = articles.filter(a=>!loaded.has(a.id));
    async function collect() {
      while (queue.length) {
        const {id} = queue.shift();
        try { await fetchArticle(id,true); } catch { /* Retry unavailable reads on next open. */ }
      }
    }
    historyLoad = Promise.all(Array.from({length:4},collect)).finally(()=>historyLoad=null);
  }
  await historyLoad;
  if (!area.isConnected) return;
  const history = [...loaded.values()].map(a=>({...a,phrases:articlePhrases(a.phrases,book)}));
  // A word can occur only in the simpler wording of a sentence.
  const variants = history.map(a=>({...a,sentences:a.sentences
    .filter(s=>s.simple_en && s.simple_en !== s.en)
    .map(s=>({...s,en:s.simple_en}))}));
  const hits = buildWordTimeline(key,[...history,...variants]);
  for (const hit of hits) {
    if (!hit.zh) hit.zh = lookup(hit.matchedText,simpleGlossary)?.zh || book[key]?.zh || '';
  }
  area.innerHTML = (hits.map(h=>`<p><small>${esc(h.date)} · ${esc(h.title)}</small>
    ${esc(h.en)}<br><span class="checked">${esc(h.zh)}</span><small>${esc(h.sentenceZh)}</small></p>`).join('')
    || '<p class="fine">目前沒有找到例句。</p>') +
    (loaded.size < articles.length ? '<small>部分文章尚未載入，連線後可重試。</small>' : '');
}

function wordbook(filter='learning') {
  const items = Object.entries(book).filter(([,w])=>w.status===filter).sort((a,b)=>b[1].lastSeen.localeCompare(a[1].lastSeen));
  show('我的字庫',`<div class="segment" lang="zh-Hant">
    <button data-filter="learning" aria-pressed="${filter==='learning'}">學習中</button>
    <button data-filter="known" aria-pressed="${filter==='known'}">已學會</button></div>
    <div class="pair"><button class="secondary" id="export">匯出 JSON</button>
    <button class="secondary" id="import">匯入 JSON</button>
    <input type="file" id="file" hidden accept=".json,application/json"></div>
    ${items.map(([k,w],i)=>`<div class="entry">
      <div class="row"><button class="timelineButton" data-history="${i}" aria-expanded="false"><strong>${esc(w.text)}</strong><small>生字時光機</small></button><div class="line">
      <button class="circle" aria-label="Pronounce ${esc(w.text)}" data-say="${i}">${icon('speak')}</button>
      <button class="secondary" data-toggle="${i}">${filter==='learning'?'標記已會 ✓':'留在生字本'}</button></div></div>
      <span lang="zh-Hant">${esc(w.zh)}</span><p class="fine">${esc(w.example)}</p><div class="timeline" hidden></div>
    </div>`).join('') || '<p class="empty">'+(filter==='learning'?'Tap a word while reading to save it here.':'Words you know will appear here.')+'</p>'}`,'book');
  panel.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.history) return timeline(b,items[b.dataset.history][0]);
    if (b.dataset.filter) wordbook(b.dataset.filter);
    if (b.dataset.say) pronounce(items[b.dataset.say][1].text);
    if (b.dataset.toggle) {
      const offset = dialog.scrollTop;
      book = toggleKnown(book,items[b.dataset.toggle][0]); refreshBook();
      wordbook(filter); dialog.scrollTop=offset;
    }
  };
  $('#export').onclick = async () => {
    const json = JSON.stringify(book,null,2);
    if (isNative) {
      try { await nativeCall('save',{json}); }
      catch { notice('無法儲存檔案。'); }
      return;
    }
    const a = document.createElement('a');
    a.download = 'daily-read-words.json';
    a.href = URL.createObjectURL(new Blob([json],{type:'application/json'}));
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  };
  $('#import').onclick = () => $('#file').click();
  $('#file').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const backup = importBook(JSON.parse(await file.text()));
      book = {...book, ...backup};
      refreshBook(); wordbook(filter); notice('已匯入 '+Object.keys(backup).length+' 個字詞。');
    } catch { notice('無法讀取這份備份，原有字庫已保留。'); }
  };
}
$('#book').onclick = () => wordbook();

function settings(appearance=false) {
  function choices(label,key,items) {
    return `<fieldset><legend>${label}</legend><div class="segment">${items.map(([v,name])=>
      `<button data-option="${key}" data-value="${v}" aria-pressed="${prefs[key]===v}">${name}</button>`).join('')}</div></fieldset>`;
  }
  show(appearance?'Appearance':'Settings',
    choices('Theme','theme',[['dark','OLED Dark'],['sepia','Sepia 護眼'],['light','Light']])+
    choices('Text size','size',Object.keys(sizes).map(s=>[s,s]))+
    (appearance?`<p id="sample">${esc(current?.sentences[0].en || 'Daily Read')}</p>`:
    choices('Speech speed','speed',speeds.map(n=>[n,n===1?'1.0×':n+'×']))+
    `<button class="toggle row" role="switch" data-toggle="tap" aria-checked="${prefs.tap}">Tap to translate</button>
     <button class="toggle row" role="switch" data-toggle="gradualScaffolding" aria-checked="${prefs.gradualScaffolding}">漸進撤中文（熟詞先給簡單英文提示）</button>
     <button class="toggle row" role="switch" data-toggle="bilingual" aria-checked="${prefs.bilingual}">全篇中英對照</button>
     <details><summary>選取翻譯 · Worker v2（選填）</summary>
     <p class="fine">留空時完全離線。設定後，按下「翻譯選取內容」時會把查不到的選取文字及通行碼送往此網址。通行碼以明文保存在本機。</p>
     <input type="url" placeholder="https://…" aria-label="Worker URL" id="url" value="${esc(prefs.worker)}">
     <input type="password" autocomplete="off" placeholder="Passcode" aria-label="Passcode" id="pass" value="${esc(prefs.passcode)}">
     <div class="pair"><button class="primary" id="saveWorker">儲存</button></div></details>`));
  panel.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    const {option,value,toggle} = b.dataset;
    if(option) {
      change(option,option==='speed'?Number(value):value);
      [...b.parentElement.children].forEach(el=>el.setAttribute('aria-pressed',el===b));
    } else if (toggle) {
      change(toggle,!prefs[toggle]); b.setAttribute('aria-checked',prefs[toggle]);
    } else if (b.id==='saveWorker') {
      const val = $('#url').value.trim();
      if(val && (!$('#url').checkValidity() || !/^https:\/\//.test(val))) return notice('請輸入 HTTPS 網址。');
      change('worker',val); change('passcode',val?$('#pass').value:''); notice('已儲存設定。');
    }
  };
}
$('#type').onclick = () => settings(true);
$('#settings').onclick = () => settings();
$('#today').onclick = () => { if (articles.length) loadArticle(articles[0].id); else init(); };

async function json(url, timeout=6500, options={cache:'no-cache'}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url,{...options, signal:controller.signal});
    if (!res.ok) throw Error();
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
async function fetchArticle(id,cached=false) {
  if (!/^\d{4}-\d\d-\d\d$/.test(id)) throw Error('Invalid article id');
  let a;
  const path = 'articles/'+id+'.json';
  if(remote && (!navigator.onLine || cached)) a = get('article.'+id,null);
  if(!a && remote) {
    try {
      a = await json(remote + path);
      if(a.id !== id || !a.sentences?.length) throw Error();
      save('article.'+id,a);
    } catch { a = get('article.'+id,null); }
  }
  a ||= await json('./'+path);
  if (a.id !== id || !Array.isArray(a.sentences) || !a.sentences.length) throw Error('Invalid article');
  loaded.set(id,a);
  return a;
}
async function loadArticle(id, initial=false) {
  if (!/^\d{4}-\d\d-\d\d$/.test(id)) return;
  const version = ++requestId;
  stopAudio();
  try {
    const a = await fetchArticle(id);
    if(version !== requestId) return;
    render(a);
    save('last',id);
  } catch {
    if(version !== requestId) return;
    const recent = get('last',null);
    if(initial && recent && recent !== id && articles.some(a=>a.id===recent))
      return loadArticle(recent);
    if(!current) $('#loading').textContent = 'This read is offline. Open Archive to try another.';
    notice('Article unavailable. Please try again later.');
  }
}
async function init() {
  try {
    articles = await json('./articles/index.json');
    if (isNative) {
      const {feed} = await json('./feed.json').catch(()=>({}));
      if (feed?.startsWith('https://')) {
        remote = feed.replace(/\/?$/,'/');
        const items = navigator.onLine ? await json(remote+'articles/index.json').catch(()=>get('index',[])) : get('index',[]);
        if(Array.isArray(items) && items.length) {
          articles = [...new Map([...articles,...items].map(a=>[a.id,a])).values()].sort((a,b)=>b.id.localeCompare(a.id));
          save('index',items);
        }
      }
    }
    const id = new URLSearchParams(location.search).get('article');
    if (current?.id === 'paste') { reviews(); return; }
    await loadArticle(articles.find(a=>a.id===id)?.id || articles[0].id,true);
  } catch { $('#loading').textContent = 'Could not open the archive. Tap Today to retry.'; }
}
if('serviceWorker' in navigator && !isNative)
  navigator.serviceWorker.register('./sw.js').catch(()=>notice('Offline cache unavailable.'));
init();

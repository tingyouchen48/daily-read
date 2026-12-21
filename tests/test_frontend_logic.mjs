import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as reader from '../www/reader_core.js';
import * as memory from '../www/memory_core.js';
import {lookup, normalize, tokenize, selectMeaning, recordTap, toggleKnown, importBook, articlePhrases} from '../www/reader_core.js';

const read = name => JSON.parse(readFileSync(new URL('../www/articles/'+name+'.json',import.meta.url)));
const phrases = {'look up':{zh:'查詢'}, 'look up to':{zh:'敬佩'}, 'up to':{zh:'最多'}};
test('longest phrase wins across whitespace with original casing',()=>{
  assert.deepEqual(tokenize('LOOK  up to me!',phrases),[
    {text:'LOOK  up to',type:'phrase'}, {text:' ',type:'text'},
    {text:'me',type:'word'},{text:'!',type:'text'}
  ]);
  assert.equal(lookup('Look Up To',{},phrases).zh,'敬佩');
});
test('punctuation, dashes, apostrophes and numbers round trip',()=>{
  const text = '“Look, up!” It’s Pac-Man…\n4-bit / 8GB — don\'t. 中文?';
  const result = tokenize(text,phrases);
  assert.equal(result.map(t=>t.text).join(''),text);
  assert.deepEqual(result.filter(t=>t.type==='word').map(t=>t.text),['Look','up','It’s','Pac-Man','4-bit','8GB',"don't"]);
  assert.deepEqual(tokenize(''),[]);
});
test('exact lookup precedes irregular and suffix rules',()=>{
  assert.equal(lookup('SAW',{saw:1,see:2}),1);
  assert.equal(lookup('constructor',{}),null);
  for (const [word,lemma] of Object.entries({saw:'see',driven:'drive',learned:'learn',
    better:'good',runs:'run',stopped:'stop',running:'run',faster:'fast',hardest:'hard',
    studies:'study',happily:'happy',quickly:'quick',boxes:'box',watches:'watch',making:'make',using:'use'}))
    assert.equal(lookup(word,{[lemma]:true}),true,word);
});
test('selection uses bundled words, phrases or matching sentence',()=>{
  const a=read('2026-12-20');
  assert.equal(selectMeaning('hiss!',a).entry.zh,'嘶嘶聲');
  assert.equal(selectMeaning('started out as',a).entry.pos,'phrase');
  assert.equal(selectMeaning('a soft hiss',a).entry.zh,a.sentences[0].zh);
  assert.equal(selectMeaning('irrelevant',a),null);
});
test('wordbook retains known state, examples, timestamps and counts across articles',()=>{
  const a=read('2026-12-10'), b=read('2026-12-07');
  const first=recordTap({},'ran',a.glossary.ran,a.sentences[5],'2026-12-10');
  assert.equal(first.run.status,'learning');
  const known=toggleKnown(first,'run');
  assert.equal(first.run.status,'learning');
  const again=recordTap(known,'run',b.glossary.run,b.sentences[0],'2026-12-11');
  assert.equal(again.run.status,'known');
  assert.equal(again.run.count,2);
  assert.equal(again.run.example,b.sentences[0].en);
  assert.equal(again.run.lastSeen,'2026-12-11');
  assert.equal(toggleKnown(again,'run').run.status,'learning');
  assert.deepEqual(importBook(JSON.parse(JSON.stringify(again))),again);
});
test('malformed backups cannot replace the wordbook',()=>{
  for(const data of [null,[],{word:{}},'bad', {word:{status:'unknown'}}])
    assert.throws(()=>importBook(data));
});
test('learning phrases travel between articles and keep the new context',()=>{
  const a=read('2026-12-12'),b=read('2026-12-18');
  const first=lookup('worked out',a.glossary,a.phrases);
  const book=recordTap({},'worked out',first,a.sentences[6]);
  const next=articlePhrases(b.phrases,book);
  assert.equal(lookup('works out',b.glossary,next).lemma,first.lemma);
  assert.equal(lookup('works out',b.glossary,next).note,b.phrases['works out'].note);
  assert.equal(tokenize('Work out the answer.',next)[0].type,'phrase');
  assert.equal(book['work out'].status,'learning');
});
test('all starter titles, words, stopwords and phrases have an offline lookup',()=>{
  const seeds=read('index').filter(a=>a.date>='2026-12-05' && a.date<='2026-12-20');
  assert.equal(seeds.length,16);
  for(const {id} of seeds){
    const a=read(id), matched=new Set();
    let count=0;
    for(const text of [...a.sentences.map(s=>s.en),a.title]){
      const parts=tokenize(text,a.phrases);
      assert.equal(parts.map(t=>t.text).join(''),text);
      for(const t of [...parts,...tokenize(text)]) if(t.type!=='text'){
        if(t.type==='phrase') matched.add(normalize(t.text));
        const entry=lookup(t.text,a.glossary,a.phrases);
        assert.ok(entry?.zh && entry.lemma && entry.pos,id+' '+t.text);
      }
      if(text!==a.title) count+=tokenize(text).filter(t=>t.type==='word').length;
    }
    assert.equal(count,a.word_count,id);
    assert.deepEqual(matched,new Set(Object.keys(a.phrases)),id);
  }
});

test('service worker preserves the shell, deep links and new reads offline under a Pages subpath', async ()=>{
  const scope='https://example.org/daily-read/';
  const handlers={}, files=new Map();
  let online=true;
  const originPath=path=>new URL(path,scope).href;
  function fixture(path) {
    const url=new URL(path,scope);
    const name=url.pathname.slice('/daily-read/'.length) || 'index.html';
    return new Response(readFileSync(new URL('../www/'+name,import.meta.url)));
  }
  const cache={
    addAll:async items=>Promise.all(items.map(r=>cache.add(r.url))),
    add:async path=>files.set(originPath(path),fixture(path)),
    put:async (path,res)=>files.set(originPath(path),res),
    match:async path=>files.get(originPath(path))?.clone()
  };
  const deleted=[];
  vm.runInNewContext(readFileSync(new URL('../www/sw.js',import.meta.url),'utf8'),{
    self:{registration:{scope},addEventListener:(name,fn)=>handlers[name]=fn,
      clients:{claim:async()=>{}},skipWaiting:async()=>{}},
    caches:{open:async()=>cache,keys:async()=>['daily-read:'+scope+':old','other-site'],
      delete:async k=>deleted.push(k)},
    Request:class {constructor(url){this.url=originPath(url);}},
    Response,fetch:async req=>{
      if(!online) throw Error('offline');
      return fixture(req.url);
    }
  });
  for(const name of ['install','activate']){
    let promise;
    handlers[name]({waitUntil:p=>promise=p});
    await promise;
  }
  assert.deepEqual(deleted,['daily-read:'+scope+':old']);
  function request(url,method='GET'){
    let response;
    handlers.fetch({request:{method,url:originPath(url)},respondWith:r=>response=r});
    return response;
  }
  assert.equal(request('https://example.org/other'),undefined);
  assert.equal(request('worker','POST'),undefined);
  const path='articles/2026-12-07.json';
  files.delete(originPath(path));
  await request(path);
  online=false;
  for (const id of ['2026-12-05','2026-12-06']) {
    assert.equal((await (await request('articles/'+id+'.json')).json()).category,'Challenge');
  }
  assert.match(await (await request('?article=2026-12-07')).text(),/Daily Read/);
  assert.equal((await (await request(path)).json()).id,'2026-12-07');
  assert.ok((await (await request('articles/index.json')).json()).length>=14);
  assert.ok((await request('reader_core.js')).ok);
  assert.ok((await request('memory_core.js')).ok);
});

test('reader startup, title taps and request timers tolerate older WebViews and invalid storage',async()=>{
  const source = readFileSync(new URL('../www/app.js',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace(/^init\(\);$/m,'');
  const storage = {
    'daily.settings':{size:'constructor',speed:'1',theme:'sepia',tap:1,gradualScaffolding:'false',bilingual:'false',worker:42},
    'daily.words':{bad:{status:'learning',lastSeen:42}}
  };
  const el = {setAttribute(){},addEventListener(){},classList:{remove(){}}};
  let bodySize, sentence, timer, signal;
  const context = vm.createContext({
    ...reader, ...memory, window:{}, navigator:{}, URL, AbortController, importBook,
    document:{querySelector:()=>el,querySelectorAll:()=>[],addEventListener(){},
      documentElement:{dataset:{},style:{setProperty:(_,v)=>bodySize=v}}},
    getComputedStyle:()=>({getPropertyValue:()=>''}), IntersectionObserver:class {},
    localStorage:{getItem:key=>JSON.stringify(storage[key])},
    getSelection:()=>({isCollapsed:true}),
    selectMeaning:(_,article,s)=>{sentence=s;},
    setTimeout:fn=>{timer=fn; return 1;},
    clearTimeout:id=>{assert.equal(id,1); timer=null;},
    fetch:async(_,options)=>{
      signal=options.signal;
      return {ok:true,json:async()=>{assert.ok(timer); return 42;}};
    }
  });
  const run = code=>vm.runInContext(code,context);
  run(source);
  assert.equal(bodySize,'20px');
  assert.deepEqual({...run('prefs')},{size:'M',speed:0.9,theme:'sepia',tap:true,gradualScaffolding:true,bilingual:false,worker:'',passcode:''});
  assert.deepEqual(Object.keys(run('book')),[]);
  assert.match(run("icon('constructor')"),/<path d=""/);
  run("current={title:'A title',hook_zh:'Hook',sentences:[{en:'Body'}]}");
  run("wordTap({target:{textContent:'title',closest:q=>q==='.term'?{textContent:'title',closest:()=>null}:null}})");
  assert.deepEqual({...sentence},{en:'A title',zh:'Hook',simple_en:'A title'});
  assert.equal(await run("json('/ok')"),42);
  assert.equal(timer,null);
  context.fetch=async(_,options)=>{signal=options.signal; timer(); throw Error('timeout');};
  await assert.rejects(run("json('/slow')"),/timeout/);
  assert.ok(signal.aborted);
  assert.equal(timer,null);
});

function readerUI() {
  const nodes = new Map(), storage = new Map(), widgets = [], speech = [];
  function node(selector) {
    if (!nodes.has(selector)) nodes.set(selector,{
      dataset:{},classList:{add(){},remove(){},toggle(){}},
      addEventListener(){}, setAttribute(k,v){this[k]=String(v);},
      click(){this.onclick({currentTarget:this});}, showModal(){this.open=true;},
      scrollIntoView(options){this.scroll=options;}
    });
    return nodes.get(selector);
  }
  const context = vm.createContext({
    ...reader,...memory, navigator:{},URL,AbortController,
    document:{querySelector:node,querySelectorAll:()=>[],addEventListener(){},
      documentElement:{dataset:{},style:{setProperty(){}}}},
    window:{Capacitor:{Plugins:{Reader:{updateWidget:data=>widgets.push(data)}}}},
    getComputedStyle:()=>({getPropertyValue:()=>''}), IntersectionObserver:class {},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    setTimeout(){},clearTimeout(){},speech,
    index:read('index'),article:read('2026-12-20')
  });
  const run = code=>vm.runInContext(code,context);
  run(readFileSync(new URL('../www/app.js',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace(/^init\(\);$/m,''));
  run('articles=index; current=article; speak=(text,done,speed)=>speech.push({text,done,speed})');
  return {run,node,context,widgets,speech,storage};
}

test('simple mode has offline definitions for every starter token and speaks the visible text',()=>{
  const {context,run,node,speech}=readerUI();
  run('simple=true');
  const missing = new Set();
  for (const {id} of read('index').filter(a=>a.date>='2026-12-05' && a.date<='2026-12-20')) {
    const a=read(id);
    context.sample=a;
    run('current=sample');
    for (const s of a.sentences) {
      for (const t of tokenize(s.simple_en,a.phrases)) {
        if (t.type==='text') continue;
        context.word=t.text;
        const ctx=run('contextFor(word)');
        if (!lookup(t.text,ctx.glossary,ctx.phrases)?.zh) missing.add(t.text);
      }
    }
  }
  assert.deepEqual([...missing],[]);
  run('current=article; playArticle()');
  assert.equal(speech[0].text,context.article.sentences[0].simple_en);
  assert.equal(node('[data-sentence="0"]').scroll.behavior,'smooth');
  speech[0].done();
  assert.equal(speech[1].text,context.article.sentences[1].simple_en);
});

test('review cards preserve the first context, escape markup, and cap the session at three',()=>{
  const {run,node,widgets,speech}=readerUI();
  run(`articles=[article,...articles.filter(a=>a.id!==article.id)];
    current={...article,title:'<img onerror="bad">'}; translated('hiss',article.glossary.hiss,article.sentences[0])`);
  const w=run('book.hiss');
  assert.equal(w.srsStage,0);
  assert.equal(Date.parse(w.nextReviewAt)-Date.parse(w.lastSeen),86400000);
  assert.equal(w.exampleZh,read('2026-12-20').sentences[0].zh);
  assert.equal(widgets.at(-1).headline,read('2026-12-20').title);
  run(`current={...article,date:'2026-12-19'}; translated('hiss',article.glossary.hiss,{en:'A hiss!',zh:'<script>'})`);
  assert.match(node('#panel').innerHTML,/id="definition" hidden/);
  assert.doesNotMatch(node('#panel').innerHTML,/<img|<script>/);
  node('#guessShow').click();
  assert.equal(node('#definition').hidden,false);
  node('#slow').click();
  assert.equal(speech.at(-1).speed,0.75);
  assert.equal(run('book.hiss.sourceDate'),w.sourceDate);
  assert.equal(run('book.hiss.nextReviewAt'),w.nextReviewAt);
  assert.equal(run('book.hiss.count'),2);
  run(`current=article; book.hiss.nextReviewAt=0; book.hiss.zh='<svg onload=bad>'; reviews()`);
  assert.match(node('#card').innerHTML,/<mark>hiss<\/mark>/);
  assert.doesNotMatch(node('#card').innerHTML,/<svg/);
  assert.equal(widgets.at(-1).headline,w.example);
  node('#reveal').click();
  node('#clear').click();
  assert.equal(run('book.hiss.srsStage'),1);
  run('book.hiss.nextReviewAt=0; reviews()');
  assert.match(node('#card').innerHTML,/____/);
  node('#reveal').click();
  assert.equal(speech.at(-1).text,w.example);
  node('#fuzzy').click();
  assert.equal(run('book.hiss.srsStage'),0);
  run('book.hiss.nextReviewAt=0; reviews()');
  node('#reveal').click();
  node('#clear').click();
  run('book.hiss.nextReviewAt=0; reviews()');
  assert.equal(node('#review').hidden,true);
  run("reviewDay='yesterday'; reviews()");
  assert.equal(node('#review').hidden,false);
  node('#skip').click();
  run('reviews()');
  assert.equal(node('#review').hidden,true);
});

test('timeline loads archives once, includes simple-only matches and escapes context',async()=>{
  const {run,context}=readerUI();
  let requests=0;
  context.fetch=async()=>{
    requests++;
    return {ok:true,json:async()=>({...context.article,title:'<img src=x>',
      sentences:[{en:'A quiet room.',simple_en:'A hiss.',zh:'<svg onload=bad>'}]})};
  };
  const area={hidden:true,isConnected:true};
  context.button={setAttribute(){},closest:()=>({querySelector:()=>area})};
  run('articles=[article]');
  assert.equal(requests,0);
  await run("timeline(button,'hiss')");
  assert.match(area.innerHTML,/A hiss\./);
  assert.match(area.innerHTML,/嘶嘶聲/);
  assert.doesNotMatch(area.innerHTML,/<img|<svg/);
  await run("timeline(button,'hiss')");
  await run("timeline(button,'hiss')");
  assert.equal(requests,1);
});

test('pasted text escapes tags, reuses the wordbook, and stays separate from topic likes',()=>{
  const {run,node,storage}=readerUI();
  node('#like').click();
  assert.equal(JSON.parse(storage.get('topicPrefs')).Gaming,1);
  run(`rememberTap('hiss',article.glossary.hiss,article.sentences[0]);
    current={id:'paste',glossary:{},phrases:{},sentences:parseCustomEnglish('<img onerror="bad"> hiss.')}; renderText()`);
  assert.match(node('#reading').innerHTML,/term learning" data-key="hiss"/);
  assert.doesNotMatch(node('#reading').innerHTML,/<img/);
  node('#archive').click();
  node('#panel').onclick({target:{closest:()=>({dataset:{category:'AI'}})}});
  assert.match(node('#panel').innerHTML,/archiveItem/);
  assert.doesNotMatch(node('#panel').innerHTML,/How a Pig/);
});

test('post-read practice saves a miss once, speaks, reveals, then opens another article',()=>{
  const {context,run,node,speech,storage}=readerUI();
  const card=node('#practice');
  const pills=[0,1,2].map(i=>node('choice'+i));
  card.querySelector=node;
  card.querySelectorAll=()=>pills;
  run('setupPractice(article); loadArticle=id=>globalThis.nextId=id');
  node('button').click();
  const items=memory.buildPostReadPractice(context.article,{});
  for(const item of items.slice(0,2)){
    const wrong=pills[item.choices.findIndex(c=>c!==item.answer)];
    wrong.click();
    wrong.click();
    const saved=JSON.parse(storage.get('daily.words'))[item.key];
    assert.equal(saved.status,'learning');
    assert.equal(saved.count,1);
    assert.equal(Date.parse(saved.nextReviewAt)-Date.parse(saved.lastReviewed),86400000);
    pills[item.choices.indexOf(item.answer)].click();
    assert.equal(speech.at(-1).text,item.sentenceEn);
    node('.primary').click();
  }
  assert.ok(!card.innerHTML.includes(items[2].sentenceEn));
  node('.primary').click();
  assert.equal(speech.at(-1).speed,0.9);
  node('.secondary').click();
  assert.ok(card.innerHTML.includes(items[2].sentenceZh));
  node('.secondary').click();
  assert.equal(speech.at(-1).text,items[2].sentenceEn);
  node('.primary').click();
  assert.match(card.innerHTML,/完成這篇/);
  node('button').click();
  assert.ok(context.nextId && context.nextId!==context.article.id);
});

test('familiar words offer escaped English after two taps, with recall taking priority',()=>{
  const {run,node,storage,context}=readerUI();
  context.getSelection=()=>({isCollapsed:true});
  run(`article.sentences[0]={en:'If you hear a <hiss>, move away.',zh:'走開',simple_en:'Move <away>.'};
    const term={textContent:'hiss',classList:{add(){}},closest:q=>q==='.term'?term:{dataset:{sentence:0}}};
    const tapWord=()=>wordTap({target:term});
    tapWord(); tapWord()`);
  const html=()=>node('#panel').innerHTML;
  assert.doesNotMatch(html(),/englishHint/);
  run('tapWord()');
  assert.match(html(),/englishHint.*Move &lt;away&gt;/);
  assert.match(html(),/id="definition" hidden/);
  assert.match(html(),/核心主幹/);
  assert.doesNotMatch(html(),/<hiss>/);
  node('#guessShow').click();
  assert.equal(node('#definition').hidden,false);
  assert.equal(node('#articleTaps').textContent,'本篇查詞 3 次');
  assert.deepEqual(JSON.parse(storage.get('daily.articleTaps')),{'2026-12-20':3});
  run('read[current.id]=true; archive()');
  assert.match(html(),/✓ Read · 查詞 3 次/);
  assert.match(html(),/真實攻略挑戰/);
  run("change('gradualScaffolding',false); tapWord()");
  assert.doesNotMatch(html(),/englishHint/);
  run("prefs.gradualScaffolding=true; current={...article,id:'2026-12-19',date:'2026-12-19'}; tapWord()");
  assert.match(html(),/還記得嗎/);
  assert.doesNotMatch(html(),/englishHint/);
  assert.equal(node('#articleTaps').textContent,'本篇查詞 1 次');
  storage.set('daily.articleTaps','{"bad":4,"2026-12-18":-1,"2026-12-19":"5","2026-12-20":3}');
  assert.deepEqual({...run('loadArticleTaps()')},{'2026-12-20':3});
});

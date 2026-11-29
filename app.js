// ===== 工具函数 =====
// 触屏设备（手机、平板）：不显示键盘快捷键提示
const TOUCH = window.matchMedia('(hover: none)').matches;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shuffle = arr => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
// 去掉括号内容（可嵌套），用于发音和拼写比对
const stripParens = s => {
  let prev;
  do { prev = s; s = s.replace(/\([^()]*\)/g, ''); } while (s !== prev);
  return s;
};
const norm = s => stripParens(s).toLowerCase()
  .replace(/[–—]/g, '-').replace(/’/g, "'")
  .replace(/[^a-z0-9\-' ]/g, ' ').replace(/\s+/g, ' ').trim();

// ===== 学习进度（保存在浏览器 localStorage） =====
// 当前词书：记住上次选的；每本词书的进度分开保存（key 不同）
const BOOK_PREF = 'vocab-current-book';
const BOOK_ID = BOOKS[localStorage.getItem(BOOK_PREF)] ? localStorage.getItem(BOOK_PREF) : Object.keys(BOOKS)[0];
const BOOK = BOOKS[BOOK_ID];
const KEY = BOOK.key;
document.title = `${BOOK.title} · 专业英语词汇`;
let state;
try { state = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { state = {}; }
state.status = state.status || {};     // { 英文: 'known' | 'unknown' }
state.mistakes = state.mistakes || {}; // { 英文: 答错次数 }
state.cat = state.cat || 'all';
state.srs = state.srs || {};           // { 英文: { box: 等级, due: 下次复习时间戳 } }
state.daily = state.daily || {};       // 今日新词计数
state.newPerDay = state.newPerDay || 20;
// 从 PDF 导入的词：docs 为文献列表，words 为 { 英文: { zh, src, abbr, docs, count } }
// src：dict 词典 / compose 逐词拼接（仅供参考）/ mine 自己写的 / '' 待补
state.custom = state.custom || { docs: [], words: {} };
state.touched = state.touched || {};
state.favs = state.favs || {};
state.notes = state.notes || {};        // 笔记：{ 英文: { text, t: 改动时间 } }，删除时 text 为空，便于同步          // 收藏：{ 英文: { on: 1/0, t: 改动时间 } }，取消也记下来，便于两台设备同步      // { 英文: 最后一次学习/改动的时间 }，用于电脑和手机进度合并
const touch = en => { state.touched[en] = Date.now(); };
// 每完成一个学习动作调用，用于“突击小测”（popquiz.js）
const studyTick = () => { if (typeof popTick === 'function') popTick(); };
// 记一次学习，用于每日打卡（checkin.js）：r 复习 / c 卡片 / q 测验 / s 拼写 / p 突击小测
const logStudy = kind => { if (typeof ckLog === 'function') ckLog(kind); };
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { alert('浏览器存储空间不足，最近的改动可能没有保存。可以删除一些导入的文献后再试。'); }
};

// ===== 自动翻译：浏览器内置翻译（Chrome 138 以上，在本机离线翻译，免费）=====
// 首次使用要下载翻译模型，必须由用户点击触发；之后打开页面就能直接用
state.trCache = state.trCache || {};   // { 英文: 中文 }，翻译过的句子不再重复翻译
state.trOff = !!state.trOff;           // 用户手动关闭自动翻译
const TR = { state: 'unknown', inst: null, progress: 0 };
const TR_OPTS = { sourceLanguage: 'en', targetLanguage: 'zh' };
const trReady = () => TR.state === 'available' && !state.trOff;

async function trInit() {
  if (!('Translator' in self)) { TR.state = 'unsupported'; return; }
  // 有的浏览器（如部分内嵌浏览器）这里会一直没有响应，5 秒后按不可用处理
  const timeout = new Promise(r => setTimeout(() => r('unavailable'), 5000));
  try { TR.state = await Promise.race([Translator.availability(TR_OPTS), timeout]); } catch { TR.state = 'unavailable'; }
}
/** 下载模型并启用（要在点击事件里调用） */
async function trEnable(onProgress) {
  TR.inst = await Translator.create({
    ...TR_OPTS,
    monitor(m) { m.addEventListener('downloadprogress', e => { TR.progress = e.loaded; onProgress && onProgress(e.loaded); }); },
  });
  TR.state = 'available';
  state.trOff = false;
  save();
}
/** 翻译一段英文；不可用时返回 null */
async function trText(text) {
  text = (text || '').trim();
  if (!text) return null;
  if (state.trCache[text]) return state.trCache[text];
  if (!trReady()) return null;
  try {
    if (!TR.inst) TR.inst = await Translator.create(TR_OPTS);
    const zh = (await TR.inst.translate(text)).trim();
    if (!zh) return null;
    const keys = Object.keys(state.trCache);
    if (keys.length > 3000) for (const k of keys.slice(0, 500)) delete state.trCache[k];
    state.trCache[text] = zh;
    save();
    return zh;
  } catch {
    return null;
  }
}
const TR_TEXT = {
  available: () => state.trOff ? '🌐 自动翻译：已关闭（点击开启）' : '🌐 自动翻译：已开启（点击关闭）',
  downloadable: () => '🌐 开启自动翻译（首次需下载翻译模型）',
  downloading: () => `🌐 正在下载翻译模型… ${Math.round(TR.progress * 100)}%`,
  unsupported: () => '🌐 当前浏览器不支持自动翻译（请用新版 Chrome 打开）',
  unavailable: () => '🌐 自动翻译暂不可用',
  unknown: () => '🌐 自动翻译',
};
function renderTrButton() {
  const b = $('#trToggle');
  if (b) b.textContent = (TR_TEXT[TR.state] || TR_TEXT.unknown)();
}
async function onTrToggle() {
  if (TR.state === 'available') { state.trOff = !state.trOff; save(); renderTrButton(); return render(); }
  if (TR.state !== 'downloadable') return;
  TR.state = 'downloading';
  renderTrButton();
  try {
    await trEnable(() => { renderTrButton(); if (tab === 'import') render(); });
  } catch (e) {
    TR.state = 'downloadable';
    alert('翻译模型下载失败：' + (e && e.message || e));
  }
  renderTrButton();
  render();
}

/** 例句（英文 + 中文翻译）。还没翻译过的，在可用时后台翻译后刷新 */
function exHTML(w, cls = 'ex') {
  if (!w.ex) return '';
  const zh = w.exZh || state.trCache[w.ex.trim()];
  const pending = !zh && trReady() && !trFailed.has(w.ex);
  if (pending) queueTranslate(w.ex);
  return `<div class="${cls}">${esc(w.ex)}${zh ? `<div class="ex-zh">${esc(zh)}</div>` : pending ? '<div class="ex-zh muted">翻译中…</div>' : ''}</div>`;
}
const trQueue = new Set(), trFailed = new Set();
let trBusy = false;
function queueTranslate(text) {
  if (trQueue.has(text) || trFailed.has(text)) return;
  trQueue.add(text);
  if (!trBusy) setTimeout(drainTranslate, 0);
}
async function drainTranslate() {
  trBusy = true;
  for (const t of [...trQueue]) {
    if (!(await trText(t))) trFailed.add(t); // 失败的不再自动重试
    trQueue.delete(t);
  }
  trBusy = false;
  // 只刷新正在看的卡片 / 题目，避免打断操作
  if (tab === 'review' && rv) renderReview();
  else if (tab === 'cards' && deck) renderCard();
  else if (tab === 'quiz' && quiz && quiz.answered) refreshFeedback();
}

// ===== 遗忘曲线（间隔重复）调度 =====
// 每答对一次升一级，间隔按艾宾浩斯曲线拉长：1 → 2 → 4 → 7 → 15 → 30 → 60 → 120 天
const DAY = 86400000;
const INTERVALS = [0, 1, 2, 4, 7, 15, 30, 60, 120];
const MAX_BOX = INTERVALS.length - 1;
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const fmtDays = d => d < 30 ? `${d}天` : `${Math.round(d / 30)}个月`;
function daily() {
  const today = new Date().toDateString();
  if (state.daily.date !== today) state.daily = { date: today, newCount: 0, bonus: 0 };
  return state.daily;
}
const newLeft = () => Math.max(0, state.newPerDay + daily().bonus - daily().newCount);
const isDue = w => state.srs[w.en] && state.srs[w.en].due <= Date.now();

// 计算某个评分下的下一次复习安排（不保存）
function nextSched(w, g) {
  const cur = state.srs[w.en];
  const box = cur ? cur.box : 0;
  if (g === 'again') return { box: 1, due: Date.now() + 10 * 60000, label: '10分钟' };
  let b, d;
  if (g === 'hard') { b = Math.max(1, box); d = Math.max(1, Math.round(INTERVALS[b] / 2)); }
  else { b = cur ? Math.min(MAX_BOX, box + 1) : 2; d = INTERVALS[b]; }
  return { box: b, due: startOfDay() + d * DAY, label: fmtDays(d) };
}
function schedule(w, g) {
  touch(w.en);
  const n = nextSched(w, g);
  state.srs[w.en] = { box: n.box, due: n.due };
  state.status[w.en] = g === 'good' ? 'known' : 'unknown';
  save();
  refreshMeta();
}
function srsLabel(w) {
  const s = state.srs[w.en];
  if (!s) return '';
  if (s.due <= Date.now()) return `Lv${s.box} · 待复习`;
  const d = Math.round((startOfDay(s.due) - startOfDay()) / DAY);
  return `Lv${s.box} · ${d <= 0 ? '今天稍后' : d + '天后'}`;
}

// ===== 词库 =====
let CATS = [];
// ---- 收藏 ----
const FAV_CAT = '__fav';
const isFav = w => !!(state.favs[w.en] && state.favs[w.en].on);
function toggleFav(w) {
  state.favs[w.en] = { on: isFav(w) ? 0 : 1, t: Date.now() };
  save();
  refreshMeta();
}
// ---- 笔记（编辑弹窗在 notes.js）----
const NOTE_CAT = '__note';
const noteOf = w => (state.notes[w.en] && state.notes[w.en].text) || '';
const hasNote = w => !!noteOf(w);
const noteBtn = w => `<button class="icon note-btn${hasNote(w) ? ' on' : ''}" data-note="${w.i}" title="${hasNote(w) ? '编辑笔记' : '写笔记'}">📝</button>`;
const noteHTML = w => (hasNote(w) ? `<div class="note-box"><span class="note-tag">我的笔记</span>${esc(noteOf(w)).replace(/\n/g, '<br>')}</div>` : '');
const favBtn = w => `<button class="icon fav-btn${isFav(w) ? ' on' : ''}" data-fav="${w.i}" title="${isFav(w) ? '取消收藏' : '收藏'}" aria-pressed="${isFav(w)}">${isFav(w) ? '★' : '☆'}</button>`;
const WORDS = [];
const DOC_PREFIX = '📄 ';
const docCat = d => DOC_PREFIX + (d.title.length > 16 ? d.title.slice(0, 15) + '…' : d.title || '未命名文献');

/** 内置词库 + 导入的词 → WORDS；导入新词后再调用一次 */
function rebuildWords() {
  WORDS.length = 0;
  const seen = new Set();
  CATS = Object.keys(BOOK.data);
  CATS.forEach(cat => BOOK.data[cat].forEach(([en, zh, ex]) => {
    if (seen.has(en)) return;
    seen.add(en);
    WORDS.push({ i: WORDS.length, en, zh, ex: ex || '', cat, src: 'builtin' });
  }));
  const { docs, words } = state.custom;
  for (const d of docs) if (!CATS.includes(docCat(d))) CATS.push(docCat(d));
  for (const [en, w] of Object.entries(words)) {
    if (seen.has(en)) continue;
    seen.add(en);
    const d = docs.find(x => w.docs.includes(x.id));
    WORDS.push({ i: WORDS.length, en, zh: w.zh || '', ex: w.ex || '', exZh: w.exZh || '', cat: d ? docCat(d) : DOC_PREFIX + '导入', src: w.src || '', custom: true });
  }
  if (state.cat !== 'all' && state.cat !== FAV_CAT && state.cat !== NOTE_CAT && !CATS.includes(state.cat)) state.cat = 'all';
}
rebuildWords();

/** 能出测验题的词：有释义，且不是“逐词拼接”的参考释义 */
const quizzable = w => !!w.zh && w.src !== 'compose';
const SRC_LABEL = { dict: '词典', mt: '机器翻译', compose: '逐词拼接·仅供参考', mine: '我的释义' };
const zhHTML = (w, cls = 'zh') => w.zh
  ? `<div class="${cls}">${esc(w.zh)}${SRC_LABEL[w.src] ? ` <span class="zh-src ${w.src}">${SRC_LABEL[w.src]}</span>` : ''}</div>`
  : `<div class="${cls} missing">还没有释义${w.custom ? '，可在“词表”里点“✎ 释义”补充' : ''}</div>`;

const known = w => state.status[w.en] === 'known';
const inCat = () => WORDS.filter(w => state.cat === 'all' || (state.cat === FAV_CAT ? isFav(w) : state.cat === NOTE_CAT ? hasNote(w) : w.cat === state.cat));

function setStatus(w, s, toggle = false) {
  touch(w.en);
  if (toggle && state.status[w.en] === s) delete state.status[w.en];
  else state.status[w.en] = s;
  save();
  refreshMeta();
}

// ===== 发音 =====
let voice = null;
function pickVoice() {
  const vs = speechSynthesis.getVoices();
  voice = vs.find(v => /en[-_]US/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}
function speak(text) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(stripParens(text).replace(/[–—]/g, ' '));
  u.lang = 'en-US';
  if (voice) u.voice = voice;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

// ===== 顶部统计与分类 =====
function refreshMeta() {
  const k = WORDS.filter(known).length;
  const m = Object.keys(state.mistakes).length;
  $('#stats').textContent = `共 ${WORDS.length} 词 · 已掌握 ${k} · 错题 ${m}`;
  $('#mistakeBadge').textContent = m || '';
  const todo = WORDS.filter(isDue).length + Math.min(newLeft(), WORDS.filter(w => !state.srs[w.en]).length);
  $('#reviewBadge').textContent = todo || '';
  const chip = (id, label, list) => {
    const kk = list.filter(known).length;
    const p = list.length ? (kk / list.length) * 100 : 0;
    return `<button class="chip ${state.cat === id ? 'active' : ''}" data-cat="${esc(id)}">${esc(label)}<small>${kk}/${list.length}</small><i style="--p:${p}%"></i></button>`;
  };
  $('#cats').innerHTML = chip('all', '全部', WORDS) + chip(FAV_CAT, '⭐ 收藏', WORDS.filter(isFav)) + chip(NOTE_CAT, '📝 笔记', WORDS.filter(hasNote)) + CATS.map(c => chip(c, c, WORDS.filter(w => w.cat === c))).join('');
}

// ===== 标签页 =====
let tab = 'review';
function showTab(t) {
  tab = t;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + t));
  $('#cats').style.display = t === 'import' ? 'none' : '';
  render();
}
function render() {
  if (tab === 'review') { if (!rv || !rv.queue.length) buildReview(); else renderReview(); }
  else if (tab === 'list') renderList();
  else if (tab === 'cards') { if (!deck) buildDeck(); else renderCard(); }
  else if (tab === 'mistakes') renderMistakes();
  else if (tab === 'spell' && typeof renderSpell === 'function') renderSpell();
  else if (tab === 'import' && typeof renderImport === 'function') renderImport();
}

// ===== 词表 =====
function rowHTML(w, acts = '') {
  const s = state.status[w.en] || '';
  return `<li class="row ${s}">
    <div class="head"><span class="en">${esc(w.en)}</span><button class="icon" data-speak="${w.i}" title="发音">🔊</button>${favBtn(w)}${noteBtn(w)}${state.srs[w.en] ? `<span class="srs">${srsLabel(w)}</span>` : ''}</div>
    ${zhHTML(w)}
    ${noteHTML(w)}
    ${w.ex ? `<div class="ex">${esc(w.ex)}${(w.exZh || state.trCache[w.ex.trim()]) ? `<div class="ex-zh">${esc(w.exZh || state.trCache[w.ex.trim()])}</div>` : ''}</div>` : ''}
    ${acts ? `<div class="acts">${acts}</div>` : ''}
  </li>`;
}
function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const onlyNew = $('#onlyNew').checked;
  const items = inCat().filter(w =>
    (!q || w.en.toLowerCase().includes(q) || w.zh.includes(q) || noteOf(w).toLowerCase().includes(q)) && (!onlyNew || !known(w)));
  $('#listCount').textContent = `${items.length} 个`;
  $('#list').innerHTML = items.map(w => {
    const s = state.status[w.en];
    const acts = `<span class="cat">${state.cat === 'all' ? esc(w.cat) : ''}</span>
      <button class="tag ${s === 'known' ? 'on-known' : ''}" data-mark="${w.i}" data-s="known">✓ 认识</button>
      <button class="tag ${s === 'unknown' ? 'on-unknown' : ''}" data-mark="${w.i}" data-s="unknown">✗ 不熟</button>
      ${w.custom ? `<button class="tag" data-editzh="${w.i}">✎ 释义</button><button class="tag" data-delword="${w.i}">删除</button>` : ''}`;
    return rowHTML(w, acts);
  }).join('') || '<p class="empty">没有匹配的单词</p>';
}

// ===== 卡片 =====
let deck = null, pos = 0, flipped = false;
function buildDeck() {
  const only = $('#cardOnlyNew').checked;
  deck = shuffle(inCat().filter(w => !only || !known(w)));
  pos = 0;
  flipped = false;
  renderCard();
}
function renderCard() {
  const area = $('#cardArea');
  if (!deck.length) {
    $('#cardProgress').textContent = '';
    area.innerHTML = '<p class="empty">这个分类的单词都已掌握 🎉<br>取消勾选“只练未掌握”可以复习全部。</p>';
    return;
  }
  if (pos >= deck.length) {
    $('#cardProgress').textContent = '';
    area.innerHTML = `<div class="empty">本轮完成！共 ${deck.length} 张。<br><button class="primary" id="againDeck">再来一轮</button></div>`;
    return;
  }
  const w = deck[pos];
  $('#cardProgress').textContent = `${pos + 1} / ${deck.length}`;
  area.innerHTML = `<div id="card" class="card">
      <span class="cat-tag">${esc(w.cat)}</span><span class="card-fav">${noteBtn(w)}${favBtn(w)}</span>
      <div class="card-en">${esc(w.en)} <button class="icon" data-speak="${w.i}" title="发音">🔊</button></div>
      ${flipped
        ? `${zhHTML(w, 'card-zh')}${exHTML(w, 'card-ex')}${noteHTML(w)}`
        : `<div class="tap">点击卡片${TOUCH ? '' : '或按空格'}翻面</div>`}
    </div>
    <div class="card-actions">
      <button class="bad" id="cardBad">✗ 不认识</button>
      <button class="good" id="cardGood">✓ 认识</button>
    </div>`;
}
function flip() { flipped = !flipped; renderCard(); }
function answerCard(ok) {
  if (!deck || pos >= deck.length) return;
  const w = deck[pos];
  // 新词或已到期的词，卡片里的判断也计入遗忘曲线；还没到期的只更新掌握状态
  if (!state.srs[w.en] || isDue(w)) schedule(w, ok ? 'good' : 'again');
  else setStatus(w, ok ? 'known' : 'unknown');
  pos++;
  flipped = false;
  renderCard();
  logStudy('c');
  studyTick();
}

// ===== 遗忘曲线复习 =====
let rv = null; // { queue, done, flipped }
function buildReview() {
  const pool = inCat();
  const due = pool.filter(isDue).sort((a, b) => state.srs[a.en].due - state.srs[b.en].due);
  const fresh = pool.filter(w => !state.srs[w.en]).slice(0, newLeft());
  rv = { queue: [...due, ...fresh], done: 0, flipped: false };
  renderReview();
}
function forecastHTML() {
  const t0 = startOfDay();
  const days = Array.from({ length: 7 }, (_, i) => Object.values(state.srs).filter(s =>
    i === 0 ? s.due < t0 + DAY : s.due >= t0 + i * DAY && s.due < t0 + (i + 1) * DAY).length);
  const max = Math.max(1, ...days);
  const names = ['今天', '明天', '后天', '+3天', '+4天', '+5天', '+6天'];
  return `<div class="forecast"><div class="fc-title">未来 7 天复习量</div><div class="fc-bars">${days.map((n, i) =>
    `<div class="fc-col"><span class="fc-n">${n}</span><div class="fc-bar" style="height:${(n / max) * 60 + 2}px"></div><span class="fc-d">${names[i]}</span></div>`).join('')}</div></div>`;
}
function renderReview() {
  const area = $('#reviewArea');
  const inSrs = Object.keys(state.srs).length;
  const dueN = rv.queue.filter(w => state.srs[w.en]).length;
  const newN = rv.queue.length - dueN;
  $('#reviewSummary').innerHTML = `
    <div class="stat"><b>${dueN}</b><span>待复习</span></div>
    <div class="stat"><b>${newN}</b><span>新词</span></div>
    <div class="stat"><b>${rv.done}</b><span>本次完成</span></div>
    <div class="stat"><b>${inSrs}</b><span>已进入复习</span></div>`;

  if (!rv.queue.length) {
    const unlearned = inCat().filter(w => !state.srs[w.en]).length;
    area.innerHTML = `<div class="empty">今天这个分类的复习任务完成了 🎉
      ${unlearned ? `<br><button class="ghost" id="moreNew">再学 10 个新词</button>` : '<br>本分类所有词都已进入复习计划。'}
      </div>${forecastHTML()}`;
    return;
  }
  const w = rv.queue[0];
  const s = state.srs[w.en];
  const kind = !s ? '<span class="pill new">新词</span>' : `<span class="pill">Lv${s.box}</span>`;
  const btn = (g, cls, text) => `<button class="${cls}" data-grade="${g}">${text}<small>${nextSched(w, g).label}</small></button>`;
  area.innerHTML = `<div id="card" class="card">
      <span class="cat-tag">${esc(w.cat)} ${kind}</span><span class="card-fav">${noteBtn(w)}${favBtn(w)}</span>
      <div class="card-en">${esc(w.en)} <button class="icon" data-speak="${w.i}" title="发音">🔊</button></div>
      ${rv.flipped
        ? `${zhHTML(w, 'card-zh')}${exHTML(w, 'card-ex')}${noteHTML(w)}`
        : `<div class="tap">先在心里回忆中文意思，再点卡片${TOUCH ? '' : '或按空格'}看答案</div>`}
    </div>
    <div class="card-actions">${rv.flipped
      ? btn('again', 'bad', `${TOUCH ? '' : '1 '}忘记了`) + btn('hard', 'mid', `${TOUCH ? '' : '2 '}模糊`) + btn('good', 'good', `${TOUCH ? '' : '3 '}记得`)
      : `<button class="primary" id="showAnswer">显示答案${TOUCH ? '' : '（空格）'}</button>`}</div>`;
}
function showAnswer() {
  if (!rv || !rv.queue.length || rv.flipped) return;
  rv.flipped = true;
  renderReview();
}
function gradeReview(g) {
  if (!rv || !rv.queue.length || !rv.flipped) return;
  const w = rv.queue.shift();
  if (!state.srs[w.en]) daily().newCount++;
  schedule(w, g);
  if (g === 'again') rv.queue.push(w); // 忘记的词本轮最后再出现一次
  else rv.done++;
  rv.flipped = false;
  renderReview();
  logStudy('r');
  studyTick();
}

// ===== 测验 =====
let quiz = null;
function startQuiz(fromMistakes) {
  const pool = (fromMistakes ? WORDS.filter(w => state.mistakes[w.en]) : inCat()).filter(quizzable);
  if (tab !== 'quiz') showTab('quiz');
  if (!pool.length) {
    quiz = null;
    $('#quizArea').innerHTML = `<p class="empty">${fromMistakes ? '错题本是空的 👍' : '这个分类没有能出题的单词（只有“逐词拼接”参考释义的词不出题）'}</p>`;
    return;
  }
  quiz = { qs: shuffle(pool).slice(0, 10), i: 0, score: 0, mode: $('#quizMode').value, fromMistakes, wrong: [], answered: false };
  renderQ();
}
function renderQ() {
  const q = quiz, area = $('#quizArea');
  if (q.i >= q.qs.length) return renderResult();
  const w = q.qs[q.i];
  q.answered = false;
  const head = `<div class="q-progress">第 ${q.i + 1} / ${q.qs.length} 题 · 得分 ${q.score}${q.fromMistakes ? ' · 错题练习' : ''}</div>`;

  if (q.mode === 'spell') {
    area.innerHTML = head + `<div class="q-prompt zh">${esc(w.zh)}</div>
      <form id="spellForm" class="spell">
        <input id="spellInput" autocomplete="off" spellcheck="false" placeholder="输入英文，回车提交（缩写也算对）">
        <button class="primary">提交</button>
      </form><div id="qFeedback"></div>`;
    $('#spellInput').focus();
    return;
  }

  const all = WORDS.filter(quizzable);
  let others = shuffle(all.filter(x => x !== w && x.cat === w.cat));
  if (others.length < 3) others = others.concat(shuffle(all.filter(x => x !== w && x.cat !== w.cat)));
  q.opts = shuffle([w, ...others.slice(0, 3)]);
  const en = q.mode === 'en';
  area.innerHTML = head + `<div class="q-prompt ${en ? '' : 'zh'}">${esc(en ? w.en : w.zh)}${en ? ` <button class="icon" data-speak="${w.i}" title="发音">🔊</button>` : ''}</div>
    <div class="opts">${q.opts.map((o, i) => `<button class="opt" data-opt="${i}"><kbd>${i + 1}</kbd>${esc(en ? o.zh : o.en)}</button>`).join('')}</div>
    <div id="qFeedback"></div>`;
  if (en) speak(w.en);
}
function choose(i) {
  if (!quiz || quiz.answered || !quiz.opts) return;
  const w = quiz.qs[quiz.i];
  const ok = quiz.opts[i] === w;
  document.querySelectorAll('.opt').forEach((b, j) => {
    b.disabled = true;
    if (quiz.opts[j] === w) b.classList.add('right');
    else if (j === i) b.classList.add('wrong');
  });
  grade(ok);
}
function submitSpell() {
  if (!quiz || quiz.answered) return;
  const w = quiz.qs[quiz.i];
  const v = norm($('#spellInput').value);
  const abbr = (w.en.match(/\(([^()]+)\)\s*$/) || [])[1];
  const ok = v !== '' && (v === norm(w.en) || (abbr && v === norm(abbr.replace(/[()]/g, ''))));
  $('#spellInput').disabled = true;
  grade(ok);
  speak(w.en);
}
function grade(ok) {
  const q = quiz, w = q.qs[q.i];
  q.answered = true;
  if (ok) {
    q.score++;
    if (q.fromMistakes && state.mistakes[w.en]) { touch(w.en); if (--state.mistakes[w.en] <= 0) delete state.mistakes[w.en]; }
  } else {
    state.mistakes[w.en] = (state.mistakes[w.en] || 0) + 1;
    q.wrong.push(w);
    schedule(w, 'again'); // 答错的词重新进入复习，10 分钟后再出现
  }
  save();
  refreshMeta();
  logStudy('q');
  q.lastOk = ok;
  refreshFeedback();
}
function refreshFeedback() {
  const q = quiz, w = q.qs[q.i], ok = q.lastOk;
  const box = $('#qFeedback');
  if (!box) return;
  box.innerHTML = `<div class="feedback ${ok ? 'ok' : 'no'}">
      ${ok ? '✓ 正确：' : '✗ 正确答案：'}${esc(w.en)} — ${esc(w.zh)}
      ${exHTML(w)}
      ${noteHTML(w)}
    </div>
    <button class="primary" id="nextQ">${q.i + 1 < q.qs.length ? '下一题' : '查看结果'}${TOUCH ? '' : '（Enter）'}</button>`;
}
function nextQ() {
  if (!quiz || !quiz.answered) return;
  quiz.i++;
  renderQ();
}
function renderResult() {
  const q = quiz;
  q.answered = false;
  const hasMistakes = Object.keys(state.mistakes).length > 0;
  $('#quizArea').innerHTML = `<div class="result">
    <div class="score">${q.score} / ${q.qs.length}</div>
    <p>${q.score === q.qs.length ? '全对，太棒了！' : '答错的词已加入错题本：'}</p>
    ${q.wrong.length ? `<ul class="list">${q.wrong.map(w => rowHTML(w)).join('')}</ul>` : ''}
    <div class="row-btns">
      <button class="primary" id="startQuizAgain">再来一轮</button>
      ${hasMistakes ? '<button class="ghost" id="practiceMistakes2">练习错题</button>' : ''}
    </div></div>`;
}

// ===== 错题本 =====
function renderMistakes() {
  const ws = WORDS.filter(w => state.mistakes[w.en]).sort((a, b) => state.mistakes[b.en] - state.mistakes[a.en]);
  $('#mistakeList').innerHTML = ws.length
    ? ws.map(w => rowHTML(w, `<span class="count">错 ${state.mistakes[w.en]} 次</span><button class="tag" data-unmistake="${w.i}">移出</button>`)).join('')
    : '<p class="empty">还没有错题。去“测验”里做几轮吧。</p>';
}

// ===== 事件 =====
const actions = {
  cardBad: () => answerCard(false),
  cardGood: () => answerCard(true),
  againDeck: buildDeck,
  reshuffle: buildDeck,
  startQuiz: () => startQuiz(false),
  startQuizAgain: () => startQuiz(quiz && quiz.fromMistakes),
  practiceMistakes: () => startQuiz(true),
  practiceMistakes2: () => startQuiz(true),
  nextQ,
  showAnswer: () => showAnswer(),
  moreNew: () => { daily().bonus += 10; save(); refreshMeta(); buildReview(); },
  clearMistakes: () => {
    if (confirm('确定清空错题本？')) { for (const en of Object.keys(state.mistakes)) touch(en); state.mistakes = {}; save(); refreshMeta(); renderMistakes(); }
  },
  trToggle: () => onTrToggle(),
  exportData: () => {
    const { status, mistakes, srs, custom } = state;
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: Date.now(), status, mistakes, srs, custom }, null, 1)],
      { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${BOOK.title}-词汇进度-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  resetAll: () => {
    if (!confirm('确定重置全部学习进度？此操作不可撤销。\n（从 PDF 导入的词会保留，只清空学习记录）')) return;
    state.status = {}; state.mistakes = {}; state.srs = {}; state.daily = {}; state.touched = {}; save();
    deck = null; quiz = null; rv = null;
    $('#quizArea').innerHTML = '<p class="empty">选好题型后点“开始”。</p>';
    refreshMeta(); render();
  },
};

document.addEventListener('click', e => {
  const btn = e.target.closest('button');
  // 点完按钮后取消焦点，避免空格/回车快捷键再次触发这个按钮
  if (btn) setTimeout(() => btn.blur(), 0);
  if (!btn) {
    if (e.target.closest('#card')) tab === 'review' ? showAnswer() : flip();
    return;
  }
  const d = btn.dataset;
  if (d.grade) return gradeReview(d.grade);
  if (d.speak !== undefined) return speak(WORDS[d.speak].en);
  if (d.note !== undefined) { if (typeof openNote === 'function') openNote(WORDS[d.note]); return; }
  if (d.fav !== undefined) {
    toggleFav(WORDS[d.fav]);
    if (tab === 'review' && rv) renderReview(); else if (tab === 'cards' && deck) renderCard();
    else if (tab === 'list') renderList(); else if (tab === 'mistakes') renderMistakes();
    else btn.outerHTML = favBtn(WORDS[d.fav]); // 测验结果、拼写结果等处：只换掉这颗星
    return;
  }
  if (d.mark !== undefined) { setStatus(WORDS[d.mark], d.s, true); renderList(); return studyTick(); }
  if (d.tab) return showTab(d.tab);
  if (d.cat) { state.cat = d.cat; save(); deck = null; rv = null; refreshMeta(); return render(); }
  if (d.opt !== undefined) return choose(+d.opt);
  if (d.unmistake !== undefined) {
    touch(WORDS[d.unmistake].en);
    delete state.mistakes[WORDS[d.unmistake].en];
    save(); refreshMeta(); return renderMistakes();
  }
  if (d.editzh !== undefined) {
    const w = WORDS[d.editzh];
    const v = prompt(`「${w.en}」的中文释义：`, w.zh);
    if (v === null) return;
    const cw = state.custom.words[w.en];
    cw.zh = v.trim();
    cw.src = cw.zh ? 'mine' : '';
    cw.updatedAt = Date.now();
    save(); rebuildWords(); refreshMeta(); return renderList();
  }
  if (d.delword !== undefined) {
    const w = WORDS[d.delword];
    if (!confirm(`从词库删除「${w.en}」？`)) return;
    delete state.custom.words[w.en];
    save(); rebuildWords(); deck = null; rv = null; refreshMeta(); return renderList();
  }
  if (actions[btn.id]) actions[btn.id]();
});

document.addEventListener('submit', e => {
  if (e.target.id === 'spellForm') { e.preventDefault(); submitSpell(); }
});

document.addEventListener('keydown', e => {
  if (document.body.classList.contains('modal-open')) return; // 同步面板打开时不响应学习快捷键
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (tab === 'review' && rv && rv.queue.length) {
    if (e.code === 'Space') { e.preventDefault(); showAnswer(); }
    else if (rv.flipped && e.key === '1') gradeReview('again');
    else if (rv.flipped && e.key === '2') gradeReview('hard');
    else if (rv.flipped && e.key === '3') gradeReview('good');
    else if (e.key.toLowerCase() === 's') speak(rv.queue[0].en);
    else if (e.key.toLowerCase() === 'f') { toggleFav(rv.queue[0]); renderReview(); }
    else if (e.key.toLowerCase() === 'n' && typeof openNote === 'function') { e.preventDefault(); openNote(rv.queue[0]); }
  } else if (tab === 'cards' && deck && pos < deck.length) {
    if (e.code === 'Space') { e.preventDefault(); flip(); }
    else if (e.key === 'ArrowLeft') answerCard(false);
    else if (e.key === 'ArrowRight') answerCard(true);
    else if (e.key.toLowerCase() === 's') speak(deck[pos].en);
    else if (e.key.toLowerCase() === 'f') { toggleFav(deck[pos]); renderCard(); }
    else if (e.key.toLowerCase() === 'n' && typeof openNote === 'function') { e.preventDefault(); openNote(deck[pos]); }
  } else if (tab === 'quiz' && quiz && quiz.i < quiz.qs.length) {
    if (quiz.answered && e.key === 'Enter') { e.preventDefault(); nextQ(); }
    else if (!quiz.answered && quiz.mode !== 'spell' && /^[1-4]$/.test(e.key)) choose(+e.key - 1);
  }
});

$('#search').addEventListener('input', renderList);
$('#onlyNew').addEventListener('change', renderList);
$('#cardOnlyNew').addEventListener('change', buildDeck);
$('#newPerDay').value = String(state.newPerDay);
$('#newPerDay').addEventListener('change', e => {
  state.newPerDay = +e.target.value;
  save(); refreshMeta(); buildReview();
});

// ===== 词书切换 =====
const bookSelect = $('#bookSelect');
bookSelect.innerHTML = Object.entries(BOOKS)
  .map(([id, b]) => `<option value="${esc(id)}" ${id === BOOK_ID ? 'selected' : ''}>${esc(b.title)}</option>`).join('');
bookSelect.addEventListener('change', () => {
  localStorage.setItem(BOOK_PREF, bookSelect.value);
  location.reload(); // 换一本词书 = 换一套数据，直接重新载入最简单可靠
});

// ===== 启动 =====
refreshMeta();
render();
trInit().then(() => { renderTrButton(); if (trReady()) render(); });

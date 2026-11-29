// ===== 拼写练习 =====
// 两种模式：看中文拼写 / 听发音拼写（听写）。每题两次机会，可以要提示（逐个揭示字母），
// 答错时逐个字母标出哪里错了；两次都错的词进错题本并重新进入复习。
// 依赖 app.js 里的 WORDS / inCat / quizzable / known / state / save / schedule / touch / refreshMeta /
// speak / shuffle / esc / $ / TOUCH / stripParens

const sp = { round: null, mode: 'zh', count: 10, onlyNew: false, skipLong: true };

// ---------- 答案处理 ----------
/** 拼写目标：去掉末尾的缩写括号，比如 "passive daytime radiative cooling (PDRC)" → 主体 + 缩写 */
function spellTarget(en) {
  const m = en.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  return m ? { text: m[1].trim(), abbr: m[2].trim() } : { text: en.trim(), abbr: null };
}
/** 比较用：小写、连字符和空格一样、去掉多余符号 */
const spellNorm = s => s.toLowerCase().replace(/[–—]/g, '-').replace(/’/g, "'")
  .replace(/[^a-z0-9α-ωπ'\- ]/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
const wordCount = t => t.split(/[\s-]+/).filter(Boolean).length;

/** 编辑距离对齐：标出用户输入里多余/写错的字母，以及正确答案里漏掉的字母 */
function alignSpelling(input, target) {
  const a = input.toLowerCase(), b = target.toLowerCase();
  const n = a.length, m = b.length;
  const d = Array.from({ length: n + 1 }, (_, i) => { const r = new Array(m + 1).fill(0); r[0] = i; return r; });
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  const yours = [], right = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) {
      const ok = a[i - 1] === b[j - 1];
      yours.unshift([input[i - 1], ok ? 'ok' : 'bad']);
      right.unshift([target[j - 1], ok ? 'ok' : 'fix']);
      i--; j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      yours.unshift([input[i - 1], 'extra']); i--;
    } else {
      right.unshift([target[j - 1], 'miss']);
      yours.unshift(['‸', 'hole']); // 在你写的那一行标出漏字母的位置
      j--;
    }
  }
  const html = arr => arr.map(([c, k]) => `<span class="sp-${k}">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('');
  return { yours: html(yours), right: html(right) };
}

/** 字母格子：已提示的字母显示出来，其他用下划线；空格和连字符原样保留 */
function skeleton(text, hints) {
  let shown = 0;
  return [...text].map(c => {
    if (c === ' ') return '<span class="sp-gap"></span>';
    if (/[^A-Za-z0-9α-ωπ]/.test(c)) return `<span class="sp-sym">${esc(c)}</span>`;
    const reveal = shown++ < hints;
    return `<span class="sp-cell${reveal ? ' hint' : ''}">${reveal ? esc(c) : ''}</span>`;
  }).join('');
}
const letterCount = text => [...text].filter(c => /[A-Za-z0-9α-ωπ]/.test(c)).length;

// ---------- 一轮练习 ----------
function spellPool() {
  return inCat().filter(w => quizzable(w)
    && (!sp.onlyNew || !known(w))
    && (!sp.skipLong || wordCount(spellTarget(w.en).text) <= 3));
}
function startSpell(fromMistakes = false) {
  const base = fromMistakes ? WORDS.filter(w => state.mistakes[w.en] && quizzable(w)) : spellPool();
  if (!base.length) {
    sp.round = null;
    $('#spellArea').innerHTML = `<p class="empty">${fromMistakes ? '错题本里没有能练拼写的词' : '这个分类里没有符合条件的词，换个分类或取消上面的筛选试试'}</p>`;
    return;
  }
  sp.round = { qs: shuffle(base).slice(0, sp.count), i: 0, results: [], fromMistakes };
  nextSpellQuestion(true);
}
function nextSpellQuestion(first = false) {
  const r = sp.round;
  if (!first) r.i++;
  if (r.i >= r.qs.length) return renderSpellResult();
  const w = r.qs[r.i];
  r.cur = { w, ...spellTarget(w.en), mode: sp.mode === 'mix' ? (Math.random() < 0.5 ? 'zh' : 'audio') : sp.mode, tries: 0, hints: 0, done: false, last: null };
  renderSpellQuestion();
  if (r.cur.mode === 'audio') speak(r.cur.text);
}

function renderSpellQuestion() {
  const r = sp.round, c = r.cur, w = c.w;
  const showZh = c.mode === 'zh' || c.done;
  const total = letterCount(c.text);
  const feedback = c.last ? `
    <div class="feedback ${c.last.ok ? 'ok' : 'no'} sp-feedback">
      ${c.last.ok
        ? `✓ ${c.tries === 1 && !c.hints ? '完全正确！' : '正确'}<div class="sp-line"><span class="muted">答案</span> ${esc(c.text)}${c.abbr ? `（${esc(c.abbr)}）` : ''}</div>`
        : `${c.done ? '✗ 两次都没拼对' : '✗ 不对，还有一次机会'}
           <div class="sp-line"><span class="muted">你写的</span> <span class="sp-word">${c.last.yours}</span></div>
           ${c.done ? `<div class="sp-line"><span class="muted">正确的</span> <span class="sp-word">${c.last.right}</span></div>` : ''}`}
      ${c.done && w.ex ? `<div class="ex">${esc(w.ex)}</div>` : ''}
    </div>` : '';
  $('#spellArea').innerHTML = `
    <div class="q-progress">第 ${r.i + 1} / ${r.qs.length} 题${r.fromMistakes ? ' · 错题练习' : ''} · ${c.mode === 'audio' ? '听发音拼写' : '看中文拼写'}</div>
    <div class="q-prompt sp-prompt">
      ${showZh ? `<div class="sp-zh">${esc(w.zh)}</div>` : '<div class="sp-zh muted">听发音，拼出这个词</div>'}
      ${c.done ? phHTML(w, 'card-ph') : ''}
      <button class="ghost sp-say" id="spSay">🔊 ${c.mode === 'audio' && !c.done ? '再听一遍' : '发音'}</button>
    </div>
    <div class="sp-skeleton" aria-label="共 ${total} 个字母">${skeleton(c.text, c.done ? total : c.hints)}</div>
    <p class="muted small sp-count">共 ${total} 个字母${c.abbr ? `，写缩写 ${c.done ? esc(c.abbr) : '也算对'}` : ''}</p>
    ${c.done ? '' : `<form id="spForm" class="spell">
      <input id="spInput" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done"
             placeholder="在这里输入英文" aria-label="输入英文拼写">
      <button class="primary">提交</button>
    </form>
    <div class="row-btns left sp-tools">
      <button class="ghost" id="spHint" ${c.hints >= total - 1 ? 'disabled' : ''}>提示一个字母</button>
      <button class="ghost" id="spGiveUp">不会，看答案</button>
    </div>`}
    ${feedback}
    ${c.done ? `<button class="primary" id="spNext">${r.i + 1 < r.qs.length ? '下一题' : '查看结果'}${TOUCH ? '' : '（Enter）'}</button>` : ''}`;
  const input = $('#spInput');
  if (input) { if (c.last && !c.last.ok) input.value = c.lastInput || ''; input.focus(); if (input.value) input.select(); }
}

function submitSpelling() {
  const c = sp.round && sp.round.cur;
  const input = $('#spInput');
  if (!c || c.done || !input) return;
  const val = input.value.trim();
  if (!val) return;
  c.tries++;
  c.lastInput = val;
  const ok = spellNorm(val) === spellNorm(c.text) || (!!c.abbr && spellNorm(val) === spellNorm(c.abbr));
  const diff = alignSpelling(val, c.text);
  c.last = { ok, ...diff };
  if (ok || c.tries >= 2) finishSpell(ok);
  renderSpellQuestion();
  if (ok || c.done) speak(c.text);
}
function finishSpell(ok, gaveUp = false) {
  const r = sp.round, c = r.cur, w = c.w;
  c.done = true;
  const grade = ok ? (c.tries === 1 && !c.hints ? 'perfect' : 'ok') : 'fail';
  r.results.push({ w, grade });
  if (grade === 'fail') {
    // 拼不出来：进错题本，重新进入复习（10 分钟后再出现）
    state.mistakes[w.en] = (state.mistakes[w.en] || 0) + 1;
    schedule(w, 'again');
  } else if (r.fromMistakes && state.mistakes[w.en] && grade === 'perfect') {
    touch(w.en);
    if (--state.mistakes[w.en] <= 0) delete state.mistakes[w.en];
  }
  save();
  refreshMeta();
  if (gaveUp) c.last = { ok: false, yours: '<span class="muted">（没有作答）</span>', right: esc(c.text) };
  logStudy('s');
  studyTick();
}

function renderSpellResult() {
  const r = sp.round;
  const perfect = r.results.filter(x => x.grade === 'perfect').length;
  const ok = r.results.filter(x => x.grade === 'ok').length;
  const fails = r.results.filter(x => x.grade === 'fail');
  $('#spellArea').innerHTML = `<div class="result">
    <div class="score">${perfect + ok} / ${r.results.length}</div>
    <p>完全正确 ${perfect} 个${ok ? `，借助提示或第二次拼对 ${ok} 个` : ''}${fails.length ? `，没拼对 ${fails.length} 个（已加入错题本）` : '，全部拼对了！'}</p>
    ${fails.length ? `<ul class="list">${fails.map(x => rowHTML(x.w)).join('')}</ul>` : ''}
    <div class="row-btns">
      <button class="primary" id="spAgain">再来一轮</button>
      ${fails.length ? '<button class="ghost" id="spRetryFails">只练拼错的</button>' : ''}
    </div></div>`;
  sp.lastFails = fails.map(x => x.w);
}

function renderSpell() {
  // 设置栏只在第一次渲染，避免打断正在输入
  if (!sp.round) {
    $('#spellArea').innerHTML = `<p class="empty">选好方式后点“开始”。题目从上方选中的分类里出。<br>
      听发音拼写需要设备能播放声音。</p>`;
  }
}

// ---------- 事件 ----------
document.addEventListener('submit', e => {
  if (e.target.id === 'spForm') { e.preventDefault(); submitSpelling(); }
});
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const c = sp.round && sp.round.cur;
  if (b.id === 'spStart') startSpell(false);
  else if (b.id === 'spMistakes') startSpell(true);
  else if (b.id === 'spAgain') startSpell(sp.round && sp.round.fromMistakes);
  else if (b.id === 'spRetryFails' && sp.lastFails && sp.lastFails.length) {
    sp.round = { qs: shuffle(sp.lastFails), i: 0, results: [], fromMistakes: true };
    nextSpellQuestion(true);
  } else if (b.id === 'spSay' && c) speak(c.text);
  else if (b.id === 'spHint' && c && !c.done) { c.hints++; const v = ($('#spInput') || {}).value; renderSpellQuestion(); if (v) $('#spInput').value = v; }
  else if (b.id === 'spGiveUp' && c && !c.done) { finishSpell(false, true); renderSpellQuestion(); speak(c.text); }
  else if (b.id === 'spNext') nextSpellQuestion();
});
document.addEventListener('change', e => {
  if (e.target.id === 'spMode') sp.mode = e.target.value;
  else if (e.target.id === 'spCount') sp.count = +e.target.value;
  else if (e.target.id === 'spOnlyNew') sp.onlyNew = e.target.checked;
  else if (e.target.id === 'spSkipLong') sp.skipLong = e.target.checked;
});
document.addEventListener('keydown', e => {
  if (tab !== 'spell' || !sp.round || !sp.round.cur || document.body.classList.contains('modal-open')) return;
  if (e.key === 'Enter' && sp.round.cur.done && e.target.tagName !== 'INPUT') { e.preventDefault(); nextSpellQuestion(); }
});

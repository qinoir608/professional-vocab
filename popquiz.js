// ===== 突击小测：学习过程中偶尔弹出一道选择题 =====
// 只在你学习时触发（复习评分、卡片、拼写、词表标记），按“学习动作次数 + 最短间隔”控制频率，默认低频。
// 答对：连对 +1；答错：显示正确答案，词进错题本并重新进入复习（10 分钟后出现）。
// 依赖 app.js 里的 WORDS / state / save / schedule / refreshMeta / quizzable / speak / shuffle / esc / $ / TOUCH / tab / rv / deck / pos

state.popFreq = state.popFreq || 'low';
state.popStats = state.popStats || { right: 0, wrong: 0, streak: 0, best: 0 };

const POP_CFG = {
  low: { min: 18, max: 30, gap: 4 * 60e3 },  // 每 18–30 个学习动作，且至少隔 4 分钟
  mid: { min: 8, max: 15, gap: 90e3 },        // 每 8–15 个学习动作，且至少隔 1.5 分钟
  off: null,
};
const PRAISE = ['答对了！', '漂亮！', '记得很牢！', '稳！', '没难住你！', '厉害！'];
const pop = { count: 0, need: 0, lastAt: Date.now(), open: false, q: null };

function popResetNeed() {
  const c = POP_CFG[state.popFreq];
  pop.need = c ? c.min + Math.floor(Math.random() * (c.max - c.min + 1)) : Infinity;
}
popResetNeed();

/** 每完成一个学习动作调用一次 */
function popTick() {
  const c = POP_CFG[state.popFreq];
  if (!c || pop.open || document.body.classList.contains('modal-open')) return;
  pop.count++;
  if (pop.count < pop.need || Date.now() - pop.lastAt < c.gap) return;
  const w = popPickWord();
  if (!w) return;
  pop.count = 0;
  popResetNeed();
  setTimeout(() => { if (!document.body.classList.contains('modal-open')) popShow(w); }, 600);
}

/** 从已经学过的词里挑：等级越低越容易被抽到；避开正在看的那张卡 */
function popPickWord() {
  const current = (tab === 'review' && rv && rv.queue[0]) || (tab === 'cards' && deck && deck[pos]) || null;
  const pool = WORDS.filter(w => quizzable(w) && w !== current && state.srs[w.en] && state.srs[w.en].box > 0);
  if (pool.length < 4) return null;
  const weight = w => Math.max(1, 9 - state.srs[w.en].box) + (state.mistakes[w.en] ? 3 : 0);
  let r = Math.random() * pool.reduce((s, w) => s + weight(w), 0);
  for (const w of pool) { r -= weight(w); if (r <= 0) return w; }
  return pool[pool.length - 1];
}

function popShow(w) {
  const all = WORDS.filter(quizzable);
  let others = shuffle(all.filter(x => x !== w && x.cat === w.cat && x.zh !== w.zh));
  if (others.length < 3) others = others.concat(shuffle(all.filter(x => x !== w && x.cat !== w.cat && x.zh !== w.zh)));
  pop.q = { w, mode: Math.random() < 0.7 ? 'en' : 'zh', opts: shuffle([w, ...others.slice(0, 3)]), answered: false, ok: null };
  pop.open = true;
  pop.lastAt = Date.now();
  popRender();
  if (pop.q.mode === 'en') speak(w.en);
}

function popRender() {
  const q = pop.q, w = q.w, s = state.popStats;
  let box = $('#popQuiz');
  if (!box) {
    box = document.createElement('div');
    box.id = 'popQuiz';
    box.className = 'modal pop-modal';
    document.body.appendChild(box);
  }
  document.body.classList.add('modal-open');
  const en = q.mode === 'en';
  const fb = q.answered
    ? (q.ok
      ? `<div class="pop-fb ok"><b>✓ ${PRAISE[Math.floor(Math.random() * PRAISE.length)]}</b>${s.streak >= 3 ? ` 已经连对 ${s.streak} 题` : ''}</div>`
      : `<div class="pop-fb no"><b>✗ 正确答案：</b>${esc(w.en)} — ${esc(w.zh)}<div class="small">已加入错题本，10 分钟后会在复习里再出现。</div></div>`)
    : '';
  box.innerHTML = `<div class="modal-card pop-card ${q.answered ? (q.ok ? 'win' : 'lose') : 'enter'}" role="dialog" aria-labelledby="popTitle">
    <div class="pop-head">
      <span class="pop-badge" id="popTitle">⚡ 突击小测</span>
      <span class="pop-streak">${s.streak ? `🔥 连对 ${s.streak}` : ''}</span>
    </div>
    <p class="pop-ask">${en ? '这个词是什么意思？' : '哪个英文对应这个意思？'}</p>
    <div class="pop-word">${esc(en ? w.en : w.zh)}${en ? ` <button class="icon" id="popSay" title="发音">🔊</button>` : ''}</div>
    <div class="opts">${q.opts.map((o, i) => {
      const cls = q.answered ? (o === w ? 'right' : (q.picked === i ? 'wrong' : '')) : '';
      return `<button class="opt ${cls}" data-pop="${i}" ${q.answered ? 'disabled' : ''}><kbd>${i + 1}</kbd>${esc(en ? o.zh : o.en)}</button>`;
    }).join('')}</div>
    ${fb}
    <div class="pop-foot">
      <span class="muted small">累计 答对 ${s.right} · 答错 ${s.wrong}${s.best ? ` · 最长连对 ${s.best}` : ''}</span>
      ${q.answered
        ? `<button class="primary" id="popDone">继续学习${TOUCH ? '' : '（Enter）'}</button>`
        : '<button class="link" id="popSkip">跳过</button>'}
    </div>
  </div>`;
}

function popChoose(i) {
  const q = pop.q;
  if (!q || q.answered) return;
  q.answered = true;
  q.picked = i;
  q.ok = q.opts[i] === q.w;
  const s = state.popStats;
  if (q.ok) {
    s.right++; s.streak++; s.best = Math.max(s.best, s.streak);
  } else {
    s.wrong++; s.streak = 0;
    state.mistakes[q.w.en] = (state.mistakes[q.w.en] || 0) + 1;
    schedule(q.w, 'again'); // 重新进入复习
  }
  save();
  refreshMeta();
  logStudy('p');
  popRender();
  if (!q.ok) speak(q.w.en);
}

function popClose() {
  const box = $('#popQuiz');
  if (box) box.remove();
  pop.open = false;
  pop.q = null;
  if (!$('#syncPanel')) document.body.classList.remove('modal-open');
}

// ---------- 事件 ----------
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || !pop.open) return;
  if (b.dataset.pop !== undefined) popChoose(+b.dataset.pop);
  else if (b.id === 'popDone' || b.id === 'popSkip') popClose();
  else if (b.id === 'popSay' && pop.q) speak(pop.q.w.en);
});
document.addEventListener('keydown', e => {
  if (!pop.open || !pop.q) return;
  if (!pop.q.answered && /^[1-4]$/.test(e.key)) { e.preventDefault(); popChoose(+e.key - 1); }
  else if (pop.q.answered && (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ')) { e.preventDefault(); popClose(); }
  else if (!pop.q.answered && e.key === 'Escape') popClose();
});
document.addEventListener('change', e => {
  if (e.target.id !== 'popFreq') return;
  state.popFreq = e.target.value;
  save();
  pop.count = 0;
  popResetNeed();
});
const popFreqSelect = $('#popFreq');
if (popFreqSelect) popFreqSelect.value = state.popFreq;

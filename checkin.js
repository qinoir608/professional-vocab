// ===== 每日打卡与连续天数 =====
// 每完成一个学习动作记一次（复习评分 r、卡片 c、测验 q、拼写 s、突击小测 p），当天累计达到目标自动打卡。
// 记录按“设备”分开存：days[日期][设备] = 各类次数；同步时按设备合并、取各自最大值，所以重复同步不会重复计数。
// 打卡记录所有词书共用（单独的 localStorage key）。
// 依赖 app.js 里的 $ / esc

const CK_KEY = 'vocab-checkin-v1';
const CK_KINDS = { r: '复习', c: '卡片', q: '测验', s: '拼写', p: '突击小测' };
const CK_GOALS = [10, 20, 30, 50];

let ck;
try { ck = JSON.parse(localStorage.getItem(CK_KEY)) || {}; } catch { ck = {}; }
ck.device = ck.device || Math.random().toString(36).slice(2, 8);
ck.goal = CK_GOALS.includes(ck.goal) ? ck.goal : 20;
ck.days = ck.days || {};
const ckSave = () => { try { localStorage.setItem(CK_KEY, JSON.stringify(ck)); } catch { /* 存储满了也不影响学习 */ } };
ckSave();

// ---------- 日期 ----------
const ckDate = (t = new Date()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ckAddDays = (dateStr, n) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return ckDate(new Date(y, m - 1, d + n));
};

// ---------- 统计 ----------
function ckDayTotal(date) {
  const day = ck.days[date];
  if (!day) return 0;
  let n = 0;
  for (const dev of Object.values(day)) for (const k of Object.keys(CK_KINDS)) n += dev[k] || 0;
  return n;
}
function ckDayBreakdown(date) {
  const out = {};
  for (const dev of Object.values(ck.days[date] || {})) for (const k of Object.keys(CK_KINDS)) out[k] = (out[k] || 0) + (dev[k] || 0);
  return out;
}
/** 当天是否打卡：所有设备合计达到目标，或某台设备当时已经打过卡 */
const ckChecked = date => ckDayTotal(date) >= ck.goal || Object.values(ck.days[date] || {}).some(d => d.ok);

function ckStats() {
  const today = ckDate();
  const todayDone = ckChecked(today);
  // 当前连续：今天打卡了从今天往前数；今天还没打卡从昨天往前数（今天还有机会）
  let streak = 0;
  for (let d = todayDone ? today : ckAddDays(today, -1); ckChecked(d); d = ckAddDays(d, -1)) streak++;
  const dates = Object.keys(ck.days).filter(ckChecked).sort();
  let best = 0, run = 0, prev = null;
  for (const d of dates) { run = prev && ckAddDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  return { today, todayDone, todayCount: ckDayTotal(today), streak, best: Math.max(best, streak), totalDays: dates.length };
}

// ---------- 记录学习动作 ----------
function ckLog(kind) {
  if (!CK_KINDS[kind]) return;
  const today = ckDate();
  const before = ckChecked(today);
  const day = ck.days[today] || (ck.days[today] = {});
  const mine = day[ck.device] || (day[ck.device] = {});
  mine[kind] = (mine[kind] || 0) + 1;
  if (!before && ckDayTotal(today) >= ck.goal) mine.ok = 1;
  ckSave();
  renderCkChip();
  if (!before && ckChecked(today)) ckCelebrate();
}

function ckCelebrate() {
  const s = ckStats();
  const msg = s.streak > 1 ? `🎉 今日打卡成功！已经连续 ${s.streak} 天` : '🎉 今日打卡成功！明天继续保持';
  let t = $('#ckToast');
  if (!t) { t = document.createElement('div'); t.id = 'ckToast'; t.className = 'ck-toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.remove('show');
  void t.offsetWidth; // 重新触发动画
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 3500);
}

// ---------- 顶部徽章 ----------
function renderCkChip() {
  const b = $('#ckChip');
  if (!b) return;
  const s = ckStats();
  const pct = Math.min(100, Math.round((s.todayCount / ck.goal) * 100));
  b.classList.toggle('done', s.todayDone);
  b.style.setProperty('--ck', pct + '%');
  b.innerHTML = `<span class="ck-fire">${s.streak ? '🔥' : '📅'}</span><b>${s.streak}</b> 天
    <span class="ck-today">${s.todayDone ? '今日已打卡' : `今日 ${s.todayCount}/${ck.goal}`}</span>`;
  b.title = s.todayDone ? `今天已打卡，连续 ${s.streak} 天` : `今天再学 ${ck.goal - s.todayCount} 次就能打卡`;
}

// ---------- 打卡面板 ----------
let ckOpen = false;
function openCk() { ckOpen = true; renderCk(); }
function closeCk() {
  ckOpen = false;
  const box = $('#ckPanel');
  if (box) box.remove();
  if (!$('#syncPanel') && !$('#popQuiz')) document.body.classList.remove('modal-open');
}

function heatmapHTML() {
  const WEEKS = 20;
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() - (WEEKS - 1) * 7); // 从周日开始
  let cells = '', months = '';
  let lastMonth = -1;
  for (let w = 0; w < WEEKS; w++) {
    const colStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7);
    if (colStart.getMonth() !== lastMonth) { months += `<span style="grid-column:${w + 1}">${colStart.getMonth() + 1}月</span>`; lastMonth = colStart.getMonth(); }
    for (let d = 0; d < 7; d++) {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
      const ds = ckDate(day);
      const future = day > today;
      const n = ckDayTotal(ds), ok = ckChecked(ds);
      const lv = future ? 'f' : n === 0 ? 0 : !ok ? 1 : n >= ck.goal * 2 ? 3 : 2;
      cells += `<i class="hm l${lv}${ds === ckDate() ? ' today' : ''}" style="grid-column:${w + 1};grid-row:${d + 1}"
        title="${ds}：${future ? '' : n ? `学习 ${n} 次${ok ? '，已打卡' : ''}` : '没有学习'}"></i>`;
    }
  }
  return `<div class="hm-wrap"><div class="hm-months">${months}</div><div class="hm-grid">${cells}</div>
    <div class="hm-legend"><span>少</span><i class="hm l0"></i><i class="hm l1"></i><i class="hm l2"></i><i class="hm l3"></i><span>多</span>
    <span class="muted">（深色方块 = 打卡）</span></div></div>`;
}

function renderCk() {
  if (!ckOpen) return;
  let box = $('#ckPanel');
  if (!box) {
    box = document.createElement('div');
    box.id = 'ckPanel';
    box.className = 'modal';
    document.body.appendChild(box);
  }
  document.body.classList.add('modal-open');
  const s = ckStats();
  const br = ckDayBreakdown(s.today);
  const pct = Math.min(100, Math.round((s.todayCount / ck.goal) * 100));
  const tip = s.todayDone ? '今天的目标完成了，明天也来打卡吧！'
    : s.streak ? `今天再学 ${ck.goal - s.todayCount} 次就能打卡，保持连续 ${s.streak + 1} 天。`
      : `今天学够 ${ck.goal} 次就能打卡，开始你的连续记录吧。`;
  box.innerHTML = `<div class="modal-card ck-card" role="dialog" aria-labelledby="ckTitle">
    <div class="modal-head"><h2 id="ckTitle">每日打卡</h2><button class="icon" id="ckClose" title="关闭">✕</button></div>
    <div class="ck-hero">
      <div class="ck-big"><span>${s.streak ? '🔥' : '📅'}</span><b>${s.streak}</b><small>连续天数</small></div>
      <div class="ck-nums">
        <div><b>${s.best}</b><small>最长连续</small></div>
        <div><b>${s.totalDays}</b><small>累计打卡</small></div>
      </div>
    </div>
    <div class="ck-today-box">
      <div class="ck-row"><b>${s.todayDone ? '✅ 今日已打卡' : '今日进度'}</b><span>${s.todayCount} / ${ck.goal} 次</span></div>
      <div class="ck-bar"><i style="width:${pct}%"></i></div>
      <p class="muted small">${tip}</p>
      ${s.todayCount ? `<p class="muted small">今天：${Object.entries(CK_KINDS).filter(([k]) => br[k]).map(([k, name]) => `${name} ${br[k]}`).join(' · ')}</p>` : ''}
    </div>
    <h3 class="ck-h">最近 20 周 <button class="link ck-stats-link" id="statsFromCk">📊 查看学习统计图表</button></h3>
    ${heatmapHTML()}
    <div class="ck-row ck-goal">
      <label for="ckGoal">每日目标</label>
      <select id="ckGoal">${CK_GOALS.map(g => `<option value="${g}" ${g === ck.goal ? 'selected' : ''}>${g} 次学习</option>`).join('')}</select>
    </div>
    <p class="muted small">算作一次学习：复习时评分、卡片“认识/不认识”、测验答题、拼写完成一题、突击小测答题。打卡记录两本词书共用，并会随“同步进度”在电脑和手机之间合并。</p>
  </div>`;
}

// ---------- 同步用 ----------
/** 导出打卡记录；days 指定时只导出最近这么多天（二维码用，减小体积） */
function ckExport(days) {
  if (!days) return { days: ck.days };
  const from = ckAddDays(ckDate(), -days);
  return { days: Object.fromEntries(Object.entries(ck.days).filter(([d]) => d >= from)) };
}
/** 合并另一台设备的打卡记录，返回新增/更新的天数 */
function ckMerge(remote) {
  if (!remote || !remote.days) return 0;
  let changed = 0;
  for (const [date, devs] of Object.entries(remote.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const day = ck.days[date] || (ck.days[date] = {});
    for (const [dev, counts] of Object.entries(devs || {})) {
      const mine = day[dev] || (day[dev] = {});
      for (const k of [...Object.keys(CK_KINDS), 'ok']) {
        const v = Number(counts[k]) || 0;
        if (v > (mine[k] || 0)) { mine[k] = v; changed++; }
      }
    }
  }
  ckSave();
  renderCkChip();
  return changed;
}

// ---------- 事件 ----------
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (e.target.id === 'ckPanel') return closeCk();
  if (!b) return;
  if (b.id === 'ckChip') openCk();
  else if (b.id === 'ckClose') closeCk();
});
document.addEventListener('change', e => {
  if (e.target.id !== 'ckGoal') return;
  const before = ckChecked(ckDate());
  ck.goal = +e.target.value;
  ckSave();
  renderCkChip();
  renderCk();
  if (!before && ckChecked(ckDate())) ckCelebrate();
});
document.addEventListener('keydown', e => { if (ckOpen && e.key === 'Escape') closeCk(); });
// 跨过零点时刷新一下徽章
setInterval(renderCkChip, 60e3);
renderCkChip();

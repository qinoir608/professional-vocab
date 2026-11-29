// ===== 学习数据统计 =====
// 一个面板：关键数字 + 最近 30 天学习量 + 未来 14 天复习量 + 掌握程度分布 + 各分类进度。
// 学习量来自打卡记录（checkin.js，所有词书合计）；词的数据来自当前词书。
// 图表用手写 SVG，按容器实际宽度绘制；每根柱子可悬停/聚焦查看数值，下方有数据表。
// 依赖 app.js（WORDS / CATS / state / known / esc / $）和 checkin.js（ck / ckDate / ckAddDays / ckDayTotal / ckDayBreakdown / ckChecked / CK_KINDS）

const DAY_MS = 86400000;
const NS = 'http://www.w3.org/2000/svg';
let statsOpen = false;

// ---------- 数据 ----------
function statsData() {
  const today = ckDate();
  const activity = Array.from({ length: 30 }, (_, i) => {
    const d = ckAddDays(today, i - 29);
    return { date: d, total: ckDayTotal(d), breakdown: ckDayBreakdown(d), checked: ckChecked(d) };
  });
  const sum = (from, to) => { let n = 0; for (let i = from; i <= to; i++) n += ckDayTotal(ckAddDays(today, i)); return n; };
  const last7 = sum(-6, 0), prev7 = sum(-13, -7);

  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  const t0 = startToday.getTime();
  const forecast = Array.from({ length: 14 }, (_, i) => ({ date: ckAddDays(today, i), n: 0 }));
  let inReview = 0;
  const levels = [
    { name: '未开始', n: 0 }, { name: 'Lv1–2', n: 0 }, { name: 'Lv3–4', n: 0 }, { name: 'Lv5–6', n: 0 }, { name: 'Lv7–8', n: 0 },
  ];
  for (const w of WORDS) {
    const s = state.srs[w.en];
    if (!s || !s.box) { levels[0].n++; continue; }
    inReview++;
    levels[Math.min(4, Math.ceil(s.box / 2))].n++;
    const day = Math.max(0, Math.floor(((s.due || 0) - t0) / DAY_MS)); // 逾期的算到今天
    if (day < 14) forecast[day].n++;
  }
  const cats = CATS.map(c => {
    const list = WORDS.filter(w => w.cat === c);
    return { name: c, known: list.filter(known).length, total: list.length };
  }).filter(c => c.total);
  return {
    activity, last7, prev7, forecast, levels, cats,
    total: WORDS.length, inReview, known: WORDS.filter(known).length, mistakes: Object.keys(state.mistakes).length,
  };
}

// ---------- SVG 工具 ----------
function el(tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
const niceMax = v => {
  if (v <= 5) return 5;
  const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
};
const shortDate = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const WEEK = '日一二三四五六';
const weekday = d => '周' + WEEK[new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay()];

/** 柱状图：data = [{ label, value, tip: [[文字, 是否强调], ...], highlight }]，可选 refLine = { value, label } */
function columnChart(host, data, { height = 180, refLine = null, labelEvery = 1, labelFromEnd = false, ariaLabel = '' } = {}) {
  const width = Math.max(260, host.clientWidth || 600);
  const m = { t: 14, r: refLine ? 46 : 8, b: 26, l: 34 }; // 有目标线时右侧留出放标签的位置
  const iw = width - m.l - m.r, ih = height - m.t - m.b;
  const maxV = niceMax(Math.max(1, ...data.map(d => d.value), refLine ? refLine.value : 0));
  const y = v => m.t + ih - (v / maxV) * ih;
  const band = iw / data.length;
  const bw = Math.max(3, Math.min(28, band - 2)); // 柱子之间至少 2px 间隙
  const svg = el('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': ariaLabel, class: 'viz' });
  // 网格线和刻度：0、一半、最大
  for (const v of [0, maxV / 2, maxV]) {
    svg.appendChild(el('line', { x1: m.l, x2: width - m.r, y1: y(v), y2: y(v), class: v === 0 ? 'viz-base' : 'viz-grid' }));
    svg.appendChild(el('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'viz-tick' }, String(Math.round(v))));
  }
  data.forEach((d, i) => {
    const x = m.l + i * band + (band - bw) / 2;
    const h = (d.value / maxV) * ih;
    if (d.value > 0) {
      // 顶部 4px 圆角，底部贴着基线是直角
      const r = Math.min(4, bw / 2, h);
      const top = y(d.value), bottom = m.t + ih;
      svg.appendChild(el('path', {
        d: `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${bottom} Z`,
        class: 'viz-bar' + (d.highlight ? ' hl' : ''),
      }));
    }
    // 刻度标签按固定间隔取，不额外补最后一个，避免两个标签挤在一起
    const fromAnchor = labelFromEnd ? data.length - 1 - i : i;
    if (fromAnchor % labelEvery === 0) {
      svg.appendChild(el('text', { x: x + bw / 2, y: height - 8, 'text-anchor': 'middle', class: 'viz-tick' }, d.label));
    }
    // 命中区域：整列，比柱子大
    const hit = el('rect', { x: m.l + i * band, y: m.t, width: band, height: ih, class: 'viz-hit', tabindex: 0, 'data-i': i });
    hit.setAttribute('aria-label', d.tip.map(t => t[0]).join('，'));
    svg.appendChild(hit);
  });
  if (refLine && refLine.value <= maxV) {
    svg.appendChild(el('line', { x1: m.l, x2: width - m.r, y1: y(refLine.value), y2: y(refLine.value), class: 'viz-ref' }));
    svg.appendChild(el('text', { x: width - m.r + 6, y: y(refLine.value) + 4, 'text-anchor': 'start', class: 'viz-ref-label' }, refLine.label));
  }
  host.replaceChildren(svg);
  host._data = data;
}

// ---------- 悬停提示 ----------
function showTip(host, i, anchor) {
  const d = host._data && host._data[i];
  const tip = $('#vizTip');
  if (!d || !tip) return;
  tip.replaceChildren(...d.tip.map(([text, strong]) => {
    const p = document.createElement(strong ? 'b' : 'div');
    p.textContent = text;
    return p;
  }));
  tip.hidden = false;
  const card = $('#statsPanel .modal-card').getBoundingClientRect();
  const r = anchor.getBoundingClientRect();
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let left = r.left + r.width / 2 - card.left - tw / 2;
  left = Math.max(8, Math.min(card.width - tw - 8, left));
  let top = r.top - card.top - th + 10;
  if (top < 8) top = r.bottom - card.top + 6;
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
  host.querySelectorAll('.viz-hit').forEach(h => h.classList.toggle('on', +h.dataset.i === i));
}
function hideTip() {
  const tip = $('#vizTip');
  if (tip) tip.hidden = true;
  document.querySelectorAll('#statsPanel .viz-hit.on').forEach(h => h.classList.remove('on'));
}

// ---------- 面板 ----------
function openStats() { statsOpen = true; renderStats(); }
function closeStats() {
  statsOpen = false;
  const box = $('#statsPanel');
  if (box) box.remove();
  if (!$('#syncPanel') && !$('#popQuiz') && !$('#ckPanel')) document.body.classList.remove('modal-open');
}

function renderStats() {
  if (!statsOpen) return;
  if ($('#ckPanel')) closeCk();
  let box = $('#statsPanel');
  if (!box) {
    box = document.createElement('div');
    box.id = 'statsPanel';
    box.className = 'modal';
    document.body.appendChild(box);
  }
  document.body.classList.add('modal-open');
  const s = statsData();
  const delta = s.last7 - s.prev7;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const totalAct = s.activity.reduce((n, d) => n + d.total, 0);
  const levelMax = Math.max(1, ...s.levels.map(l => l.n));

  box.innerHTML = `<div class="modal-card stats-card" role="dialog" aria-labelledby="statsTitle">
    <div class="modal-head"><h2 id="statsTitle">学习统计 · ${esc(BOOK.title)}</h2><button class="icon" id="statsClose" title="关闭">✕</button></div>
    <div class="kpis">
      <div class="kpi"><small>近 7 天学习</small><b>${s.last7}<span> 次</span></b>
        <em class="${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}">${delta > 0 ? '▲' : delta < 0 ? '▼' : '—'} ${delta ? Math.abs(delta) + ' 次' : '持平'}<span> 比前 7 天</span></em></div>
      <div class="kpi"><small>已进入复习</small><b>${s.inReview}<span> / ${s.total}</span></b><em>${pct(s.inReview, s.total)}% 的词</em></div>
      <div class="kpi"><small>已掌握</small><b>${s.known}<span> 词</span></b><em>${pct(s.known, s.total)}% 的词</em></div>
      <div class="kpi"><small>错题</small><b>${s.mistakes}<span> 词</span></b><em>在错题本里</em></div>
    </div>

    <section class="viz-card">
      <h3>最近 30 天学习量 <span class="muted small">（两本词书合计，虚线为每日目标）</span></h3>
      ${totalAct ? '<div class="viz-host" id="vizActivity"></div>' : '<p class="empty small">最近 30 天还没有学习记录。复习、卡片、测验、拼写都会计入。</p>'}
    </section>

    <section class="viz-card">
      <h3>未来 14 天要复习的词 <span class="muted small">（今天含已逾期的）</span></h3>
      ${s.inReview ? '<div class="viz-host" id="vizForecast"></div>' : '<p class="empty small">还没有进入复习计划的词。去“复习”页学几个新词吧。</p>'}
    </section>

    <section class="viz-card">
      <h3>掌握程度</h3>
      <div class="levels">${s.levels.map((l, i) => `
        <div class="lv-row" title="${esc(l.name)}：${l.n} 词（${pct(l.n, s.total)}%）">
          <span class="lv-name">${esc(l.name)}</span>
          <span class="lv-track"><i class="lv-bar lv${i}" style="width:${l.n ? Math.max(1.5, (l.n / levelMax) * 100) : 0}%"></i></span>
          <span class="lv-val">${l.n}<small> · ${pct(l.n, s.total)}%</small></span>
        </div>`).join('')}</div>
      <p class="muted small">等级越高表示复习间隔越长、记得越牢（Lv7–8 约 2–4 个月复习一次）。</p>
    </section>

    <section class="viz-card">
      <h3>各分类掌握进度</h3>
      <div class="meters">${s.cats.map(c => `
        <div class="meter-row">
          <span class="m-name">${esc(c.name)}</span>
          <span class="m-track"><i style="width:${pct(c.known, c.total)}%"></i></span>
          <span class="m-val">${c.known}/${c.total}</span>
        </div>`).join('')}</div>
    </section>

    <details class="viz-table">
      <summary>查看数据表</summary>
      <div class="table-wrap"><table>
        <thead><tr><th>日期</th><th>学习次数</th>${Object.values(CK_KINDS).map(n => `<th>${n}</th>`).join('')}<th>打卡</th></tr></thead>
        <tbody>${s.activity.slice().reverse().map(d => `<tr><td>${d.date}</td><td class="num">${d.total}</td>${Object.keys(CK_KINDS).map(k => `<td class="num">${d.breakdown[k] || 0}</td>`).join('')}<td>${d.checked ? '✓' : ''}</td></tr>`).join('')}</tbody>
      </table>
      <table>
        <thead><tr><th>日期</th><th>要复习的词</th></tr></thead>
        <tbody>${s.forecast.map(f => `<tr><td>${f.date}</td><td class="num">${f.n}</td></tr>`).join('')}</tbody>
      </table></div>
    </details>
    <div id="vizTip" class="viz-tip" hidden></div>
  </div>`;

  // 图表要在面板显示后按实际宽度绘制
  const act = $('#vizActivity');
  if (act) columnChart(act, s.activity.map((d, i) => ({
    label: i === 29 ? '今天' : shortDate(d.date),
    value: d.total,
    highlight: i === 29,
    tip: [[`${d.total} 次学习${d.checked ? ' · 已打卡' : ''}`, true], [`${d.date} ${weekday(d.date)}`],
      ...Object.entries(CK_KINDS).filter(([k]) => d.breakdown[k]).map(([k, n]) => [`${n} ${d.breakdown[k]}`])],
  })), { refLine: { value: ck.goal, label: `目标 ${ck.goal}` }, labelEvery: 7, labelFromEnd: true, ariaLabel: '最近 30 天每天的学习次数' });
  const fc = $('#vizForecast');
  if (fc) columnChart(fc, s.forecast.map((f, i) => ({
    label: i === 0 ? '今天' : i === 1 ? '明天' : shortDate(f.date),
    value: f.n,
    highlight: i === 0,
    tip: [[`${f.n} 个词要复习`, true], [`${i === 0 ? '今天（含逾期）' : f.date} ${weekday(f.date)}`]],
  })), { height: 160, labelEvery: fc.clientWidth < 520 ? 3 : 2, ariaLabel: '未来 14 天每天要复习的词数' });
}

// ---------- 事件 ----------
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (e.target.id === 'statsPanel') return closeStats();
  if (b && (b.id === 'statsOpen' || b.id === 'statsFromCk')) openStats();
  else if (b && b.id === 'statsClose') closeStats();
});
const hostOf = t => t.closest && t.closest('.viz-host');
document.addEventListener('pointerover', e => {
  if (!e.target.classList || !e.target.classList.contains('viz-hit')) return;
  showTip(hostOf(e.target), +e.target.dataset.i, e.target);
});
document.addEventListener('pointerout', e => { if (e.target.classList && e.target.classList.contains('viz-hit')) hideTip(); });
document.addEventListener('focusin', e => {
  if (e.target.classList && e.target.classList.contains('viz-hit')) showTip(hostOf(e.target), +e.target.dataset.i, e.target);
});
document.addEventListener('focusout', e => { if (e.target.classList && e.target.classList.contains('viz-hit')) hideTip(); });
document.addEventListener('keydown', e => { if (statsOpen && e.key === 'Escape') closeStats(); });
let statsResizeTimer = 0;
window.addEventListener('resize', () => { clearTimeout(statsResizeTimer); statsResizeTimer = setTimeout(() => { if (statsOpen) renderStats(); }, 200); });

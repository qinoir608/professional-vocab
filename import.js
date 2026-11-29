// ===== 导入 PDF（单机版，全程离线）=====
// 依赖 app.js 里的 state / save / WORDS / rebuildWords / refreshMeta / esc / $ 等
// lib/pdf-import.js：PDF 解析 + 术语识别（由 platform/single 打包）
// lib/dict.js：精简离线英汉词典（数据来自 ECDICT，MIT 许可证）

const loaded = {};
function loadScript(src) {
  if (!loaded[src]) {
    loaded[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { delete loaded[src]; reject(new Error(`加载 ${src} 失败，请确认 lib 文件夹和 index.html 在一起`)); };
      document.head.appendChild(s);
    });
  }
  return loaded[src];
}

// ---------- 自动释义 ----------
let DICT = null;     // 规范形式 → 释义
let BUILTIN = null;  // 内置词库：规范形式 → 释义
async function ensureDict() {
  if (DICT) return;
  await loadScript('lib/dict.js');
  DICT = new Map();
  for (const line of window.OFFLINE_DICT_RAW.split('\n')) {
    const t = line.indexOf('\t');
    if (t > 0) DICT.set(line.slice(0, t), line.slice(t + 1));
  }
  window.OFFLINE_DICT_RAW = null;
}
function buildBuiltin() {
  BUILTIN = new Map();
  for (const w of WORDS) {
    if (w.src !== 'builtin') continue;
    const { term, abbr } = VocabImport.splitAbbr(w.en);
    BUILTIN.set(VocabImport.normTerm(term), w.zh);
    if (abbr) BUILTIN.set(VocabImport.normTerm(abbr), w.zh);
  }
}

// 逐词拼接时，常见学术词在本学科里的意思（词典第一个义项常常不对，比如 performance → 表演）
const OVERRIDES = {
  performance: '性能', power: '功率', gain: '增益', window: '窗口', void: '孔隙', coating: '涂层', efficiency: '效率',
  management: '管理', emitter: '发射体', cooler: '冷却器', selectivity: '选择性', absorption: '吸收', emission: '发射',
  radiation: '辐射', radiative: '辐射', thermal: '热', solar: '太阳', cooling: '冷却', heating: '加热', heat: '热',
  film: '薄膜', layer: '层', structure: '结构', surface: '表面', material: '材料', temperature: '温度', spectrum: '光谱',
  spectral: '光谱', infrared: '红外', visible: '可见光', ultraviolet: '紫外', optical: '光学', property: '性能',
  energy: '能量', flux: '通量', density: '密度', coefficient: '系数', conductivity: '导率', particle: '颗粒',
  size: '尺寸', distribution: '分布', matrix: '基体', composite: '复合材料', polymer: '聚合物', fiber: '纤维',
  membrane: '膜', porous: '多孔', pore: '孔', sky: '天空', atmospheric: '大气', atmosphere: '大气', building: '建筑',
  roof: '屋顶', wall: '墙体', device: '器件', system: '系统', model: '模型', simulation: '模拟', measurement: '测量',
  sample: '样品', substrate: '基底', metal: '金属', angle: '角', incidence: '入射', reflection: '反射',
  transmission: '透射', scattering: '散射', wavelength: '波长', band: '波段', range: '范围', peak: '峰值',
  intensity: '强度', daytime: '日间', nighttime: '夜间', passive: '被动', active: '主动', dynamic: '动态',
  adaptive: '自适应', transparent: '透明', white: '白色', colored: '彩色', stability: '稳定性', durability: '耐久性',
  strength: '强度', mechanical: '机械', chemical: '化学', photonic: '光子', capacity: '容量', consumption: '消耗',
  saving: '节约', load: '负荷', ambient: '环境', condition: '条件', fabrication: '制备', process: '工艺', rate: '速率',
  ratio: '比', fraction: '分数', content: '含量', concentration: '浓度', thickness: '厚度', contrast: '对比',
  enhancement: '增强', reduction: '降低', drop: '降', difference: '差', gradient: '梯度', transfer: '传递',
  exchange: '交换', evaporation: '蒸发', condensation: '冷凝', humidity: '湿度', vapor: '蒸汽', air: '空气',
  glass: '玻璃', textile: '织物', fabric: '织物', paint: '涂料', reflectance: '反射率', reflectivity: '反射率',
  absorptance: '吸收率', absorptivity: '吸收率', transmittance: '透射率', emittance: '发射率', emissivity: '发射率',
  selective: '选择性', broadband: '宽带', hierarchical: '分级', hierarchically: '分级', micro: '微', nano: '纳米',
  network: '网络', array: '阵列', interface: '界面', bulk: '块体', cell: '电池', module: '组件', panel: '板',
  cover: '盖板', shield: '罩', foam: '泡沫', sheet: '片', plate: '板', heater: '加热器', sensor: '传感器',
  // 吸附过滤
  adsorption: '吸附', adsorbent: '吸附剂', adsorbate: '吸附质', desorption: '解吸', uptake: '吸附量',
  isotherm: '等温线', kinetics: '动力学', kinetic: '动力学', equilibrium: '平衡', breakthrough: '穿透',
  filter: '过滤器', filtration: '过滤', filtering: '过滤', medium: '介质', media: '介质', removal: '去除',
  pollutant: '污染物', contaminant: '污染物', wastewater: '废水', effluent: '出水', influent: '进水',
  permeance: '渗透率', permeability: '渗透性', permeation: '渗透', rejection: '截留率', retention: '截留',
  fouling: '污染', antifouling: '抗污染', bed: '床层', column: '柱', regeneration: '再生', cycle: '循环',
  dosage: '投加量', dose: '剂量', site: '位点', loading: '负载量', mesoporous: '介孔', microporous: '微孔',
  macroporous: '大孔', framework: '框架', carbon: '碳', activated: '活性', biochar: '生物炭', resin: '树脂',
  ion: '离子', heavy: '重', dye: '染料', particulate: '颗粒', aerosol: '气溶胶', dust: '粉尘',
  velocity: '速度', diffusion: '扩散', interception: '拦截', impaction: '碰撞', mask: '口罩', purification: '净化',
  separation: '分离', solute: '溶质', solvent: '溶剂', osmosis: '渗透', osmotic: '渗透',
  hydroxide: '氢氧化物', oxide: '氧化物', nanosheet: '纳米片', bead: '微球',
  // 论文里常见的修饰词（词典第一个义项往往不是本学科的意思）
  treatment: '处理', pristine: '原始', raw: '原', functionalized: '功能化', modified: '改性', doped: '掺杂',
  loaded: '负载', coated: '包覆', derived: '衍生', supported: '负载型', based: '基', amine: '胺', amino: '氨基',
  aqueous: '水相', solution: '溶液', synthesized: '合成的', prepared: '制备的', engineered: '工程化',
};

const firstSense = zh => zh.split('；')[0].replace(/（[^）]*）|\([^)]*\)/g, '').trim();
function lookupDict(term) {
  for (const v of VocabImport.lookupVariants(term)) if (DICT.has(v)) return DICT.get(v);
  return null;
}
function wordSense(w) {
  const n = w.toLowerCase(), s = VocabImport.singular(n);
  const b = BUILTIN.get(n) || BUILTIN.get(s);
  if (b) return firstSense(b);
  if (OVERRIDES[n] || OVERRIDES[s]) return OVERRIDES[n] || OVERRIDES[s];
  const d = DICT.get(n) || DICT.get(s);
  return d ? firstSense(d) : null;
}
/** 词组逐词拼接：modifier + head 的语序和中文一致；"X of Y" 调换成 "Y X" */
function compose(term) {
  let words = VocabImport.normTerm(term).split(' ');
  const of = words.indexOf('of');
  if (of > 0 && of < words.length - 1) words = [...words.slice(of + 1), ...words.slice(0, of)];
  if (words.length < 2 || words.length > 4) return null;
  const parts = [];
  for (const [k, w] of words.entries()) {
    let s = wordSense(w);
    if (!s && w.includes('-')) {
      const sub = w.split('-').map(wordSense);
      if (sub.every(Boolean)) s = sub.join('');
    }
    if (!s) return null;
    if (k < words.length - 1) s = s.replace(/[的地]$/, ''); // 修饰语去掉“的/地”
    parts.push(s);
  }
  return parts.join('');
}
/** 自动释义：内置词库 → 词典 → 逐词拼接 */
function autoGloss(term) {
  const n = VocabImport.normTerm(term);
  if (BUILTIN.has(n)) return { zh: BUILTIN.get(n), src: 'builtin' };
  // 单个词：优先用本学科的常用意思，避免词典把通用义项排在前面（如 removal → 移动）
  const one = !n.includes(' ') && (OVERRIDES[n] || OVERRIDES[VocabImport.singular(n)]);
  if (one) return { zh: one, src: 'dict' };
  const d = lookupDict(term);
  if (d) return { zh: d, src: 'dict' };
  const c = compose(term);
  if (c) return { zh: c, src: 'compose' };
  return { zh: '', src: '' };
}

// ---------- 页面 ----------
const imp = { phase: 'idle', progress: '', rows: [], doc: null, result: null, filter: 'all' };
const SRC_NAME = { builtin: '内置词库', dict: '词典', mt: '机器翻译', compose: '逐词拼接', mine: '手动修改', '': '—' };
const KIND_NAME = { abbr: '全称+缩写', phrase: '短语', word: '单词' };
const displayOf = r => (r.abbr ? `${r.term.trim()} (${r.abbr})` : r.term.trim());

async function handleFile(file) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return alert('请选择 PDF 文件');
  imp.phase = 'reading';
  imp.result = null;
  imp.progress = '正在载入 PDF 解析器和词典…';
  renderImport();
  try {
    await Promise.all([loadScript('lib/pdf-import.js'), ensureDict()]);
    buildBuiltin();
    const pdf = await VocabImport.readPdf(file, (d, t) => { imp.progress = `正在读取第 ${d} / ${t} 页…`; renderImport(); });
    if (pdf.text.replace(/\s/g, '').length < 200) {
      imp.phase = 'idle';
      renderImport();
      return alert('这个 PDF 几乎没有可提取的文字，可能是扫描版（图片），暂时无法识别。');
    }
    imp.progress = '正在识别术语、配释义…';
    renderImport();
    const customNorms = new Set(Object.keys(state.custom.words).map(en => VocabImport.normTerm(VocabImport.splitAbbr(en).term)));
    imp.rows = VocabImport.extractTerms(pdf.text).map(c => {
      const g = autoGloss(c.term);
      const exists = g.src === 'builtin' ? 'builtin' : customNorms.has(c.key) ? 'custom' : '';
      return { ...c, zh: g.zh, src: g.src, exists, checked: !exists && VocabImport.defaultChecked(c) };
    });
    // 词典查不到的（逐词拼接或空白），改用机器翻译
    if (trReady()) {
      const need = imp.rows.filter(r => !r.exists && (r.src === 'compose' || !r.src));
      for (const [k, r] of need.entries()) {
        imp.progress = `正在自动翻译词组 ${k + 1} / ${need.length}…`;
        renderImport();
        const zh = await trText(r.term);
        if (zh && zh.toLowerCase() !== r.term.toLowerCase()) { r.zh = zh; r.src = 'mt'; }
      }
    }
    imp.doc = { id: pdf.id, title: pdf.title, pages: pdf.pages, doi: VocabImport.findDoi(pdf.text), file: file.name };
    imp.phase = 'review';
  } catch (e) {
    imp.phase = 'idle';
    alert('读取失败：' + (e && e.message || e));
  }
  renderImport();
}

async function submitImport() {
  const rows = imp.rows.filter(r => r.checked && r.term.trim() && !r.exists);
  if (!rows.length) return alert('还没有勾选任何新词');
  // 把原文中的那句话作为例句保存，能翻译就一起翻译
  for (const [k, r] of rows.entries()) {
    r.ex = (r.context || '').replace(/…$/, '').trim();
    if (r.ex && trReady()) {
      imp.phase = 'reading';
      imp.progress = `正在翻译例句 ${k + 1} / ${rows.length}…`;
      renderImport();
      r.exZh = (await trText(r.ex)) || '';
    }
  }
  const c = state.custom;
  let doc = c.docs.find(d => d.id === imp.doc.id);
  if (!doc) {
    doc = { id: imp.doc.id, title: imp.doc.title.trim() || imp.doc.file, doi: imp.doc.doi, date: Date.now() };
    c.docs.unshift(doc);
  } else {
    doc.title = imp.doc.title.trim() || doc.title;
  }
  let added = 0, merged = 0;
  for (const r of rows) {
    const en = displayOf(r);
    const old = c.words[en];
    if (old) {
      if (!old.docs.includes(doc.id)) old.docs.push(doc.id);
      old.count = Math.max(old.count || 0, r.count);
      merged++;
    } else {
      c.words[en] = { zh: r.zh.trim(), src: r.zh.trim() ? r.src : '', abbr: r.abbr, docs: [doc.id], count: r.count, ex: r.ex || '', exZh: r.exZh || '', updatedAt: Date.now() };
      added++;
    }
  }
  save();
  rebuildWords();
  deck = null; rv = null;
  refreshMeta();
  const glossed = rows.filter(r => r.zh.trim()).length;
  imp.result = { added, merged, glossed, total: rows.length, cat: docCat(doc) };
  imp.phase = 'done';
  renderImport();
}

function deleteDoc(id) {
  const c = state.custom;
  const doc = c.docs.find(d => d.id === id);
  if (!doc || !confirm(`删除文献「${doc.title}」？只来自这篇文献的词会一并从词库删除（学习记录保留）。`)) return;
  c.docs = c.docs.filter(d => d.id !== id);
  for (const [en, w] of Object.entries(c.words)) {
    w.docs = w.docs.filter(x => x !== id);
    if (!w.docs.length) delete c.words[en];
  }
  save(); rebuildWords(); deck = null; rv = null; refreshMeta(); renderImport();
}

function renderImport() {
  const area = $('#importArea');
  if (!area) return;
  const docs = state.custom.docs;
  const wordCount = id => Object.values(state.custom.words).filter(w => w.docs.includes(id)).length;
  const docsHTML = `<div class="panel"><h2>我导入的文献（${docs.length}）</h2>
    ${docs.length ? `<ul class="docs">${docs.map(d => `<li><div><b>${esc(d.title)}</b>
      <div class="muted small">${wordCount(d.id)} 个词 · ${new Date(d.date).toLocaleDateString()}${d.doi ? ' · ' + esc(d.doi) : ''}</div></div>
      <button class="tag" data-deldoc="${esc(d.id)}">删除</button></li>`).join('')}</ul>` : '<p class="muted">还没有导入过文献。</p>'}</div>`;

  if (imp.phase === 'review') {
    const rows = imp.rows.map((r, i) => [r, i]).filter(([r]) =>
      imp.filter === 'all' || (imp.filter === 'new' ? !r.exists : imp.filter === 'checked' ? r.checked : !r.zh.trim()));
    const n = imp.rows.filter(r => r.checked && !r.exists).length;
    const missing = imp.rows.filter(r => !r.exists && !r.zh.trim()).length;
    area.innerHTML = `
      <div class="panel">
        <label class="field">论文标题<input data-doc="title" value="${esc(imp.doc.title)}" maxlength="300"></label>
        <p class="muted small">${esc(imp.doc.file)} · ${imp.doc.pages} 页${imp.doc.doi ? ' · DOI ' + esc(imp.doc.doi) : ''} · 识别出 ${imp.rows.length} 个候选词，
          释义已自动填好（可直接修改）${missing ? `，${missing} 个没找到释义` : ''}</p>
      </div>
      <div class="toolbar">
        <select id="impFilter">
          <option value="all" ${imp.filter === 'all' ? 'selected' : ''}>全部候选（${imp.rows.length}）</option>
          <option value="new" ${imp.filter === 'new' ? 'selected' : ''}>只看词库里没有的</option>
          <option value="checked" ${imp.filter === 'checked' ? 'selected' : ''}>只看已勾选（${n}）</option>
          <option value="missing" ${imp.filter === 'missing' ? 'selected' : ''}>只看没有释义的（${missing}）</option>
        </select>
        <button class="ghost" id="impAll">全选</button>
        <button class="ghost" id="impNone">全不选</button>
      </div>
      <div class="table-wrap"><table class="cands">
        <thead><tr><th></th><th>术语</th><th>中文释义（自动）</th><th>来源</th><th>次数</th><th class="ctx">原文中的一句</th></tr></thead>
        <tbody>${rows.map(([r, i]) => `
          <tr class="${r.checked ? '' : 'off'} ${r.exists ? 'exists' : ''}">
            <td><input type="checkbox" data-row="${i}" data-field="checked" ${r.checked ? 'checked' : ''} ${r.exists ? 'disabled' : ''}></td>
            <td><input class="term-input" data-row="${i}" data-field="term" value="${esc(r.term)}" maxlength="120">
              ${r.abbr ? `<span class="muted small">(${esc(r.abbr)})</span>` : ''}
              ${r.exists ? `<span class="pill">${r.exists === 'builtin' ? '内置词库已有' : '已导入过'}</span>` : `<span class="muted small">${KIND_NAME[r.kind]}</span>`}</td>
            <td><input class="zh-input ${r.zh ? '' : 'empty'}" data-row="${i}" data-field="zh" value="${esc(r.zh)}" placeholder="没找到，可手动填" maxlength="200"></td>
            <td class="small src-${r.src || 'none'}">${SRC_NAME[r.src]}</td>
            <td class="num">${r.count}</td>
            <td class="ctx">${esc(r.context)}</td>
          </tr>`).join('')}</tbody>
      </table></div>
      <p class="muted small">“逐词拼接”是把每个词的意思拼起来，仅供参考，这类词不会出测验题；改过的释义会标为“我的释义”。</p>
      <div class="submit-bar">
        <button class="ghost" id="impCancel">取消</button>
        <button class="primary" id="impSubmit" ${n ? '' : 'disabled'}>加入词库（${n} 个）</button>
      </div>`;
    return;
  }

  const r = imp.result;
  area.innerHTML = `
    <div class="drop" id="dropZone">
      ${imp.phase === 'reading' ? `<div class="spinner"></div><p>${esc(imp.progress)}</p>` : `
        ${imp.phase === 'done' && r ? `<div class="feedback ok">已加入词库：新增 ${r.added} 个词${r.merged ? `，${r.merged} 个原来就有` : ''}；
          其中 ${r.glossed} 个自动配好了释义${r.total - r.glossed ? `，${r.total - r.glossed} 个没有释义` : ''}。
          <div class="row-btns" style="margin-top:10px"><button class="primary" data-gocat="${esc(r.cat)}">去复习这些词</button></div></div>` : ''}
        <p class="drop-title">把论文 PDF 拖到这里，或</p>
        <label class="primary file-btn">选择 PDF 文件<input type="file" id="pdfInput" accept=".pdf,application/pdf"></label>
        <p class="muted small">全程在本机处理，不上传。会自动识别专业术语并配中文释义：<br>
          先查内置词库，再查离线词典，词典查不到的词组用浏览器自动翻译，例句也会一起翻译。扫描版（图片）PDF 暂不支持。</p>
        ${trBanner()}`}
    </div>
    ${docsHTML}`;
}

function trBanner() {
  if (trReady()) return '<p class="tr-banner ok">🌐 自动翻译已开启</p>';
  if (TR.state === 'available' && state.trOff) return '<p class="tr-banner">🌐 自动翻译已关闭，词典查不到的词组会用逐词拼接。<button class="link" id="trToggle">开启</button></p>';
  if (TR.state === 'downloadable') return '<p class="tr-banner">🌐 开启自动翻译后，词组和例句能翻译得更准确（首次需下载翻译模型，之后离线可用）。<button class="primary" id="trToggle">开启自动翻译</button></p>';
  if (TR.state === 'downloading') return `<p class="tr-banner">🌐 正在下载翻译模型… ${Math.round(TR.progress * 100)}%</p>`;
  if (TR.state === 'unsupported') return '<p class="tr-banner">🌐 当前浏览器不支持自动翻译，词组会用逐词拼接。用新版 Chrome 打开可以自动翻译。</p>';
  return '';
}

// ---------- 事件 ----------
document.addEventListener('change', e => {
  if (e.target.id === 'pdfInput') { handleFile(e.target.files[0]); e.target.value = ''; }
  else if (e.target.id === 'impFilter') { imp.filter = e.target.value; renderImport(); }
  else if (e.target.dataset.field === 'checked') { imp.rows[+e.target.dataset.row].checked = e.target.checked; renderImport(); }
});
document.addEventListener('input', e => {
  const d = e.target.dataset;
  if (d.doc === 'title') imp.doc.title = e.target.value;
  else if (d.field === 'term') imp.rows[+d.row].term = e.target.value;
  else if (d.field === 'zh') {
    const r = imp.rows[+d.row];
    r.zh = e.target.value;
    r.src = r.zh.trim() ? 'mine' : '';
    e.target.classList.toggle('empty', !r.zh.trim());
  }
});
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'impSubmit') submitImport();
  else if (b.id === 'impCancel') { imp.phase = 'idle'; renderImport(); }
  else if (b.id === 'impAll' || b.id === 'impNone') {
    const v = b.id === 'impAll';
    for (const r of imp.rows) {
      if (r.exists) continue;
      if (imp.filter === 'all' || (imp.filter === 'new') || (imp.filter === 'checked' && r.checked) || (imp.filter === 'missing' && !r.zh.trim())) r.checked = v;
    }
    renderImport();
  } else if (b.dataset.deldoc) deleteDoc(b.dataset.deldoc);
  else if (b.dataset.gocat) { state.cat = b.dataset.gocat; save(); rv = null; refreshMeta(); showTab('review'); }
});
// 拖文件到页面任何地方都不要让浏览器直接打开它；只有拖到导入区才处理
document.addEventListener('dragover', e => {
  e.preventDefault();
  const zone = $('#dropZone');
  if (zone) zone.classList.toggle('over', !!e.target.closest('#dropZone'));
});
document.addEventListener('dragleave', e => { if (e.target.closest('#dropZone')) $('#dropZone').classList.remove('over'); });
document.addEventListener('drop', e => {
  e.preventDefault();
  if (!e.target.closest('#dropZone')) return;
  handleFile(e.dataTransfer.files[0]);
});

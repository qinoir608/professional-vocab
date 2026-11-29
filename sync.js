// ===== 电脑 ⇄ 手机 进度同步（不需要服务器）=====
// 一台设备生成“同步码”（或同步文件），在另一台设备粘贴导入。导入是“合并”：
// 每个词以最近一次学习的那台设备为准；导入的文献和词两边合并；所有词书一起同步。
// 依赖 app.js 里的 BOOKS / BOOK_ID / KEY / state / save / rebuildWords / refreshMeta / render / esc / $

const SYNC_PREFIX_GZ = 'VOCAB1:';  // gzip + base64url
const SYNC_PREFIX_RAW = 'VOCAB0:'; // 浏览器不支持压缩时：base64url

// ---------- 读写各本词书的数据 ----------
function readBookState(id) {
  if (id === BOOK_ID) return state;
  try { return JSON.parse(localStorage.getItem(BOOKS[id].key)) || {}; } catch { return {}; }
}
function writeBookState(id, s) {
  if (id === BOOK_ID) { Object.assign(state, s); save(); return; }
  localStorage.setItem(BOOKS[id].key, JSON.stringify(s));
}
const hasData = s => s && (Object.keys(s.srs || {}).length || Object.keys(s.status || {}).length
  || Object.keys(s.mistakes || {}).length || Object.keys(s.favs || {}).length || Object.keys(s.notes || {}).length || (s.custom && s.custom.docs && s.custom.docs.length));

/** 要同步的内容：学习记录 + 导入的词（不含翻译缓存、每日计数等本机设置） */
function buildPayload() {
  const books = {};
  for (const id of Object.keys(BOOKS)) {
    const s = readBookState(id);
    if (!hasData(s)) continue;
    books[id] = { status: s.status || {}, mistakes: s.mistakes || {}, srs: s.srs || {}, touched: s.touched || {}, favs: s.favs || {}, notes: s.notes || {}, custom: s.custom || { docs: [], words: {} } };
  }
  const checkin = typeof ckExport === 'function' ? ckExport() : undefined;
  return { app: 'professional-vocab', v: 2, at: Date.now(), books, checkin };
}

// ---------- 编码 / 解码 ----------
const toB64url = bytes => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = s => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
};
async function streamBytes(stream) { return new Uint8Array(await new Response(stream).arrayBuffer()); }

async function encodeSync(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if ('CompressionStream' in window) {
    const gz = await streamBytes(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip')));
    return SYNC_PREFIX_GZ + toB64url(gz);
  }
  return SYNC_PREFIX_RAW + toB64url(raw);
}
async function decodeSync(text) {
  const t = text.trim().replace(/\s+/g, '');
  let json;
  try {
    json = await decodeText(t);
  } catch (e) {
    if (e && e.friendly) throw e;
    throw new Error('同步码不完整或已损坏，请回到原来的设备重新生成，并完整复制');
  }
  let p;
  try { p = JSON.parse(json); } catch { throw new Error('同步码不完整或已损坏，请回到原来的设备重新生成，并完整复制'); }
  return normalizePayload(p);
}
const friendly = msg => Object.assign(new Error(msg), { friendly: true });
async function decodeText(t) {
  let json;
  if (t.startsWith(SYNC_PREFIX_GZ)) {
    if (!('DecompressionStream' in window)) throw friendly('这个浏览器太旧，无法读取同步码，请改用同步文件');
    const bytes = fromB64url(t.slice(SYNC_PREFIX_GZ.length));
    json = new TextDecoder().decode(await streamBytes(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))));
  } else if (t.startsWith(SYNC_PREFIX_RAW)) {
    json = new TextDecoder().decode(fromB64url(t.slice(SYNC_PREFIX_RAW.length)));
  } else if (t.startsWith('{')) {
    json = t; // 同步文件 / 旧版“导出进度”文件的内容
  } else {
    throw friendly('看起来不是同步码。同步码以 VOCAB1: 开头，请完整复制');
  }
  return json;
}
/** 兼容旧版“导出进度”文件（只有当前词书，没有 books 字段） */
function normalizePayload(p) {
  if (p && p.books && typeof p.books === 'object') return p;
  if (p && (p.status || p.srs || p.mistakes)) return { v: 1, books: { [BOOK_ID]: p } };
  throw new Error('内容格式不对，无法导入');
}

// ---------- 合并 ----------
function mergeBook(L, R) {
  L.status = L.status || {}; L.mistakes = L.mistakes || {}; L.srs = L.srs || {}; L.touched = L.touched || {};
  L.custom = L.custom || { docs: [], words: {} };
  const rs = R.status || {}, rm = R.mistakes || {}, rsrs = R.srs || {}, rt = R.touched || {};
  const words = new Set([...Object.keys(L.srs), ...Object.keys(rsrs), ...Object.keys(L.status), ...Object.keys(rs),
    ...Object.keys(L.mistakes), ...Object.keys(rm)]);
  let fromOther = 0;
  for (const w of words) {
    const tl = L.touched[w] || 0, tr = rt[w] || 0;
    let useR;
    if (tl || tr) useR = tr > tl;
    else { // 旧数据没有时间：取复习等级更高的，一样高取下次复习更晚的
      const bl = (L.srs[w] && L.srs[w].box) || 0, br = (rsrs[w] && rsrs[w].box) || 0;
      useR = br > bl || (br === bl && ((rsrs[w] && rsrs[w].due) || 0) > ((L.srs[w] && L.srs[w].due) || 0))
        || (!L.status[w] && !!rs[w]) || (!L.mistakes[w] && !!rm[w] && !L.srs[w]);
    }
    if (!useR) continue;
    const before = JSON.stringify([L.srs[w], L.status[w], L.mistakes[w]]);
    for (const [dst, src] of [[L.srs, rsrs], [L.status, rs], [L.mistakes, rm]]) {
      if (src[w] !== undefined) dst[w] = src[w]; else delete dst[w];
    }
    if (tr) L.touched[w] = tr;
    if (JSON.stringify([L.srs[w], L.status[w], L.mistakes[w]]) !== before) fromOther++;
  }
  // 收藏：同一个词以较新的那次收藏/取消为准
  L.favs = L.favs || {};
  let favChanged = 0;
  for (const [en, f] of Object.entries(R.favs || {})) {
    if (!f || typeof f.t !== 'number') continue;
    const lf = L.favs[en];
    if (!lf || f.t > lf.t) { if (!lf || lf.on !== f.on) favChanged++; L.favs[en] = { on: f.on ? 1 : 0, t: f.t }; }
  }
  // 笔记：同一个词以较新编辑的为准（删除也会同步）
  L.notes = L.notes || {};
  let noteChanged = 0;
  for (const [en, nt] of Object.entries(R.notes || {})) {
    if (!nt || typeof nt.t !== 'number' || typeof nt.text !== 'string') continue;
    const ln = L.notes[en];
    if (!ln || nt.t > ln.t) { if (!ln || ln.text !== nt.text) noteChanged++; L.notes[en] = { text: nt.text.slice(0, 1000), t: nt.t }; }
  }
  // 导入的文献和词：两边合并；同一个词以较新改动的释义为准，来源文献取并集
  const rc = R.custom || { docs: [], words: {} };
  let wordsAdded = 0;
  for (const d of rc.docs || []) if (!L.custom.docs.some(x => x.id === d.id)) L.custom.docs.push(d);
  for (const [en, rw] of Object.entries(rc.words || {})) {
    const lw = L.custom.words[en];
    if (!lw) { L.custom.words[en] = rw; wordsAdded++; continue; }
    const docs = [...new Set([...(lw.docs || []), ...(rw.docs || [])])];
    // 二维码不携带例句，较新的一方没有例句时保留本机的
    if ((rw.updatedAt || 0) > (lw.updatedAt || 0)) L.custom.words[en] = { ...lw, ...rw, ex: rw.ex || lw.ex || '', exZh: rw.exZh || lw.exZh || '', docs };
    else lw.docs = docs;
  }
  return { fromOther, wordsAdded, favChanged, noteChanged };
}

async function importSync(text) {
  return importPayload(await decodeSync(text));
}
function importPayload(p) {
  const report = [];
  if (p.checkin && typeof ckMerge === 'function') {
    const n = ckMerge(p.checkin);
    report.push(n ? '打卡记录：已合并另一台设备的学习天数' : '打卡记录：没有新内容');
  }
  for (const [id, R] of Object.entries(p.books)) {
    if (!BOOKS[id]) { report.push(`跳过未知词书「${id}」`); continue; }
    const L = readBookState(id);
    const r = mergeBook(L, R);
    writeBookState(id, L);
    report.push(`${BOOKS[id].title}：更新了 ${r.fromOther} 个词的进度${r.wordsAdded ? `，新增 ${r.wordsAdded} 个导入的词` : ''}${r.favChanged ? `，收藏变动 ${r.favChanged} 个` : ''}${r.noteChanged ? `，笔记更新 ${r.noteChanged} 条` : ''}`);
  }
  rebuildWords();
  deck = null; rv = null; quiz = null;
  refreshMeta();
  render();
  return report;
}

// ---------- 面板 ----------
const sy = { open: false, code: '', msg: '', err: '' };
function openSync() { sy.open = true; sy.code = ''; sy.msg = ''; sy.err = ''; renderSync(); }
function closeSync() { sy.open = false; renderSync(); }

function bookSummary() {
  return Object.keys(BOOKS).map(id => {
    const s = readBookState(id);
    const n = Object.keys(s.srs || {}).length, c = Object.keys((s.custom && s.custom.words) || {}).length;
    return `${BOOKS[id].title}：复习中 ${n} 词${c ? `，导入 ${c} 词` : ''}`;
  }).join('；');
}

function renderSync() {
  let box = $('#syncPanel');
  if (!sy.open) { if (box) box.remove(); document.body.classList.remove('modal-open'); return; }
  if (!box) {
    box = document.createElement('div');
    box.id = 'syncPanel';
    box.className = 'modal';
    document.body.appendChild(box);
  }
  document.body.classList.add('modal-open');
  box.innerHTML = `<div class="modal-card" role="dialog" aria-labelledby="syncTitle">
    <div class="modal-head"><h2 id="syncTitle">同步进度（电脑 ⇄ 手机）</h2><button class="icon" id="syncClose" title="关闭">✕</button></div>
    <p class="muted small">本机：${esc(bookSummary())}</p>

    <section class="sync-step">
      <h3>发送：把这台设备的进度给另一台</h3>
      <div class="row-btns left">
        <button class="primary" id="qrShow">显示同步二维码</button>
        <button class="ghost" id="syncMake">复制同步码</button>
        <button class="ghost" id="syncFile">下载同步文件</button>
      </div>
      <div id="qrArea"></div>
      ${sy.code ? `<textarea id="syncOut" class="sync-text" readonly>${esc(sy.code)}</textarea>
        <p class="muted small">共 ${sy.code.length} 个字符，可以用微信“文件传输助手”发给另一台设备。如果没有自动复制，请长按文本框全选复制。</p>` : ''}
    </section>

    <section class="sync-step">
      <h3>接收：导入另一台设备的进度</h3>
      <p class="muted small">导入是合并，不会清空这台设备的进度：每个词以最近学习的那台设备为准。所有词书一起同步。</p>
      <div class="row-btns left">
        <button class="primary" id="qrScan">📷 扫码导入</button>
      </div>
      <div id="scanArea"></div>
      <details class="sync-more">
        <summary>粘贴同步码 / 选择同步文件</summary>
        <textarea id="syncIn" class="sync-text" placeholder="在这里粘贴同步码（VOCAB1: 开头）"></textarea>
        <div class="row-btns left">
          <button class="primary" id="syncImport">导入并合并</button>
          <label class="ghost file-btn">选择同步文件<input type="file" id="syncFileIn" accept=".json,application/json,text/plain"></label>
        </div>
      </details>
    </section>
    ${sy.msg ? `<div class="feedback ok">${sy.msg}</div>` : ''}
    ${sy.err ? `<div class="feedback no">${esc(sy.err)}</div>` : ''}
    <p class="muted small">提示：删除文献、重置进度不会同步到另一台设备。两台设备都学习后，记得来回各同步一次。</p>
  </div>`;
  if (typeof renderQrArea === 'function') renderQrArea();
}

async function makeCode() {
  sy.err = ''; sy.msg = '';
  try {
    sy.code = await encodeSync(buildPayload());
    renderSync();
    let copied = false;
    try { await navigator.clipboard.writeText(sy.code); copied = true; } catch { /* 下面改为选中文本 */ }
    const ta = $('#syncOut');
    if (ta) { ta.focus(); ta.select(); }
    sy.msg = copied ? '同步码已复制，去另一台设备粘贴吧。' : '请长按文本框全选，手动复制同步码。';
  } catch (e) {
    sy.err = '生成失败：' + (e && e.message || e);
  }
  renderSync();
  const ta = $('#syncOut');
  if (ta) ta.select();
}
function downloadFile() {
  const blob = new Blob([JSON.stringify(buildPayload())], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `词汇同步-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function doImport(text) {
  sy.err = ''; sy.msg = '';
  if (!text || !text.trim()) { sy.err = '请先粘贴同步码，或选择同步文件'; return renderSync(); }
  try {
    const report = await importSync(text);
    sy.msg = '导入完成。<br>' + report.map(esc).join('<br>');
  } catch (e) {
    sy.err = '导入失败：' + (e && e.message || e);
  }
  renderSync();
}

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (e.target.id === 'syncPanel') return closeSync(); // 点遮罩关闭
  if (!b) return;
  if (b.id === 'syncOpen') openSync();
  else if (b.id === 'syncClose') closeSync();
  else if (b.id === 'syncMake') makeCode();
  else if (b.id === 'syncFile') downloadFile();
  else if (b.id === 'syncImport') doImport(($('#syncIn') || {}).value);
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'syncFileIn') return;
  const f = e.target.files[0];
  e.target.value = '';
  if (f) doImport(await f.text());
});
document.addEventListener('keydown', e => { if (sy.open && e.key === 'Escape') closeSync(); });

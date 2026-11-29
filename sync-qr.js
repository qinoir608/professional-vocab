// ===== 同步二维码：一台设备显示，另一台扫码导入 =====
// 二维码内容是一个网址：https://…/professional-vocab/#s=总张数.第几张.批次.数据
//  - 用手机相机/微信扫：打开网站后自动收下这一张，收齐自动导入
//  - 用网站里的“📷 扫码导入”：在同一个浏览器里连续识别轮播的多张二维码，收齐自动导入
// 为了让二维码尽量少：内置词用序号代替英文，时间用分钟数，导入的词不带例句（同步码/同步文件仍然完整）
// 依赖 sync.js（buildPayload / importPayload / renderSync / sy / friendly / toB64url / fromB64url / streamBytes）
// 和 import.js（loadScript）

const PUBLIC_URL = 'https://qinoir608.github.io/professional-vocab/';
const QR_CHUNK = 480;          // 每张二维码携带的数据字符数（太密的二维码在屏幕上不好扫）
const QR_INTERVAL = 900;       // 多张时的轮播间隔（毫秒）
const QR_PARTS_KEY = 'vocab-qr-parts';
const siteUrl = () => (/^https?:$/.test(location.protocol) ? location.origin + location.pathname : PUBLIC_URL);

// ---------- 紧凑格式 ----------
function bookWordList(id) {
  const seen = new Set(), list = [];
  for (const arr of Object.values(BOOKS[id].data)) for (const [en] of arr) if (!seen.has(en)) { seen.add(en); list.push(en); }
  return list;
}
function fingerprint(list) {
  let h = 5381;
  for (const w of list) for (let i = 0; i < w.length; i++) h = ((h * 33) ^ w.charCodeAt(i)) >>> 0;
  return list.length.toString(36) + '-' + h.toString(36);
}
const b36 = n => Math.round(n).toString(36);
const p36 = s => (s === '' || s === undefined ? null : parseInt(s, 36));

function compactPayload() {
  const full = buildPayload();
  const b = {};
  for (const [id, s] of Object.entries(full.books)) {
    const list = bookWordList(id), idx = new Map(list.map((w, i) => [w, i]));
    const keys = [...new Set([...Object.keys(s.srs), ...Object.keys(s.status), ...Object.keys(s.mistakes), ...Object.keys(s.touched)])];
    const times = [];
    for (const k of keys) { if (s.srs[k] && s.srs[k].due) times.push(s.srs[k].due); if (s.touched[k]) times.push(s.touched[k]); }
    const base = times.length ? Math.floor(Math.min(...times) / 60000) : 0;
    const enc = k => {
      const r = s.srs[k], st = s.status[k], m = s.mistakes[k], t = s.touched[k];
      return [r ? b36(r.box) : '', st === 'known' ? '1' : st === 'unknown' ? '2' : '', m ? b36(m) : '',
        r && r.due ? b36(r.due / 60000 - base) : '', t ? b36(t / 60000 - base) : ''].join('.');
    };
    const w = [], x = [];
    for (const k of keys) { if (idx.has(k)) w.push(b36(idx.get(k)) + '.' + enc(k)); else x.push([k, enc(k)]); }
    const docs = (s.custom && s.custom.docs) || [];
    const dIdx = new Map(docs.map((d, i) => [d.id, i]));
    const c = {
      d: docs.map(d => [d.id, d.title || '', d.doi || '', b36((d.date || 0) / 60000)]),
      w: Object.entries((s.custom && s.custom.words) || {}).map(([en, cw]) => [en, cw.zh || '', cw.src || '', cw.abbr || '',
        (cw.docs || []).map(id => (dIdx.has(id) ? dIdx.get(id) : -1)).filter(i => i >= 0), cw.count || 0, b36((cw.updatedAt || 0) / 60000)]),
    };
    // 收藏：[序号或英文, 是否收藏, 改动时间（分钟）]
    const fv = Object.entries(s.favs || {}).map(([k, f]) => [idx.has(k) ? idx.get(k) : k, f.on ? 1 : 0, b36(f.t / 60000)]);
    // 笔记：[序号或英文, 内容, 改动时间（分钟）]
    const nt = Object.entries(s.notes || {}).map(([k, n]) => [idx.has(k) ? idx.get(k) : k, n.text || '', b36(n.t / 60000)]);
    b[id] = { f: fingerprint(list), t: base, w: w.join(';'), x, c, fv, nt };
  }
  return { v: 3, b, k: typeof ckExport === 'function' ? ckExport(60) : undefined };
}

function expandPayload(p) {
  const books = {};
  for (const [id, cb] of Object.entries(p.b || {})) {
    if (!BOOKS[id]) continue;
    const list = bookWordList(id);
    if (cb.w && cb.f !== fingerprint(list)) {
      throw friendly(`两台设备上「${BOOKS[id].title}」的词库版本不一样。请先在两台设备上都刷新网页，再重新同步。`);
    }
    const s = { status: {}, mistakes: {}, srs: {}, touched: {}, custom: { docs: [], words: {} } };
    const put = (k, e) => {
      const [box, st, m, due, t] = e.split('.');
      if (box !== '') s.srs[k] = { box: p36(box), due: due === '' ? null : (p36(due) + cb.t) * 60000 };
      if (st === '1') s.status[k] = 'known'; else if (st === '2') s.status[k] = 'unknown';
      if (m) s.mistakes[k] = p36(m);
      if (t) s.touched[k] = (p36(t) + cb.t) * 60000;
    };
    if (cb.w) for (const row of cb.w.split(';')) {
      const i = row.indexOf('.');
      const k = list[p36(row.slice(0, i))];
      if (k) put(k, row.slice(i + 1));
    }
    for (const [k, e] of cb.x || []) put(k, e);
    const docs = ((cb.c && cb.c.d) || []).map(([did, title, doi, date]) => ({ id: did, title, doi: doi || null, date: p36(date) * 60000 }));
    s.custom.docs = docs;
    for (const [en, zh, src, abbr, di, count, upd] of (cb.c && cb.c.w) || []) {
      s.custom.words[en] = { zh, src, abbr: abbr || null, docs: di.map(i => docs[i] && docs[i].id).filter(Boolean), count, updatedAt: p36(upd) * 60000, ex: '', exZh: '' };
    }
    s.favs = {};
    for (const [k, on, t] of cb.fv || []) {
      const en = typeof k === 'number' ? list[k] : k;
      if (en) s.favs[en] = { on, t: p36(t) * 60000 };
    }
    s.notes = {};
    for (const [k, text, t] of cb.nt || []) {
      const en = typeof k === 'number' ? list[k] : k;
      if (en) s.notes[en] = { text: String(text), t: p36(t) * 60000 };
    }
    books[id] = s;
  }
  return { v: 3, books, checkin: p.k };
}

async function encodeCompact() {
  const raw = new TextEncoder().encode(JSON.stringify(compactPayload()));
  if ('CompressionStream' in window) {
    return 'g' + toB64url(await streamBytes(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))));
  }
  return 'r' + toB64url(raw);
}
async function decodeCompact(data) {
  try {
    let bytes = fromB64url(data.slice(1));
    if (data[0] === 'g') {
      if (!('DecompressionStream' in window)) throw friendly('这个浏览器太旧，无法读取同步二维码，请改用同步码');
      bytes = await streamBytes(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')));
    } else if (data[0] !== 'r') throw new Error('bad');
    return expandPayload(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (e) {
    if (e && e.friendly) throw e;
    throw friendly('二维码内容不完整，请重新扫描');
  }
}

/** 解析一张二维码的内容 */
function parsePart(text) {
  const at = String(text || '').indexOf('#s=');
  if (at < 0) return null;
  const m = text.slice(at + 3).match(/^(\d+)\.(\d+)\.([a-z0-9]+)\.([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  const n = +m[1], i = +m[2];
  if (!n || i >= n) return null;
  return { n, i, sid: m[3], chunk: m[4] };
}
const assemble = parts => Array.from({ length: Object.keys(parts).length }, (_, i) => parts[i]).join('');

async function finishParts(data) {
  sy.err = ''; sy.msg = '';
  try {
    const report = importPayload(await decodeCompact(data));
    sy.msg = '扫码导入完成。<br>' + report.map(esc).join('<br>');
  } catch (e) {
    sy.err = '导入失败：' + (e && e.message || e);
  }
  renderSync();
}

// ---------- 显示二维码 ----------
const qr = { parts: [], i: 0, timer: 0, paused: false };
async function showQr() {
  sy.err = ''; sy.msg = '';
  try {
    await loadScript('lib/qrcode.js');
    const data = await encodeCompact();
    const n = Math.max(1, Math.ceil(data.length / QR_CHUNK));
    const sid = Math.random().toString(36).slice(2, 6);
    qr.parts = Array.from({ length: n }, (_, i) => `${siteUrl()}#s=${n}.${i}.${sid}.${data.slice(i * QR_CHUNK, (i + 1) * QR_CHUNK)}`);
    qr.i = 0;
    qr.paused = false;
    startCycle();
  } catch (e) {
    sy.err = '生成二维码失败：' + (e && e.message || e);
  }
  renderSync();
}
function startCycle() {
  stopCycle();
  if (qr.parts.length > 1) qr.timer = setInterval(() => { if (!qr.paused) { qr.i = (qr.i + 1) % qr.parts.length; drawCurrent(); } }, QR_INTERVAL);
}
function stopCycle() { clearInterval(qr.timer); qr.timer = 0; }

function drawQr(canvas, text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount(), quiet = 4;
  const scale = Math.max(2, Math.floor(canvas.width / (n + quiet * 2)));
  const size = scale * (n + quiet * 2);
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
}
function drawCurrent() {
  const cv = $('#qrCanvas');
  if (!cv || !qr.parts.length) return;
  cv.width = 720;
  drawQr(cv, qr.parts[qr.i]);
  const label = $('#qrLabel');
  if (label) label.textContent = qr.parts.length > 1 ? `第 ${qr.i + 1} / ${qr.parts.length} 张（自动轮播）` : '只有 1 张';
}

function renderQrArea() {
  const area = $('#qrArea');
  if (!area || !qr.parts.length) return;
  const many = qr.parts.length > 1;
  area.innerHTML = `<div class="qr-box">
      <canvas id="qrCanvas" width="720" height="720" aria-label="同步二维码"></canvas>
      <div class="qr-meta">
        <b id="qrLabel"></b>
        ${many ? `<div class="row-btns left qr-ctrl">
          <button class="ghost" id="qrPrev">上一张</button>
          <button class="ghost" id="qrPause">${qr.paused ? '继续轮播' : '暂停'}</button>
          <button class="ghost" id="qrNext">下一张</button></div>` : ''}
        <p class="muted small">在另一台设备上打开本网站 →“同步进度”→“📷 扫码导入”，对准这里${many ? '，几秒内会自动扫完所有二维码' : ''}。<br>
          也可以直接用手机相机或微信扫码${many ? `（需要把 ${qr.parts.length} 张都扫一遍）` : ''}，会自动打开网站并导入；
          注意要在你平时学习用的那个浏览器里打开，进度才会存到一起。</p>
        <p class="muted small">二维码不带导入词的例句；需要完整同步时请用同步码或同步文件。</p>
      </div>
    </div>`;
  drawCurrent();
}

// ---------- 页面内扫码 ----------
const sc = { stream: null, timer: 0, parts: {}, n: 0, sid: '', detector: null, canvas: null };
async function startScan() {
  const area = $('#scanArea');
  if (!area) return;
  sy.err = ''; sy.msg = '';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    area.innerHTML = '<p class="feedback no">这个浏览器不能打开摄像头。可以用手机自带相机直接扫二维码，或改用同步码。</p>';
    return;
  }
  area.innerHTML = '<p class="muted small">正在打开摄像头…</p>';
  try {
    sc.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
  } catch (e) {
    area.innerHTML = `<p class="feedback no">无法打开摄像头（${esc(e && e.name === 'NotAllowedError' ? '没有允许使用相机' : (e && e.message) || e)}）。
      请在浏览器设置里允许本网站使用相机；也可以用手机自带相机直接扫二维码，或改用同步码。</p>`;
    return;
  }
  // 之前用相机扫到过一部分（网址方式），接着用
  let buf = null;
  try { buf = JSON.parse(localStorage.getItem(QR_PARTS_KEY)); } catch { /* 忽略 */ }
  if (buf && buf.sid) { sc.sid = buf.sid; sc.n = buf.n; sc.parts = { ...buf.parts }; } else { sc.parts = {}; sc.n = 0; sc.sid = ''; }
  area.innerHTML = `<div class="scan-box"><video id="scanVideo" playsinline muted></video>
    <p id="scanStatus" class="scan-status">把另一台设备上的二维码放进画面里…</p>
    <button class="ghost" id="scanStop">停止扫码</button></div>`;
  const video = $('#scanVideo');
  video.srcObject = sc.stream;
  try { await video.play(); } catch { /* 部分浏览器需要用户再点一下 */ }
  sc.detector = null;
  if ('BarcodeDetector' in window) {
    try {
      const formats = await BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) sc.detector = new BarcodeDetector({ formats: ['qr_code'] });
    } catch { /* 用 jsQR */ }
  }
  if (!sc.detector) await loadScript('lib/jsqr.js');
  sc.canvas = document.createElement('canvas');
  sc.timer = setInterval(scanFrame, 150);
}
let scanBusy = false;
async function scanFrame() {
  const video = $('#scanVideo');
  if (!video || scanBusy || video.readyState < 2) return;
  scanBusy = true;
  try {
    let texts = [];
    if (sc.detector) {
      texts = (await sc.detector.detect(video)).map(r => r.rawValue);
    } else {
      const vw = video.videoWidth, vh = video.videoHeight;
      const k = Math.min(1, 800 / Math.max(vw, vh));
      const w = Math.round(vw * k), h = Math.round(vh * k);
      sc.canvas.width = w; sc.canvas.height = h;
      const g = sc.canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(video, 0, 0, w, h);
      const r = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
      if (r) texts = [r.data];
    }
    for (const t of texts) acceptScanned(t);
  } catch { /* 这一帧识别失败，继续下一帧 */ }
  scanBusy = false;
}
function acceptScanned(text) {
  const status = $('#scanStatus');
  const p = parsePart(text);
  if (!p) { if (status) status.textContent = '识别到的不是同步二维码，请对准“同步进度”里显示的二维码'; return; }
  if (p.sid !== sc.sid) { sc.sid = p.sid; sc.n = p.n; sc.parts = {}; }
  sc.parts[p.i] = p.chunk;
  const got = Object.keys(sc.parts).length;
  if (status) status.textContent = `已识别 ${got} / ${sc.n} 张${got < sc.n ? '，请保持对准…' : '，正在导入…'}`;
  if (got === sc.n) {
    const data = assemble(sc.parts);
    localStorage.removeItem(QR_PARTS_KEY);
    stopScan();
    finishParts(data);
  }
}
function stopScan() {
  clearInterval(sc.timer); sc.timer = 0;
  if (sc.stream) { sc.stream.getTracks().forEach(t => t.stop()); sc.stream = null; }
  const area = $('#scanArea');
  if (area && area.querySelector('video')) area.innerHTML = '';
}

// ---------- 用相机/微信扫码打开的网址 ----------
async function handleSyncHash() {
  const p = parsePart(location.hash);
  if (!location.hash.startsWith('#s=')) return;
  history.replaceState(null, '', location.pathname + location.search); // 收下后去掉网址里的数据
  if (!p) return;
  let buf = null;
  try { buf = JSON.parse(localStorage.getItem(QR_PARTS_KEY)); } catch { /* 忽略 */ }
  if (!buf || buf.sid !== p.sid) buf = { sid: p.sid, n: p.n, parts: {} };
  buf.parts[p.i] = p.chunk;
  const got = Object.keys(buf.parts).length;
  openSync();
  if (got === buf.n) {
    localStorage.removeItem(QR_PARTS_KEY);
    await finishParts(assemble(buf.parts));
  } else {
    localStorage.setItem(QR_PARTS_KEY, JSON.stringify(buf));
    sy.msg = `已收到第 ${p.i + 1} 张二维码，共 ${buf.n} 张，还差 ${buf.n - got} 张。<br>请继续用相机扫下一张；或者点下面的“📷 扫码导入”，一次扫完剩下的。`;
    renderSync();
    // 页面内扫码时接着用已经收到的部分
    sc.sid = buf.sid; sc.n = buf.n; sc.parts = { ...buf.parts };
  }
}

// ---------- 事件 ----------
const closeSyncBase = closeSync;
closeSync = function () { stopCycle(); stopScan(); qr.parts = []; closeSyncBase(); };

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'qrShow') showQr();
  else if (b.id === 'qrPrev') { qr.i = (qr.i - 1 + qr.parts.length) % qr.parts.length; drawCurrent(); }
  else if (b.id === 'qrNext') { qr.i = (qr.i + 1) % qr.parts.length; drawCurrent(); }
  else if (b.id === 'qrPause') { qr.paused = !qr.paused; b.textContent = qr.paused ? '继续轮播' : '暂停'; }
  else if (b.id === 'qrScan') { stopCycle(); qr.parts = []; const a = $('#qrArea'); if (a) a.innerHTML = ''; startScan(); }
  else if (b.id === 'scanStop') stopScan();
});
window.addEventListener('hashchange', handleSyncHash);
handleSyncHash();

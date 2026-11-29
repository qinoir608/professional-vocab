// ===== 单词发音：口音、语速、声音、在线真人发音、音标、自动朗读 =====
// 发音来源：
//   系统朗读：浏览器自带的语音合成（离线可用，音质看设备）
//   在线真人：有道词典的单词录音（需要联网，只发送要读的单词，失败时自动改用系统朗读）
// 设置按设备保存（不随同步码同步：两台设备的声音、喇叭不一样）。
// 依赖 app.js 里的 $ / esc / stripParens / tab / rv / deck / pos / render / renderReview / renderCard / TOUCH；import.js 里的 loadScript

const PRON_KEY = 'vocab-speech-v1';
const PRON_RATES = { slow: 0.65, normal: 0.9, fast: 1.1 };
let pron;
try { pron = JSON.parse(localStorage.getItem(PRON_KEY)) || {}; } catch { pron = {}; }
pron = {
  accent: pron.accent === 'uk' ? 'uk' : 'us',
  speed: PRON_RATES[pron.speed] ? pron.speed : 'normal',
  src: pron.src === 'online' ? 'online' : 'tts',
  voice: pron.voice || '',       // 选中的系统声音（voiceURI），空 = 自动挑最好的
  auto: pron.auto !== false,     // 复习、卡片出现新词时自动读一遍
  showPh: pron.showPh !== false, // 显示音标
};
const pronSave = () => { try { localStorage.setItem(PRON_KEY, JSON.stringify(pron)); } catch { /* 存不下也不影响 */ } };

// ---------- 系统声音 ----------
const HAS_TTS = 'speechSynthesis' in window;
let enVoices = [];
const accentLang = () => (pron.accent === 'uk' ? /en[-_]GB/i : /en[-_]US/i);
// 名字里带这些词的一般是神经网络语音，听起来更自然
const voiceScore = v => (/natural|neural|online|enhanced|premium|siri/i.test(v.name) ? 4 : 0)
  + (/google/i.test(v.name) ? 3 : 0) + (accentLang().test(v.lang) ? 10 : 0) + (v.localService ? 0 : 1);
function loadVoices() {
  if (!HAS_TTS) return;
  enVoices = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
  if ($('#pronPanel')) renderPron();
}
function pickVoice() {
  const chosen = enVoices.find(v => v.voiceURI === pron.voice);
  if (chosen) return chosen;
  return [...enVoices].sort((a, b) => voiceScore(b) - voiceScore(a))[0] || null;
}
if (HAS_TTS) {
  loadVoices();
  speechSynthesis.addEventListener ? speechSynthesis.addEventListener('voiceschanged', loadVoices) : (speechSynthesis.onvoiceschanged = loadVoices);
}

// ---------- 朗读 ----------
const cleanSay = text => stripParens(String(text || '')).replace(/[–—]/g, ' ').replace(/\s+/g, ' ').trim();
let lastSay = { text: '', t: 0 };
let audioEl = null;

function ttsSay(text, rate) {
  if (!HAS_TTS) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice();
  u.lang = v ? v.lang : (pron.accent === 'uk' ? 'en-GB' : 'en-US');
  if (v) u.voice = v;
  u.rate = rate;
  speechSynthesis.speak(u);
  return true;
}

function onlineSay(text, rate, fallback) {
  if (!audioEl) audioEl = new Audio();
  audioEl.pause();
  audioEl.onerror = () => { pronOnlineFailed = true; fallback(); };
  audioEl.src = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=${pron.accent === 'uk' ? 1 : 2}`;
  audioEl.playbackRate = Math.max(0.5, rate / PRON_RATES.normal);
  audioEl.preservesPitch = true;
  audioEl.play().catch(err => { if (err.name !== 'AbortError') { pronOnlineFailed = true; fallback(); } });
}
let pronOnlineFailed = false;

/** 读单词或词组。连续点同一个词两下（1.5 秒内）放慢速度读 */
function speak(text, opts = {}) {
  const t = cleanSay(text);
  if (!t) return;
  const now = Date.now();
  const slow = opts.slow || (!opts.auto && lastSay.text === t && now - lastSay.t < 1500 && !lastSay.slow);
  lastSay = { text: t, t: now, slow };
  const rate = slow ? PRON_RATES.slow * 0.85 : PRON_RATES[pron.speed];
  if (HAS_TTS) speechSynthesis.cancel();
  if (audioEl) audioEl.pause();
  // 选了在线真人，或者设备上根本没有英语语音时，用在线录音；网络不通再退回系统朗读
  const useOnline = pron.src === 'online' || (HAS_TTS && speechSynthesis.getVoices().length > 0 && !enVoices.length) || !HAS_TTS;
  if (useOnline && navigator.onLine !== false) onlineSay(t, rate, () => ttsSay(t, rate));
  else ttsSay(t, rate);
}

/** 读例句：在线录音只有单词，句子一律用系统朗读（没有英语语音时才用在线） */
function speakSentence(text) {
  const t = cleanSay(text);
  if (!t) return;
  if (audioEl) audioEl.pause();
  const rate = Math.min(PRON_RATES[pron.speed], 0.95);
  if (HAS_TTS && (enVoices.length || !speechSynthesis.getVoices().length)) ttsSay(t, rate);
  else onlineSay(t, rate, () => ttsSay(t, rate));
}

// ---------- 音标（离线，数据来自 ECDICT） ----------
let phMap = null;
function loadPhonetic() {
  if (phMap || !pron.showPh || typeof loadScript !== 'function') return;
  loadScript('lib/phonetic.js').then(() => {
    phMap = new Map(window.PHONETIC_RAW.split('\n').map(l => l.split('\t')));
    delete window.PHONETIC_RAW;
    render();
    if (tab === 'quiz' && typeof quiz !== 'undefined' && quiz && !quiz.answered && quiz.i < quiz.qs.length && quiz.mode === 'en') {
      const p = $('#quizArea .q-prompt');
      if (p && !$('#quizArea .card-ph')) p.insertAdjacentHTML('afterend', phonetic(quiz.qs[quiz.i], 'card-ph'));
    }
  }).catch(() => { /* 音标加载失败就不显示，不影响学习 */ });
}
/** 词组逐词拼接音标；有一个词查不到就整个不显示（避免误导） */
function phonetic(w, cls = 'ph') {
  if (!phMap || !pron.showPh || !w || !w.en) return '';
  const toks = stripParens(w.en).replace(/'s\b/g, '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (!toks.length || toks.length > 6) return '';
  const parts = toks.map(t => phMap.get(t));
  if (parts.some(p => !p)) return '';
  return `<span class="${cls}" title="音标（英式标注，来自 ECDICT）">/${esc(parts.join(' '))}/</span>`;
}

// ---------- 自动朗读：复习、卡片换到新词时读一遍 ----------
let autoKey = '';
function autoSay(key, w) {
  if (key === autoKey) return;
  autoKey = key;
  if (!pron.auto || !w || document.hidden || document.body.classList.contains('modal-open')) return;
  speak(w.en, { auto: true });
}
const _renderReview = renderReview;
renderReview = function () {
  _renderReview();
  if (tab === 'review' && rv && rv.queue.length) autoSay(`r|${rv.done}|${rv.queue.length}|${rv.queue[0].en}`, rv.queue[0]);
};
const _renderCard = renderCard;
renderCard = function () {
  _renderCard();
  if (tab === 'cards' && deck && pos < deck.length) autoSay(`c|${pos}|${deck[pos].en}`, deck[pos]);
};

// ---------- 设置面板 ----------
function openPron() { renderPron(true); }
function closePron() {
  const box = $('#pronPanel');
  if (box) box.remove();
  if (!document.querySelector('.modal')) document.body.classList.remove('modal-open');
}
function renderPron(create) {
  let box = $('#pronPanel');
  if (!box && !create) return;
  if (!box) {
    box = document.createElement('div');
    box.id = 'pronPanel';
    box.className = 'modal';
    document.body.appendChild(box);
  }
  document.body.classList.add('modal-open');
  const seg = (name, val, label) => `<label class="seg-opt"><input type="radio" name="${name}" value="${val}" ${pron[name] === val ? 'checked' : ''}><span>${label}</span></label>`;
  const list = [...enVoices].sort((a, b) => voiceScore(b) - voiceScore(a));
  const noVoice = HAS_TTS && !list.length;
  const auto = pickVoice();
  box.innerHTML = `<div class="modal-card pron-card" role="dialog" aria-labelledby="pronTitle">
    <div class="modal-head"><h2 id="pronTitle">🔊 发音设置</h2><button class="icon" id="pronClose" title="关闭">✕</button></div>
    <div class="pron-row"><span class="pron-label">口音</span><div class="seg">${seg('accent', 'us', '美式')}${seg('accent', 'uk', '英式')}</div></div>
    <div class="pron-row"><span class="pron-label">语速</span><div class="seg">${seg('speed', 'slow', '慢')}${seg('speed', 'normal', '正常')}${seg('speed', 'fast', '快')}</div></div>
    <div class="pron-row"><span class="pron-label">发音来源</span><div class="seg">${seg('src', 'tts', '系统朗读')}${seg('src', 'online', '在线真人')}</div></div>
    <p class="muted small pron-note">${pron.src === 'online'
      ? '在线真人：使用有道词典的单词录音，需要联网，只会发送要读的单词。没网时自动改用系统朗读。例句仍用系统朗读。'
      : '系统朗读：用这台设备自带的语音，不联网也能用。'}${pronOnlineFailed && pron.src === 'online' ? '<br>⚠️ 刚才在线录音没加载出来，已经改用系统朗读。' : ''}</p>
    ${pron.src === 'tts' ? `<div class="pron-row"><label class="pron-label" for="pronVoice">声音</label>
      ${noVoice ? '<span class="muted small">这台设备没有英语语音</span>' : `<select id="pronVoice">
        <option value="">自动（${auto ? esc(auto.name) : '默认'}）</option>
        ${list.map(v => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === pron.voice ? 'selected' : ''}>${esc(v.name)} · ${esc(v.lang)}</option>`).join('')}
      </select>`}</div>
      ${noVoice ? '<p class="muted small pron-warn">⚠️ 这台设备没有安装英语语音，读单词会自动改用在线真人发音（需要联网）。手机上可以在系统设置 → 文字转语音里下载英语语音包。</p>' : ''}` : ''}
    ${!HAS_TTS ? '<p class="muted small pron-warn">⚠️ 这个浏览器不支持系统朗读，只能用在线真人发音。</p>' : ''}
    <label class="pron-check"><input type="checkbox" id="pronAuto" ${pron.auto ? 'checked' : ''}> 复习、卡片换到下一个词时自动读一遍</label>
    <label class="pron-check"><input type="checkbox" id="pronPh" ${pron.showPh ? 'checked' : ''}> 显示音标 <span class="muted small">（英式标注，词组逐词拼出；生僻合成词可能没有）</span></label>
    <div class="pron-try">
      <button class="primary" id="pronTest">▶ 试听 radiative cooling</button>
      <button class="ghost" id="pronTestEx">▶ 试听例句</button>
    </div>
    <p class="muted small">小技巧：连点两下 🔊 会放慢再读一遍${TOUCH ? '' : '；复习和卡片里按 S 发音，Shift+S 慢速'}；例句后面的 🔊 读整句。</p>
  </div>`;
}

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (e.target.id === 'pronPanel') return closePron();
  if (!b) return;
  if (b.id === 'pronOpen') openPron();
  else if (b.id === 'pronClose') closePron();
  else if (b.id === 'pronTest') { lastSay = { text: '', t: 0 }; speak('radiative cooling'); }
  else if (b.id === 'pronTestEx') speakSentence('Radiative cooling dissipates heat to outer space through the atmospheric window.');
});
document.addEventListener('change', e => {
  const el = e.target;
  if (!el.closest || !el.closest('#pronPanel')) return;
  if (el.name === 'accent' || el.name === 'speed' || el.name === 'src') {
    pron[el.name] = el.value;
    if (el.name === 'accent') pron.voice = ''; // 换口音后重新自动挑声音
    if (el.name === 'src') pronOnlineFailed = false;
  } else if (el.id === 'pronVoice') pron.voice = el.value;
  else if (el.id === 'pronAuto') pron.auto = el.checked;
  else if (el.id === 'pronPh') {
    pron.showPh = el.checked;
    if (pron.showPh && !phMap) loadPhonetic(); else render();
  } else return;
  pronSave();
  renderPron();
  if (el.name === 'accent' || el.name === 'speed' || el.id === 'pronVoice' || (el.name === 'src')) { lastSay = { text: '', t: 0 }; speak('radiative cooling'); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#pronPanel')) closePron(); });

// 页面先显示出来，再在后台加载音标（约 1 MB）
setTimeout(loadPhonetic, 300);

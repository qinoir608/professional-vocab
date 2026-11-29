// ===== 单词笔记：编辑弹窗 =====
// 数据和显示在 app.js（state.notes / noteOf / hasNote / noteHTML）。
// 依赖 app.js 里的 state / save / refreshMeta / esc / $ / TOUCH / tab / rv / deck / renderReview / renderCard / renderList / renderMistakes

const NOTE_MAX = 1000;
let noteWord = null;

function openNote(w) {
  noteWord = w;
  let box = $('#notePanel');
  if (!box) {
    box = document.createElement('div');
    box.id = 'notePanel';
    box.className = 'modal note-modal';
    document.body.appendChild(box);
  }
  document.body.classList.add('modal-open');
  const text = noteOf(w);
  box.innerHTML = `<div class="modal-card note-card" role="dialog" aria-labelledby="noteTitle">
    <div class="modal-head"><h2 id="noteTitle">📝 ${esc(w.en)}</h2><button class="icon" id="noteClose" title="关闭">✕</button></div>
    <p class="muted small note-zh">${esc(w.zh || '（还没有释义）')}</p>
    <textarea id="noteText" class="note-text" maxlength="${NOTE_MAX}"
      placeholder="写点帮自己记住的东西，比如：&#10;· 记忆方法、词根词缀（emissivity = emit 发射 + -ivity 性质）&#10;· 容易混淆的词（emittance / emissivity）&#10;· 自己造的句子、在哪篇论文里见到的">${esc(text)}</textarea>
    <div class="note-foot">
      <span class="muted small" id="noteCount">${text.length} / ${NOTE_MAX}</span>
      <div class="row-btns">
        ${text ? '<button class="ghost note-del" id="noteDelete">删除笔记</button>' : ''}
        <button class="ghost" id="noteCancel">取消</button>
        <button class="primary" id="noteSave">保存${TOUCH ? '' : '（Ctrl+Enter）'}</button>
      </div>
    </div>
  </div>`;
  const ta = $('#noteText');
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

function closeNote() {
  const box = $('#notePanel');
  if (box) box.remove();
  noteWord = null;
  if (!$('#syncPanel') && !$('#popQuiz') && !$('#ckPanel') && !$('#statsPanel')) document.body.classList.remove('modal-open');
}

/** 保存后只刷新正在看的地方，不打断学习 */
function refreshAfterNote() {
  refreshMeta();
  if (tab === 'review' && rv) renderReview();
  else if (tab === 'cards' && deck) renderCard();
  else if (tab === 'list') renderList();
  else if (tab === 'mistakes') renderMistakes();
  else if (tab === 'quiz' && quiz && quiz.answered) refreshFeedback();
  else if (tab === 'spell' && typeof renderSpellQuestion === 'function' && sp.round && sp.round.cur && sp.round.cur.done) renderSpellQuestion();
}

function saveNote(text) {
  if (!noteWord) return;
  const clean = String(text || '').replace(/\r/g, '').trim().slice(0, NOTE_MAX);
  const old = noteOf(noteWord);
  if (clean !== old) {
    state.notes[noteWord.en] = { text: clean, t: Date.now() }; // 空字符串表示删除，同步时也会删除另一台设备上的
    save();
  }
  closeNote();
  refreshAfterNote();
}

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!noteWord) return;
  if (e.target.id === 'notePanel') return closeNote(); // 点遮罩关闭（不保存）
  if (!b) return;
  if (b.id === 'noteSave') saveNote($('#noteText').value);
  else if (b.id === 'noteDelete') saveNote('');
  else if (b.id === 'noteCancel' || b.id === 'noteClose') closeNote();
});
document.addEventListener('input', e => {
  if (e.target.id === 'noteText') $('#noteCount').textContent = `${e.target.value.length} / ${NOTE_MAX}`;
});
document.addEventListener('keydown', e => {
  if (!noteWord) return;
  if (e.key === 'Escape') { e.preventDefault(); closeNote(); }
  else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote($('#noteText').value); }
});

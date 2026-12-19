import { unlockAudio, playTap, playComplete } from './sound.js';
import { createRecorder } from './recorder.js';
import { createListener } from './listener.js';
import { trimActive, extractFeatures } from './features.js';
import { matchScore, DEFAULT_THRESHOLD } from './match.js';
import { listItems, putItem, delItem, legacyClip, clearLegacy } from './store.js';

const SET_KEY = 'tasbih.v5';
const THR_KEY = 'tasbih.threshold.v1';
const CIRC = 289.03;
const PAUSE_AFTER_MS = 15000;

const el = {
  modes: document.getElementById('modes'),
  chips: document.getElementById('dhikrChips'),
  addBtn: document.getElementById('addBtn'),
  addCard: document.getElementById('addCard'),
  addRecBtn: document.getElementById('addRecBtn'),
  addPlayBtn: document.getElementById('addPlayBtn'),
  addRecTime: document.getElementById('addRecTime'),
  newName: document.getElementById('newName'),
  addTargets: document.getElementById('addTargets'),
  addSave: document.getElementById('addSave'),
  addCancel: document.getElementById('addCancel'),
  addHint: document.getElementById('addHint'),
  recCard: document.getElementById('recCard'),
  recBtn: document.getElementById('recBtn'),
  playBtn: document.getElementById('playBtn'),
  renameBtn: document.getElementById('renameBtn'),
  renameInput: document.getElementById('renameInput'),
  delBtn: document.getElementById('delBtn'),
  recName: document.getElementById('recName'),
  recTime: document.getElementById('recTime'),
  tplLine: document.getElementById('tplLine'),
  circle: document.getElementById('circle'),
  count: document.getElementById('count'),
  target: document.getElementById('target'),
  stateText: document.getElementById('stateText'),
  badge: document.getElementById('badge'),
  ring: document.getElementById('ringFg'),
  meterFill: document.getElementById('meterFill'),
  startBtn: document.getElementById('startBtn'),
  method: document.getElementById('method'),
  gap: document.getElementById('gap'),
  reset: document.getElementById('reset'),
  rounds: document.getElementById('rounds'),
  toast: document.getElementById('toast'),
  score: document.getElementById('scoreLine')
};

let settings = loadSettings();
let items = [];              /* [{id, blob, ms, type, tpl}] */
let clipUrl = null;
let audio = null;
let recording = false;
let recTarget = null;        /* 'active' أو 'new' */
let recTimer = null;
let recStart = 0;
let pending = null;          /* ذكر جديد قبل الحفظ: {blob, ms, type, tpl, target} */
let listenState = 'idle';
let lastActivity = 0;
let pauseWatch = null;
let toastTimer = null;
let detectorPhase = 'silence';
let lastScore = null;
const recorder = createRecorder();

function readThreshold() {
  try {
    const v = Number(localStorage.getItem(THR_KEY));
    if (Number.isFinite(v) && v > 0) return v;
  } catch (e) {}
  return DEFAULT_THRESHOLD;
}

function loadSettings() {
  const base = { activeId: null, mode: 'voice', method: 'match', gap: 600, threshold: readThreshold(), order: [], meta: {} };
  try {
    const s = JSON.parse(localStorage.getItem(SET_KEY) || 'null');
    if (!s) return base;
    return {
      activeId: typeof s.activeId === 'string' ? s.activeId : null,
      mode: s.mode === 'tap' ? 'tap' : 'voice',
      method: s.method === 'level' ? 'level' : 'match',
      gap: [250, 400, 600, 850].indexOf(s.gap) >= 0 ? s.gap : 600,
      threshold: readThreshold(),
      order: Array.isArray(s.order) ? s.order : [],
      meta: s.meta && typeof s.meta === 'object' ? s.meta : {}
    };
  } catch (e) { return base; }
}

function saveSettings() {
  try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch (e) {}
}

function meta(id) {
  if (!settings.meta[id]) settings.meta[id] = { name: 'ذكر', target: 33, count: 0, rounds: 0 };
  const m = settings.meta[id];
  if (typeof m.name !== 'string') m.name = 'ذكر';
  if ([0, 33, 34, 100].indexOf(m.target) < 0) m.target = 33;
  if (!Number.isFinite(m.count) || m.count < 0) m.count = 0;
  if (!Number.isFinite(m.rounds) || m.rounds < 0) m.rounds = 0;
  return m;
}

function item(id) {
  for (let i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
  return null;
}

function active() { return item(settings.activeId); }
function activeMeta() { return settings.activeId ? meta(settings.activeId) : null; }

function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, 3200);
}

function buzz(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }
function secs(ms) { return (ms / 1000).toFixed(1) + ' ث'; }
function uid() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

function activeStrategy() {
  const a = active();
  return (settings.method === 'match' && a && a.tpl) ? 'match' : 'level';
}

function render() {
  /* شرائح الأذكار */
  el.chips.innerHTML = '';
  settings.order.forEach(function (id) {
    const it = item(id);
    if (!it) return;
    const m = meta(id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip dhikr' + (id === settings.activeId ? ' is-on' : '');
    b.textContent = m.name;
    b.onclick = function () { switchTo(id); };
    el.chips.appendChild(b);
  });

  const a = active();
  const m = activeMeta();

  if (a && m) {
    el.recName.textContent = m.name;
    el.recName.classList.remove('empty');
    el.recTime.textContent = a.ms ? secs(a.ms) : '—';
    el.playBtn.hidden = false;
    el.renameBtn.hidden = false;
    el.delBtn.hidden = false;
    el.recBtn.hidden = false;
    if (!recording) el.recBtn.textContent = 'تسجيل من جديد';
    if (a.tpl) {
      el.tplLine.hidden = false;
      el.tplLine.textContent = 'بصمة الصوت جاهزة (' + a.tpl.rows + ' إطارًا) · الحدّ ' + settings.threshold.toFixed(2);
    } else {
      el.tplLine.hidden = false;
      el.tplLine.textContent = 'لا بصمة لهذا الذكر، أعيدي التسجيل ليعمل العدّ بالمطابقة';
    }
    el.count.textContent = String(m.count);
    el.target.textContent = m.target ? '/ ' + m.target : '';
    el.rounds.textContent = String(m.rounds);
    const pct = m.target ? Math.min(1, m.count / m.target) : (m.count > 0 ? 1 : 0);
    el.ring.style.strokeDashoffset = String(CIRC * (1 - pct));
    el.recCard.hidden = false;
  } else {
    el.recName.textContent = 'لا ذكر مختار';
    el.recName.classList.add('empty');
    el.recTime.textContent = '—';
    el.playBtn.hidden = true;
    el.renameBtn.hidden = true;
    el.delBtn.hidden = true;
    el.recBtn.hidden = true;
    el.tplLine.hidden = true;
    el.count.textContent = '0';
    el.target.textContent = '';
    el.rounds.textContent = '0';
    el.ring.style.strokeDashoffset = String(CIRC);
  }

  document.body.classList.toggle('mode-tap', settings.mode === 'tap');
  Array.prototype.forEach.call(el.modes.children, function (b) {
    b.classList.toggle('is-on', b.dataset.mode === settings.mode);
  });
  Array.prototype.forEach.call(el.method.children, function (b) {
    b.classList.toggle('is-on', b.dataset.method === settings.method);
  });
  el.gap.value = String(settings.gap);

  el.circle.classList.toggle('live', listenState === 'listening');
  el.circle.classList.toggle('paused', listenState === 'paused');

  if (settings.mode === 'tap') {
    el.badge.hidden = true;
    el.stateText.textContent = 'اضغطي الدائرة للعدّ';
    el.startBtn.classList.remove('stop', 'resume');
    el.startBtn.textContent = 'ابدئي العدّ';
    el.startBtn.style.visibility = 'hidden';
    el.score.hidden = true;
    return;
  }
  el.startBtn.style.visibility = a ? 'visible' : 'hidden';

  const strat = activeStrategy();
  if (listenState === 'listening') {
    el.badge.hidden = false;
    el.badge.textContent = strat === 'match' ? 'مطابقة تسجيلي' : 'حسب الصوت';
    el.startBtn.classList.remove('resume');
    el.startBtn.classList.add('stop');
    el.startBtn.textContent = 'أوقفي العدّ';
    el.stateText.textContent = strat === 'match'
      ? (detectorPhase === 'speech' ? 'أسمعك… أقارن بتسجيلك' : 'أستمع… أقارن بتسجيلك')
      : (detectorPhase === 'calibrate' ? 'اهدئي لحظة… أضبط الميكروفون'
        : detectorPhase === 'speech' ? 'أسمعك…' : 'أستمع…');
  } else if (listenState === 'paused') {
    el.badge.hidden = false;
    el.badge.textContent = strat === 'match' ? 'مطابقة تسجيلي' : 'حسب الصوت';
    el.startBtn.classList.remove('stop');
    el.startBtn.classList.add('resume');
    el.startBtn.textContent = 'متابعة';
    el.stateText.textContent = 'متوقف مؤقتًا بسبب السكون';
  } else {
    el.badge.hidden = true;
    el.startBtn.classList.remove('stop', 'resume');
    el.stateText.textContent = a ? 'جاهز' : 'أضيفي ذكرك أولًا';
    const tgt = m ? m.target : 0;
    const cnt = m ? m.count : 0;
    if (tgt && cnt >= tgt) el.startBtn.textContent = 'ابدئي دورة جديدة';
    else el.startBtn.textContent = 'ابدئي العدّ';
  }

  if (listenState === 'listening' && strat === 'match' && lastScore) {
    el.score.hidden = false;
    el.score.textContent = lastScore.ok
      ? 'مطابق · المسافة ' + lastScore.distance.toFixed(2)
      : (lastScore.reason === 'duration' ? 'مرفوض · الطول مختلف' : 'مرفوض · المسافة ' + lastScore.distance.toFixed(2));
    el.score.classList.toggle('bad', !lastScore.ok);
  } else {
    el.score.hidden = true;
  }
}

/* ---------- الأذكار ---------- */
function switchTo(id) {
  if (id === settings.activeId) return;
  if (listenState !== 'idle') stopListening();
  settings.activeId = id;
  saveSettings();
  lastScore = null;
  el.renameInput.hidden = true;
  render();
}

function openAdd() {
  if (listenState !== 'idle') stopListening();
  pending = null;
  el.addCard.hidden = false;
  el.newName.value = '';
  el.addRecBtn.textContent = 'تسجيل الذكر';
  el.addPlayBtn.hidden = true;
  el.addRecTime.textContent = '—';
  el.addHint.textContent = 'اكتبي الاسم، سجّلي الذكر بصوتك مرة واحدة، اختاري الهدف، ثم احفظي.';
  Array.prototype.forEach.call(el.addTargets.children, function (b) {
    b.classList.toggle('is-on', Number(b.dataset.t) === 33);
  });
  el.newName.focus();
}

function closeAdd() {
  pending = null;
  el.addCard.hidden = true;
  if (recording && recTarget === 'new') { recording = false; clearInterval(recTimer); recorder.cancel(); }
}

el.addBtn.addEventListener('click', openAdd);
el.addCancel.addEventListener('click', closeAdd);

el.addTargets.addEventListener('click', function (e) {
  const b = e.target.closest('.chip');
  if (!b) return;
  Array.prototype.forEach.call(el.addTargets.children, function (x) { x.classList.toggle('is-on', x === b); });
  if (pending) pending.target = Number(b.dataset.t);
});

function addTargetValue() {
  const on = el.addTargets.querySelector('.chip.is-on');
  return on ? Number(on.dataset.t) : 33;
}

el.addRecBtn.addEventListener('click', async function () {
  if (recording && recTarget === 'new') {
    recording = false;
    clearInterval(recTimer);
    const out = await recorder.stop();
    el.addRecBtn.textContent = 'تسجيل من جديد';
    if (!out || !out.blob || out.blob.size < 800) { el.addHint.textContent = 'لم يُسجَّل شيء، حاولي مرة أخرى.'; return; }
    el.addHint.textContent = 'أحضّر بصمة الصوت…';
    let made = null;
    try { made = await buildTemplate(out.blob); } catch (e) { made = null; }
    pending = { blob: out.blob, ms: out.ms, type: out.blob.type, tpl: made, target: addTargetValue() };
    el.addPlayBtn.hidden = false;
    el.addRecTime.textContent = secs(out.ms);
    el.addHint.textContent = made
      ? 'البصمة جاهزة. اكتبي الاسم إن لم تكتبيه، ثم احفظي.'
      : 'حُفظ التسجيل لكن البصمة تعذّرت. يمكنك الحفظ والعدّ حسب الصوت، أو إعادة التسجيل.';
    return;
  }
  try {
    await recorder.start();
    recording = true;
    recTarget = 'new';
    el.addRecBtn.textContent = 'أوقفي التسجيل';
    el.addHint.textContent = 'جاري التسجيل… قولي ذكرك مرة واحدة بوضوح.';
    const t0 = performance.now();
    clearInterval(recTimer);
    recTimer = setInterval(function () { el.addRecTime.textContent = secs(performance.now() - t0); }, 200);
  } catch (err) {
    el.addHint.textContent = micError(err);
  }
});

el.addPlayBtn.addEventListener('click', function () {
  if (!pending) return;
  unlockAudio();
  if (audio && !audio.paused) { audio.pause(); el.addPlayBtn.textContent = 'استماع'; return; }
  const url = URL.createObjectURL(pending.blob);
  audio = new Audio(url);
  el.addPlayBtn.textContent = 'إيقاف';
  audio.onended = function () { el.addPlayBtn.textContent = 'استماع'; URL.revokeObjectURL(url); };
  audio.play().catch(function () { el.addPlayBtn.textContent = 'استماع'; });
});

el.addSave.addEventListener('click', async function () {
  const name = (el.newName.value || '').trim();
  if (!pending) { el.addHint.textContent = 'سجّلي الذكر أولًا.'; return; }
  if (!name) { el.addHint.textContent = 'اكتبي اسم الذكر.'; el.newName.focus(); return; }
  const id = uid();
  const rec = { id: id, blob: pending.blob, ms: pending.ms, type: pending.type, tpl: pending.tpl };
  try { await putItem(rec); } catch (e) { el.addHint.textContent = 'تعذّر الحفظ على هذا الجهاز.'; return; }
  items.push(rec);
  settings.order.push(id);
  settings.meta[id] = { name: name, target: pending.target, count: 0, rounds: 0 };
  settings.activeId = id;
  saveSettings();
  pending = null;
  el.addCard.hidden = true;
  toast('أُضيف الذكر: ' + name);
  render();
});

/* ---------- التسجيل للذكر المختار ---------- */
el.recBtn.addEventListener('click', async function () {
  const a = active();
  if (!a) return;
  if (recording && recTarget === 'active') {
    recording = false;
    clearInterval(recTimer);
    const out = await recorder.stop();
    if (!out || !out.blob || out.blob.size < 800) { toast('لم يُسجَّل شيء، حاولي مرة أخرى'); return; }
    let made = null;
    try { made = await buildTemplate(out.blob); } catch (e) { made = null; }
    a.blob = out.blob;
    a.ms = out.ms;
    a.type = out.blob.type;
    a.tpl = made;
    try { await putItem(a); } catch (e) {}
    lastScore = null;
    toast(made ? 'حُدِّث التسجيل وبصمة الصوت' : 'حُدِّث التسجيل، لكن البصمة تعذّرت');
    render();
    return;
  }
  try {
    await recorder.start();
    recording = true;
    recTarget = 'active';
    el.recBtn.textContent = 'أوقفي التسجيل';
    const t0 = performance.now();
    clearInterval(recTimer);
    recTimer = setInterval(function () { el.recTime.textContent = secs(performance.now() - t0); }, 200);
    toast('جاري التسجيل… قولي الذكر مرة واحدة');
  } catch (err) {
    toast(micError(err));
  }
});

el.playBtn.addEventListener('click', function () {
  const a = active();
  if (!a) return;
  unlockAudio();
  if (audio && !audio.paused) { audio.pause(); el.playBtn.textContent = 'استماع'; return; }
  const url = URL.createObjectURL(a.blob);
  audio = new Audio(url);
  el.playBtn.textContent = 'إيقاف';
  audio.onended = function () { el.playBtn.textContent = 'استماع'; URL.revokeObjectURL(url); };
  audio.play().catch(function () { el.playBtn.textContent = 'استماع'; toast('تعذّر تشغيل التسجيل'); });
});

el.renameBtn.addEventListener('click', function () {
  const m = activeMeta();
  if (!m) return;
  if (el.renameInput.hidden) {
    el.renameInput.hidden = false;
    el.renameInput.value = m.name;
    el.renameInput.focus();
  } else {
    commitRename();
  }
});

function commitRename() {
  const m = activeMeta();
  if (!m) return;
  const v = (el.renameInput.value || '').trim();
  if (v) { m.name = v; saveSettings(); }
  el.renameInput.hidden = true;
  render();
}

el.renameInput.addEventListener('keydown', function (e) {
  if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
});
el.renameInput.addEventListener('blur', function () {
  if (!el.renameInput.hidden) commitRename();
});

el.delBtn.addEventListener('click', async function () {
  const a = active();
  const m = activeMeta();
  if (!a || !m) return;
  if (!window.confirm('حذف «' + m.name + '» وتسجيله من هذا الهاتف؟')) return;
  try { await delItem(a.id); } catch (e) {}
  items = items.filter(function (x) { return x.id !== a.id; });
  settings.order = settings.order.filter(function (x) { return x !== a.id; });
  delete settings.meta[a.id];
  settings.activeId = settings.order.length ? settings.order[0] : null;
  saveSettings();
  if (listenState !== 'idle') stopListening();
  toast('حُذف الذكر');
  render();
});

/* ---------- الصوت ---------- */
let audioCtx = null;
function ac() {
  if (!audioCtx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    audioCtx = new C();
  }
  return audioCtx;
}

async function decodeToMono(blob) {
  const c = ac();
  if (!c) return null;
  const buf = await blob.arrayBuffer();
  const audioBuf = await new Promise(function (res, rej) {
    const p = c.decodeAudioData(buf.slice(0), res, rej);
    if (p && p.then) p.then(res, rej);
  });
  const n = audioBuf.length;
  const out = new Float32Array(n);
  for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
    const d = audioBuf.getChannelData(ch);
    for (let i = 0; i < n; i++) out[i] += d[i] / audioBuf.numberOfChannels;
  }
  return { samples: out, fs: audioBuf.sampleRate };
}

async function buildTemplate(blob) {
  const mono = await decodeToMono(blob);
  if (!mono) return null;
  const f = extractFeatures(trimActive(mono.samples, mono.fs), mono.fs);
  if (!f || f.rows < 8) return null;
  for (let i = 0; i < f.data.length; i++) if (!isFinite(f.data[i])) return null;
  return { data: f.data, rows: f.rows, cols: f.cols, fs: f.fs };
}

/* ---------- العدّ ---------- */
function micError(err) {
  const name = err && err.name ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'لم يُسمح باستخدام الميكروفون. اسمحي به من إعدادات المتصفح ثم أعيدي المحاولة.';
  if (name === 'NotFoundError') return 'لم أجد ميكروفونًا في هذا الجهاز.';
  if (!window.isSecureContext) return 'الميكروفون يعمل فقط عبر رابط آمن (https). افتحي التطبيق من رابطه.';
  return 'تعذّر تشغيل الميكروفون. حاولي مرة أخرى.';
}

function addCount() {
  if (listenState === 'paused') return;
  const m = activeMeta();
  if (!m) return;
  m.count += 1;
  if (m.count > 9999) m.count = 9999;
  el.circle.classList.remove('pop');
  void el.circle.offsetWidth;
  el.circle.classList.add('pop');
  lastActivity = Date.now();
  saveSettings();
  render();

  if (m.target && m.count === m.target) {
    playComplete();
    buzz([0, 20, 60, 20]);
    if (listenState === 'listening') stopListening();
    m.rounds += 1;
    saveSettings();
    render();
    toast('أتممتِ الهدف. تقبّل الله منك.');
  }
}

function handleUtterance(samples, fs) {
  if (listenState !== 'listening') return;
  const a = active();
  if (!a) return;
  lastActivity = Date.now();
  if (activeStrategy() === 'level') {
    playTap(); buzz(10); addCount();
    return;
  }
  let f = null;
  try { f = extractFeatures(trimActive(samples, fs), fs); } catch (e) { f = null; }
  if (!f) return;
  for (let i = 0; i < f.data.length; i++) if (!isFinite(f.data[i])) return;
  const r = matchScore(a.tpl, f, { threshold: settings.threshold });
  lastScore = r;
  if (r.ok) { playTap(); buzz(10); addCount(); }
  else render();
}

const listener = createListener({
  get gapMs() { return settings.gap; },
  onLevel: function (rms, threshold) {
    const thr = threshold || 0.01;
    el.meterFill.style.width = Math.min(100, Math.round((rms / (thr * 3)) * 100)) + '%';
  },
  onState: function (phase) {
    detectorPhase = phase;
    if (listenState === 'listening' && phase === 'speech') { lastActivity = Date.now(); render(); }
  },
  onUtterance: handleUtterance
});

async function startListening() {
  if (!window.isSecureContext) { toast('الميكروفون يعمل فقط عبر رابط آمن (https).'); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('هذا المتصفح لا يدعم الميكروفون.'); return; }
  if (settings.mode === 'tap') return;
  const a = active();
  const m = activeMeta();
  if (!a || !m) { toast('أضيفي ذكرك أولًا.'); return; }
  if (settings.method === 'match' && !a.tpl) { toast('هذا الذكر بلا بصمة صوت. سجّليه من جديد أو اختاري «حسب الصوت».'); return; }

  try {
    unlockAudio();
    if (m.target && m.count >= m.target) { m.count = 0; saveSettings(); }
    lastScore = null;
    await listener.start();
    listenState = 'listening';
    lastActivity = Date.now();
    detectorPhase = 'calibrate';
    startPauseWatch();
    render();
  } catch (err) {
    listenState = 'idle';
    render();
    toast(micError(err));
  }
}

function stopListening() {
  try { listener.stop(); } catch (e) {}
  stopPauseWatch();
  listenState = 'idle';
  el.meterFill.style.width = '0%';
  render();
}

function startPauseWatch() {
  stopPauseWatch();
  pauseWatch = setInterval(function () {
    if (listenState !== 'listening') return;
    if (Date.now() - lastActivity > PAUSE_AFTER_MS) {
      try { listener.stop(); } catch (e) {}
      stopPauseWatch();
      listenState = 'paused';
      el.meterFill.style.width = '0%';
      render();
      toast('توقّف العدّ مؤقتًا بسبب السكون. اضغطي «متابعة» لاستكماله.');
    }
  }, 1000);
}

function stopPauseWatch() {
  if (pauseWatch) clearInterval(pauseWatch);
  pauseWatch = null;
}

el.startBtn.addEventListener('click', function () {
  if (settings.mode === 'tap') return;
  if (listenState === 'listening') stopListening();
  else startListening();
});

el.circle.addEventListener('click', function () {
  unlockAudio();
  if (settings.mode !== 'tap') return;
  playTap(); buzz(10); addCount();
});

el.modes.addEventListener('click', function (e) {
  const b = e.target.closest('.mode');
  if (!b) return;
  if (listenState !== 'idle') stopListening();
  settings.mode = b.dataset.mode;
  saveSettings();
  render();
});

el.method.addEventListener('click', function (e) {
  const b = e.target.closest('.method-btn');
  if (!b) return;
  const a = active();
  if (b.dataset.method === 'match' && a && !a.tpl) { toast('هذا الذكر بلا بصمة صوت بعد.'); return; }
  if (listenState !== 'idle') stopListening();
  settings.method = b.dataset.method;
  lastScore = null;
  saveSettings();
  render();
});

el.gap.addEventListener('change', function () {
  settings.gap = Number(el.gap.value);
  saveSettings();
});

el.reset.addEventListener('click', function () {
  const m = activeMeta();
  if (!m) return;
  m.count = 0;
  saveSettings();
  render();
  toast('تم تصفير العدّاد');
});

document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'hidden' && listenState !== 'idle') stopListening();
});

/* ---------- الإقلاع ---------- */
(async function () {
  settings.threshold = readThreshold();
  try { items = await listItems(); } catch (e) { items = []; }

  if (!items.length) {
    const legacy = await legacyClip().catch(function () { return null; });
    if (legacy && legacy.blob) {
      const made = (legacy.meta && legacy.meta.tpl && legacy.meta.tpl.data)
        ? legacy.meta.tpl
        : await buildTemplate(legacy.blob).catch(function () { return null; });
      const rec = { id: uid(), blob: legacy.blob, ms: (legacy.meta && legacy.meta.ms) || 0, type: legacy.blob.type, tpl: made };
      try { await putItem(rec); } catch (e) {}
      items.push(rec);
      settings.order = [rec.id];
      settings.meta[rec.id] = { name: 'ذكري', target: 33, count: 0, rounds: 0 };
      settings.activeId = rec.id;
      saveSettings();
      clearLegacy().catch(function () {});
    }
  }

  /* ترتيب الشرائح بحسب المحفوظ، وإضافة أي ذكر محفوظ ليس في الترتيب */
  const known = {};
  settings.order = settings.order.filter(function (id) {
    if (!item(id) || known[id]) return false;
    known[id] = true;
    return true;
  });
  items.forEach(function (it) {
    if (!known[it.id]) { settings.order.push(it.id); known[it.id] = true; }
  });
  if (!settings.activeId || !item(settings.activeId)) {
    settings.activeId = settings.order.length ? settings.order[0] : null;
  }
  saveSettings();
  if (!settings.activeId) el.addCard.hidden = false;
  render();
})();

if ('serviceWorker' in navigator) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  });
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  });
  /* صفحة قديمة محفوظة مع ملفات جديدة: أعيدي التحميل مرة واحدة */
  window.addEventListener('load', function () {
    if (document.getElementById('dhikrChips')) return;
    let done = null;
    try { done = sessionStorage.getItem('tasbih.reloaded'); } catch (e) {}
    if (done) return;
    try { sessionStorage.setItem('tasbih.reloaded', '1'); } catch (e) {}
    setTimeout(function () { location.reload(); }, 500);
  });
}

/* خطّاف للفحص فقط */
window.__tasbih = {
  feed: handleUtterance,
  get items() { return items.map(function (i) { return { id: i.id, ms: i.ms, rows: i.tpl ? i.tpl.rows : 0 }; }); },
  get settings() { return settings; },
  get lastScore() { return lastScore; },
  threshold: function (v) { settings.threshold = v; saveSettings(); render(); },
  addItem: async function (name, blob, tpl, target) {
    const rec = { id: uid(), blob: blob, ms: 0, type: blob.type, tpl: tpl };
    await putItem(rec);
    items.push(rec);
    settings.order.push(rec.id);
    settings.meta[rec.id] = { name: name, target: target || 33, count: 0, rounds: 0 };
    settings.activeId = rec.id;
    saveSettings(); render();
    return rec.id;
  }
};

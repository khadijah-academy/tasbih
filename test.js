/* ==========================================================================
   شاشة المعايرة: تسجيل مرجعي، ثم قياس مسافة كل مقطع مسموع إلى التسجيل،
   واختيار الحدّ من صوتها هي لا من رقم مُخمَّن.
   ========================================================================== */
import { createRecorder } from './recorder.js';
import { createListener } from './listener.js';
import { trimActive, extractFeatures } from './features.js';
import { DEFAULT_THRESHOLD } from './match.js';
import { dtw } from './dtw.js';
import { listItems, putItem } from './store.js';

const THR_KEY = 'tasbih.threshold.v1';
const MAX_LEN_RATIO = 0.62;

const el = {
  tplState: document.getElementById('tplState'),
  recBtn: document.getElementById('recBtn'),
  playBtn: document.getElementById('playBtn'),
  pick: document.getElementById('pick'),
  recNote: document.getElementById('recNote'),
  listenState: document.getElementById('listenState'),
  startBtn: document.getElementById('startBtn'),
  lastD: document.getElementById('lastD'),
  lastVerdict: document.getElementById('lastVerdict'),
  list: document.getElementById('list'),
  stats: document.getElementById('stats'),
  thrVal: document.getElementById('thrVal'),
  thrHint: document.getElementById('thrHint'),
  thr: document.getElementById('thr'),
  suggestBtn: document.getElementById('suggestBtn'),
  saveBtn: document.getElementById('saveBtn'),
  saveNote: document.getElementById('saveNote')
};

let tpl = null;
let items = [];
let clip = null;
let clipUrl = null;
let audio = null;
let recording = false;
let rows = [];
let seq = 0;
let listening = false;
let threshold = readThreshold();

function readThreshold() {
  try {
    const v = Number(localStorage.getItem(THR_KEY));
    if (Number.isFinite(v) && v > 0) return v;
  } catch (e) {}
  return DEFAULT_THRESHOLD;
}

function fmt(n, d) { return Number(n).toFixed(d === undefined ? 2 : d); }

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
  return { data: f.data, rows: f.rows, cols: f.cols, fs: f.fs };
}

function renderTemplate() {
  if (tpl) {
    el.tplState.textContent = 'البصمة جاهزة · ' + tpl.rows + ' إطارًا';
    el.playBtn.hidden = !clip;
    el.recNote.textContent = 'سجّلي من جديد لو تغيّر الذكر أو تغيّرت طريقة قولك.';
  } else {
    el.tplState.textContent = 'لا توجد بصمة';
    el.playBtn.hidden = true;
  }
}

el.recBtn.addEventListener('click', async function () {
  if (recording) {
    recording = false;
    el.recBtn.textContent = 'تسجيل الذكر';
    const out = await recorder.stop();
    if (!out || !out.blob || out.blob.size < 800) { el.recNote.textContent = 'لم يُسجَّل شيء، حاولي مرة أخرى.'; return; }
    clip = { blob: out.blob, ms: out.ms, type: out.blob.type };
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = URL.createObjectURL(clip.blob);
    el.recNote.textContent = 'أحضّر البصمة…';
    let made = null;
    try { made = await buildTemplate(clip.blob); } catch (e) { made = null; }
    tpl = made;
    const it = items.find(function (x) { return x.id === el.pick.value; });
    if (it && made) {
      it.blob = clip.blob; it.ms = clip.ms; it.type = clip.type; it.tpl = made;
      try { await putItem(it); } catch (e) {}
    }
    rows = [];
    renderTemplate();
    renderRows();
    if (!made) el.recNote.textContent = 'تعذّر تحضير البصمة من هذا التسجيل. جرّبي تسجيلًا أوضح.';
    return;
  }
  try {
    await recorder.start();
    recording = true;
    el.recBtn.textContent = 'أوقفي التسجيل';
    el.recNote.textContent = 'جاري التسجيل… قولي ذكرك مرة واحدة بوضوح.';
  } catch (err) {
    el.recNote.textContent = 'تعذّر تشغيل الميكروفون: ' + (err && err.name ? err.name : 'خطأ');
  }
});

const recorder = createRecorder();

el.playBtn.addEventListener('click', function () {
  if (!clip) return;
  if (audio && !audio.paused) { audio.pause(); el.playBtn.textContent = 'استماع'; return; }
  if (!clipUrl) clipUrl = URL.createObjectURL(clip.blob);
  audio = new Audio(clipUrl);
  el.playBtn.textContent = 'إيقاف';
  audio.onended = function () { el.playBtn.textContent = 'استماع'; };
  audio.play().catch(function () { el.playBtn.textContent = 'استماع'; });
});

el.pick.addEventListener('change', function () { loadSelected(el.pick.value); });

async function loadSelected(id) {
  const it = items.find(function (x) { return x.id === id; });
  if (!it) { tpl = null; clip = null; renderTemplate(); return; }
  clip = { blob: it.blob, ms: it.ms || 0, type: it.blob.type };
  if (clipUrl) URL.revokeObjectURL(clipUrl);
  clipUrl = URL.createObjectURL(clip.blob);
  tpl = (it.tpl && it.tpl.data) ? it.tpl : await buildTemplate(it.blob).catch(function () { return null; });
  if (tpl && (!it.tpl || !it.tpl.data)) { it.tpl = tpl; try { await putItem(it); } catch (e) {} }
  rows = [];
  renderTemplate();
  renderRows();
}

(async function () {
  let settings = {};
  try { settings = JSON.parse(localStorage.getItem('tasbih.v5') || '{}') || {}; } catch (e) {}
  try { items = await listItems(); } catch (e) { items = []; }
  const order = Array.isArray(settings.order) ? settings.order : items.map(function (i) { return i.id; });
  const meta = settings.meta || {};
  el.pick.innerHTML = '';
  order.forEach(function (id) {
    const it = items.find(function (x) { return x.id === id; });
    if (!it) return;
    const o = document.createElement('option');
    o.value = id;
    o.textContent = (meta[id] && meta[id].name) || 'ذكر';
    el.pick.appendChild(o);
  });
  const start = (settings.activeId && order.indexOf(settings.activeId) >= 0) ? settings.activeId : (order[0] || '');
  if (start) { el.pick.value = start; await loadSelected(start); }
  else { renderTemplate(); renderRows(); }
})();

/* ---------- الاستماع والقياس ---------- */
function finiteFeat(x) {
  if (!x || !x.data || !x.rows || !x.cols) return false;
  for (let i = 0; i < x.data.length; i++) if (!isFinite(x.data[i])) return false;
  return true;
}

function distanceToTemplate(f) {
  if (!finiteFeat(tpl) || !finiteFeat(f)) return { distance: 99, ratio: 0, frames: f ? f.rows : 0, reason: 'invalid' };
  const ratio = Math.abs(f.rows - tpl.rows) / Math.max(f.rows, tpl.rows);
  if (ratio > MAX_LEN_RATIO) return { distance: 99, ratio: ratio, frames: f.rows, reason: 'duration' };
  const d = dtw(tpl, f);
  if (!isFinite(d.distance)) return { distance: 99, ratio: ratio, frames: f.rows, reason: 'invalid' };
  return { distance: d.distance, ratio: ratio, frames: f.rows, reason: 'ok' };
}

const listener = createListener({
  gapMs: 600,
  onUtterance: function (samples, fs) {
    if (!tpl) return;
    let f = null;
    try { f = extractFeatures(trimActive(samples, fs), fs); } catch (e) { f = null; }
    if (!f) return;
    const r = distanceToTemplate(f);
    seq += 1;
    rows.unshift({ id: seq, d: r.distance, ratio: r.ratio, frames: r.frames, reason: r.reason, label: null });
    if (rows.length > 40) rows.pop();
    el.lastD.textContent = r.distance >= 99 ? '—' : fmt(r.distance);
    renderRows();
  },
  onState: function (phase) {
    if (listening && phase === 'speech') el.listenState.textContent = 'يسمعك…';
  }
});

el.startBtn.addEventListener('click', async function () {
  if (!tpl) { el.recNote.textContent = 'سجّلي ذكرك أولًا أو استخدمي التسجيل المحفوظ.'; return; }
  if (listening) {
    listener.stop();
    listening = false;
    el.startBtn.textContent = 'ابدئي الاستماع';
    el.listenState.textContent = 'متوقّف';
    return;
  }
  try {
    await listener.start();
    listening = true;
    el.startBtn.textContent = 'أوقفي الاستماع';
    el.listenState.textContent = 'يستمع…';
  } catch (err) {
    el.listenState.textContent = 'تعذّر الميكروفون';
    el.recNote.textContent = 'تعذّر تشغيل الميكروفون: ' + (err && err.name ? err.name : 'خطأ');
  }
});

/* ---------- العرض ---------- */
function renderRows() {
  el.list.innerHTML = '';
  rows.forEach(function (r) {
    const li = document.createElement('li');
    const ok = r.d <= threshold;
    li.className = r.label === 'pos' ? 'ok' : r.label === 'neg' ? 'no' : '';
    const left = document.createElement('span');
    left.textContent = '#' + r.id + '  ' + (r.reason === 'invalid' ? 'مقطع غير صالح' : r.d >= 99 ? 'طويل/قصير جدًّا' : fmt(r.d)) +
      (r.ratio ? '  (' + Math.round(r.ratio * 100) + '٪ فرق طول)' : '');
    const right = document.createElement('span');
    if (r.label === 'pos') { right.textContent = 'ذكري ✓'; right.style.color = '#bfe8d4'; }
    else if (r.label === 'neg') { right.textContent = 'ليس ذكري ✗'; right.style.color = '#e8b9b9'; }
    else {
      const b1 = document.createElement('button');
      b1.className = 'linkbtn'; b1.textContent = 'ذكري';
      b1.onclick = function () { r.label = 'pos'; renderRows(); };
      const b2 = document.createElement('button');
      b2.className = 'linkbtn'; b2.textContent = 'ليس ذكري';
      b2.style.marginInlineStart = '8px';
      b2.onclick = function () { r.label = 'neg'; renderRows(); };
      right.appendChild(b1); right.appendChild(b2);
    }
    li.appendChild(left); li.appendChild(right);
    if (r.distance < 99) li.title = ok ? 'مقبول عند الحدّ الحالي' : 'مرفوض عند الحدّ الحالي';
    el.list.appendChild(li);
  });
  renderStats();
}

function renderStats() {
  const pos = rows.filter(function (r) { return r.label === 'pos'; }).map(function (r) { return r.d; });
  const neg = rows.filter(function (r) { return r.label === 'neg'; }).map(function (r) { return r.d; });
  const parts = [];
  parts.push('المقاطع: ' + rows.length);
  if (pos.length) parts.push('أعلى مسافة لذكرك: ' + fmt(Math.max.apply(null, pos)));
  if (neg.length) parts.push('أقل مسافة لغير ذكرك: ' + fmt(Math.min.apply(null, neg)));
  el.stats.textContent = parts.join(' · ');
  el.thrVal.textContent = fmt(threshold);
  el.lastVerdict.hidden = !rows.length;
  if (rows.length) {
    const ok = rows[0].d <= threshold;
    el.lastVerdict.textContent = ok ? 'يُعدّ' : 'لا يُعدّ';
    el.lastVerdict.className = 'verdict ' + (ok ? 'ok' : 'no');
  }
  if (pos.length && neg.length && Math.min.apply(null, neg) > Math.max.apply(null, pos)) {
    el.thrHint.textContent = 'بينك وبين غيرك فرق واضح';
  } else if (pos.length && neg.length) {
    el.thrHint.textContent = 'المدى متشابك، جرّبي تسجيلًا أوضح';
  } else {
    el.thrHint.textContent = '';
  }
}

el.thr.addEventListener('input', function () {
  threshold = Number(el.thr.value);
  renderRows();
});

el.suggestBtn.addEventListener('click', function () {
  const pos = rows.filter(function (r) { return r.label === 'pos' && r.d < 99; }).map(function (r) { return r.d; });
  const neg = rows.filter(function (r) { return r.label === 'neg' && r.d < 99; }).map(function (r) { return r.d; });
  if (!pos.length || !neg.length) {
    el.saveNote.textContent = 'علّمي مقطعًا واحدًا على الأقل «ذكري» وآخر «ليس ذكري» ثم اطلبي الاقتراح.';
    return;
  }
  const hi = Math.max.apply(null, pos);
  const lo = Math.min.apply(null, neg);
  if (lo <= hi) {
    el.saveNote.textContent = 'المدى متشابك: أعلى مسافة لذكرك ' + fmt(hi) + ' وأقل مسافة لغير ذكرك ' + fmt(lo) +
      '. سجّلي بصمة أوضح أو قولي الذكر بوضوح أكثر.';
    return;
  }
  threshold = Math.round(((hi + lo) / 2) * 100) / 100;
  el.thr.value = String(threshold);
  renderRows();
  el.saveNote.textContent = 'الحدّ المقترح ' + fmt(threshold) + ' (بين ' + fmt(hi) + ' و' + fmt(lo) + '). احفظيه ليعمل به التطبيق.';
});

el.saveBtn.addEventListener('click', function () {
  try { localStorage.setItem(THR_KEY, String(threshold)); } catch (e) {}
  el.saveNote.textContent = 'حُفظ الحدّ ' + fmt(threshold) + ' في التطبيق على هذا الهاتف.';
});

el.thr.value = String(threshold);
renderTemplate();
renderRows();

/* خطّاف للتشخيص فقط */
window.__calib = {
  get tpl() { return tpl; },
  get rows() { return rows; },
  dist: distanceToTemplate,
  feats: function (samples, fs) { return extractFeatures(trimActive(samples, fs), fs); },
  dtw: dtw
};

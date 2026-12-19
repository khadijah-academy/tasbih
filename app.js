import { unlockAudio, playTap, playComplete } from './sound.js';
import { createRecorder } from './recorder.js';
import { createListener } from './listener.js';
import { createRecognizer } from './recognizer.js';
import { countMatches, normalizeArabic } from './matcher.js';
import { saveClip, loadClip, clearClip } from './store.js';

const KEY = 'tasbih.settings.v3';
const CIRC = 289.03;
const PAUSE_AFTER_MS = 15000;

const el = {
  modes: document.getElementById('modes'),
  recCard: document.getElementById('recCard'),
  recBtn: document.getElementById('recBtn'),
  playBtn: document.getElementById('playBtn'),
  delBtn: document.getElementById('delBtn'),
  recName: document.getElementById('recName'),
  recTime: document.getElementById('recTime'),
  recHint: document.getElementById('recHint'),
  refText: document.getElementById('refText'),
  refEdit: document.getElementById('refEdit'),
  refInput: document.getElementById('refInput'),
  circle: document.getElementById('circle'),
  count: document.getElementById('count'),
  target: document.getElementById('target'),
  stateText: document.getElementById('stateText'),
  badge: document.getElementById('badge'),
  ring: document.getElementById('ringFg'),
  meterFill: document.getElementById('meterFill'),
  meterMark: document.getElementById('meterMark'),
  startBtn: document.getElementById('startBtn'),
  targets: document.getElementById('targets'),
  gap: document.getElementById('gap'),
  gapOpt: document.getElementById('gapOpt'),
  reset: document.getElementById('reset'),
  rounds: document.getElementById('rounds'),
  toast: document.getElementById('toast'),
  checkText: document.getElementById('checkText')
};

const state = load();
const recorder = createRecorder();
const recognizer = createRecognizer();
let clip = null;
let clipUrl = null;
let audio = null;
let recording = false;
let recTimer = null;
let recStart = 0;
let recogText = '';
let listenState = 'idle';
let strategy = 'vad';
let lastActivity = 0;
let pauseWatch = null;
let toastTimer = null;
let detectorPhase = 'silence';

function load() {
  const base = { mode: 'voice', count: 0, target: 33, rounds: 0, gap: 600, reference: '' };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!s) return base;
    return {
      mode: s.mode === 'tap' ? 'tap' : 'voice',
      count: Number.isFinite(s.count) && s.count >= 0 ? Math.floor(s.count) : 0,
      target: [0, 33, 34, 100].indexOf(s.target) >= 0 ? s.target : 33,
      rounds: Number.isFinite(s.rounds) && s.rounds >= 0 ? Math.floor(s.rounds) : 0,
      gap: [250, 400, 600, 850].indexOf(s.gap) >= 0 ? s.gap : 600,
      reference: typeof s.reference === 'string' ? s.reference : ''
    };
  } catch (e) { return base; }
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
}

function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, 3000);
}

function buzz(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {}
}

function secs(ms) { return (ms / 1000).toFixed(1) + ' ث'; }

function render() {
  el.count.textContent = String(state.count);
  el.target.textContent = state.target ? '/ ' + state.target : '';
  el.rounds.textContent = String(state.rounds);

  const pct = state.target ? Math.min(1, state.count / state.target) : (state.count > 0 ? 1 : 0);
  el.ring.style.strokeDashoffset = String(CIRC * (1 - pct));

  document.body.classList.toggle('mode-tap', state.mode === 'tap');
  Array.prototype.forEach.call(el.modes.children, function (b) {
    b.classList.toggle('is-on', b.dataset.mode === state.mode);
  });
  Array.prototype.forEach.call(el.targets.children, function (b) {
    b.classList.toggle('is-on', Number(b.dataset.t) === state.target);
  });
  el.gap.value = String(state.gap);

  el.refText.textContent = state.reference || 'لم تُحدَّد';
  el.refText.classList.toggle('empty', !state.reference);

  el.recName.textContent = clip ? 'تسجيلك المحفوظ' : 'لم تسجّلي ذكرًا بعد';
  el.recName.classList.toggle('empty', !clip);
  el.recTime.textContent = clip ? secs(clip.ms) : '—';
  el.playBtn.hidden = !clip;
  el.delBtn.hidden = !clip;
  el.recHint.hidden = !!clip && !recording;
  if (!recording) el.recBtn.textContent = clip ? 'تسجيل من جديد' : 'تسجيل الذكر';

  el.circle.classList.toggle('live', listenState === 'listening');
  el.circle.classList.toggle('paused', listenState === 'paused');

  if (state.mode === 'tap') {
    el.badge.hidden = true;
    el.stateText.textContent = 'اضغطي الدائرة للعدّ';
    el.startBtn.classList.remove('stop', 'resume');
    el.startBtn.textContent = 'ابدئي العدّ';
    el.startBtn.style.visibility = 'hidden';
    return;
  }
  el.startBtn.style.visibility = 'visible';

  if (listenState === 'listening') {
    el.badge.hidden = false;
    el.badge.textContent = strategy === 'speech' ? 'تعرّف على الكلام' : 'حسب الصوت';
    el.startBtn.classList.remove('resume');
    el.startBtn.classList.add('stop');
    el.startBtn.textContent = 'أوقفي العدّ';
    el.stateText.textContent = strategy === 'speech'
      ? (detectorPhase === 'speech' ? 'أسمعك… أتعرّف على الذكر' : 'أستمع… أتعرّف على الذكر')
      : (detectorPhase === 'calibrate' ? 'اهدئي لحظة… أضبط الميكروفون'
        : detectorPhase === 'speech' ? 'أسمعك…' : 'أستمع…');
  } else if (listenState === 'paused') {
    el.badge.hidden = false;
    el.badge.textContent = strategy === 'speech' ? 'تعرّف على الكلام' : 'حسب الصوت';
    el.startBtn.classList.remove('stop');
    el.startBtn.classList.add('resume');
    el.startBtn.textContent = 'متابعة';
    el.stateText.textContent = 'متوقف مؤقتًا بسبب السكون';
  } else {
    el.badge.hidden = true;
    el.startBtn.classList.remove('stop', 'resume');
    el.stateText.textContent = clip ? 'جاهز' : 'سجّلي ذكرك أولًا';
    if (state.target && state.count >= state.target) el.startBtn.textContent = 'ابدئي دورة جديدة';
    else el.startBtn.textContent = 'ابدئي العدّ';
  }
}

/* ---------- التسجيل ---------- */
el.recBtn.addEventListener('click', async function () {
  if (recording) {
    recording = false;
    clearInterval(recTimer);
    recognizer.stop();
    const out = await recorder.stop();
    if (out && out.blob && out.blob.size > 800) {
      clip = { blob: out.blob, ms: out.ms, type: out.blob.type };
      try { await saveClip(clip.blob, { ms: clip.ms, type: clip.type }); } catch (e) {}
      if (clipUrl) URL.revokeObjectURL(clipUrl);
      clipUrl = URL.createObjectURL(clip.blob);

      const said = normalizeArabic(recogText);
      if (said) {
        state.reference = said;
        save();
        toast('تم حفظ التسجيل وعبارة الذكر');
      } else {
        toast('تم حفظ التسجيل. اكتبي عبارة الذكر في الخانة لتُحسب التكرارات بدقة');
      }
    } else {
      toast('لم يُسجَّل شيء، حاولي مرة أخرى');
    }
    recogText = '';
    el.recHint.textContent = 'قولي ذكرك مرة واحدة بوضوح، ثم أوقفي التسجيل. التسجيل يبقى على هاتفك.';
    render();
    return;
  }

  try {
    await recorder.start();
    recording = true;
    recogText = '';
    recStart = performance.now();
    el.recBtn.textContent = 'أوقفي التسجيل';
    el.recBtn.classList.add('rec-on');
    el.recHint.hidden = false;
    el.recHint.textContent = 'جاري التسجيل… قولي ذكرك مرة واحدة بوضوح.';
    recognizer.localReady('ar-SA').then(function (ok) {
      if (ok && recording) {
        recognizer.startLocal({ lang: 'ar-SA', onFinal: function (t) { recogText += ' ' + t; } });
      }
    });
    clearInterval(recTimer);
    recTimer = setInterval(function () {
      el.recTime.textContent = secs(performance.now() - recStart);
    }, 200);
  } catch (err) {
    toast(micError(err));
  }
});

el.playBtn.addEventListener('click', function () {
  if (!clip) return;
  unlockAudio();
  if (audio && !audio.paused) { audio.pause(); el.playBtn.textContent = 'استماع'; return; }
  if (!clipUrl) clipUrl = URL.createObjectURL(clip.blob);
  audio = new Audio(clipUrl);
  el.playBtn.textContent = 'إيقاف';
  audio.onended = function () { el.playBtn.textContent = 'استماع'; };
  audio.play().catch(function () { el.playBtn.textContent = 'استماع'; toast('تعذّر تشغيل التسجيل'); });
});

el.delBtn.addEventListener('click', async function () {
  try { await clearClip(); } catch (e) {}
  clip = null;
  if (clipUrl) { URL.revokeObjectURL(clipUrl); clipUrl = null; }
  el.playBtn.textContent = 'استماع';
  toast('تم حذف التسجيل');
  render();
});

el.refEdit.addEventListener('click', function () {
  const open = el.refInput.hidden;
  el.refInput.hidden = !open;
  if (open) {
    el.refInput.value = state.reference || '';
    el.refInput.focus();
  }
});

function commitReference() {
  const v = normalizeArabic(el.refInput.value);
  state.reference = v;
  save();
  el.refInput.hidden = true;
  render();
  if (v) toast('حُفظت عبارة الذكر');
}

el.refInput.addEventListener('keydown', function (e) {
  if (e.key === 'Enter') { e.preventDefault(); commitReference(); }
});
el.refInput.addEventListener('blur', function () {
  if (!el.refInput.hidden) commitReference();
});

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
  state.count += 1;
  if (state.count > 9999) state.count = 9999;
  el.circle.classList.remove('pop');
  void el.circle.offsetWidth;
  el.circle.classList.add('pop');
  lastActivity = Date.now();
  save();
  render();

  if (state.target && state.count === state.target) {
    playComplete();
    buzz([0, 20, 60, 20]);
    if (listenState === 'listening') stopListening('done');
    state.rounds += 1;
    save();
    render();
    toast('أتممتِ الهدف. تقبّل الله منك.');
  }
}

const listener = createListener({
  get gapMs() { return state.gap; },
  onLevel: function (rms, threshold) {
    const thr = threshold || 0.01;
    el.meterFill.style.width = Math.min(100, Math.round((rms / (thr * 3)) * 100)) + '%';
    el.meterMark.style.left = '33%';
  },
  onState: function (phase) {
    detectorPhase = phase;
    if (listenState === 'listening' && phase === 'speech') {
      lastActivity = Date.now();
      render();
    }
  },
  onCount: function () {
    if (strategy !== 'vad') return;
    lastActivity = Date.now();
    playTap();
    buzz(10);
    addCount();
  }
});

function handleTranscript(text) {
  lastActivity = Date.now();
  const hits = countMatches(text, state.reference);
  if (hits > 0) {
    for (let i = 0; i < hits; i++) {
      playTap();
      buzz(10);
      addCount();
    }
  }
  return hits;
}

/* التعرّف المحلي: تحقّق فقط، لا يغيّر العدّ */
function startLocalCheck() {
  const ok = recognizer.startLocal({
    lang: 'ar-SA',
    onFinal: function (text) {
      lastActivity = Date.now();
      const hits = countMatches(text, state.reference);
      el.checkText.hidden = false;
      el.checkText.textContent = hits > 0 ? 'التحقّق المحلي: العبارة مطابقة' : 'التحقّق المحلي: لم أتعرّف على العبارة';
    },
    onError: function () { el.checkText.hidden = true; }
  });
  if (!ok) el.checkText.hidden = true;
}

async function startListening() {
  if (!window.isSecureContext) { toast('الميكروفون يعمل فقط عبر رابط آمن (https).'); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('هذا المتصفح لا يدعم الميكروفون.'); return; }
  if (state.mode === 'tap') return;

  strategy = 'vad';

  try {
    unlockAudio();
    if (state.target && state.count >= state.target) { state.count = 0; save(); }
    await listener.start();
    listenState = 'listening';
    lastActivity = Date.now();
    detectorPhase = 'calibrate';
    el.checkText.hidden = true;
    recognizer.localReady('ar-SA').then(function (ok) {
      if (ok && listenState === 'listening') startLocalCheck();
    });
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
  try { recognizer.stop(); } catch (e) {}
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
      try { recognizer.stop(); } catch (e) {}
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
  if (state.mode === 'tap') return;
  if (listenState === 'listening') stopListening();
  else startListening();
});

el.circle.addEventListener('click', function () {
  unlockAudio();
  if (state.mode !== 'tap') return;
  playTap();
  buzz(10);
  addCount();
});

el.modes.addEventListener('click', function (e) {
  const b = e.target.closest('.mode');
  if (!b) return;
  if (listenState !== 'idle') stopListening();
  state.mode = b.dataset.mode;
  save();
  render();
});

el.targets.addEventListener('click', function (e) {
  const b = e.target.closest('.chip');
  if (!b) return;
  state.target = Number(b.dataset.t);
  save();
  render();
});

el.gap.addEventListener('change', function () {
  state.gap = Number(el.gap.value);
  save();
});

el.reset.addEventListener('click', function () {
  state.count = 0;
  save();
  render();
  toast('تم تصفير العدّاد');
});

document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'hidden' && listenState !== 'idle') stopListening();
});

(async function () {
  try {
    const saved = await loadClip();
    if (saved && saved.blob) {
      clip = { blob: saved.blob, ms: (saved.meta && saved.meta.ms) || 0, type: saved.blob.type };
      clipUrl = URL.createObjectURL(saved.blob);
    }
  } catch (e) {}
  render();
})();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  });
}

/* خطّاف للفحص فقط */
window.__tasbih = { feed: handleTranscript, state: state, ref: function () { return state.reference; } };

/* ---------- فحص ذاتي ---------- */
const q = new URLSearchParams(location.search);

function postResult(text) {
  try { fetch('/result', { method: 'POST', body: text }); } catch (e) {}
}

if (q.get('selftest') === 'rec') {
  (async function () {
    const out = [];
    const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    try {
      await recorder.start();
      await sleep(1400);
      const r = await recorder.stop();
      out.push((r && r.blob.size > 800 ? 'PASS ' : 'FAIL ') + 'تسجيل من الميكروفون :: ' + (r ? r.blob.size + ' bytes · ' + r.ms + 'ms · ' + r.blob.type : 'none'));
      if (r && r.blob) {
        await saveClip(r.blob, { ms: r.ms, type: r.blob.type });
        const back = await loadClip();
        out.push((back && back.blob && back.blob.size === r.blob.size ? 'PASS ' : 'FAIL ') + 'حفظ التسجيل واسترجاعه :: ' + (back && back.blob ? back.blob.size : 0));
      }
    } catch (e) { out.push('ERROR ' + e.message); }
    postResult(out.join('\n'));
  })();
}

if (q.get('selftest') === 'mic') {
  const seconds = Number(q.get('secs') || 22);
  (async function () {
    state.mode = 'voice';
    state.target = Number(q.get('target') || 0);
    state.count = 0;
    state.reference = q.get('ref') || '';
    render();
    await new Promise(function (r) { setTimeout(r, 400); });
    await startListening();
    const started = Date.now();
    const trace = [];
    const watch = setInterval(function () {
      trace.push(Math.round((Date.now() - started) / 1000) + 's:' + state.count + ':' + listenState + ':' + strategy);
    }, 2000);
    await new Promise(function (r) { setTimeout(r, seconds * 1000); });
    clearInterval(watch);
    const finalCount = state.count;
    const finalState = listenState;
    stopListening();
    postResult('MICTEST_COUNT=' + finalCount + '\nSTATE=' + finalState + '\nSTRATEGY=' + strategy + '\nTRACE=' + trace.join(' '));
  })();
}

if (q.get('selftest') === 'pause') {
  (async function () {
    state.mode = 'voice';
    state.target = 0;
    state.count = 0;
    state.reference = '';
    render();
    await new Promise(function (r) { setTimeout(r, 300); });
    await startListening();
    const t0 = Date.now();
    const log = [];
    const iv = setInterval(function () {
      log.push(Math.round((Date.now() - t0) / 1000) + 's:' + listenState + ':' + state.count);
      if (listenState === 'paused') {
        clearInterval(iv);
        postResult('PAUSE_TEST\n' + log.join('\n') + '\nBUTTON=' + el.startBtn.textContent + '\nSTATETEXT=' + el.stateText.textContent + '\nBADGE=' + el.badge.textContent + ' hidden=' + el.badge.hidden);
      }
    }, 1000);
  })();
}

if (q.get('selftest') === 'speechsim') {
  (async function () {
    state.mode = 'voice';
    state.target = 0;
    state.count = 0;
    state.reference = 'سبحان الله';
    render();
    const lines = [];
    const feed = function (t, expect) {
      const before = state.count;
      const hits = handleTranscript(t);
      lines.push('"' + t + '" → ' + hits + ' (متوقع ' + expect + ') ' + ((hits === expect) ? 'OK' : 'FAIL'));
    };
    feed('سبحان الله', 1);
    feed('سُبْحَانَ اللَّهِ', 1);
    feed('سبحان الله سبحان الله', 2);
    feed('الحمد لله', 0);
    feed('ازيك يا حبيبتي', 0);
    feed('سبحان الله وبحمده', 1);
    feed('سبحانك اللهم', 0);
    const fails = lines.filter(function (l) { return l.indexOf('FAIL') >= 0; }).length;
    postResult('SPEECHSIM total=' + state.count + ' fails=' + fails + '\n' + lines.join('\n'));
  })();
}

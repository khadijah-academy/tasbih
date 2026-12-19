/* ==========================================================================
   محرّك الصوت — الملف الوحيد الذي يُعدَّل عند تغيير الصوت.
   الآن: تكّة خفيفة عند كل عدّة، ونغمة قصيرة عند إتمام الهدف.
   ========================================================================== */
let ctx = null;

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  return ctx;
}

export function unlockAudio() {
  try {
    const c = ac();
    if (c && c.state === 'suspended') c.resume().catch(function () {});
  } catch (e) {}
}

function tone(freq, dur, gain, type, slideTo) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

export function playTap() {
  try { tone(1180, 0.05, 0.05, 'triangle', 760); } catch (e) {}
}

export function playComplete() {
  try {
    tone(660, 0.16, 0.06, 'sine', null);
    setTimeout(function () { try { tone(990, 0.24, 0.05, 'sine', null); } catch (e) {} }, 130);
  } catch (e) {}
}

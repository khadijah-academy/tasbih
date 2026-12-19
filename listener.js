/* ==========================================================================
   الاستماع: يقرأ الميكروفون متّصلًا، ويقطّع الكلام إلى مقاطع عند السكتة،
   ويُسلّم كل مقطع كعيّنات خام إلى من يقرّر: هل هو نفس الذكر أم لا؟
   لا يُخزَّن ولا يُرسل أي صوت.
   ========================================================================== */
import { createDetector } from './detector.js';

const PRE_ROLL_MS = 600;
const BLOCK_MS = 40;

export function createListener(opts) {
  const o = opts || {};
  let ctx = null;
  let stream = null;
  let src = null;
  let proc = null;
  let sink = null;
  let det = null;
  let running = false;

  let fs = 48000;
  let elapsed = 0;            /* زمن المعالجة بالمللي ثانية */
  let sub = null;             /* ما تبقّى من كتلة غير مكتملة */
  let pre = [];               /* ما قبل بداية الكلام */
  let preLen = 0;
  let utter = null;
  let capturing = false;

  function pushPre(block) {
    pre.push(block);
    preLen += block.length;
    const maxPre = Math.round(PRE_ROLL_MS / 1000 * fs);
    while (preLen - pre[0].length >= maxPre) { preLen -= pre[0].length; pre.shift(); }
  }

  function beginUtter() {
    utter = pre.slice();
    capturing = true;
  }

  function takeUtter() {
    let n = 0;
    for (let i = 0; i < utter.length; i++) n += utter[i].length;
    const out = new Float32Array(n);
    let off = 0;
    for (let i = 0; i < utter.length; i++) { out.set(utter[i], off); off += utter[i].length; }
    utter = null;
    capturing = false;
    return out;
  }

  function rmsOf(block) {
    let s = 0;
    for (let i = 0; i < block.length; i++) s += block[i] * block[i];
    return Math.sqrt(s / block.length);
  }

  function feed(block) {
    if (capturing && utter) utter.push(block);
    else pushPre(block);

    const step = Math.max(1, Math.round(BLOCK_MS / 1000 * fs));
    for (let off = 0; off < block.length; off += step) {
      const part = block.subarray(off, Math.min(block.length, off + step));
      if (!part.length) break;
      elapsed += part.length / fs * 1000;
      const rms = rmsOf(part);
      const events = det.push(elapsed, rms);
      if (o.onLevel) o.onLevel(rms, det.threshold);
      for (let k = 0; k < events.length; k++) {
        const e = events[k];
        if (e.type === 'state') {
          if (e.state === 'speech' && !capturing) beginUtter();
          if (o.onState) o.onState(e.state);
        } else if (e.type === 'calibrated') {
          if (o.onCalibrated) o.onCalibrated(e.threshold);
        } else if (e.type === 'count') {
          const buf = capturing ? takeUtter() : null;
          if (buf && buf.length && o.onUtterance) o.onUtterance(buf, fs);
        }
      }
    }
  }

  async function start() {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    const C = window.AudioContext || window.webkitAudioContext;
    ctx = new C();
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
    fs = ctx.sampleRate;
    src = ctx.createMediaStreamSource(stream);
    proc = ctx.createScriptProcessor(4096, 1, 1);
    sink = ctx.createGain();
    sink.gain.value = 0;
    src.connect(proc);
    proc.connect(sink);
    sink.connect(ctx.destination);

    det = createDetector({ silenceMs: o.gapMs || 550, calibrate: true });
    elapsed = 0;
    pre = []; preLen = 0; utter = null; capturing = false;
    const boot = det.start(0);
    if (o.onState) boot.forEach(function (e) { if (e.type === 'state') o.onState(e.state); });

    proc.onaudioprocess = function (e) {
      if (!running) return;
      const input = e.inputBuffer.getChannelData(0);
      feed(new Float32Array(input));
    };
    running = true;
  }

  function stop() {
    running = false;
    if (proc) { try { proc.onaudioprocess = null; } catch (e) {} }
    try { if (src) src.disconnect(); } catch (e) {}
    try { if (proc) proc.disconnect(); } catch (e) {}
    try { if (sink) sink.disconnect(); } catch (e) {}
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    try { if (ctx) ctx.close(); } catch (e) {}
    stream = null; src = null; proc = null; sink = null; ctx = null; det = null;
    utter = null; capturing = false; pre = []; preLen = 0;
  }

  return { start: start, stop: stop, get running() { return running; } };
}

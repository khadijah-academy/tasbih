/* الاستماع: يقرأ مستوى الميكروفون ويُمرّره إلى الكاشف. لا يُخزَّن ولا يُرسل أي صوت. */
import { createDetector } from './detector.js';

export function createListener(opts) {
  const o = opts || {};
  let ctx = null;
  let stream = null;
  let analyser = null;
  let buf = null;
  let timer = null;
  let det = null;
  let running = false;

  async function start() {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    const C = window.AudioContext || window.webkitAudioContext;
    ctx = new C();
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
    const src = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.15;
    src.connect(analyser);
    buf = new Float32Array(analyser.fftSize);

    det = createDetector({ silenceMs: o.gapMs || 550, calibrate: true });
    const t0 = performance.now();
    const boot = det.start(0);
    if (o.onState) boot.forEach(function (e) { if (e.type === 'state') o.onState(e.state); });

    running = true;
    timer = setInterval(function () {
      if (!running) return;
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const t = performance.now() - t0;
      const events = det.push(t, rms);
      if (o.onLevel) o.onLevel(rms, det.threshold);
      for (let k = 0; k < events.length; k++) {
        const e = events[k];
        if (e.type === 'count' && o.onCount) o.onCount(e);
        else if (e.type === 'state' && o.onState) o.onState(e.state);
        else if (e.type === 'calibrated' && o.onCalibrated) o.onCalibrated(e.threshold);
      }
    }, 40);
  }

  function stop() {
    running = false;
    if (timer) clearInterval(timer);
    timer = null;
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    stream = null;
    try { if (ctx) ctx.close(); } catch (e) {}
    ctx = null;
    analyser = null;
  }

  return { start: start, stop: stop, get running() { return running; } };
}

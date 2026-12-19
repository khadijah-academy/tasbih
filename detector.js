/* كاشف التكرارات: منطق خالص بلا اعتماد على المتصفح.
   يستقبل مستوى الصوت (RMS) مع الزمن، ويُخرج حدث عدّة واحدة عند كل تكرار.

   الفكرة:
   - أول ١.٢ ثانية تُقاس فيها حساسية الغرفة تلقائيًّا (المعايرة).
   - يبدأ التكرار عندما يرتفع الصوت فوق الحدّ.
   - ينتهي التكرار عندما يهبط الصوت تحت مستوى الإغلاق مدةً تساوي «السكتة» التي تختارها.
     مستوى الإغلاق = الأكبر بين حدّ الغرفة وخُمس أعلى صوت في التكرار،
     حتى لا تُحسب الأنفاس الخفيفة تكرارًا جديدًا. */

export const DEFAULTS = {
  calibrate: true,
  calibMs: 1200,
  speechOnMs: 100,
  onsetWindowMs: 260,
  silenceMs: 600,
  minUtterMs: 250,
  maxUtterMs: 5000,
  thresholdFactor: 2.6,
  thresholdMin: 0.010,
  releaseFactor: 0.7,
  peakFactor: 0.22,
  peakDecay: 0.995,
  gapToleranceMs: 60
};

function percentile(values, p) {
  const s = values.slice().sort(function (a, b) { return a - b; });
  if (!s.length) return 0;
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))];
}

export function createDetector(options) {
  const o = Object.assign({}, DEFAULTS, options || {});

  let phase = 'idle';
  let calibStart = 0;
  let calib = [];
  let threshold = o.thresholdMin;
  let above = [];
  let quietSince = null;
  let utterStart = null;
  let peak = 0;

  function reset() {
    above = [];
    quietSince = null;
    utterStart = null;
    peak = 0;
  }

  function start(t) {
    reset();
    calib = [];
    calibStart = t;
    threshold = o.thresholdMin;
    phase = o.calibrate ? 'calibrate' : 'silence';
    return [{ type: 'state', state: phase }];
  }

  function emitCount(t, ev) {
    const end = quietSince !== null ? quietSince : t;
    const dur = end - utterStart;
    if (dur >= o.minUtterMs) ev.push({ type: 'count', durationMs: Math.round(dur), peak: Number(peak.toFixed(4)) });
    reset();
    phase = 'silence';
    ev.push({ type: 'state', state: phase });
  }

  function push(t, rms) {
    const ev = [];
    if (phase === 'idle') return ev;

    if (phase === 'calibrate') {
      calib.push(rms);
      if (t - calibStart >= o.calibMs && calib.length >= 8) {
        threshold = Math.max(o.thresholdMin, percentile(calib, 0.75) * o.thresholdFactor);
        phase = 'silence';
        ev.push({ type: 'calibrated', threshold: threshold });
        ev.push({ type: 'state', state: phase });
      }
      return ev;
    }

    if (phase === 'silence') {
      if (rms >= threshold) above.push(t);
      while (above.length && t - above[0] > o.onsetWindowMs) above.shift();
      const need = Math.max(2, Math.ceil(o.speechOnMs / 40));
      if (above.length >= need) {
        phase = 'speech';
        utterStart = above[0];
        peak = rms;
        quietSince = null;
        ev.push({ type: 'state', state: phase });
      }
      return ev;
    }

    /* phase === 'speech' */
    peak = Math.max(rms, peak * o.peakDecay);
    const closeLevel = Math.max(threshold * o.releaseFactor, peak * o.peakFactor);

    if (rms < closeLevel) {
      if (quietSince === null) quietSince = t;
    } else {
      quietSince = null;
    }

    if (quietSince !== null && t - quietSince >= o.silenceMs - o.gapToleranceMs) {
      emitCount(t, ev);
      return ev;
    }

    if (t - utterStart >= o.maxUtterMs) {
      quietSince = t;
      emitCount(t, ev);
    }
    return ev;
  }

  return {
    start: start,
    push: push,
    get phase() { return phase; },
    get threshold() { return threshold; }
  };
}

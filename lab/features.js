/* استخراج بصمة صوتية من مقطع: طاقة نطاقات ميل + DCT (MFCC).
   منطق خالص يعمل في المتصفح وفي نود. */

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
      }
    }
  }
}

function mel(f) { return 2595 * Math.log10(1 + f / 700); }
function imel(m) { return 700 * (Math.pow(10, m / 2595) - 1); }

export function makeFilterbank(sampleRate, fftSize, bands) {
  const nBands = bands || 24;
  const low = mel(80), high = mel(Math.min(7600, sampleRate / 2 - 100));
  const points = [];
  for (let i = 0; i < nBands + 2; i++) points.push(imel(low + (high - low) * i / (nBands + 1)));
  const bins = points.map(function (f) { return Math.floor((fftSize + 1) * f / sampleRate); });
  const fb = [];
  for (let b = 0; b < nBands; b++) {
    const filter = new Float32Array(fftSize / 2 + 1);
    for (let k = bins[b]; k < bins[b + 1]; k++) filter[k] = (k - bins[b]) / Math.max(1, bins[b + 1] - bins[b]);
    for (let k = bins[b + 1]; k < bins[b + 2]; k++) filter[k] = (bins[b + 2] - k) / Math.max(1, bins[b + 2] - bins[b + 1]);
    fb.push(filter);
  }
  return fb;
}

/* يحوّل عيّنات صوت إلى مصفوفة إطارات × معاملات */
export function extract(samples, sampleRate, opts) {
  const o = Object.assign({ frameMs: 25, hopMs: 10, fftSize: 512, bands: 24, coeffs: 13 }, opts || {});
  const frameLen = Math.round(sampleRate * o.frameMs / 1000);
  const hop = Math.round(sampleRate * o.hopMs / 1000);
  const fb = makeFilterbank(sampleRate, o.fftSize, o.bands);
  const frames = [];

  for (let start = 0; start + frameLen <= samples.length; start += hop) {
    const re = new Float32Array(o.fftSize);
    const im = new Float32Array(o.fftSize);
    let energy = 0;
    for (let i = 0; i < frameLen; i++) {
      const s = samples[start + i];
      energy += s * s;
      const w = 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (frameLen - 1));
      re[i] = s * w;
    }
    if (Math.sqrt(energy / frameLen) < 1e-5) continue;   /* تجاهل الصمت التام */
    fft(re, im);

    const power = new Float32Array(o.fftSize / 2 + 1);
    for (let k = 0; k <= o.fftSize / 2; k++) power[k] = re[k] * re[k] + im[k] * im[k];

    const logs = new Float32Array(fb.length);
    for (let b = 0; b < fb.length; b++) {
      let sum = 0;
      for (let k = 0; k < power.length; k++) sum += power[k] * fb[b][k];
      logs[b] = Math.log(sum + 1e-9);
    }

    const c = new Float32Array(o.coeffs);
    for (let i = 0; i < o.coeffs; i++) {
      let sum = 0;
      for (let b = 0; b < logs.length; b++) sum += logs[b] * Math.cos(Math.PI * i * (b + 0.5) / logs.length);
      c[i] = sum;
    }
    /* استبدال الطاقة الكلية بـ RMS لتفادي أثر مستوى التسجيل */
    const rms = Math.sqrt(energy / frameLen);
    c[0] = Math.log(rms + 1e-9);
    frames.push(Array.from(c));
  }

  /* تطبيع: طرح المتوسط لكل معامل (بعد الأول) */
  if (frames.length) {
    const d = frames[0].length;
    for (let k = 1; k < d; k++) {
      let mean = 0;
      for (const f of frames) mean += f[k];
      mean /= frames.length;
      for (const f of frames) f[k] -= mean;
    }
  }
  return frames;
}

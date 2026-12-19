/* ==========================================================================
   البصمة الصوتية: تحوّل موجة صوتية إلى سلسلة متجهات.
   الإطار ٢٥ مِلّي ثانية، الخطوة ١٠ مِلّي ثانية، نافذة هامينغ، FFT،
   ٢٤ نطاق ميل باللوغاريتم، ثم DCT إلى ١٣ معاملًا (MFCC) نأخذ منها ١..١٢
   ونطرح متوسّط كل معامل على مدى المقطع (CMN) حتى لا يتأثّر التشابه بمستوى
   الصوت ولا بجهاز التسجيل.
   الملف نقيّ: لا يستخدم أي واجهة متصفّح، ويعمل في Node للفحص.
   ========================================================================== */

export const FRAME_MS = 25;
export const HOP_MS = 10;
export const MEL_BANDS = 24;
export const COEFFS = 13;          /* c0..c12، والمسافة على ١..١٢ */
export const F_MIN = 80;
export const F_MAX = 4000;

function nextPow2(n) {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

function hzToMel(f) { return 2595 * Math.log10(1 + f / 700); }
function melToHz(m) { return 700 * (Math.pow(10, m / 2595) - 1); }

function melBank(fs, nfft, bands) {
  const nBins = nfft / 2 + 1;
  const melMin = hzToMel(F_MIN);
  const melMax = hzToMel(Math.min(F_MAX, fs / 2 - fs / nfft));
  const pts = [];
  for (let i = 0; i < bands + 2; i++) pts.push(melToHz(melMin + (melMax - melMin) * i / (bands + 1)));
  const bank = [];
  for (let b = 0; b < bands; b++) {
    const lo = pts[b], ctr = pts[b + 1], hi = pts[b + 2];
    const w = new Float32Array(nBins);
    for (let k = 0; k < nBins; k++) {
      const f = k * fs / nfft;
      let v = 0;
      if (f >= lo && f <= ctr) v = (f - lo) / (ctr - lo || 1);
      else if (f > ctr && f <= hi) v = (hi - f) / (hi - ctr || 1);
      w[k] = v;
    }
    bank.push(w);
  }
  return bank;
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/* قصّ الصمت من أوّلي الصوت وآخره */
export function trimActive(samples, fs, opts) {
  const o = opts || {};
  const relDb = o.relDb === undefined ? 28 : o.relDb;
  const padMs = o.padMs === undefined ? 80 : o.padMs;
  const hop = Math.max(1, Math.round(20 / 1000 * fs));
  const n = Math.floor(samples.length / hop);
  if (!n) return samples;
  const en = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < hop; k++) { const v = samples[i * hop + k]; s += v * v; }
    en[i] = Math.sqrt(s / hop);
    if (en[i] > peak) peak = en[i];
  }
  if (peak <= 1e-6) return samples;
  const floor = Math.max(peak * Math.pow(10, -relDb / 20), 1e-5);
  let first = -1, last = -1;
  for (let i = 0; i < n; i++) { if (en[i] >= floor) { first = i; break; } }
  for (let i = n - 1; i >= 0; i--) { if (en[i] >= floor) { last = i; break; } }
  if (first < 0) return samples;
  const pad = Math.round(padMs / 1000 * fs);
  const a = Math.max(0, first * hop - pad);
  const b = Math.min(samples.length, (last + 1) * hop + pad);
  return samples.subarray(a, b);
}

/* البصمة: {data, rows, cols, fs} — data مسطّحة rows×cols */
export function extractFeatures(samples, fs, opts) {
  const o = opts || {};
  const bands = o.bands || MEL_BANDS;
  const coeffs = o.coeffs || COEFFS;
  const frameLen = Math.round(FRAME_MS / 1000 * fs);
  const hop = Math.round(HOP_MS / 1000 * fs);
  if (!samples || samples.length < frameLen) return null;
  const nfft = nextPow2(frameLen);
  const bank = melBank(fs, nfft, bands);
  const nBins = nfft / 2 + 1;
  const win = new Float32Array(frameLen);
  for (let i = 0; i < frameLen; i++) win[i] = 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (frameLen - 1));

  const rows = Math.floor((samples.length - frameLen) / hop) + 1;
  const mel = new Float32Array(rows * bands);
  const re = new Float32Array(nfft);
  const im = new Float32Array(nfft);
  const power = new Float32Array(nBins);
  let kept = 0;

  for (let r = 0; r < rows; r++) {
    const off = r * hop;
    re.fill(0); im.fill(0);
    let energy = 0;
    for (let i = 0; i < frameLen; i++) {
      const s = samples[off + i];
      energy += s * s;
      re[i] = s * win[i];
    }
    if (Math.sqrt(energy / frameLen) < 1e-5) continue;  /* إطار صامت تمامًا */
    fft(re, im);
    for (let k = 0; k < nBins; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    for (let b = 0; b < bands; b++) {
      const w = bank[b];
      let s = 0;
      for (let k = 0; k < nBins; k++) s += power[k] * w[k];
      mel[kept * bands + b] = Math.log(s + 1e-9);
    }
    kept++;
  }
  if (!kept) return null;

  /* DCT-II → معاملات c0..c12، ونترك c0 (الطاقة) خارج المسافة */
  const dim = coeffs - 1;
  const data = new Float32Array(kept * dim);
  for (let r = 0; r < kept; r++) {
    for (let c = 1; c < coeffs; c++) {
      let sum = 0;
      for (let b = 0; b < bands; b++) sum += mel[r * bands + b] * Math.cos(Math.PI * c * (b + 0.5) / bands);
      data[r * dim + (c - 1)] = sum;
    }
  }

  /* CMN: طرح متوسّط كل معامل على مدى المقطع، وCMVN يقسم على الانحراف أيضًا */
  const mean = new Float64Array(dim);
  for (let r = 0; r < kept; r++) for (let k = 0; k < dim; k++) mean[k] += data[r * dim + k];
  for (let k = 0; k < dim; k++) mean[k] /= kept;
  for (let r = 0; r < kept; r++) for (let k = 0; k < dim; k++) data[r * dim + k] -= mean[k];

  if (o.cmvn) {
    const sd = new Float64Array(dim);
    for (let r = 0; r < kept; r++) for (let k = 0; k < dim; k++) sd[k] += data[r * dim + k] * data[r * dim + k];
    for (let k = 0; k < dim; k++) sd[k] = Math.sqrt(sd[k] / kept) || 1;
    for (let r = 0; r < kept; r++) for (let k = 0; k < dim; k++) data[r * dim + k] /= sd[k];
  }

  if (!o.delta) return { data: data, rows: kept, cols: dim, fs: fs };

  /* فروق زمنية (delta) تُضاف إلى المعاملات لالتقاط حركة النطق */
  const dim2 = dim * 2;
  const out = new Float32Array(kept * dim2);
  for (let r = 0; r < kept; r++) {
    for (let k = 0; k < dim; k++) {
      const a = data[Math.max(0, r - 2) * dim + k];
      const b = data[Math.min(kept - 1, r + 2) * dim + k];
      out[r * dim2 + k] = data[r * dim + k];
      out[r * dim2 + dim + k] = (b - a) / 4;
    }
  }
  return { data: out, rows: kept, cols: dim2, fs: fs };
}

/* ==========================================================================
   قرار المطابقة: هل هذا المقطع هو نفس الذكر المسجّل؟
   يُرجع مسافة (أقل = أشبه) ونسبة اختلاف الطول وسبب الرفض إن وُجد.
   ========================================================================== */
import { dtw } from './dtw.js';

export const DEFAULT_THRESHOLD = 5.0;
export const MAX_LEN_RATIO = 0.62;
export const MIN_FRAMES = 8;

function finite(f) {
  if (!f || !f.data || !f.rows || !f.cols) return false;
  for (let i = 0; i < f.data.length; i++) if (!isFinite(f.data[i])) return false;
  return true;
}

export function matchScore(tpl, utt, opts) {
  const o = opts || {};
  if (!tpl || !utt) return { ok: false, reason: 'no-template', distance: 99, frames: utt ? utt.rows : 0 };
  if (!finite(tpl) || !finite(utt)) return { ok: false, reason: 'invalid', distance: 99, frames: utt.rows };
  if (utt.rows < (o.minFrames || MIN_FRAMES)) return { ok: false, reason: 'short', distance: 99, frames: utt.rows };
  const ratio = Math.abs(utt.rows - tpl.rows) / Math.max(utt.rows, tpl.rows);
  if (ratio > (o.maxRatio || MAX_LEN_RATIO)) return { ok: false, reason: 'duration', distance: 99, ratio: ratio, frames: utt.rows };
  const d = dtw(tpl, utt, { band: o.band });
  const thr = o.threshold === undefined ? DEFAULT_THRESHOLD : o.threshold;
  return {
    ok: d.distance <= thr,
    reason: d.distance <= thr ? 'match' : 'far',
    distance: Number(d.distance.toFixed(3)),
    ratio: Number(ratio.toFixed(2)),
    frames: utt.rows
  };
}

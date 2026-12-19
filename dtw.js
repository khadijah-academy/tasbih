/* ==========================================================================
   محاذاة زمنية ديناميكية (DTW) بين بصمة التسجيل وبصمة ما سُمع.
   المسافة = متوسّط تكلفة المسار مقسومًا على عدد خطواته، فلا تُكافأ المقاطع
   القصيرة، مع نطاق سماح يمنع محاذاة مقطع قصير على جزء من الذكر.
   ========================================================================== */

function frameDist(a, b, ia, ib, dim, metric) {
  const ao = ia * dim, bo = ib * dim;
  let s = 0;
  for (let k = 0; k < dim; k++) {
    const d = a[ao + k] - b[bo + k];
    s += d * d;
  }
  return Math.sqrt(s / dim);
}

export function dtw(a, b, opts) {
  const o = opts || {};
  const n = a.rows, m = b.rows, dim = a.cols;
  if (!n || !m) return { distance: Infinity, pathLen: 0 };

  const span = Math.max(n, m);
  const band = Math.max(Math.abs(n - m) + 2, Math.round((o.band === undefined ? 0.30 : o.band) * span));

  const INF = 1e9;
  const cost = new Float64Array(n * m).fill(INF);
  const steps = new Int32Array(n * m);

  for (let i = 0; i < n; i++) {
    const j0 = Math.max(0, i - band);
    const j1 = Math.min(m - 1, i + band);
    for (let j = j0; j <= j1; j++) {
      const c = frameDist(a.data, b.data, i, j, dim, o.metric);
      let best = INF, bestSteps = 0;
      if (i === 0 && j === 0) { best = 0; bestSteps = 0; }
      else {
        if (i > 0 && j > 0) { const v = cost[(i - 1) * m + j - 1]; if (v < best) { best = v; bestSteps = steps[(i - 1) * m + j - 1]; } }
        if (i > 0) { const v = cost[(i - 1) * m + j]; if (v < best) { best = v; bestSteps = steps[(i - 1) * m + j]; } }
        if (j > 0) { const v = cost[i * m + j - 1]; if (v < best) { best = v; bestSteps = steps[i * m + j - 1]; } }
      }
      if (best >= INF) continue;
      cost[i * m + j] = best + c;
      steps[i * m + j] = bestSteps + 1;
    }
  }

  const total = cost[(n - 1) * m + (m - 1)];
  const len = steps[(n - 1) * m + (m - 1)];
  if (total >= INF || !len) return { distance: Infinity, pathLen: 0 };
  return { distance: total / len, pathLen: len };
}

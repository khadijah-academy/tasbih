/* مقارنة تسلسلين بمسافة DTW مع نطاق سماح، تُعاد مسافة طبيعية بطول المسار. */

function dist(a, b) {
  let s = 0;
  for (let i = 1; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s / Math.max(1, a.length - 1));
}

export function dtw(A, B, bandRatio) {
  const n = A.length, m = B.length;
  if (!n || !m) return Infinity;
  const band = Math.max(Math.abs(n - m) + 1, Math.round((bandRatio || 0.3) * Math.max(n, m)));
  const INF = 1e9;
  let prev = new Float64Array(m + 1).fill(INF);
  let cur = new Float64Array(m + 1).fill(INF);
  prev[0] = 0;
  const cost = new Float64Array(m + 1);

  for (let i = 1; i <= n; i++) {
    cur.fill(INF);
    const lo = Math.max(1, i - band);
    const hi = Math.min(m, i + band);
    for (let j = lo; j <= hi; j++) {
      cost[j] = dist(A[i - 1], B[j - 1]);
      const best = Math.min(prev[j - 1], prev[j], cur[j - 1]);
      cur[j] = cost[j] + best;
    }
    const t = prev; prev = cur; cur = t;
  }
  const total = prev[m];
  if (!isFinite(total) || total >= INF) return Infinity;
  return total / Math.max(n, m);
}

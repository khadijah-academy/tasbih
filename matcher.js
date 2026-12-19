/* مطابقة الكلام: يقارن ما سمعه التعرّف على الكلام بعبارة الذكر بعد تطبيع العربية. */

export function normalizeArabic(text) {
  return String(text || '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '') /* تشكيل وتطويل */
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')                      /* أ إ آ ٱ → ا */
    .replace(/\u0649/g, '\u064A')                                          /* ى → ي */
    .replace(/\u0629/g, '\u0647')                                          /* ة → ه */
    .replace(/\u0624/g, '\u0648')                                          /* ؤ → و */
    .replace(/\u0626/g, '\u064A')                                          /* ئ → ي */
    .replace(/[^\u0621-\u064A\s]/g, ' ')                                   /* علامات ولاتيني */
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text) {
  const n = normalizeArabic(text);
  return n ? n.split(' ') : [];
}

function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev; prev = cur; cur = tmp;
  }
  return prev[n];
}

function tokenClose(a, b) {
  if (a === b) return true;
  const tol = Math.max(1, Math.floor(Math.max(a.length, b.length) * 0.25));
  return lev(a, b) <= tol;
}

/* كم مرة وردت عبارة الذكر داخل ما سمعه التعرّف */
export function countMatches(transcript, reference) {
  const ref = tokenize(reference);
  const said = tokenize(transcript);
  if (!ref.length || !said.length) return 0;

  let hits = 0;
  let i = 0;
  while (i <= said.length - ref.length) {
    const window = said.slice(i, i + ref.length);
    let exact = true;
    let loose = true;
    for (let k = 0; k < ref.length; k++) {
      if (window[k] !== ref[k]) exact = false;
      if (!tokenClose(window[k], ref[k])) loose = false;
    }
    let ok = exact;
    if (!ok && loose) ok = similarity(window.join(' '), ref.join(' ')) >= 0.9;
    if (ok) { hits++; i += ref.length; } else { i++; }
  }
  return hits;
}

/* درجة تشابه عامة، للفحص والعرض */
export function similarity(a, b) {
  const x = tokenize(a).join(' ');
  const y = tokenize(b).join(' ');
  if (!x || !y) return 0;
  return Number((1 - lev(x, y) / Math.max(x.length, y.length)).toFixed(3));
}

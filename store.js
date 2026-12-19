/* تخزين التسجيل على الجهاز فقط (IndexedDB). لا يُرسل شيء إلى أي مكان. */
const DB = 'tasbih-db';
const VERSION = 1;
const STORE = 'clips';
const KEY = 'current';

function open() {
  return new Promise(function (res, rej) {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = function () {
      if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE);
    };
    r.onsuccess = function () { res(r.result); };
    r.onerror = function () { rej(r.error); };
  });
}

function tx(mode, fn) {
  return open().then(function (db) {
    return new Promise(function (res, rej) {
      const t = db.transaction(STORE, mode);
      const out = fn(t.objectStore(STORE));
      t.oncomplete = function () { res(out && out.result !== undefined ? out.result : true); };
      t.onerror = function () { rej(t.error); };
      t.onabort = function () { rej(t.error); };
    });
  });
}

export function saveClip(blob, meta) {
  return tx('readwrite', function (s) { return s.put({ blob: blob, meta: meta || {} }, KEY); });
}

export function loadClip() {
  return open().then(function (db) {
    return new Promise(function (res, rej) {
      const t = db.transaction(STORE, 'readonly');
      const req = t.objectStore(STORE).get(KEY);
      req.onsuccess = function () { res(req.result || null); };
      req.onerror = function () { rej(req.error); };
    });
  });
}

export function clearClip() {
  return tx('readwrite', function (s) { return s.delete(KEY); });
}

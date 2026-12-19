/* تخزين الأذكار على الجهاز فقط (IndexedDB): تسجيل كل ذكر وبصمته.
   لا يُرسل شيء إلى أي مكان. */
const DB = 'tasbih-db';
const VERSION = 2;
const ITEMS = 'items';
const CLIPS = 'clips';

function open() {
  return new Promise(function (res, rej) {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = function () {
      const db = r.result;
      if (!db.objectStoreNames.contains(ITEMS)) db.createObjectStore(ITEMS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(CLIPS)) db.createObjectStore(CLIPS);
    };
    r.onsuccess = function () { res(r.result); };
    r.onerror = function () { rej(r.error); };
  });
}

export function listItems() {
  return open().then(function (db) {
    return new Promise(function (res, rej) {
      const t = db.transaction(ITEMS, 'readonly');
      const req = t.objectStore(ITEMS).getAll();
      req.onsuccess = function () { res(req.result || []); };
      req.onerror = function () { rej(req.error); };
    });
  });
}

export function putItem(item) {
  return open().then(function (db) {
    return new Promise(function (res, rej) {
      const t = db.transaction(ITEMS, 'readwrite');
      t.objectStore(ITEMS).put(item);
      t.oncomplete = function () { res(true); };
      t.onerror = function () { rej(t.error); };
    });
  });
}

export function delItem(id) {
  return open().then(function (db) {
    return new Promise(function (res, rej) {
      const t = db.transaction(ITEMS, 'readwrite');
      t.objectStore(ITEMS).delete(id);
      t.oncomplete = function () { res(true); };
      t.onerror = function () { rej(t.error); };
    });
  });
}

/* الترقية من النسخة القديمة: تسجيل واحد محفوظ تحت المفتاح current */
export function legacyClip() {
  return open().then(function (db) {
    return new Promise(function (res) {
      if (!db.objectStoreNames.contains(CLIPS)) { res(null); return; }
      const t = db.transaction(CLIPS, 'readonly');
      const req = t.objectStore(CLIPS).get('current');
      req.onsuccess = function () { res(req.result || null); };
      req.onerror = function () { res(null); };
    });
  });
}

export function clearLegacy() {
  return open().then(function (db) {
    return new Promise(function (res) {
      if (!db.objectStoreNames.contains(CLIPS)) { res(false); return; }
      const t = db.transaction(CLIPS, 'readwrite');
      t.objectStore(CLIPS).delete('current');
      t.oncomplete = function () { res(true); };
      t.onerror = function () { res(false); };
    });
  });
}

// IndexedDB persistence. Everything is loaded into memory at startup;
// individual records are written back as they change.

const DB_NAME = 'guihua';
const DB_VERSION = 1;
let dbp = null;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('decks')) db.createObjectStore('decks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('progress')) db.createObjectStore('progress', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const getAll = store => tx(store, 'readonly', s => s.getAll());
export const put = (store, value, key) => tx(store, 'readwrite', s => { key === undefined ? s.put(value) : s.put(value, key); });
export const del = (store, key) => tx(store, 'readwrite', s => { s.delete(key); });
export const clear = store => tx(store, 'readwrite', s => { s.clear(); });
export const putMany = (store, values) => tx(store, 'readwrite', s => { for (const v of values) s.put(v); });
export const delMany = (store, keys) => tx(store, 'readwrite', s => { for (const k of keys) s.delete(k); });

export async function getKV() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction('kv', 'readonly');
    const s = t.objectStore('kv');
    const out = {};
    const req = s.openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (c) { out[c.key] = c.value; c.continue(); } else resolve(out);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function requestPersistence() {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* ignore */ }
}

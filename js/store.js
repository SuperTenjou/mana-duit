// Local storage (IndexedDB). The app always reads and writes here first, so it works offline.
import { emptyState } from './engine.js';

const LISTS = ['income', 'bill', 'living', 'debt', 'goal', 'event', 'txn', 'baseline'];
let db;
const records = new Map();
const listeners = new Set();

const wrap = (req) => new Promise((ok, bad) => { req.onsuccess = () => ok(req.result); req.onerror = () => bad(req.error); });
const finished = (tx) => new Promise((ok, bad) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => bad(tx.error); });

export const saving = () => !!db;
export async function open() {
  // Some previews and private windows block storage. The app then runs in memory and says so.
  try { await openDb(); } catch (e) { if (e?.name !== 'SecurityError' && typeof indexedDB !== 'undefined') throw e; }
}
async function openDb() {
  const req = indexedDB.open('money', 1);
  req.onupgradeneeded = () => { req.result.createObjectStore('records', { keyPath: 'id' }); req.result.createObjectStore('meta'); };
  db = await wrap(req);
  for (const r of await wrap(db.transaction('records').objectStore('records').getAll())) records.set(r.id, r);
}
async function save(list) {
  if (!db) { for (const r of list) records.set(r.id, r); return; }
  const tx = db.transaction('records', 'readwrite');
  for (const r of list) tx.objectStore('records').put(r);
  await finished(tx);
  for (const r of list) records.set(r.id, r);
}
export const getMeta = async (k) => db && wrap(db.transaction('meta').objectStore('meta').get(k));
export const setMeta = async (k, v) => { if (!db) return; const tx = db.transaction('meta', 'readwrite'); tx.objectStore('meta').put(v, k); await finished(tx); };
export const onChange = (f) => listeners.add(f);
const tell = (local) => listeners.forEach((f) => f(local));

export const isSetUp = () => records.has('settings') && !records.get('settings').deleted;
export const newId = () => crypto.randomUUID();

/** changes: [{ kind, id?, data } | { kind, id, remove: true }]. `data` is merged into what is there. */
export async function commit(changes) {
  const updated = Date.now();
  await save(changes.map((c) => {
    const id = c.id || c.data?.id || newId();
    const old = records.get(id);
    return { id, kind: c.kind, data: c.remove ? old?.data ?? {} : { ...(old?.deleted ? {} : old?.data), ...c.data, id }, deleted: !!c.remove, updated: Math.max(updated, (old?.updated || 0) + 1), dirty: 1 };
  }));
  tell(true);
}
export function state(today) {
  const S = emptyState(today);
  for (const r of records.values()) {
    if (r.deleted) continue;
    if (r.kind === 'settings') S.settings = { ...S.settings, ...r.data };
    else if (LISTS.includes(r.kind)) S[r.kind].push(r.data);
  }
  S.txn.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.at || 0) - (a.at || 0)));
  return S;
}

/* ---------- used by sync ---------- */
export const dirty = () => [...records.values()].filter((r) => r.dirty);
export async function markClean(sent) {
  await save(sent.filter((r) => records.get(r.id)?.updated === r.updated).map((r) => ({ ...r, dirty: 0 })));
}
/** Newest edit of a record wins. */
export async function receive(rows) {
  const take = rows.filter((r) => (records.get(r.id)?.updated || 0) < r.updated).map((r) => ({ ...r, dirty: 0 }));
  if (take.length) { await save(take); tell(false); }
}

/* ---------- backup ---------- */
export function toChanges(S) {
  return [{ kind: 'settings', id: 'settings', data: S.settings }, ...LISTS.flatMap((k) => (S[k] || []).map((data) => ({ kind: k, id: data.id, data })))];
}
export function checkBackup(S) {
  if (!S?.settings || typeof S.settings.openCash !== 'number' || !/^\d{4}-\d\d-\d\d$/.test(S.settings.openDate || '')) return false;
  return LISTS.every((k) => S[k] === undefined || (Array.isArray(S[k]) && S[k].every((x) => x && typeof x.id === 'string')));
}
export async function restore(S) {
  const keep = new Set(toChanges(S).map((c) => c.id));
  const gone = [...records.values()].filter((r) => !r.deleted && !keep.has(r.id)).map((r) => ({ kind: r.kind, id: r.id, remove: true }));
  await commit([...gone, ...toChanges(S)]);
}
export async function eraseDevice() {
  if (!db) { records.clear(); return; }
  const tx = db.transaction(['records', 'meta'], 'readwrite');
  tx.objectStore('records').clear(); tx.objectStore('meta').clear();
  await finished(tx); records.clear();
}

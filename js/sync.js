// Supabase sign-in and sync. Optional: with no keys in config.js the app stays on this device.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import * as store from './store.js';

export const configured = !!(SUPABASE_URL && SUPABASE_KEY);
export const status = { user: null, text: configured ? 'Not signed in' : 'Saved on this device only', error: false };
let client, busy = false, again = false, timer;
const watchers = new Set();
export const onStatus = (f) => watchers.add(f);
const say = (text, error = false) => { Object.assign(status, { text, error }); watchers.forEach((f) => f()); };

export async function start() {
  if (!configured) return;
  await new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = 'vendor/supabase.js'; s.onload = ok; s.onerror = bad; document.head.append(s);
  });
  client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const { data } = await client.auth.getSession();
  status.user = data.session?.user || null;
  store.onChange((local) => { if (local) { clearTimeout(timer); timer = setTimeout(sync, 1200); } });
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sync());
  if (status.user) sync(); else say('Not signed in');
}
export async function signIn(email, password, create) {
  const { data, error } = await (create ? client.auth.signUp({ email, password }) : client.auth.signInWithPassword({ email, password }));
  if (error) throw new Error(error.message);
  if (!data.session) throw new Error('Check your email to confirm the account, then sign in.');
  const last = await store.getMeta('user');
  if (last && last !== data.user.id) { await client.auth.signOut(); throw new Error('This device holds another account\'s data. Back it up, erase this device, then sign in.'); }
  await store.setMeta('user', data.user.id);
  status.user = data.user;
  await sync();
}
export async function signOut() { await client.auth.signOut(); status.user = null; say('Not signed in'); }
export const db = () => client;

export async function sync() {
  if (!client || !status.user) return;
  if (busy) { again = true; return; }
  if (!navigator.onLine) { say(`Offline. ${store.dirty().length} change(s) waiting`); return; }
  busy = true; say('Syncing');
  try {
    const mine = store.dirty();
    for (let i = 0; i < mine.length; i += 200) {
      const part = mine.slice(i, i + 200);
      const { error } = await client.from('records').upsert(part.map(({ id, kind, data, updated, deleted }) => ({ user_id: status.user.id, id, kind, data, updated, deleted })), { onConflict: 'user_id,id' });
      if (error) throw error;
      await store.markClean(part);
    }
    // Re-read the last 10 seconds each time, so a row saved at the same moment is not missed.
    const cursor = (await store.getMeta('cursor')) || '1970-01-01T00:00:00Z';
    const since = new Date(Math.max(0, Date.parse(cursor) - 10000)).toISOString();
    let newest = cursor;
    for (let page = 0; ; page++) {
      const { data, error } = await client.from('records').select('id,kind,data,updated,deleted,synced_at').gt('synced_at', since).order('synced_at').order('id').range(page * 500, page * 500 + 499);
      if (error) throw error;
      await store.receive(data.map(({ synced_at, ...r }) => r));
      if (data.length) newest = data.at(-1).synced_at;
      if (data.length < 500) break;
    }
    await store.setMeta('cursor', newest);
    say(`Synced ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  } catch (e) {
    say(`Could not sync: ${e.message || 'no connection'}. Your entries are safe on this device.`, true);
  } finally {
    busy = false;
    if (again) { again = false; sync(); }
  }
}

// Bill reminders. On iPhone these only work after the app is added to the Home Screen.
import { VAPID_PUBLIC_KEY } from './config.js';
import { db, status } from './sync.js';

export function whyNot() {
  if (!VAPID_PUBLIC_KEY) return 'Reminders are not set up yet. See README, part 5.';
  if (!status.user) return 'Sign in first, so the server knows which bills to check.';
  if (!('PushManager' in window)) return 'Add this app to your Home Screen, then open it from there to turn on reminders.';
  return '';
}
export async function isOn() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  return !!(await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription());
}
export async function turnOn() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them in iPhone Settings for this app.');
  const reg = await navigator.serviceWorker.ready;
  const raw = atob(VAPID_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/'));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
  const { error } = await db().from('push_devices').upsert({ user_id: status.user.id, endpoint: sub.endpoint, subscription: sub.toJSON() });
  if (error) { await sub.unsubscribe(); throw error; }
}
export async function turnOff() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!sub) return;
  await db()?.from('push_devices').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}

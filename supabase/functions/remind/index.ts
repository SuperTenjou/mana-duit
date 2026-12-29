// Runs on a timer (see reminders.sql) and sends reminders to each signed-in device.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';
import { message, stateFrom } from './message.js';

const env = (k: string) => Deno.env.get(k) ?? '';
webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));

/** New projects have SUPABASE_SECRET_KEYS (a JSON list); older ones have SUPABASE_SERVICE_ROLE_KEY. */
function adminKey() {
  const list = env('SUPABASE_SECRET_KEYS');
  const keys = list ? JSON.parse(list) : {};
  return keys.default ?? Object.values(keys)[0] ?? env('SUPABASE_SERVICE_ROLE_KEY');
}

Deno.serve(async (req) => {
  const secret = env('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('No', { status: 401 });
  const { kind } = await req.json();
  const db = createClient(env('SUPABASE_URL'), adminKey());
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); // Malaysia, UTC+8

  const { data: devices, error } = await db.from('push_devices').select('*');
  if (error) return new Response(error.message, { status: 500 });
  let sent = 0;
  for (const user of new Set(devices.map((d) => d.user_id))) {
    const rows = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await db.from('records').select('kind,data,deleted').eq('user_id', user).order('id').range(i, i + 999);
      if (error) return new Response(error.message, { status: 500 });
      rows.push(...data);
      if (data.length < 1000) break;
    }
    const note = message(stateFrom(rows, today), today, kind);
    if (!note) continue;
    for (const d of devices.filter((x) => x.user_id === user)) {
      try { await webpush.sendNotification(d.subscription, JSON.stringify(note)); sent++; } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await db.from('push_devices').delete().eq('endpoint', d.endpoint);
        else console.error(e.statusCode, e.body);
      }
    }
  }
  return Response.json({ sent });
});

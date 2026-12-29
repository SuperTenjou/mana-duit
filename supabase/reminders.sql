-- Run after the "remind" function is deployed. Replace YOUR-PROJECT and YOUR-CRON-SECRET first.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('bills-9am-malaysia', '0 1 * * *', $$
  select net.http_post(url := 'https://YOUR-PROJECT.supabase.co/functions/v1/remind',
    headers := '{"Content-Type":"application/json","x-cron-secret":"YOUR-CRON-SECRET"}'::jsonb, body := '{"kind":"bills"}'::jsonb) $$);
select cron.schedule('log-9pm-malaysia', '0 13 * * *', $$
  select net.http_post(url := 'https://YOUR-PROJECT.supabase.co/functions/v1/remind',
    headers := '{"Content-Type":"application/json","x-cron-secret":"YOUR-CRON-SECRET"}'::jsonb, body := '{"kind":"log"}'::jsonb) $$);

-- Test it now: remove the two dashes on the next three lines, run only those, and watch your phone.
-- It sends "Nothing logged today", so it stays silent if you already logged spending today.
-- select net.http_post(url := 'https://YOUR-PROJECT.supabase.co/functions/v1/remind',
--   headers := '{"Content-Type":"application/json","x-cron-secret":"YOUR-CRON-SECRET"}'::jsonb,
--   body := '{"kind":"log"}'::jsonb);

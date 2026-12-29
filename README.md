# Mana Duit

A personal money tracker for iPhone: safe to spend today, spending by type, debts with float, and a mitigation plan when you fall behind.

Your figures are never in this folder. They live on your device and, after you sign in, in your own Supabase database.

**Do not commit `my-plan.json` or any backup file.**

## 1. Create the database

1. In Supabase, create a new project. Save the database password.
2. **SQL Editor**: paste all of `supabase/schema.sql` and run it.
3. **Authentication > Users > Add user > Create new user**: your email, a strong password, and tick **Auto Confirm User**.
4. **Authentication > Sign In / Providers**: turn off **Allow new users to sign up** and save.

## 2. Connect the app

Open `js/config.js` and fill in:

- `SUPABASE_URL`: `https://YOUR-PROJECT.supabase.co`
- `SUPABASE_KEY`: the publishable key from **Settings > API Keys**, starting with `sb_publishable_`

Never put a key starting with `sb_secret_` in this folder.

## 3. Publish

1. Create a GitHub repository and upload the **contents** of this folder, so `index.html` is at the top level.
2. **Settings > Pages**: deploy from a branch, `main`, `/ (root)`.
3. Open the page on your computer, choose **Load a plan file** and pick `my-plan.json`.
4. Open Settings in the app (top right) and sign in. Leave **Create a new account** off. Wait for "Synced".

## 4. Add it to your iPhone

Open the page in Safari, tap Share, then **Add to Home Screen**. Open it from there and sign in. Do not load the plan file again.

## 5. Bill reminders (optional)

Run these from this folder. `YOUR-PROJECT` is the first part of your Supabase address.

1. `npx web-push generate-vapid-keys`. Put the public key in `js/config.js`, change `VERSION` in `sw.js`, and publish both.
2. `npx supabase login`
3. `npx supabase secrets set --project-ref YOUR-PROJECT VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com CRON_SECRET=...` (make up a long random value for `CRON_SECRET`)
4. `npx supabase functions deploy remind --project-ref YOUR-PROJECT`
5. Paste `supabase/reminders.sql` into the SQL Editor, replace both placeholders **there**, and run it. Do not save your secret in the file.
6. On the iPhone, open the app from the Home Screen, then **Settings > Bill reminders**.

## Changing the code

| File | What it does |
|---|---|
| `js/engine.js` | All calculations. No screen code. |
| `js/app.js` | Screens and buttons |
| `js/view.js`, `js/icons.js` | Money text, charts, forms, icons |
| `css/app.css` | The look. Colours are at the top. |
| `js/store.js` | Saving on the device |
| `js/sync.js`, `js/push.js` | Supabase sync and reminders |

- Run `npm test` after changing `engine.js`, then copy it to `supabase/functions/remind/engine.js`.
- Change `VERSION` in `sw.js` every time you publish, or phones keep the old version.
- Add `?today=2027-04-01` to the address to see the app on another day. Do not save entries in that mode.
- To rename the app, edit `js/config.js`, `index.html` and `manifest.webmanifest`.

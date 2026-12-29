// Screens and actions. All calculations live in engine.js.
import * as E from './engine.js';
import * as store from './store.js';
import * as sync from './sync.js';
import * as push from './push.js';
import { APP_NAME } from './config.js';
import { icon } from './icons.js';
import { esc, rm, rm0, shortDate, fullDate, monthYear, span, line, figure, stubs, ring, bars, curve, TONES, form, show as openSheet, closeSheet, wait, toast } from './view.js';

const $ = (q) => document.querySelector(q);
/** Local calendar date. ?today=YYYY-MM-DD lets you test another day. */
const fake = new URLSearchParams(location.search).get('today');
const today = () => { if (fake) return fake; const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const stamp = () => ({ at: Date.now() });

let S, P, F;                         // state, forecast, floats
let tab = 'today', period = 'cycle', onlyCat = '', side = 'debts', dayBar = null, payBar = null, allDue = false, allFix = false;
const reload = () => { S = store.state(today()); P = E.project(S, today()); F = E.floats(S, today(), P); };
const put = (kind, data, id) => store.commit([{ kind, id: id || data.id, data }]);
const nameOf = (id) => [...S.debt, ...S.goal].find((x) => x.id === id)?.name || 'Deleted item';

/* ================= screens ================= */
const screens = {
  today() {
    const t = today(), d = E.dayStatus(S, t), over = d.safe < 0, big = S.settings.bigDay;
    const log = S.txn.filter((x) => x.date === t);
    const soon = d.due.filter((x) => x.date <= E.addDays(t, 7)).sort((a, b) => isIncoming(b) - isIncoming(a));
    const y = S.settings.seen !== E.addDays(t, -1) ? E.yesterdayLeft(S, t) : null;
    const noPay = d.due.some((x) => x.kind === 'income' && x.date <= t);
    return `<button class="ticket ${over ? 'red' : ''}" data-act="maths"><div class="up"><div class="lab"><span>${over ? 'Over today by' : 'Safe to spend today'}</span>${icon('go')}</div>${figure(d.safe)}</div>
        <div class="down">${stubs(d.daysLeft, (i) => `${i ? 'off' : ''} ${big?.on && E.weekday(E.addDays(t, i)) === big.dow ? 'tall' : ''}`)}<div class="ends"><span>${rm0(Math.max(0, d.pool))} for ${d.daysLeft} day${d.daysLeft === 1 ? '' : 's'}</span><span>Payday ${shortDate(d.cycle.end)}</span></div></div></button>
      ${noPay ? dueList(soon, t, 'Did your pay arrive?') : ''}
      ${warning()}
      ${y ? yesterdayCard(y) : ''}
      ${noPay ? '' : dueList(soon, t, 'Due this week')}
      <h2>Today's spending</h2>
      ${log.length ? `<div class="list">${log.map(txnRow).join('')}</div>` : empty('No spending yet', 'Bought something? Log it before you forget.', 'log', 'Log a purchase')}
      <h2>Plans changed?</h2>
      <div class="list">${changeRows()}</div>`;
  },

  spending() {
    const t = today(), c = E.cycleOf(S.settings.payday, t);
    const [from, to, label] = {
      cycle: [c.start, c.end, `Since payday, ${shortDate(c.start)}`],
      month: [`${t.slice(0, 7)}-01`, `${E.addMonths(t.slice(0, 7), 1)}-01`, monthYear(t)],
      year: [`${t.slice(0, 4)}-01-01`, `${+t.slice(0, 4) + 1}-01-01`, t.slice(0, 4)],
      all: ['0000-01-01', '9999-01-01', 'Everything logged'],
    }[period];
    const sp = E.spendingByType(S, from, to);
    const rows = S.txn.filter((x) => x.date >= from && x.date < to && (!onlyCat || (x.type === 'expense' && x.cat === onlyCat)));
    const days = [...new Set(rows.map((r) => r.date))];
    const tone = (i) => TONES[Math.min(i, 4)];
    return `${segment('period', period, [['cycle', 'Payday'], ['month', 'Month'], ['year', 'Year'], ['all', 'All']])}
      ${sp.total ? `<div class="card">${ring(sp.parts, sp.total)}<p class="foot" style="text-align:center;margin-bottom:14px">${esc(label)}</p>
        ${sp.parts.map((p, i) => `<button class="rank" data-act="cat" data-v="${esc(p.cat)}" aria-pressed="${onlyCat === p.cat}"><em>${icon(p.cat)}</em><div><span>${esc(p.cat)}</span><b>${rm(p.amount)}<small>${Math.round((p.amount / sp.total) * 100)}%</small></b></div><u><i style="width:${(p.amount / sp.parts[0].amount) * 100}%;background:${tone(i)}"></i></u></button>`).join('')}</div>
        ${dailyCard(sp.list, from, to, t)}` : empty('Nothing here yet', 'Your chart starts with the first purchase you log.', 'log', 'Log a purchase')}
      ${sp.debtPaid ? `<p class="foot">You also paid ${rm(sp.debtPaid)} towards debts. It stays out of the chart so nothing counts twice.</p>` : ''}
      ${days.length ? `<h2>${onlyCat ? esc(onlyCat) : 'Every entry'}${onlyCat ? `<button class="plain" data-act="cat" data-v="${esc(onlyCat)}">Show all</button>` : ''}</h2>` : ''}
      ${days.slice(0, 60).map((d, i) => `<p class="foot" style="margin:${i ? 18 : 0}px 4px 8px">${d === t ? 'Today' : fullDate(d)}</p><div class="list">${rows.filter((r) => r.date === d).map(txnRow).join('')}</div>`).join('')}
      ${days.length > 60 ? '<p class="foot">Showing the latest 60 days. The full list is in Settings, under Download.</p>' : ''}`;
  },

  plan() {
    const t = today(), left = E.totalOwed(S, t), end = P.debtFree;
    const months = end ? Math.max(1, Math.round(E.daysBetween(t, end) / 30.4)) : 0;
    const debts = E.orderedItems(S).filter((x) => x.is === 'debt'), goals = [...E.orderedItems(S).filter((x) => x.is === 'goal'), ...S.goal.filter((g) => !(g.target > 0)).map((g) => ({ ...g, is: 'goal' }))];
    const open = debts.filter((d) => E.owed(S, d, t) > 0), done = debts.filter((d) => E.owed(S, d, t) <= 0);
    const list = side === 'debts' ? [...open, ...done] : goals;
    return `<div class="ticket"><div class="up"><div class="lab"><span>${left > 0 ? 'Debt-free in' : 'Debts'}</span></div><div class="big word num">${left <= 0 ? 'All clear' : end ? monthYear(end) : 'No end yet'}</div></div>
        <div class="down">${months ? stubs(Math.min(months, 48), () => '') : ''}<div class="ends"><span>${rm0(left)} to go</span><span>${months ? `${months} month${months === 1 ? '' : 's'}` : ''}</span></div></div></div>
      ${P.firstShort && left > 0 ? warning() : ''}
      <div style="height:22px"></div>
      ${segment('side', side, [['debts', `Debts${open.length ? `, ${open.length}` : ''}`], ['goals', `Goals${goals.length ? `, ${goals.length}` : ''}`]])}
      ${list.length ? list.map(itemCard).join('') : side === 'debts' ? empty('No debts', 'Add anything you owe, even RM10 to a friend.') : empty('No goals yet', 'Save for anything. A trip, a phone, or just a safety net.')}
      <div class="pair"><button class="soft" data-act="${side === 'debts' ? 'debt' : 'goal'}">Add a ${side === 'debts' ? 'debt' : 'goal'}</button><button class="soft" data-act="order" ${P.items.length > 1 ? '' : 'disabled'}>Change order</button></div>
      <p class="foot">Monthly payments always go first. Extra money then goes down your order, starting with ${esc(P.items.find((x) => P.finish[x.id] !== t)?.name || 'the first item')}.</p>`;
  },

  timeline() {
    const t = today(), base = S.baseline[0], fixes = E.mitigations(S, t, P);
    const live = Object.entries(F).filter(([, f]) => f.status !== 'done');
    const money = live.length ? Math.min(...live.map(([, f]) => f.money)) : 0, short = P.firstShort;
    const gap = base ? E.totalOwed(S, t) - E.plannedOwed(base, t) : 0;
    const actual = base && [base.points[0], ...cycleDates(base.date, t).map((d) => [d, E.totalOwed(S, d)]), [t, E.totalOwed(S, t)]];
    const rows = P.rows.slice(0, 14), sel = Math.min(rows.length - 1, payBar ?? Math.max(0, rows.findIndex((r) => r.short > 0.01)));
    const r = rows[sel];
    return `${short ? `<div class="ticket"><div class="up"><div class="lab"><span>You run short by</span></div>${figure(Math.round(short.short))}</div><div class="down"><div class="ends" style="margin:0"><span>${shortDate(short.start)} to ${shortDate(E.addDays(short.end, -1))}</span><span>${P.worstShort > short.short + 1 ? `${rm0(P.worstShort)} at worst` : ''}</span></div></div></div>`
      : `<div class="ticket"><div class="up"><div class="lab"><span>Money float</span></div>${figure(money)}</div><div class="down"><div class="ends" style="margin:0"><span>${live.length ? (money ? 'You can lose this much and still meet every date' : 'No room left. One of your dates is at its limit') : 'Give a debt or goal a finish-by date to see your float'}</span></div></div></div>`}
      ${fixes.length ? `<h2>Ways to catch up</h2><div class="list">${(allFix ? fixes : fixes.slice(0, 3)).map((m) => `<div class="row"><div class="t"><span>${esc(m.text.replace(/\d{4}-\d\d-\d\d/, fullDate))}</span><small>${[m.cash > 0.5 ? `Closes ${rm0(m.cash)} of the gap` : '', m.days > 0 ? `wins back ${span(m.days)}` : ''].filter(Boolean).join(', ').replace(/^w/, 'W')}</small></div><button class="plain" data-act="fix" data-id="${m.id}" aria-label="Use: ${esc(m.text)}">Use</button></div>`).join('')}${fixes.length > 3 && !allFix ? `<button class="row" data-act="allfix"><div class="t" style="color:var(--accent)"><span>Show ${fixes.length - 3} more</span></div></button>` : ''}</div>${leftOver()}` : ''}
      <h2>Float</h2>${P.items.length ? gantt(t) : empty('Nothing to schedule', 'Add a debt or a goal and its bar shows up here.', 'debt', 'Add a debt')}
      <h2>Each payday</h2>
      <div class="card"><div class="read"><div><b>${shortDate(r.start)} to ${shortDate(E.addDays(r.end, -1))}</b><br><small>${r.short > 0.01 ? 'Ends short' : 'Cash left at the end'}</small></div><span class="num ${r.short > 0.01 ? 'bad' : ''}">${rm0(r.closing)}</span></div>
        ${bars(rows.map((x) => ({ v: x.closing, name: `${shortDate(x.start)}, ends with ${rm0(x.closing)}` })), sel, 'paybar')}
        <div class="axis"><span>${monthYear(rows[0].start)}</span><span>${monthYear(rows.at(-1).start)}</span></div>
        <div class="ledger">${line('Start with', rm0(r.opening))}${line('Money in', rm0(r.income))}${r.bills ? line('Bills', rm0(-r.bills)) : ''}${line('Everyday spending', rm0(-r.living))}${r.events ? line('Trips and one-offs', rm0(-r.events)) : ''}${r.minimum ? line('Debt payments', rm0(-r.minimum)) : ''}${r.extras.map((x) => line(`Extra to ${esc(x.name)}`, rm0(-x.amount))).join('')}${line('End with', rm0(r.closing), `total ${r.closing < -0.01 ? 'bad' : ''}`)}</div></div>
      <h2>Plan against actual${base ? '<button class="plain" data-act="baseline">Reset</button>' : ''}</h2>
      ${base && base.points[0][1] > 0 ? `<div class="card"><b>${Math.abs(gap) < 1 ? 'Right on plan' : gap > 0 ? `${rm0(gap)} behind plan` : `${rm0(-gap)} ahead of plan`}</b><br><small>Debt left, compared with the plan from ${shortDate(base.date)}</small>${curve(base.points, actual)}<div class="key"><span style="--k:var(--t4)">Plan</span><span style="--k:var(--tix)">Actual</span></div></div>` : empty('No plan yet', 'Save today\'s forecast, then see each month if you keep up.', 'baseline', 'Set the plan')}`;
  },

  settings() {
    const list = (title, kind, rows, add) => `<h2>${title}</h2><div class="list">${rows.map(([id, a, b, c]) => `<button class="row" data-act="${kind}" data-id="${id}"><div class="t"><span>${esc(a)}</span><small>${esc(c)}</small></div><b>${b}</b>${icon('go', 'go')}</button>`).join('')}<button class="row" data-act="${kind}"><div class="t" style="color:var(--accent)"><span>${add}</span></div></button></div>`;
    const until = (x) => `${ordinal(x.day)} of the month, ${monthYear(x.from)}${x.to ? ` to ${monthYear(x.to)}` : ' onwards'}`;
    const paid = new Set(S.txn.map((x) => x.ref)), cut = (S.settings.cuts || []).find((c) => c.to > today());
    const row = (act, a, b = '', cls = '') => `<button class="row" data-act="${act}"><div class="t ${cls}"><span>${a}</span></div>${b ? `<b>${b}</b>` : ''}${icon('go', 'go')}</button>`;
    return `${list('Money in', 'income', S.income.map((x) => [x.id, x.name, rm(x.amount), until(x)]), 'Add income')}
      ${list('Monthly bills', 'bill', S.bill.map((x) => [x.id, x.name, rm(x.amount), until(x)]), 'Add a bill')}
      ${list('Everyday budget', 'living', [...S.living].sort((a, b) => (a.from < b.from ? -1 : 1)).map((x) => [x.id, x.name, `${rm(x.amount)} a month`, `From ${fullDate(x.from)}`]), 'Add a budget')}
      ${list('Trips and one-offs', 'event', S.event.filter((e) => !paid.has(e.id)).sort((a, b) => (a.date < b.date ? -1 : 1)).map((x) => [x.id, x.name, rm(x.amount), `${fullDate(x.date)}${x.est ? ', estimate' : ''}`]), 'Add a one-off')}
      <h2>App</h2><div class="list">${row('settings', 'Payday, shopping day and types')}${row('push', 'Bill reminders', '<span id="push-state"></span>')}${cut ? row('endcut', `End the ${cut.pct}% spending cut early`) : ''}</div>
      <h2>Your data</h2><div class="list"><div class="row"><div class="t"><span>${sync.status.user ? esc(sync.status.user.email) : 'Sync'}</span><small id="sync-state" class="${sync.status.error ? 'bad' : ''}">${esc(sync.status.text)}</small></div>${sync.configured ? `<button class="plain" data-act="${sync.status.user ? 'signout' : 'signin'}">${sync.status.user ? 'Sign out' : 'Sign in'}</button>` : ''}</div>
        ${row('backup', 'Download a backup')}${row('csv', 'Download entries for Excel')}${row('import', 'Load a backup or plan file')}${row('erase', 'Erase this device', '', 'bad')}</div>`;
  },
};

/* ---------- pieces ---------- */
const dow = (n) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][n];
const ordinal = (n) => `${n}${[11, 12, 13].includes(n) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const cycleDates = (from, to) => { const out = []; for (let c = E.cycleOf(S.settings.payday, from); c.end < to; c = { end: E.cycleOf(S.settings.payday, c.end).end }) out.push(c.end); return out; };
const segment = (act, now, opts) => `<div class="seg" role="group">${opts.map(([k, n]) => `<button data-act="${act}" data-v="${k}" aria-pressed="${now === k}">${n}</button>`).join('')}</div>`;
const empty = (title, text, act, label) => `<div class="card empty"><b>${title}</b><p>${text}</p>${act ? `<button class="soft" data-act="${act}">${label}</button>` : ''}</div>`;
const dueList = (l, t, title) => (l.length ? `<h2>${title}</h2>${(allDue ? l : l.slice(0, 4)).map((x) => dueRow(x, t)).join('')}${l.length > 4 && !allDue ? `<button class="plain" data-act="alldue">Show all ${l.length}</button>` : ''}` : '');
const isIncoming = (x) => x.kind === 'income' || x.type === 'in';
const changeRows = () => [['cheat', 'Fun', 'Cheat month', 'Set a budget for a treat or a trip'], ['extra', 'debt', 'Paid extra', 'Finish a debt sooner'], ['gain', 'in', 'Extra money', 'Side job, bonus or a gift'], ['commit', 'alert', 'New commitment', 'A sudden or monthly cost']]
  .map(([act, i, a, b]) => `<button class="row pic" data-act="${act}"><em>${icon(i)}</em><div class="t"><span>${a}</span><small>${b}</small></div>${icon('go', 'go')}</button>`).join('');

function warning() {
  const late = Object.entries(F).filter(([, f]) => f.status === 'late');
  const r = P.firstShort;
  if (!r && !late.length) return '';
  const [a, b] = r ? [`Short ${rm0(r.short)} from ${shortDate(r.start)}`, 'Your dates assume you cover this'] : [`${esc(nameOf(late[0][0]))} will be late`, late.length > 1 ? `And ${late.length - 1} more. See how to catch up` : 'See how to catch up'];
  return `<button class="row pic alert" data-act="go" data-v="timeline"><em>${icon('alert')}</em><div class="t"><span>${a}</span><small>${b}</small></div>${icon('go', 'go')}</button>`;
}
function yesterdayCard(y) {
  const card = (a, b, btns) => `<div class="card note"><b>${a}</b><p style="color:var(--ink-2)">${b}</p>${btns}</div>`;
  if (!y.logged) return card('Nothing logged yesterday', 'A zero-spend day, or did one slip by?', '<div class="pair"><button class="soft" data-act="logy">Add it</button><button class="soft" data-act="seen">Spent nothing</button></div>');
  if (y.left > 0.99) return card(`Nice, ${rm(y.left)} left from yesterday`, 'It is back in your money. Use it however you like.', `<div class="pair"><button class="soft" data-act="seen">Keep it</button><button class="soft" data-act="useleft" data-v="${y.left}">Send it somewhere</button></div>`);
  if (y.left < -0.99) return card(`Yesterday went over by ${rm(-y.left)}`, 'The days left are a little smaller to make up for it.', '<div style="margin-top:14px"><button class="soft" data-act="seen">Got it</button></div>');
  return '';
}
const dueRow = (x, t) => `<div class="due" data-due="${x.ref}"><div class="left"><div class="t"><span>${esc(x.name)}</span><small class="${x.date < t && !isIncoming(x) ? 'bad' : ''}">${x.date < t ? (isIncoming(x) ? 'Expected ' : 'Overdue, ') : ''}${x.date === t ? 'Today' : shortDate(x.date)}${x.est ? ', estimate' : ''}</small></div><span class="num">${rm(x.amount)}</span></div><button class="stub" data-act="settle" data-ref="${x.ref}" aria-label="${isIncoming(x) ? 'Got' : 'Pay'} ${esc(x.name)}">${isIncoming(x) ? 'Got it' : 'Pay'}</button></div>`;

function txnRow(x) {
  const what = { expense: x.note || x.cat, income: x.note || 'Money in', debt: `Paid ${nameOf(x.debtId)}`, move: x.amount < 0 ? `Out of ${nameOf(x.pot)}` : `Into ${nameOf(x.pot)}`, adjust: 'Cash correction', boost: 'Added to everyday spending' }[x.type];
  const sub = x.type === 'expense' ? [x.note ? x.cat : '', x.from === 'later' ? 'PayLater' : x.from && x.from !== 'cash' ? `From ${nameOf(x.from)}` : '', x.reason ? `"${x.reason}"` : ''].filter(Boolean).join(', ') : x.note && x.type !== 'income' ? x.note : '';
  const plus = x.type === 'income' || ((x.type === 'adjust' || x.type === 'boost') && x.amount > 0);
  return `<button class="row pic" data-act="txn" data-id="${x.id}"><em>${icon(x.type === 'expense' ? x.cat : { income: 'in', debt: 'debt', move: 'pot', boost: 'in' }[x.type] || 'edit')}</em><div class="t"><span>${esc(what)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div><b>${plus ? '+' : ''}${rm(x.type === 'move' ? Math.abs(x.amount) : x.amount)}</b></button>`;
}
/** Spending per day, up to a month of bars. */
function dailyCard(list, from, to, t) {
  if (period === 'year' || period === 'all') return '';
  const start = from > S.settings.openDate ? from : S.settings.openDate, n = E.daysBetween(start, t) + 1;
  if (n < 3) return '';
  const rows = Array.from({ length: n }, (_, i) => { const d = E.addDays(start, i), v = list.filter((x) => x.date === d).reduce((a, x) => a + x.amount, 0); return { d, v, name: `${shortDate(d)}, ${rm(v)}` }; });
  const sel = Math.min(n - 1, dayBar ?? n - 1);
  return `<h2>Day by day</h2><div class="card"><div class="read"><b>${rows[sel].d === t ? 'Today' : `${dow(E.weekday(rows[sel].d))}, ${shortDate(rows[sel].d)}`}</b><span class="num">${rm(rows[sel].v)}</span></div>${bars(rows, sel, 'daybar')}<div class="axis"><span>${shortDate(start)}</span><span>Today</span></div></div>`;
}
const statusText = (x) => {
  const f = F[x.id];
  if (!f || f.status === 'done') return '';
  return f.days === null ? 'No end yet' : f.days < 0 ? `${span(f.days)} late` : `${span(f.days)} float`;
};
/** Paid and remaining stubs. Without monthly payments, ten stubs stand for the whole amount. */
function itemStubs(x) {
  const t = today(), debt = x.is === 'debt';
  if (!debt) { const n = 20, k = Math.floor(Math.min(1, E.potBalance(S, x.id) / x.target) * n + 1e-6); return stubs(n, (i) => (i < k ? 'gone' : '')); }
  const total = x.fee === 'reducing' ? Math.max(x.amount, E.owed(S, x, t)) : E.debtTotal(x), left = E.owed(S, x, t), m = E.debtMonthly(x);
  const n = Math.min(36, m ? Math.max(1, Math.ceil(total / m - 0.01)) : 10), k = Math.floor((1 - left / total) * n + 1e-6);
  return stubs(n, (i) => (i < k ? 'gone' : ''));
}
function itemCard(x) {
  const t = today(), debt = x.is === 'debt', f = F[x.id], end = P.finish[x.id];
  const amount = debt ? E.owed(S, x, t) : E.potBalance(S, x.id);
  const cleared = debt ? amount <= 0 : x.target > 0 && amount >= x.target;
  return `<button class="item ${x.is}" data-act="detail" data-id="${x.id}"><div class="top"><span>${esc(x.name)}</span><span class="num">${rm(amount)}</span></div>${debt || x.target ? itemStubs(x) : ''}
    <div class="bot"><small>${cleared ? (debt ? 'Cleared' : 'Ready') : x.target || debt ? `${end ? monthYear(end) : 'No end yet'}${debt ? (E.debtMonthly(x) ? `, ${rm(E.debtMonthly(x))} a month` : '') : `, of ${rm0(x.target)}`}` : 'No target, spend it on anything'}</small>${cleared ? '' : `<small class="st ${f?.status || ''}">${statusText(x)}</small>`}</div></button>`;
}
function gantt(t) {
  const items = P.items.filter((x) => P.finish[x.id] !== t);
  if (!items.length) return empty('All done', 'Every debt and goal here is finished.');
  const ends = items.flatMap((x) => [P.finish[x.id], x.by]).filter(Boolean).sort(), end = E.addDays(ends.at(-1) || E.addDays(t, 180), 12);
  const pct = (d) => Math.max(0, Math.min(100, (E.daysBetween(t, d) / E.daysBetween(t, end)) * 100));
  const step = Math.max(1, Math.ceil(E.daysBetween(t, end) / 30.4 / 5)), ticks = [];
  for (let ym = E.addMonths(t.slice(0, 7), 1); `${ym}-01` < end; ym = E.addMonths(ym, step)) ticks.push(`${ym}-01`);
  return `<div class="card gantt"><div class="months" aria-hidden="true">${ticks.filter((d) => pct(d) < 90).map((d) => `<span style="left:${pct(d)}%">${shortDate(d).slice(2)}</span>`).join('')}</div>${items.map((x) => {
    const f = P.finish[x.id], w = f ? pct(f) : 100, b = x.by ? pct(x.by) : w, st = F[x.id]?.status || '';
    return `<button class="g ${st}" data-act="detail" data-id="${x.id}"><span class="gl"><span>${esc(x.name)}</span><span class="st ${st}">${statusText(x)}</span></span><span class="track">${b > w ? `<i class="slack" style="left:${w}%;width:${b - w}%"></i>` : ''}<i class="bar" style="width:${Math.max(2, Math.min(w, b))}%"></i>${b < w ? `<i class="miss" style="left:${b}%;width:${w - b}%"></i>` : ''}${x.by ? `<i class="by" style="left:calc(${b}% - 1px)"></i>` : ''}</span></button>`;
  }).join('')}<div class="key"><span style="--k:var(--ink)">Until done</span><span style="--k:var(--tix)">Under 3 weeks spare</span><span style="--k:var(--ice)">Float</span><span style="--k:var(--danger)">Late</span></div></div>`;
}
function leftOver() {
  if (!P.firstShort) return '';
  const best = E.bestCase(S, today());
  return `<p class="foot">${best.firstShort ? `<b>${rm0(best.worstShort)} is still missing</b> even if you cut spending 20%, skip the treats and move the friend payments. Look for extra income, a cheaper one-off or a later start. PayLater would only move the hole.` : 'Used together, these cover the whole gap.'}</p>`;
}
/** Before and after, for any change that is not saved yet. */
function preview(next) {
  const p = E.project(next, today()), say = (x) => (x ? monthYear(x) : 'no end yet'), out = [];
  if (S.debt.length) out.push(say(P.debtFree) === say(p.debtFree) ? line('Debt-free', `${say(p.debtFree)}, same`) : line('Debt-free', `${say(P.debtFree)} to ${say(p.debtFree)}`));
  for (const g of p.items.filter((x) => x.is === 'goal')) if (say(P.finish[g.id]) !== say(p.finish[g.id])) out.push(line(esc(g.name), `${say(P.finish[g.id])} to ${say(p.finish[g.id])}`));
  if (Math.abs(p.worstShort - P.worstShort) > 1) out.push(line('Biggest shortfall', `${rm0(P.worstShort)} to ${rm0(p.worstShort)}`));
  return out.join('') || line('Your dates', 'No change');
}
const plus = (kind, data) => ({ ...S, [kind]: [...S[kind], { id: 'preview', ...data }] });

/* ================= actions ================= */
const actions = {
  go: (b) => { closeSheet(); show(b.dataset.v); },
  period: (b) => { period = b.dataset.v; onlyCat = ''; dayBar = null; draw(); },
  side: (b) => { side = b.dataset.v; draw(); },
  daybar: (b) => { dayBar = +b.dataset.v; draw(); },
  alldue: () => { allDue = true; draw(); },
  allfix: () => { allFix = true; draw(); },
  paybar: (b) => { payBar = +b.dataset.v; draw(); },
  maths() {
    const d = E.dayStatus(S, today()), big = S.settings.bigDay, live = Math.max(0, d.budgetLeft), all = Math.max(1, d.reserved + live + d.spare);
    const free = Math.min(Math.floor(P.rows[0]?.available || 0), d.spare);
    openSheet('Your money', `<div class="card"><div class="read" style="margin-bottom:12px"><b>In hand now</b><span class="num">${rm(d.cash)}</span></div>
      <div class="split" aria-hidden="true">${[[d.reserved, 'var(--ink)'], [live, 'var(--tix)'], [d.spare, 'var(--ice)']].filter(([v]) => v > 0).map(([v, c]) => `<i style="flex:${v / all};background:${c}"></i>`).join('')}</div>
      ${line('Kept for bills before payday', rm(d.reserved))}${line('Everyday spending left', rm(live))}${line('Spare', rm(d.spare))}</div>
      <div class="card">${line(`${rm(Math.max(0, d.pool))} over ${d.daysLeft} days`, `${rm(d.daily)} a day`)}${big?.on ? line(`${dow(big.dow)}s, for shopping`, `up to ${rm0(big.amount)} more`) : ''}${line('Spent today', rm(d.spentToday))}${line(d.safe < 0 ? 'Over by' : 'Safe to spend', rm(Math.abs(d.safe)), 'total')}</div>
      <p class="foot">${d.limitedBy === 'cash' ? 'Bills before payday need the cash, so your daily amount is lower than your budget. ' : ''}${d.spare > 1 ? (free < 1 ? 'Keep the spare. A later payday runs short without it.' : `${rm0(free)} of the spare is not needed later.`) : ''}</p>
      <div class="pair">${free >= 1 ? `<button class="soft" data-act="usespare" data-v="${free}">Use the spare</button>` : ''}<button class="soft" data-act="adjust" ${free >= 1 ? '' : 'style="grid-column:1/-1"'}>Correct my cash</button></div>`);
  },
  detail(b) {
    const t = today(), x = [...E.orderedItems(S), ...S.goal.map((g) => ({ ...g, is: 'goal' }))].find((i) => i.id === b.dataset.id), f = F[x.id], end = P.finish[x.id];
    const debt = x.is === 'debt', left = debt ? E.owed(S, x, t) : 0, have = debt ? 0 : E.potBalance(S, x.id), m = debt ? E.debtMonthly(x) : 0;
    const cost = debt ? E.settleCost(x, left) : 0;
    const tip = !debt || left <= 0 ? '' : x.early === 'whole' && cost < left ? `Clear it all today for about ${rm(cost)} and save ${rm(left - cost)}. Shopee shows the exact amount. Paying only part of it early saves nothing.` : x.type === 'PayLater' ? 'Paying early does not make this cheaper. It only frees the monthly payment sooner.' : '';
    const past = S.txn.filter((i) => i.debtId === x.id || i.pot === x.id || i.from === x.id).slice(0, 5);
    openSheet(x.name, `<div class="card item ${x.is}" style="padding:18px"><div class="top"><span>${debt ? 'Left to pay' : 'Saved'}</span><span class="num" style="font-size:2.7rem">${rm(debt ? left : have)}</span></div>${debt || x.target ? itemStubs(x) : ''}
        ${debt ? line('Total to repay', rm(x.fee === 'reducing' ? x.amount : E.debtTotal(x))) : x.target ? line('Target', rm(x.target)) : ''}${m ? line('Each month', rm(m)) : ''}${debt && x.fee !== 'inside' ? line('Fee', `${x.rate}% a month`) : ''}${debt || x.target ? line('Expected to finish', end ? monthYear(end) : 'No end yet') : ''}${x.by ? line('Wanted by', fullDate(x.by)) : ''}${f && f.status !== 'done' ? line('Float', `<span class="st ${f.status}" style="font-size:inherit">${statusText(x).replace(' float', '')}</span>`) : ''}${x.est ? line('Numbers', 'Estimate') : ''}</div>
      ${tip ? `<p class="foot">${tip}</p>` : ''}
      ${debt && left <= 0 ? '' : `<button class="primary" data-act="${debt ? 'extra' : 'move'}" data-id="${x.id}">${debt ? 'Pay extra' : 'Move money'}</button>`}
      <button class="soft" style="margin-top:10px" data-act="${x.is}" data-id="${x.id}">Edit ${debt ? 'debt' : 'goal'}</button>
      ${past.length ? `<h3>Latest</h3><div class="list">${past.map((i) => `<div class="row"><div class="t"><span>${fullDate(i.date)}</span></div><b>${rm(i.amount)}</b></div>`).join('')}</div>` : ''}`);
  },
  order() {
    const items = P.items;
    openSheet('Change order', `<p class="hint">Extra money goes to the top one first.</p><div class="list" style="margin-top:10px">${items.map((x, i) => `<div class="row"><b class="num" style="font-size:1.4rem;width:22px">${i + 1}</b><div class="t"><span>${esc(x.name)}</span></div><button class="round" data-act="up" data-id="${x.id}" aria-label="Move ${esc(x.name)} up" ${i ? '' : 'disabled'}>${icon('go').replace('class="i ', 'style="transform:rotate(-90deg)" class="i ')}</button><button class="round" data-act="down" data-id="${x.id}" aria-label="Move ${esc(x.name)} down" ${i < items.length - 1 ? '' : 'disabled'}>${icon('go').replace('class="i ', 'style="transform:rotate(90deg)" class="i ')}</button></div>`).join('')}</div>`);
  },
  cat: (b) => { onlyCat = onlyCat === b.dataset.v ? '' : b.dataset.v; draw(); },
  seen: () => put('settings', { seen: E.addDays(today(), -1) }, 'settings'),
  log: () => logSheet(today()),
  logy: () => logSheet(E.addDays(today(), -1)),
  useleft: (b) => useMoney(+b.dataset.v, true),
  usespare: (b) => useMoney(+b.dataset.v, false),

  settle(b) {
    const x = E.dueItems(S, E.addDays(today(), 60)).find((d) => d.ref === b.dataset.ref);
    if (!x) return;
    const incoming = isIncoming(x), el = document.querySelector(`[data-due="${CSS.escape(x.ref)}"]`);
    form({
      title: x.name, saveText: incoming ? 'It arrived' : 'Mark as paid',
      fields: [{ key: 'amount', label: incoming ? 'Amount received' : 'Amount paid', type: 'money', big: true, value: x.amount }, { key: 'date', label: 'Date', type: 'date', value: today() }],
      save: async (v) => {
        if (v.date > today()) return 'The date cannot be in the future.';
        const base = { date: v.date, amount: v.amount, ref: x.ref, ...stamp() };
        const debtId = x.kind === 'debt' ? x.id : x.type === 'debt' ? x.debtId : null;
        await closeSheet(); el?.classList.add('torn'); await wait(520);   // tear the stub, then save
        await put('txn', incoming ? { ...base, type: 'income', note: x.name } : debtId ? { ...base, type: 'debt', debtId } : { ...base, type: 'expense', cat: x.cat || 'Other', note: x.name, from: 'cash' });
        if (debtId && E.owed(S, S.debt.find((d) => d.id === debtId), today()) <= 0) toast(`${nameOf(debtId)} is cleared. Nice work`);
      },
    });
  },

  cheat: () => form({
    title: 'Cheat month', saveText: 'Plan it',
    fields: [{ key: 'name', label: 'What for', type: 'text', placeholder: 'Birthday trip' }, { key: 'amount', label: 'Budget', type: 'money', big: true }, { key: 'date', label: 'When', type: 'date', value: E.addDays(today(), 30) },
      { key: 'cat', label: 'Spending type', type: 'select', options: S.settings.categories.map((c) => [c, c]), value: 'Fun' }],
    live: (v) => (v.amount && v.date ? preview(plus('event', { ...v, type: 'out' })) : ''),
    save: (v) => put('event', { ...v, type: 'out', flexible: true }),
  }),
  extra: (b) => {
    const open = S.debt.filter((d) => E.owed(S, d, today()) > 0);
    if (!open.length) return toast('No open debts to pay.');
    paySheet(open, b.dataset.id);
  },
  gain: () => form({
    title: 'Extra money', saveText: 'Add it',
    fields: [{ key: 'name', label: 'Where from', type: 'text', placeholder: 'Side job' }, { key: 'amount', label: 'Amount', type: 'money', big: true }, { key: 'date', label: 'Date', type: 'date', value: today(), hint: 'A future date is treated as expected, not as money you have.' }],
    live: (v) => (v.amount && v.date ? preview(v.date > today() ? plus('event', { ...v, type: 'in' }) : plus('txn', { ...v, type: 'income' })) : ''),
    save: (v) => (v.date > today() ? put('event', { ...v, type: 'in' }) : put('txn', { type: 'income', note: v.name, amount: v.amount, date: v.date, ...stamp() })),
  }),
  commit: () => {
    const make = (v) => (v.how === 'once' ? ['event', { name: v.name, amount: v.amount, date: v.date, type: 'out', cat: v.cat }]
      : ['bill', { name: v.name, amount: v.amount, day: +v.date.slice(8), from: v.date, to: v.months ? E.addDays(E.dayInMonth(E.addMonths(v.date.slice(0, 7), v.months - 1), 28), 3) : '', cat: v.cat }]);
    form({
      title: 'New commitment',
      fields: [{ key: 'name', label: 'What is it', type: 'text', placeholder: 'Laptop repair' }, { key: 'amount', label: 'Amount', type: 'money', big: true }, { key: 'how', label: 'How often', type: 'select', options: [['once', 'One time'], ['monthly', 'Every month']], value: 'once' },
        { key: 'date', label: 'First date', type: 'date', value: today() }, { key: 'months', label: 'Months', type: 'number', optional: true, hint: 'Leave empty if it has no end.', when: (v) => v.how === 'monthly' }, { key: 'cat', label: 'Spending type', type: 'select', options: S.settings.categories.map((c) => [c, c]), value: 'Other' }],
      live: (v) => (v.amount && v.date ? preview(plus(...make(v))) : ''),
      save: (v) => put(...make(v)),
    });
  },
  adjust: () => {
    const c = E.cashOn(S, today());
    form({
      title: 'Correct my cash', fields: [{ key: 'real', label: 'What you really have', type: 'money', big: true, value: c, hint: 'Cash and bank together. Leave out money in your goals.' }],
      live: (v) => (v.real === null || v.real === c ? '' : `<p>${v.real < c ? `${rm(c - v.real)} was spent without being logged. If you remember what it was, log it instead.` : `${rm(v.real - c)} more than the app expected.`}</p>`),
      save: (v) => (v.real === c ? undefined : put('txn', { type: 'adjust', amount: E.round2(v.real - c), date: today(), ...stamp() })),
    });
  },

  txn(b) {
    const x = S.txn.find((t) => t.id === b.dataset.id);
    const exp = x.type === 'expense', sign = x.amount < 0 ? -1 : 1;
    form({
      title: 'Edit entry',
      fields: [{ key: 'amount', label: 'Amount', type: 'money', value: Math.abs(x.amount) }, ...(exp ? [{ key: 'cat', label: 'Spending type', type: 'select', options: S.settings.categories.map((c) => [c, c]), value: x.cat }] : []), { key: 'note', label: 'Note', type: 'text', value: x.note, optional: true }, { key: 'date', label: 'Date', type: 'date', value: x.date },
        ...(x.from === 'later' ? [{ key: 'n', type: 'note', label: 'This was a PayLater purchase. The debt itself is edited in Plan.' }] : [])],
      save: (v) => (v.date > today() ? 'The date cannot be in the future.' : put('txn', { ...v, amount: v.amount * sign }, x.id)),
      remove: () => store.commit([{ kind: 'txn', id: x.id, remove: true }]),
    });
  },

  debt(b) {
    const d = S.debt.find((x) => x.id === b.dataset.id) || { type: 'PayLater', fee: 'flat', rate: 1.5, months: 12, paidBefore: 0, early: 'none', firstDue: E.addDays(today(), 30) };
    const clean = (v) => ({ ...v, rate: v.fee === 'inside' ? 0 : v.rate, months: v.months || 0, monthly: v.monthly || 0, paidBefore: v.paidBefore || 0, firstDue: v.regular ? v.firstDue : '', ...(v.regular ? {} : { monthly: 0, months: 0 }) });
    const waiver = (v) => (v.type === 'PayLater' && v.fee === 'flat');
    form({
      title: d.id ? d.name : 'Add a debt',
      fields: [
        { key: 'name', label: 'Name', type: 'text', value: d.name, placeholder: 'Shopee, phone' },
        { key: 'type', label: 'Type', type: 'select', value: d.type, options: ['PayLater', 'Friend or family', 'Bank loan', 'Credit card', 'Study loan', 'Other'].map((x) => [x, x]) },
        { key: 'fee', label: 'Interest', type: 'select', value: d.fee, options: [['inside', 'None or included'], ['flat', 'Fixed, like PayLater'], ['reducing', 'On what is left']] },
        { key: 'amount', label: 'Amount', type: 'money', value: d.amount, big: true, hint: 'Before fees. If the fee is included, enter the total to repay.' },
        { key: 'rate', label: 'Rate, % a month', type: 'number', value: d.rate, max: 100, when: (v) => v.fee !== 'inside' },
        { key: 'regular', label: 'Has a monthly payment', type: 'check', value: d.id ? !!d.firstDue : true },
        { key: 'months', label: 'Months in total', type: 'number', value: d.months || '', max: 600, optional: true, when: (v) => v.regular },
        { key: 'monthly', label: 'Monthly payment', type: 'money', value: d.monthly || '', optional: true, hint: 'Empty works it out from the months.', when: (v) => v.regular },
        { key: 'firstDue', label: 'First due date', type: 'date', value: d.firstDue, when: (v) => v.regular },
        { key: 'paidBefore', label: 'Already paid', more: true, type: 'money', value: d.paidBefore || '', optional: true },
        { key: 'orderDate', label: 'Order date', more: true, type: 'date', value: d.orderDate, optional: true, when: waiver, hint: 'Shopee orders from 16 Nov 2026 can skip unbilled fees if you clear the whole order at once.' },
        { key: 'by', label: 'Finish by', type: 'date', value: d.by, optional: true, hint: 'Your own deadline. Float is counted from it.' },
        { key: 'est', label: 'This is an estimate', more: true, type: 'check', value: d.est },
      ],
      live: (v) => {
        const c = clean(v);
        if (!c.amount) return '';
        const total = E.debtTotal(c), m = E.debtMonthly(c);
        const next = d.id ? { ...S, debt: S.debt.map((x) => (x.id === d.id ? { ...x, ...c } : x)) } : plus('debt', { ...c, created: today() });
        const f = E.project(next, today()).finish[d.id || 'preview'];
        const real = c.fee === 'flat' && c.months ? E.effectiveRate(c.amount, total / c.months, c.months) * 12 * 100 : 0;
        return `${c.fee === 'flat' ? line('Fees', rm(total - c.amount)) + line('Total to repay', rm(total)) : ''}${m ? line('Each month', rm(m)) : ''}${line('Expected to finish', f ? monthYear(f) : 'No end yet')}${real ? `<p>Like a loan at about ${Math.round(real)}% a year, because the fee stays on the full amount while you pay it down.</p>` : ''}${m && c.fee === 'reducing' && m <= (c.amount * c.rate) / 100 ? '<p class="warn">The payment does not cover the interest, so this debt will grow.</p>' : ''}`;
      },
      save: async (v) => {
        const c = clean(v);
        if (!c.amount) return 'Enter the amount.';
        if (v.regular && !E.debtMonthly(c)) return 'Enter the number of months or the monthly payment.';
        if (c.fee === 'flat' && !c.months) return 'A fixed fee needs the number of months.';
        c.early = waiver(v) && v.orderDate >= '2026-11-16' ? 'whole' : 'any';
        delete c.regular;
        const id = d.id || store.newId();
        const order = E.orderedItems(S).map((x) => x.id);
        if (!d.id) { const at = order.findIndex((o) => S.goal.some((g) => g.id === o)); order.splice(at < 0 ? order.length : at, 0, id); }
        await store.commit([{ kind: 'debt', id, data: { ...c, created: d.created || today() } }, { kind: 'settings', id: 'settings', data: { order } }]);
      },
      remove: d.id && (() => store.commit([{ kind: 'debt', id: d.id, remove: true }, ...S.event.filter((e) => e.debtId === d.id).map((e) => ({ kind: 'event', id: e.id, remove: true }))])),
    });
  },
  goal(b) {
    const g = S.goal.find((x) => x.id === b.dataset.id) || {};
    form({
      title: g.id ? g.name : 'Add a goal',
      fields: [{ key: 'name', label: 'What for', type: 'text', value: g.name, placeholder: 'Emergency money' }, { key: 'target', label: 'Target', type: 'money', big: true, value: g.target || '', optional: true, hint: 'Leave empty for a pot with no target, such as money for games.' }, { key: 'by', label: 'I want it by', type: 'date', value: g.by, optional: true, when: (v) => v.target > 0 }, { key: 'start', label: 'Already saved', more: true, type: 'money', value: g.start || '', optional: true }],
      live: (v) => { if (!v.target) return ''; const f = E.project(g.id ? { ...S, goal: S.goal.map((x) => (x.id === g.id ? { ...x, ...v } : x)) } : plus('goal', v), today()).finish[g.id || 'preview']; return line('Ready', f ? monthYear(f) : 'No end yet'); },
      save: (v) => put('goal', { ...v, target: v.target || 0, start: v.start || 0 }, g.id),
      remove: g.id && (async () => {
        if (Math.abs(E.potBalance(S, g.id)) > 0.004) throw new Error('Move the money out of this goal first.');
        await store.commit([{ kind: 'goal', id: g.id, remove: true }]);
      }),
    });
  },
  move(b) {
    const g = S.goal.find((x) => x.id === b.dataset.id), have = E.potBalance(S, g.id);
    form({
      title: g.name,
      fields: [{ key: 'way', label: 'Direction', type: 'select', options: [['in', 'Put money in'], ['out', 'Take money out']], value: 'in' }, { key: 'amount', label: 'Amount', type: 'money', big: true, hint: `${rm(have)} in it now. ${rm(E.cashOn(S, today()))} in hand.` }],
      save: (v) => {
        if (!v.amount) return 'Enter an amount.';
        if (v.way === 'out' && v.amount > have + 0.004) return `There is only ${rm(have)} in it.`;
        if (v.way === 'in' && v.amount > E.cashOn(S, today()) + 0.004) return 'That is more than you have in hand.';
        return put('txn', { type: 'move', pot: g.id, amount: v.way === 'in' ? v.amount : -v.amount, date: today(), ...stamp() });
      },
    });
  },
  up: (b) => reorder(b.dataset.id, -1),
  down: (b) => reorder(b.dataset.id, 1),
  fix: async (b) => {
    const m = E.mitigations(S, today(), P).find((x) => x.id === b.dataset.id);
    if (m) { await store.commit(m.change); toast('Plan updated'); }
  },
  endcut: () => put('settings', { cuts: [] }, 'settings'),
  baseline: () => form({
    title: 'Set the plan', saveText: 'Set it', fields: [{ key: 'n', type: 'note', label: 'Today\'s forecast becomes the plan you are measured against. Do it after a real change, not to hide a bad month.' }],
    save: () => put('baseline', { ...E.makeBaseline(S, today(), P) }, 'baseline'),
  }),

  income: (b) => monthlySheet('income', b.dataset.id, 'Income'),
  bill: (b) => monthlySheet('bill', b.dataset.id, 'Bill'),
  living(b) {
    const x = S.living.find((l) => l.id === b.dataset.id) || {};
    form({
      title: 'Everyday spending budget',
      fields: [{ key: 'name', label: 'Name', type: 'text', value: x.name, placeholder: 'KL' }, { key: 'amount', label: 'Each month', type: 'money', value: x.amount, hint: 'Food, shopping, fun. Leave out bills and debts.' }, { key: 'from', label: 'Starts on', type: 'date', value: x.from || today() }],
      save: (v) => put('living', v, x.id), remove: x.id && (() => store.commit([{ kind: 'living', id: x.id, remove: true }])),
    });
  },
  event(b) {
    const x = S.event.find((e) => e.id === b.dataset.id) || { type: 'out', date: E.addDays(today(), 30), cat: 'Other' };
    form({
      title: x.id ? x.name : 'Add a one-off',
      fields: [{ key: 'name', label: 'Name', type: 'text', value: x.name, placeholder: 'Flight home' }, { key: 'amount', label: 'Amount', type: 'money', value: x.amount }, { key: 'date', label: 'Date', type: 'date', value: x.date },
        { key: 'type', label: 'What is it', type: 'select', value: x.type, options: [['out', 'Spending'], ['in', 'Money coming in'], ...(S.debt.length ? [['debt', 'Promised payment for a debt']] : [])] },
        { key: 'debtId', label: 'Which debt', type: 'select', value: x.debtId, options: S.debt.map((d) => [d.id, d.name]), when: (v) => v.type === 'debt' },
        { key: 'cat', label: 'Spending type', type: 'select', value: x.cat, options: S.settings.categories.map((c) => [c, c]), when: (v) => v.type === 'out' },
        { key: 'flexible', label: 'Can shrink or skip', type: 'check', value: x.flexible, hint: 'Lets the app suggest it when money is tight.', when: (v) => v.type === 'out' }, { key: 'est', label: 'This is an estimate', type: 'check', value: x.est }],
      live: (v) => (v.amount && v.date ? preview(x.id ? { ...S, event: S.event.map((e) => (e.id === x.id ? { ...e, ...v } : e)) } : plus('event', v)) : ''),
      save: (v) => put('event', v, x.id), remove: x.id && (() => store.commit([{ kind: 'event', id: x.id, remove: true }])),
    });
  },
  settings() {
    const s = S.settings;
    form({
      title: 'Settings',
      fields: [{ key: 'payday', label: 'Payday, day of month', type: 'number', value: s.payday, min: 1, max: 31 }, { key: 'on', label: 'Weekly shopping day', type: 'check', value: s.bigDay.on }, { key: 'dow', label: 'Which day', type: 'select', value: s.bigDay.dow, options: [0, 1, 2, 3, 4, 5, 6].map((n) => [n, dow(n)]), when: (v) => v.on }, { key: 'amount', label: 'Extra for that day', type: 'money', value: s.bigDay.amount, when: (v) => v.on },
        { key: 'buffer', label: 'Always keep', type: 'money', value: s.buffer, hint: 'Extra payments never take cash below this.' }, { key: 'cats', label: 'Types', type: 'text', value: s.categories.join(', '), hint: 'Separate with commas. Old entries keep their type.' }],
      save: (v) => {
        const categories = [...new Set(v.cats.split(',').map((c) => c.trim()).filter(Boolean))];
        if (v.payday % 1) return 'Payday must be a whole number.';
        if (!categories.length) return 'Keep at least one spending type.';
        return put('settings', { payday: v.payday, buffer: v.buffer, categories, bigDay: { on: v.on, dow: +v.dow, amount: v.amount || 0 } }, 'settings');
      },
    });
  },

  push: async () => {
    const why = push.whyNot();
    if (why) return toast(why);
    try { if (await push.isOn()) { await push.turnOff(); toast('Reminders are off.'); } else { await push.turnOn(); toast('Reminders are on.'); } } catch (e) { toast(e.message); }
    draw();
  },
  signin: () => form({
    title: 'Sign in', saveText: 'Continue',
    fields: [{ key: 'email', label: 'Email', type: 'email' }, { key: 'password', label: 'Password', type: 'password' }, { key: 'create', label: 'Create a new account', type: 'check' }],
    save: async (v) => { if (v.create && v.password.length < 10) return 'Use at least 10 characters. This protects your money data.'; await sync.signIn(v.email, v.password, v.create); start(); },
  }),
  signout: () => sync.signOut().then(draw),
  backup: () => download(`money-backup-${today()}.json`, JSON.stringify(S, null, 1), 'application/json'),
  csv: () => {
    // A leading apostrophe stops Excel from running text that looks like a formula.
    const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+@\-]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s).replace(/"/g, '""')}"`; };
    const rows = S.txn.map((x) => [x.date, x.type, x.cat, x.amount, x.note || (x.debtId ? nameOf(x.debtId) : x.pot ? nameOf(x.pot) : ''), x.from, x.reason]);
    download(`money-entries-${today()}.csv`, `\ufeff${[['Date', 'Kind', 'Type', 'Amount RM', 'Note', 'Paid from', 'Reason'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}`, 'text/csv');
  },
  import: () => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => {
      let data;
      try { data = JSON.parse(await i.files[0].text()); } catch { return toast('That file is not a backup from this app.'); }
      if (!store.checkBackup(data)) return toast('That file is not a backup from this app.');
      if (!store.isSetUp()) { await store.restore(data); return start(); }
      form({ title: 'Load this file', saveText: 'Replace', fields: [{ key: 'n', type: 'note', label: `It has ${(data.txn || []).length} entries and ${(data.debt || []).length} debts. It replaces everything in the app now${sync.status.user ? ', on every device you use' : ''}.` }], save: async () => { await store.restore(data); toast('Loaded.'); } });
    };
    i.click();
  },
  erase: () => form({
    title: 'Erase this device', saveText: 'Erase',
    fields: [{ key: 'n', type: 'note', label: sync.status.user ? 'Removes everything on this device. Your synced data stays in your account.' : 'Removes everything. Nothing is synced, so download a backup first.' }, { key: 'word', label: 'Type ERASE to confirm', type: 'text' }],
    save: async (v) => { if (v.word !== 'ERASE') return 'Type ERASE in capital letters.'; if (sync.status.user) await sync.signOut(); await store.eraseDevice(); location.reload(); },
  }),
  setup: () => form({
    title: 'Set up', saveText: 'Start',
    fields: [{ key: 'cash', label: 'Money you have right now', type: 'money', big: true }, { key: 'payday', label: 'Payday, day of month', type: 'number', value: 25, min: 1, max: 31 }, { key: 'pay', label: 'Monthly pay', type: 'money' }, { key: 'live', label: 'Everyday budget', type: 'money', hint: 'Food, shopping, fun. Bills and debts come later.' }],
    save: async (v) => {
      const t = today(), next = E.cycleOf(v.payday, t).end;
      await store.commit([{ kind: 'settings', id: 'settings', data: { ...E.emptyState(t).settings, payday: v.payday, openCash: v.cash } }, { kind: 'income', data: { name: 'Salary', amount: v.pay, day: v.payday, from: next, to: '' } }, { kind: 'living', data: { name: 'Everyday', amount: v.live, from: E.cycleOf(v.payday, t).start } }, { kind: 'goal', data: { name: 'Fun money', target: 0, start: 0 } }]);
      start();
    },
  }),
};

/** The fast one: amount, type, save. */
function logSheet(date) {
  const pots = S.goal.filter((g) => E.potBalance(S, g.id) > 0), cats = S.settings.categories;
  const recent = S.txn.find((x) => x.type === 'expense' && !x.ref)?.cat, first = cats.includes(recent) ? recent : cats[0];
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, '.', 0, 'del'];
  const el = openSheet('What did you spend?', `<div class="amount"><span aria-hidden="true">RM</span><input id="f-amount" aria-label="Amount in ringgit" inputmode="none" autocomplete="off" placeholder="0" maxlength="9"></div>
    <div class="say" aria-live="polite"></div>
    <fieldset class="cats"><legend hidden>Type of spending</legend>${cats.map((c) => `<label><input type="radio" name="cat" value="${esc(c)}" ${c === first ? 'checked' : ''}><em>${icon(c)}</em><span>${esc({ 'Rent and bills': 'Rent, bills', 'Phone and internet': 'Phone', 'Girlfriend and dates': 'Dates' }[c] || c)}</span></label>`).join('')}</fieldset>
    <div class="extra"><input id="f-note" aria-label="What was it" placeholder="What was it?" autocomplete="off"><select id="f-from" aria-label="Paid with"><option value="cash">My money</option>${pots.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}<option value="later">PayLater</option></select><select id="f-day" aria-label="Day"><option value="${today()}">Today</option><option value="${E.addDays(today(), -1)}" ${date < today() ? 'selected' : ''}>Yesterday</option><option value="">Pick a day</option></select><input id="f-date" type="date" aria-label="Date" value="${date}" max="${today()}" hidden></div>
    <div class="later" hidden><label>Months<input id="f-months" inputmode="numeric" value="3"></label><label>Fee, % a month<input id="f-rate" inputmode="decimal" value="1.5"></label><label>First bill<input id="f-firstDue" type="date" value="${E.addDays(today(), 30)}"></label></div>
    <input class="why" id="f-reason" aria-label="Why is it worth it" placeholder="Why is it worth it?" autocomplete="off" hidden>
    <div class="pad">${keys.map((k) => `<button type="button" data-key="${k}" aria-label="${k === 'del' ? 'Delete' : k === '.' ? 'Point' : k}">${k === 'del' ? icon('del') : k}</button>`).join('')}</div>
    <p class="error" role="alert"></p><button class="primary" type="button" id="log-save">Log it</button>`, 'log');
  const q = (s) => el.querySelector(s), amount = q('#f-amount');
  const read = () => ({ amount: Number(amount.value) || 0, cat: q('[name=cat]:checked').value, note: q('#f-note').value.trim(), from: q('#f-from').value, date: q('#f-day').value || q('#f-date').value, months: Number(q('#f-months').value), rate: Number(q('#f-rate').value), firstDue: q('#f-firstDue').value, reason: q('#f-reason').value.trim() });
  const need = (v) => (v.from === 'cash' && v.date === today() && v.amount ? E.checkSpend(S, v.date, v.amount) : { level: 'ok' });
  const refresh = () => {
    const v = read(), c = need(v), say = q('.say');
    amount.style.width = `${Math.max(1.3, amount.value.length * 0.82 + 0.3)}ch`;
    q('#f-date').hidden = !!q('#f-day').value; q('.later').hidden = v.from !== 'later'; q('.why').hidden = c.level !== 'stop'; q('.error').textContent = '';
    say.classList.toggle('warn', c.level !== 'ok' || (v.from === 'later' && !!v.amount));
    say.textContent = v.from === 'later' && v.amount ? `New debt. You pay back ${rm(v.amount * (1 + (v.rate / 100) * v.months))}`
      : c.level === 'ok' ? (v.from === 'cash' && v.date === today() ? `${rm(Math.max(0, E.dayStatus(S, today()).safe - v.amount))} left for today${v.amount ? ' after this' : ''}` : '')
        : c.eatsBills ? `${rm(c.over)} over. This uses your bill money` : `${rm(c.over)} over. The other days drop from ${rm(c.before)} to ${rm(c.after)}`;
  };
  const clean = (s) => { const m = s.replace(/[^\d.]/g, '').match(/^\d{0,6}(\.\d{0,2})?/); return m ? m[0].replace(/^0+(?=\d)/, '') : ''; };
  el.firstElementChild.addEventListener('input', () => { amount.value = clean(amount.value); refresh(); });
  el.firstElementChild.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input:not([type=radio])')) { e.preventDefault(); q('#log-save').click(); } });
  q('.pad').addEventListener('click', (e) => { const k = e.target.closest('[data-key]')?.dataset.key; if (!k) return; amount.value = k === 'del' ? amount.value.slice(0, -1) : clean(amount.value + k); refresh(); });
  let saving = false;
  q('#log-save').onclick = async () => {
    const v = read(), fail = (m) => { q('.error').textContent = m; }, pot = pots.find((g) => g.id === v.from), late = v.from === 'later';
    if (saving) return;
    if (!v.amount) return fail('Enter an amount first.');
    if (!v.date || v.date > today()) return fail('Pick today or an earlier date.');
    if (v.date < S.settings.openDate) return fail(`You started on ${fullDate(S.settings.openDate)}. Earlier spending is already out of your cash.`);
    if (pot && v.amount > E.potBalance(S, pot.id) + 0.004) return fail(`${pot.name} only has ${rm(E.potBalance(S, pot.id))}.`);
    if (late && !(v.months >= 1 && v.months <= 60 && v.months % 1 === 0 && v.rate >= 0 && v.rate <= 20 && v.firstDue)) return fail('Check the months, fee and first bill date.');
    if (need(v).level === 'stop' && !v.reason) { fail('Write why it is worth it.'); return q('#f-reason').focus(); }
    saving = true;
    const list = [{ kind: 'txn', data: { type: 'expense', amount: v.amount, cat: v.cat, note: v.note, from: v.from, date: v.date, ...(need(v).level === 'stop' ? { reason: v.reason } : {}), ...stamp() } }];
    if (late) {
      const id = store.newId(), order = E.orderedItems(S).map((x) => x.id), at = order.findIndex((o) => S.goal.some((g) => g.id === o));
      order.splice(at < 0 ? order.length : at, 0, id);
      list.push({ kind: 'debt', id, data: { name: v.note || `${v.cat}, PayLater`, type: 'PayLater', amount: v.amount, fee: v.rate ? 'flat' : 'inside', rate: v.rate, months: v.months, monthly: v.rate ? 0 : E.round2(v.amount / v.months), firstDue: v.firstDue, paidBefore: 0, early: 'any', orderDate: v.date, by: E.dayInMonth(E.addMonths(v.firstDue.slice(0, 7), v.months - 1), 31), created: v.date } }, { kind: 'settings', id: 'settings', data: { order } });
    }
    try { await store.commit(list); } catch { saving = false; return fail('That did not save. Try again.'); }
    closeSheet();
    const left = E.dayStatus(S, today()).safe;
    toast(left >= 0 ? `Logged. ${rm(left)} left for today` : `Logged. ${rm(-left)} over for today`);
  };
  refresh(); amount.focus();
}
/** Leftover or spare money: the user decides, nothing is moved automatically. */
function useMoney(max, fromBudget) {
  const targets = E.orderedItems(S).filter((x) => (x.is === 'debt' ? E.owed(S, x, today()) > 0 : true));
  const pots = S.goal.filter((g) => !(g.target > 0));
  form({
    title: fromBudget ? 'Use the leftover' : 'Use the spare', saveText: 'Move it',
    fields: [{ key: 'amount', label: 'Amount', type: 'money', big: true, value: max, max }, { key: 'to', label: 'Send it to', type: 'select', options: [...(fromBudget ? [] : [['boost', 'Everyday spending, until payday']]), ...targets.map((x) => [x.id, x.name]), ...pots.map((g) => [g.id, g.name])] }],
    async save(v) {
      if (!v.amount) return 'Enter an amount.';
      const base = { amount: v.amount, date: today(), ...(fromBudget ? { fromBudget: true } : {}), ...stamp() };
      const debt = S.debt.find((d) => d.id === v.to);
      if (debt && v.amount > E.owed(S, debt, today())) return `You only owe ${rm(E.owed(S, debt, today()))} there.`;
      const list = [{ kind: 'txn', data: v.to === 'boost' ? { ...base, type: 'boost' } : debt ? { ...base, type: 'debt', debtId: v.to } : { ...base, type: 'move', pot: v.to } }];
      if (fromBudget) list.push({ kind: 'settings', id: 'settings', data: { seen: E.addDays(today(), -1) } });
      await store.commit(list);
      toast('Moved');
    },
  });
}
function paySheet(open, id) {
  const make = (v) => { const d = open.find((x) => x.id === v.debtId), left = E.owed(S, d, today()); return { d, left, txn: { type: 'debt', debtId: d.id, amount: v.amount, date: today(), ...(v.clears && v.amount < left ? { waived: E.round2(left - v.amount) } : {}) } }; };
  form({
    title: 'Paid extra', saveText: 'Save payment',
    fields: [{ key: 'debtId', label: 'Which debt', type: 'select', value: id || E.orderedItems(S).find((x) => x.is === 'debt' && open.some((o) => o.id === x.id))?.id, options: open.map((d) => [d.id, `${d.name}, ${rm(E.owed(S, d, today()))} left`]) }, { key: 'amount', label: 'Amount', type: 'money', big: true, hint: 'On top of the monthly payment.' }, { key: 'clears', label: 'This clears it all', type: 'check', hint: 'Turn on if the lender waived the rest of the fees.' }],
    live(v) {
      const { d, left, txn } = make(v);
      const cost = E.settleCost(d, left);
      const tip = d.early === 'whole' && cost < left ? `<p>Clearing it all now costs about ${rm(cost)} and saves ${rm(left - cost)}. Check the amount in Shopee. Paying only part saves nothing.</p>` : d.type === 'PayLater' ? '<p>Paying this early does not lower the cost. It only frees the monthly payment sooner.</p>' : '';
      return tip + (v.amount ? preview(plus('txn', txn)) : '');
    },
    async save(v) {
      const { d, left, txn } = make(v);
      if (!v.amount) return 'Enter the amount.';
      if (v.amount > left + 0.004) return `You only owe ${rm(left)}.`;
      if (v.amount > E.cashOn(S, today()) + 0.004) return 'That is more than you have in hand.';
      await put('txn', { ...txn, ...stamp() });
      toast(E.owed(S, d, today()) <= 0 ? `${d.name} is cleared. Nice work` : 'Payment saved');
    },
  });
}
function monthlySheet(kind, id, title) {
  const x = S[kind].find((i) => i.id === id) || { day: kind === 'income' ? S.settings.payday : 1, from: today(), cat: 'Rent and bills' };
  form({
    title: x.id ? x.name : kind === 'bill' ? 'Add a bill' : 'Add income',
    fields: [{ key: 'name', label: 'Name', type: 'text', value: x.name, placeholder: kind === 'income' ? 'Salary' : 'Room rent' }, { key: 'amount', label: kind === 'income' ? 'Take-home amount' : 'Amount', type: 'money', value: x.amount, big: true, hint: kind === 'income' ? 'After EPF, SOCSO and EIS. Copy it from your payslip.' : '' }, { key: 'day', label: 'Day of month', type: 'number', value: x.day, min: 1, max: 31 }, { key: 'from', label: 'Starts', type: 'date', value: x.from }, { key: 'to', label: 'Ends', type: 'date', value: x.to, optional: true, hint: 'Leave empty if it has no end.' },
      ...(kind === 'bill' ? [{ key: 'cat', label: 'Spending type', type: 'select', value: x.cat, options: S.settings.categories.map((c) => [c, c]) }] : [])],
    live: (v) => (v.amount && v.day && v.from ? preview(x.id ? { ...S, [kind]: S[kind].map((i) => (i.id === x.id ? { ...i, ...v } : i)) } : plus(kind, v)) : ''),
    save: (v) => (v.day % 1 ? 'The day must be a whole number.' : v.to && v.to < v.from ? 'The end is before the start.' : put(kind, v, x.id)),
    remove: x.id && (() => store.commit([{ kind, id: x.id, remove: true }])),
  });
}
function reorder(id, by) {
  const order = E.orderedItems(S).map((x) => x.id), i = order.indexOf(id);
  [order[i], order[i + by]] = [order[i + by], order[i]];
  return put('settings', { order }, 'settings').then(() => actions.order());
}
async function download(name, text, type) {
  const file = new File([text], name, { type });
  // The iPhone Home Screen app cannot download files, so use the share sheet there.
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(display-mode: standalone)').matches) { try { await navigator.share({ files: [file] }); } catch { /* closed by the user */ } return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ================= start ================= */
const TITLES = { today: 'Today', spending: 'Spending', plan: 'Plan', timeline: 'Timeline', settings: 'Settings' };
function frame() {
  const t = today(), set = tab === 'settings';
  $('header.page').innerHTML = `<div><small>${navigator.onLine || !sync.configured ? `${dow(E.weekday(t))}, ${shortDate(t)}` : 'Offline. Saving on this phone'}</small><h1>${TITLES[tab]}</h1></div><button class="round" data-tab="${set ? 'today' : 'settings'}" aria-label="${set ? 'Back to Today' : 'Settings'}">${icon(set ? 'back' : 'gear')}</button>`;
}
function draw() {
  if (!store.isSetUp()) return;
  reload();
  const at = document.activeElement?.closest?.('main') ? { ...document.activeElement.dataset } : {};
  frame();
  $('main').className = '';
  $('main').innerHTML = screens[tab]();
  if (at.act) document.querySelector(`main [data-act="${at.act}"]${at.id ? `[data-id="${CSS.escape(at.id)}"]` : at.v ? `[data-v="${CSS.escape(at.v)}"]` : ''}`)?.focus({ preventScroll: true });
  if (tab === 'settings') push.isOn().then((on) => { const el = $('#push-state'); if (el) el.textContent = on ? 'On' : 'Off'; }).catch(() => {});
}
function show(name) {
  tab = TITLES[name] ? name : 'today';
  try { if (location.hash.slice(1) !== tab) history.replaceState(null, '', `#${tab}`); } catch { /* embedded previews do not allow it */ }
  document.querySelectorAll('nav [data-tab]').forEach((b) => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  draw(); $('main').className = 'enter'; scrollTo(0, 0);
}
function start() {
  const ready = store.isSetUp();
  $('nav').hidden = !ready;
  if (ready) return show(location.hash.slice(1) || 'today');
  $('header.page').innerHTML = '';
  $('main').innerHTML = `<section class="welcome"><div class="ticket"><div class="up"><h1 class="big word num">${APP_NAME}</h1></div><div class="down">${stubs(18, (i) => (i > 12 ? 'off' : ''))}</div></div><p>Know what you can spend today, where it went, and when each debt ends.</p><button class="primary" data-act="setup">Set up from scratch</button><button class="soft" data-act="import">Load a plan file</button>${sync.configured ? '<button class="soft" data-act="signin">Sign in</button>' : ''}</section>`;
}
document.addEventListener('click', (e) => {
  if (e.target.id === 'sheet' || e.target.closest('[data-close]')) return closeSheet();
  const b = e.target.closest('[data-act],[data-tab]');
  if (!b) return;
  if (b.dataset.tab) show(b.dataset.tab); else actions[b.dataset.act]?.(b);
});
$('#sheet').addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
addEventListener('hashchange', () => store.isSetUp() && show(location.hash.slice(1)));
for (const e of ['online', 'offline']) addEventListener(e, () => store.isSetUp() && frame());
let day = today();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && today() !== day) { day = today(); draw(); } });
document.querySelectorAll('nav [data-tab]').forEach((b) => b.insertAdjacentHTML('afterbegin', icon(b.dataset.tab)));
$('nav .add').innerHTML = icon('add');

try {
  await store.open();
  const seed = document.getElementById('seed');
  if (seed && !store.isSetUp()) await store.restore(JSON.parse(seed.textContent));
  store.onChange(() => (($('nav').hidden && store.isSetUp()) ? start() : draw()));
  sync.onStatus(() => { const el = $('#sync-state'); if (el) { el.textContent = sync.status.text; el.className = sync.status.error ? 'bad' : ''; } });
  start();
  if (!store.saving()) toast('This browser is not saving. Use it only to look around');
  sync.start().then(() => { if (tab === 'settings' || !store.isSetUp()) start(); }).catch(() => toast('Sync did not load. The app still works offline'));
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !seed) navigator.serviceWorker.register('sw.js').catch(() => {});
} catch (e) {
  $('main').innerHTML = `<div class="card empty" style="margin-top:20vh"><b>Couldn't open your data</b><p>${esc(e?.message || '')} Close other copies of the app and turn off private browsing.</p><button class="soft" onclick="location.reload()">Try again</button></div>`;
}

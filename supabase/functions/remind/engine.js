// Money engine. Pure functions only: no screen code, no storage, no "now".
// Every function takes the state and a date, so it can be tested and reused by the reminder function.

/* ---------- dates (ISO strings, no time zones) ---------- */
const DAY = 86400000;
const ms = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const iso = (t) => new Date(t).toISOString().slice(0, 10);
export const addDays = (d, n) => iso(ms(d) + n * DAY);
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
export const weekday = (d) => new Date(ms(d)).getUTCDay();
const monthLength = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const maxDate = (a, b) => (a > b ? a : b);

/** The given day of a month, moved back when the month is too short (31 becomes 28 in Feb). */
export function dayInMonth(ym, day) {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(Math.min(day, monthLength(y, m))).padStart(2, '0')}`;
}
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
/** Monthly dates for `day` that fall in [from, to). */
export function monthlyDates(day, from, to) {
  const out = [];
  for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ym = addMonths(ym, 1)) {
    const d = dayInMonth(ym, day);
    if (d >= from && d < to) out.push(d);
  }
  return out;
}
/** Pay cycle holding `date`: from one payday up to the day before the next. */
export function cycleOf(payday, date) {
  const ym = date.slice(0, 7);
  const here = dayInMonth(ym, payday);
  return date >= here
    ? { start: here, end: dayInMonth(addMonths(ym, 1), payday) }
    : { start: dayInMonth(addMonths(ym, -1), payday), end: here };
}

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const sum = (list, f) => list.reduce((t, x) => t + (f(x) || 0), 0);
const EPS = 0.005;

/* ---------- state ---------- */
export const DEFAULT_CATEGORIES = [
  'Food', 'Transport', 'Rent and bills', 'Phone and internet', 'Girlfriend and dates',
  'Family', 'Shopping', 'Health', 'Fun', 'Other',
];
export function emptyState(today) {
  return {
    settings: {
      id: 'settings', payday: 25, openCash: 0, openDate: today,
      bigDay: { on: false, dow: 5, amount: 50 }, buffer: 0,
      categories: [...DEFAULT_CATEGORIES], order: [], cuts: [], seen: '',
    },
    income: [], bill: [], living: [], debt: [], goal: [], event: [], txn: [], baseline: [],
  };
}
const upTo = (S, date) => ({ ...S, txn: S.txn.filter((t) => t.date <= date) });

/* ---------- debts ---------- */
/** Full amount to repay. "inside" means the fee is already in the amount typed in. */
export function debtTotal(d) {
  return d.fee === 'flat' ? round2(d.amount * (1 + (d.rate / 100) * d.months)) : d.amount;
}
export function debtMonthly(d) {
  if (d.monthly) return d.monthly;
  return d.months ? Math.ceil((debtTotal(d) / d.months) * 100 - 1e-6) / 100 : 0; // rounded up, so no tiny extra month
}
const paymentsOf = (S, id) => S.txn.filter((t) => t.type === 'debt' && t.debtId === id);

/** What is still owed on `date`. For "reducing" debts, interest is added on every due date. */
export function owed(S, d, date) {
  const pays = paymentsOf(S, d.id).filter((t) => t.date <= date);
  const before = d.paidBefore || 0;
  if (d.fee !== 'reducing') {
    return Math.max(0, round2(debtTotal(d) - before - sum(pays, (t) => t.amount + (t.waived || 0))));
  }
  let bal = d.amount - before;
  const steps = pays.map((t) => ({ date: t.date, pay: t.amount }));
  if (d.firstDue) {
    for (const x of monthlyDates(+d.firstDue.slice(8), d.firstDue, addDays(date, 1))) steps.push({ date: x, pay: 0, interest: true });
  }
  steps.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.interest ? -1 : 1));
  for (const s of steps) bal = Math.max(0, s.interest ? bal * (1 + d.rate / 100) : bal - s.pay);
  return round2(bal);
}
export const totalOwed = (S, date) =>
  round2(sum(S.debt.filter((d) => (d.created || '') <= date), (d) => owed(S, d, date)));

/** Real monthly rate behind a flat fee, found by bisection. */
export function effectiveRate(principal, monthly, months) {
  if (!principal || !monthly || !months || monthly * months <= principal) return 0;
  let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) {
    const r = (lo + hi) / 2;
    if ((monthly * (1 - (1 + r) ** -months)) / r > principal) lo = r; else hi = r;
  }
  return lo;
}
/**
 * Cost to clear a flat-fee plan today when the lender waives fees not yet billed.
 * The next bill is paid in full; later bills cost only their principal. An estimate:
 * the lender's own settlement screen always wins.
 */
export function settleCost(d, balance) {
  const m = debtMonthly(d);
  if (d.early !== 'whole' || d.fee !== 'flat' || !m || balance <= m + EPS) return balance;
  const left = Math.ceil(balance / m - 1e-6) - 1;
  const r = effectiveRate(d.amount, debtTotal(d) / d.months, d.months);
  if (!r) return balance;
  return Math.min(balance, round2(m + (m * (1 - (1 + r) ** -left)) / r));
}

/* ---------- what is due ---------- */
/** Balance to split into instalments: today's balance, before interest that is not due yet. */
function owedNow(S, d, end) {
  const last = S.txn.reduce((m, t) => (t.date > m ? t.date : m), S.settings.openDate);
  return owed(S, d, last < end ? last : addDays(end, -1));
}
/** Unpaid items dated before `end`, overdue ones included. */
export function dueItems(S, end) {
  const s = S.settings;
  const done = new Set(S.txn.map((t) => t.ref).filter(Boolean));
  const out = [];
  const add = (o) => { if (!done.has(o.ref)) out.push(o); };
  for (const i of S.income) {
    for (const date of monthlyDates(i.day, maxDate(i.from, s.openDate), end)) {
      if (!i.to || date <= i.to) add({ kind: 'income', id: i.id, name: i.name, amount: i.amount, date, ref: `${i.id}:${date.slice(0, 7)}` });
    }
  }
  for (const b of S.bill) {
    for (const date of monthlyDates(b.day, maxDate(b.from, s.openDate), end)) {
      if (!b.to || date <= b.to) add({ kind: 'bill', id: b.id, name: b.name, amount: b.amount, cat: b.cat, date, ref: `${b.id}:${date.slice(0, 7)}` });
    }
  }
  for (const d of S.debt) {
    const m = debtMonthly(d);
    if (!m || !d.firstDue) continue;
    let left = owedNow(S, d, end);
    for (const date of monthlyDates(+d.firstDue.slice(8), maxDate(d.firstDue, s.openDate), end)) {
      const ref = `${d.id}:${date.slice(0, 7)}`;
      if (done.has(ref) || left <= EPS) continue;
      const amount = round2(Math.min(m, left));
      left -= amount;
      add({ kind: 'debt', id: d.id, name: d.name, amount, date, ref, est: d.est });
    }
  }
  for (const e of S.event) {
    if (e.date < end) add({ kind: 'event', id: e.id, name: e.name, amount: e.amount, date: e.date, ref: e.id, type: e.type, debtId: e.debtId, cat: e.cat, est: e.est });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
const isIn = (x) => x.kind === 'income' || (x.kind === 'event' && x.type === 'in');

/* ---------- cash ---------- */
/** How a log entry changes the money in hand (pots are money set aside, so not in hand). */
export function cashEffect(t) {
  switch (t.type) {
    case 'income': return t.amount;
    case 'expense': return t.from && t.from !== 'cash' ? 0 : -t.amount;
    case 'debt': return -t.amount;
    case 'move': return -t.amount;      // into a pot; negative amount takes money out
    case 'adjust': return t.amount;
    default: return 0;                  // 'boost' only changes the spending budget
  }
}
export const cashOn = (S, date) => round2(S.settings.openCash + sum(S.txn.filter((t) => t.date <= date), cashEffect));
export function potBalance(S, id) {
  return round2((S.goal.find((g) => g.id === id)?.start || 0)
    + sum(S.txn, (t) => (t.type === 'move' && t.pot === id ? t.amount : t.type === 'expense' && t.from === id ? -t.amount : 0)));
}

/* ---------- day-to-day budget ---------- */
/** Planned everyday spending for the days in [from, to), including any agreed cuts. */
export function livingBetween(S, from, to) {
  const phases = [...S.living].sort((a, b) => (a.from < b.from ? -1 : 1));
  let total = 0;
  for (let d = from; d < to; d = addDays(d, 1)) {
    let monthly = 0;
    for (const p of phases) if (p.from <= d) monthly = p.amount;
    const cut = (S.settings.cuts || []).find((c) => d >= c.from && d < c.to);
    total += ((monthly * 12) / 365.25) * (cut ? 1 - cut.pct / 100 : 1);
  }
  return total;
}
/** Counts against the everyday budget: cash purchases that are not a bill or a planned event. */
const everyday = (t) => (t.type === 'expense' && (!t.from || t.from === 'cash') && !t.ref)
  || ((t.type === 'move' || t.type === 'debt') && t.fromBudget);

/** Everything the Today screen needs. */
export function dayStatus(S0, today) {
  const S = upTo(S0, today);
  const s = S.settings;
  const cycle = cycleOf(s.payday, today);
  const start = maxDate(cycle.start, s.openDate);
  const inCycle = S.txn.filter((t) => t.date >= start);
  const budget = livingBetween(S, start, cycle.end) + sum(inCycle, (t) => (t.type === 'boost' ? t.amount : 0));
  const spent = sum(inCycle.filter(everyday), (t) => t.amount);
  const spentToday = sum(inCycle.filter((t) => t.date === today && everyday(t)), (t) => t.amount);
  const cash = cashOn(S, today);
  const due = dueItems(S, cycle.end);
  const reserved = sum(due.filter((x) => !isIn(x)), (x) => x.amount);
  const budgetLeft = budget - spent;
  const cashLeft = cash - reserved;
  const pool = Math.min(budgetLeft, cashLeft);
  const dayStart = Math.max(0, pool + spentToday);
  const daysLeft = daysBetween(today, cycle.end);
  let bigDays = 0;
  const big = s.bigDay?.on ? s.bigDay : null;
  if (big) for (let i = 0; i < daysLeft; i++) if (weekday(addDays(today, i)) === big.dow) bigDays++;
  // Shopping days never take more than 60% of what is left, so ordinary days still get something.
  const bigEach = bigDays ? Math.min(big.amount, (dayStart * 0.6) / bigDays) : 0;
  const daily = (dayStart - bigEach * bigDays) / daysLeft;
  const allowance = daily + (big && weekday(today) === big.dow ? bigEach : 0);
  return {
    cycle, daysLeft, cash, due, reserved: round2(reserved), budget: round2(budget), spent: round2(spent),
    spentToday: round2(spentToday), budgetLeft: round2(budgetLeft), cashLeft: round2(cashLeft),
    pool: round2(pool), daily: round2(daily), allowance: round2(allowance),
    safe: round2(allowance - spentToday), limitedBy: cashLeft < budgetLeft ? 'cash' : 'budget',
    spare: round2(Math.max(0, cashLeft - Math.max(0, budgetLeft))),
  };
}
/** Leftover from yesterday, or null when the app was not in use yet. */
export function yesterdayLeft(S, today) {
  const y = addDays(today, -1);
  if (y < S.settings.openDate) return null;
  const st = dayStatus(S, y);
  const logged = S.txn.some((t) => t.date === y && t.type === 'expense');
  return { date: y, left: st.safe, logged };
}
/** What buying something does. level: ok, warn, or stop (stop asks for a reason). */
export function checkSpend(S, today, amount) {
  const now = dayStatus(S, today);
  if (amount <= now.safe + EPS) return { level: 'ok', now };
  const rest = now.daysLeft - 1;
  const poolAfter = now.pool - amount;
  const before = rest ? Math.max(0, now.pool - Math.max(0, now.safe)) / rest : 0;
  const after = rest ? Math.max(0, poolAfter) / rest : 0;
  const eatsBills = now.cashLeft - amount < -EPS;
  return { level: eatsBills || after < before * 0.75 ? 'stop' : 'warn', now, before: round2(before), after: round2(after), eatsBills, over: round2(amount - Math.max(0, now.safe)) };
}

/* ---------- forecast ---------- */
/** Debts and goals with a target, in the order the user wants extra money to go. */
export function orderedItems(S) {
  const items = [...S.debt.map((x) => ({ ...x, is: 'debt' })), ...S.goal.filter((g) => g.target > 0).map((x) => ({ ...x, is: 'goal' }))];
  const pos = new Map((S.settings.order || []).map((id, i) => [id, i]));
  return items.sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6));
}

/**
 * Plays the plan forward one pay cycle at a time:
 *   1. money in, bills, planned events, everyday spending
 *   2. interest and minimum payment on every debt
 *   3. what is left goes to the first unfinished debt or goal, but only the part that
 *      no later cycle needs (so a trip or a move is saved for automatically)
 * `extraOut` takes money away today, which is how float is measured.
 */
export function project(S, today, { extraOut = 0, max = 72 } = {}) {
  const s = S.settings;
  const first = cycleOf(s.payday, today);
  const now = dayStatus(S, today);
  const items = orderedItems(S);
  const bal = {};
  for (const x of items) bal[x.id] = x.is === 'debt' ? owed(S, x, today) : Math.max(0, x.target - potBalance(S, x.id));
  const finish = {};
  for (const x of items) if (bal[x.id] <= EPS) finish[x.id] = today;

  const dueNow = dueItems(upTo(S, today), first.end);
  const doneRefs = new Set(S.txn.map((t) => t.ref).filter(Boolean));
  const cycles = [];
  let c = first;
  for (let k = 0; k < max; k++) {
    const from = k ? c.start : today;
    const monthly = (list) => list.flatMap((x) => monthlyDates(x.day, maxDate(x.from, c.start), c.end)
      .filter((d) => !x.to || d <= x.to).map(() => x.amount));
    const events = k ? S.event.filter((e) => e.date >= c.start && e.date < c.end && !doneRefs.has(e.id)) : [];
    cycles.push({
      start: from, end: c.end,
      income: k ? sum(monthly(S.income), (x) => x) + sum(events, (e) => (e.type === 'in' ? e.amount : 0)) : sum(dueNow.filter(isIn), (x) => x.amount),
      bills: k ? sum(monthly(S.bill), (x) => x) : sum(dueNow.filter((x) => x.kind === 'bill'), (x) => x.amount),
      events: k ? sum(events, (e) => (e.type === 'out' ? e.amount : 0)) : sum(dueNow.filter((x) => x.kind === 'event' && x.type === 'out'), (x) => x.amount),
      debtEvents: (k ? events : dueNow.filter((x) => x.kind === 'event')).filter((e) => e.type === 'debt'),
      living: k ? livingBetween(S, c.start, c.end) : Math.max(0, now.budgetLeft),
      dues: Object.fromEntries(items.filter((x) => x.is === 'debt').map((x) => [x.id, k
        ? (x.firstDue && debtMonthly(x) ? monthlyDates(+x.firstDue.slice(8), maxDate(x.firstDue, c.start), c.end) : [])
        : dueNow.filter((d) => d.kind === 'debt' && d.id === x.id).map((d) => d.date)])),
    });
    c = { start: c.end, end: cycleOf(s.payday, c.end).end };
  }

  const debts = items.filter((x) => x.is === 'debt');
  // Must-pay part of a cycle. Changes `b`, returns the cash left and what was paid.
  const mustPay = (cy, cash, b, onFinish) => {
    let min = 0, interest = 0;
    cash += cy.income - cy.bills - cy.events - cy.living;
    for (const e of cy.debtEvents) {
      const pay = Math.min(e.amount, b[e.debtId] ?? 0);
      if (pay > 0) { b[e.debtId] -= pay; cash -= pay; min += pay; if (b[e.debtId] <= EPS) onFinish?.(e.debtId, e.date); }
    }
    for (const d of debts) {
      for (const date of cy.dues[d.id]) {
        if (b[d.id] <= EPS) break;
        if (d.fee === 'reducing') { const i = (b[d.id] * d.rate) / 100; b[d.id] += i; interest += i; }
        const pay = Math.min(debtMonthly(d), b[d.id]);
        b[d.id] -= pay; cash -= pay; min += pay;
        if (b[d.id] <= EPS) onFinish?.(d.id, date);
      }
    }
    return { cash, min, interest };
  };

  let cash = now.cash - extraOut;
  const rows = [];
  for (let k = 0; k < cycles.length; k++) {
    const cy = cycles[k];
    const opening = cash;
    const mark = (id, date) => { finish[id] ??= date; };
    const r = mustPay(cy, cash, bal, mark);
    cash = r.cash;
    // Lowest point ahead if nothing extra is paid from here on.
    let low = cash, fc = cash;
    const fb = { ...bal };
    for (let j = k + 1; j < Math.min(cycles.length, k + 14); j++) { fc = mustPay(cycles[j], fc, fb).cash; low = Math.min(low, fc); }
    let free = Math.max(0, low - (s.buffer || 0));
    const available = free;
    const extras = [];
    let waived = 0;
    for (const x of items) {
      if (free <= EPS) break;
      if (bal[x.id] <= EPS) continue;
      if (x.is === 'debt' && x.early === 'whole') {
        const cost = settleCost(x, bal[x.id]);
        if (free < cost) break;        // keep saving until the whole order can be cleared
        waived += bal[x.id] - cost; free -= cost; cash -= cost; bal[x.id] = 0;
        extras.push({ id: x.id, name: x.name, is: x.is, amount: cost });
      } else {
        const pay = Math.min(free, bal[x.id]);
        free -= pay; cash -= pay; bal[x.id] -= pay;
        extras.push({ id: x.id, name: x.name, is: x.is, amount: pay });
      }
      if (bal[x.id] <= EPS) mark(x.id, cy.start);
    }
    rows.push({
      start: cy.start, end: cy.end, opening, income: cy.income, bills: cy.bills, living: cy.living, events: cy.events,
      minimum: r.min, interest: r.interest, waived, extras, available, closing: cash,
      debt: sum(debts, (d) => bal[d.id]),
      saved: sum(items.filter((x) => x.is === 'goal'), (g) => g.target - bal[g.id]),
      short: Math.max(0, -cash),
    });
    if (k >= 11 && items.every((x) => bal[x.id] <= EPS)) break;
  }
  const open = debts.filter((d) => !finish[d.id]);
  const debtFree = !debts.length ? null : open.length ? undefined : debts.map((d) => finish[d.id]).sort().at(-1);
  const firstShort = rows.find((r) => r.short > EPS) || null;
  return { rows, finish, debtFree, firstShort, worstShort: Math.max(0, ...rows.map((r) => r.short)), items };
}

/* ---------- float ---------- */
const TIGHT_DAYS = 21;
/**
 * Float for each item with a "finish by" date.
 *   days: how long it can slip before the date is missed
 *   money: how much could be lost today before that happens or a cycle runs short
 */
export function floats(S, today, base = project(S, today)) {
  const out = {};
  const watched = base.items.filter((x) => x.by);
  const ok = (p, x) => p.finish[x.id] && p.finish[x.id] <= x.by && p.worstShort <= base.worstShort + EPS;
  const steps = [0, 10, 25, 50, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000];
  const runs = steps.map((v) => (v ? null : base));
  const run = (i) => (runs[i] ??= project(S, today, { extraOut: steps[i] }));
  for (const x of watched) {
    const f = base.finish[x.id];
    const days = f ? daysBetween(f, x.by) : null;
    let money = 0;
    if (f && days >= 0) for (let i = 1; i < steps.length && ok(run(i), x); i++) money = steps[i];
    const done = f && f <= today && base.rows.length && (x.is === 'debt' ? owed(S, x, today) <= EPS : potBalance(S, x.id) >= x.target - EPS);
    out[x.id] = { finish: f, by: x.by, days, money, status: done ? 'done' : days === null || days < 0 ? 'late' : days < TIGHT_DAYS ? 'tight' : 'ok' };
  }
  return out;
}

/* ---------- mitigation ---------- */
const lateDays = (S, p) => sum(p.items.filter((x) => x.by), (x) => Math.max(0, p.finish[x.id] ? daysBetween(x.by, p.finish[x.id]) : 1500));
const patch = (S, kind, id, change) => ({ ...S, [kind]: S[kind].map((x) => (x.id === id ? { ...x, ...change } : x)) });

/**
 * Ways to recover, tried one at a time and kept only if they help. The order is the agreed one:
 * everyday spending, planned treats, smaller goal, later goal. Bills, instalments and new PayLater are never offered.
 */
export function mitigations(S, today, base = project(S, today)) {
  const late0 = lateDays(S, base);
  if (base.worstShort <= EPS && !late0) return [];
  const tries = [];
  const from = today, to = addDays(today, 91);
  for (const pct of [10, 20]) {
    if ((S.settings.cuts || []).some((c) => c.to > today)) break;
    tries.push({ id: `cut${pct}`, text: `Cut everyday spending by ${pct}% for 3 months`, change: [{ kind: 'settings', id: 'settings', data: { cuts: [{ pct, from, to }] } }], next: { ...S, settings: { ...S.settings, cuts: [{ pct, from, to }] } } });
  }
  const paid = new Set(S.txn.map((t) => t.ref));
  for (const e of S.event.filter((x) => x.flexible && !paid.has(x.id))) {
    const half = round2(e.amount / 2);
    tries.push({ id: `half${e.id}`, text: `Halve "${e.name}" to RM${half}`, change: [{ kind: 'event', id: e.id, data: { amount: half } }], next: patch(S, 'event', e.id, { amount: half }) });
    tries.push({ id: `skip${e.id}`, text: `Skip "${e.name}"`, change: [{ kind: 'event', id: e.id, remove: true }], next: { ...S, event: S.event.filter((x) => x.id !== e.id) } });
  }
  for (const e of S.event.filter((x) => x.type === 'debt' && !paid.has(x.id))) {
    const date = dayInMonth(addMonths(e.date.slice(0, 7), 5), +e.date.slice(8));
    tries.push({ id: `delay${e.id}`, text: `Ask to move "${e.name}" to ${date}`, change: [{ kind: 'event', id: e.id, data: { date } }], next: patch(S, 'event', e.id, { date }) });
  }
  for (const g of base.items.filter((x) => x.is === 'goal' && x.by && !(base.finish[x.id] <= x.by))) {
    const target = Math.round(g.target * 0.75);
    tries.push({ id: `small${g.id}`, text: `Lower "${g.name}" from RM${g.target} to RM${target}`, change: [{ kind: 'goal', id: g.id, data: { target } }], next: patch(S, 'goal', g.id, { target }) });
  }
  for (const x of base.items.filter((i) => i.by && base.finish[i.id] > i.by)) {
    const by = base.finish[x.id];
    tries.push({ id: `move${x.id}`, text: `Accept a later date for "${x.name}": ${by}`, change: [{ kind: x.is, id: x.id, data: { by } }], next: patch(S, x.is, x.id, { by }) });
  }
  return tries.map((t) => {
    const p = project(t.next, today);
    return { id: t.id, text: t.text, change: t.change, days: late0 - lateDays(t.next, p), cash: round2(base.worstShort - p.worstShort), shortAfter: round2(p.worstShort) };
  }).filter((t) => t.days > 0 || t.cash > 0.5);
}

/* ---------- plan against actual ---------- */
export const makeBaseline = (S, today, p = project(S, today)) => ({
  date: today, debtFree: p.debtFree || null,
  points: [[today, totalOwed(S, today)], ...p.rows.map((r) => [addDays(r.end, -1), round2(r.debt)])],
});
export function plannedOwed(baseline, date) {
  const pts = baseline.points;
  if (date <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (date <= pts[i][0]) {
      const f = daysBetween(pts[i - 1][0], date) / daysBetween(pts[i - 1][0], pts[i][0]);
      return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f;
    }
  }
  return pts.at(-1)[1];
}

/* ---------- where the money went ---------- */
/** Purchases by type. Debt payments are left out, because the purchase was already counted. */
export function spendingByType(S, from, to) {
  const list = S.txn.filter((t) => t.type === 'expense' && t.date >= from && t.date < to);
  const by = new Map();
  for (const t of list) by.set(t.cat, (by.get(t.cat) || 0) + t.amount);
  return {
    list, total: round2(sum(list, (t) => t.amount)),
    debtPaid: round2(sum(S.txn.filter((t) => t.type === 'debt' && t.date >= from && t.date < to), (t) => t.amount)),
    parts: [...by].map(([cat, amount]) => ({ cat, amount: round2(amount) })).sort((a, b) => b.amount - a.amount),
  };
}

/** All spending cuts, skipped treats and delayed friend payments together: what is still missing? */
export function bestCase(S, today) {
  const cuts = [{ pct: 20, from: today, to: addDays(today, 91) }];
  const paid = new Set(S.txn.map((t) => t.ref));
  const event = S.event.filter((e) => paid.has(e.id) || !e.flexible).map((e) => (e.type === 'debt' && !paid.has(e.id)
    ? { ...e, date: dayInMonth(addMonths(e.date.slice(0, 7), 5), +e.date.slice(8)) } : e));
  return project({ ...S, event, settings: { ...S.settings, cuts } }, today);
}

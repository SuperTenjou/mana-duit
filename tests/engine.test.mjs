import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../js/engine.js';
import { message, stateFrom } from '../supabase/functions/remind/message.js';

const near = (a, b, d = 0.02) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);
const T = '2027-04-25';
const base = (o = {}) => { const S = E.emptyState(T); S.settings.openCash = 3000; S.income = [{ id: 'i', name: 'Pay', amount: 3000, day: 25, from: '2027-05-01', to: '' }]; S.living = [{ id: 'l', amount: 900, from: '2027-01-01' }]; return Object.assign(S, o); };
const debt = (o) => ({ id: 'd', name: 'D', amount: 1200, fee: 'inside', rate: 0, months: 0, monthly: 100, firstDue: '2027-04-26', paidBefore: 0, early: 'any', created: T, ...o });

test('short months and pay cycles', () => {
  assert.equal(E.dayInMonth('2027-02', 31), '2027-02-28');
  assert.deepEqual(E.cycleOf(25, '2026-12-30'), { start: '2026-12-25', end: '2027-01-25' });
  assert.deepEqual(E.cycleOf(31, '2027-02-28'), { start: '2027-02-28', end: '2027-03-31' });
});
test('flat fee: RM1,000 over 12 months at 1.5% is RM1,180, near 32% a year', () => {
  const d = debt({ amount: 1000, fee: 'flat', rate: 1.5, months: 12, monthly: 0 });
  assert.equal(E.debtTotal(d), 1180); near(E.debtMonthly(d), 98.34, 0.001);
  assert.equal(E.project(base({ debt: [{ ...d, firstDue: '2027-04-26' }], income: [], settings: { ...base().settings, openCash: 99999, buffer: 99999 } }), T).rows.filter((r) => r.minimum > 0).length, 12);
  near(E.effectiveRate(1000, 1180 / 12, 12) * 12, 0.317, 0.001);
});
test('reducing balance adds interest on each due date, before the payment', () => {
  const S = base({ debt: [debt({ amount: 1000, fee: 'reducing', rate: 1.5 })] });
  S.txn = [{ id: 'a', type: 'debt', debtId: 'd', amount: 100, date: '2027-04-26', ref: 'd:2027-04' }];
  near(E.owed(S, S.debt[0], '2027-04-26'), 915); near(E.owed(S, S.debt[0], '2027-05-26'), 928.73);
});
test('waiver: first bill in full, later bills at principal only', () => {
  const d = debt({ amount: 1000, fee: 'flat', rate: 1.5, months: 12, monthly: 0, early: 'whole' });
  const cost = E.settleCost(d, 1180);
  assert.ok(cost > 1000 && cost < 1050, cost);
  assert.equal(E.settleCost({ ...d, early: 'any' }, 1180), 1180);
});
test('spending less today raises tomorrow; spending more lowers it', () => {
  const S = base();
  const a = E.dayStatus(S, T).daily;
  assert.ok(E.dayStatus(S, '2027-04-26').daily > a);
  S.txn = [{ id: 'x', type: 'expense', amount: a * 3, date: T, cat: 'Food', from: 'cash' }];
  assert.ok(E.dayStatus(S, '2027-04-26').daily < a);
});
test('bills are kept aside and lower safe-to-spend when cash is tight', () => {
  const S = base({ bill: [{ id: 'b', name: 'Rent', amount: 2800, day: 1, from: '2027-05-01', to: '' }] });
  const d = E.dayStatus(S, T);
  assert.equal(d.reserved, 2800); assert.equal(d.pool, 200); assert.equal(d.limitedBy, 'cash');
  assert.equal(E.checkSpend(S, T, 250).level, 'stop');
});
test('paying a bill does not change safe-to-spend', () => {
  const S = base({ debt: [debt()] });
  const before = E.dayStatus(S, T).safe;
  S.txn = [{ id: 'p', type: 'debt', debtId: 'd', amount: 100, date: T, ref: 'd:2027-04' }];
  assert.equal(E.dayStatus(S, T).safe, before);
});
test('shopping day gets more, and the days still add up to the pool', () => {
  const S = base(); S.settings.bigDay = { on: true, dow: 5, amount: 50 };
  const d = E.dayStatus(S, '2027-04-30');
  near(d.allowance - d.daily, 50);
  let fridays = 0; for (let i = 0; i < d.daysLeft; i++) if (E.weekday(E.addDays('2027-04-30', i)) === 5) fridays++;
  near(d.daily * d.daysLeft + 50 * fridays, d.pool, 0.3);
});
test('forecast: every ringgit is accounted for in every cycle', () => {
  const S = JSON.parse(readFileSync(new URL('./sample.json', import.meta.url)));
  for (const r of E.project(S, '2026-12-30').rows) {
    near(r.closing, r.opening + r.income - r.bills - r.living - r.events - r.minimum - r.extras.reduce((t, x) => t + x.amount, 0), 0.01);
  }
});
test('forecast: debts end at zero and payments equal what was owed', () => {
  const p = E.project(base({ debt: [debt()] }), T);
  near(p.rows.reduce((t, r) => t + r.minimum + r.extras.reduce((a, x) => a + x.amount, 0), 0), 1200);
  assert.equal(p.rows.at(-1).debt, 0);
});
test('forecast saves ahead for a trip before paying extra', () => {
  const S = base({ debt: [debt({ amount: 9000 })], event: [{ id: 'e', name: 'Trip', amount: 3500, date: '2027-06-10', type: 'out' }] });
  const p = E.project(S, T);
  assert.equal(p.worstShort, 0);
  assert.ok(p.rows[0].available < E.project({ ...S, event: [] }, T).rows[0].available);
});
test('float: a later start uses it up, then the item is late and fixes appear', () => {
  const S = base({ goal: [{ id: 'g', name: 'Laptop', target: 4000, by: '2027-08-31', start: 0 }] });
  const f = E.floats(S, T).g;
  assert.ok(f.days > 0 && f.money > 0);
  S.event = [{ id: 'e', name: 'Treat', amount: 9000, date: '2027-05-10', type: 'out', flexible: true }];
  assert.equal(E.floats(S, T).g.status, 'late');
  const fixes = E.mitigations(S, T);
  assert.ok(fixes.some((m) => m.id === 'skipe'));
  assert.ok(!fixes.some((m) => /paylater/i.test(m.text)));
});
test('no payment, no finish date', () => {
  const S = base({ debt: [debt({ amount: 5000, fee: 'reducing', rate: 5, monthly: 100 })], income: [] });
  assert.equal(E.project(S, T).debtFree, undefined);
});
test('pie leaves out debt payments but counts PayLater purchases once', () => {
  const S = base({ debt: [debt()] });
  S.txn = [{ type: 'expense', amount: 60, cat: 'Fun', from: 'later', date: T }, { type: 'expense', amount: 40, cat: 'Food', from: 'cash', date: T }, { type: 'debt', debtId: 'd', amount: 100, date: T }];
  const p = E.spendingByType(S, T, '2027-05-01');
  assert.equal(p.total, 100); assert.equal(p.debtPaid, 100); assert.equal(E.cashOn(S, T), 2860);
});
test('money sent from the leftover leaves the everyday budget too', () => {
  const S = base(); const a = E.dayStatus(S, T).budgetLeft;
  S.txn = [{ type: 'move', pot: 'g', amount: 20, date: T, fromBudget: true }];
  near(E.dayStatus(S, T).budgetLeft, a - 20);
});
test('reminders name what is due, never amounts, and stop once paid', () => {
  const rows = [{ kind: 'settings', data: { payday: 25, openDate: T, openCash: 0 } }, { kind: 'debt', data: debt() }];
  const m = message(stateFrom(rows, T), T, 'bills');
  assert.match(m.body, /D, tomorrow/); assert.doesNotMatch(m.body, /\d{3}/);
  rows.push({ kind: 'txn', data: { id: 'p', type: 'debt', debtId: 'd', amount: 100, date: T, ref: 'd:2027-04' } });
  assert.equal(message(stateFrom(rows, T), T, 'bills'), null);
});

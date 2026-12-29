// Decides what a reminder says. Separate from sending, so it can be tested.
import { emptyState, dueItems, addDays } from './engine.js';

export function stateFrom(rows, today) {
  const S = emptyState(today);
  for (const r of rows) {
    if (r.deleted) continue;
    if (r.kind === 'settings') S.settings = { ...S.settings, ...r.data };
    else S[r.kind]?.push(r.data);
  }
  return S;
}
export function message(S, today, kind) {
  if (kind === 'log') {
    return S.txn.some((t) => t.type === 'expense' && t.date === today) ? null : { title: 'Nothing logged today', body: 'Spent nothing? Good. If not, log it before you forget.', tag: 'log' };
  }
  const due = dueItems(S, addDays(today, 3)).filter((x) => x.kind !== 'income' && x.type !== 'in');
  if (!due.length) return null;
  const when = (d) => (d < today ? 'overdue' : d === today ? 'today' : d === addDays(today, 1) ? 'tomorrow' : 'in 2 days');
  // Names only: a lock screen should not show amounts.
  return { title: due.length === 1 ? 'A payment is due' : `${due.length} payments are due`, body: due.slice(0, 4).map((x) => `${x.name}, ${when(x.date)}`).join('. '), tag: 'bills' };
}

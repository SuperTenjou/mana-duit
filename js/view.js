// Small helpers for text, money, charts and form sheets.
import { daysBetween } from './engine.js';
import { icon } from './icons.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const rm = (n, cents) => {
  const v = Math.abs(n) < 0.005 ? 0 : n;
  const show = cents ?? Math.abs(v % 1) > 0.004;
  return `${v < 0 ? '-' : ''}RM${Math.abs(v).toLocaleString('en-MY', { minimumFractionDigits: show ? 2 : 0, maximumFractionDigits: show ? 2 : 0 })}`;
};
export const rm0 = (n) => rm(Math.round(n), false);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDate = (d) => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]}`;
export const fullDate = (d) => `${shortDate(d)} ${d.slice(0, 4)}`;
export const monthYear = (d) => `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
export const span = (days) => {
  const n = Math.abs(days);
  if (n < 14) return `${n} day${n === 1 ? '' : 's'}`;
  return n < 60 ? `${Math.round(n / 7)} weeks` : `${Math.round(n / 30.4)} months`;
};
export const line = (label, value, cls = '') => `<div class="line ${cls}"><span>${label}</span><b>${value}</b></div>`;
/** Big ticket figure: small RM, large ringgit, small sen. */
export const figure = (n) => {
  const [r, s] = Math.abs(n).toFixed(2).split('.');
  return `<div class="big num"><sup>RM</sup>${(+r).toLocaleString('en-MY')}${s !== '00' ? `<i>.${s}</i>` : ''}</div>`;
};
/** Strip of stubs. kind(i) gives the class of each one. */
export const stubs = (n, kind) => `<div class="stubs" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i class="${kind(i)}"></i>`).join('')}</div>`;

/* ---------- charts ---------- */
export const TONES = ['var(--tix)', 'var(--ink)', 'var(--ice)', 'var(--t4)', 'var(--t5)'];
export function ring(parts, total) {
  const R = 56, C = 2 * Math.PI * R, main = parts.slice(0, 4), rest = parts.slice(4).reduce((t, p) => t + p.amount, 0);
  let at = 0;
  const arcs = [...main.map((p) => p.amount), ...(rest ? [rest] : [])].map((v, i, all) => {
    const len = (v / total) * C, gap = all.length > 1 ? Math.min(3, len / 3) : 0;
    const arc = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${TONES[i]}" stroke-width="21" stroke-dasharray="${len - gap} ${C - len + gap}" stroke-dashoffset="${-at}" transform="rotate(-90 70 70)"/>`;
    at += len;
    return arc;
  }).join('');
  return `<svg class="ring" viewBox="0 0 140 140" role="img" aria-label="Spending by type. Amounts are listed below.">${arcs}<text x="70" y="78">${rm0(total)}</text><text x="70" y="91" class="s">spent</text></svg>`;
}
/** Tappable bars. rows: [{ v, name }]. Negative values hang below the zero line. */
export function bars(rows, sel, act) {
  const hi = Math.max(0, ...rows.map((r) => r.v)), lo = Math.min(0, ...rows.map((r) => r.v)), all = hi - lo || 1;
  return `<div class="bars">${rows.map((r, i) => `<button data-act="${act}" data-v="${i}" aria-pressed="${i === sel}" aria-label="${r.name}"><i class="${r.v < 0 ? 'neg' : ''}" style="${r.v < 0 ? `top:${(hi / all) * 100}%` : `bottom:${(-lo / all) * 100}%`};height:${(Math.abs(r.v) / all) * 100}%"></i></button>`).join('')}</div>`;
}
/** Planned debt (dashed) against actual debt (solid). */
export function curve(plan, actual) {
  const W = 340, H = 170, L = 44, B = 24;
  const x0 = plan[0][0], days = Math.max(1, daysBetween(x0, plan.at(-1)[0] > actual.at(-1)[0] ? plan.at(-1)[0] : actual.at(-1)[0]));
  const top = Math.max(1, ...plan.map((p) => p[1]), ...actual.map((p) => p[1]));
  const X = (d) => L + (daysBetween(x0, d) / days) * (W - L - 8);
  const Y = (v) => 10 + (1 - v / top) * (H - B - 10);
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('');
  const last = actual.at(-1);
  const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - 8}" y1="${Y(top * f)}" y2="${Y(top * f)}" class="grid"/><text x="${L - 6}" y="${Y(top * f) + 4}" text-anchor="end">${f ? (top * f >= 1000 ? `${(top * f / 1000).toFixed(1)}k` : Math.round(top * f)) : 0}</text>`).join('');
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" role="img" aria-label="Debt left: plan ${rm0(plan[0][1])} falling to ${rm0(plan.at(-1)[1])}, actual now ${rm0(last[1])}">${grid}
    <path d="${path(plan)}" class="plan"/><path d="${path(actual)}" class="actual"/><circle cx="${X(last[0])}" cy="${Y(last[1])}" r="4.5" class="dot"/>
    <text x="${L}" y="${H - 6}">${monthYear(x0)}</text><text x="${W - 8}" y="${H - 6}" text-anchor="end">${monthYear(plan.at(-1)[0])}</text></svg>`;
}

/* ---------- sheets ---------- */
const sheet = () => document.getElementById('sheet');
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = (t) => new Promise((ok) => { setTimeout(ok, calm() ? 0 : t); });
export async function closeSheet() {
  const el = sheet();
  if (!el.open || el.classList.contains('closing')) return;
  const content = el.firstElementChild;
  el.classList.add('closing'); await wait(200); el.classList.remove('closing');
  if (el.firstElementChild === content) el.close();
}
const head = (title) => `<div class="head"><h2 id="sheet-title">${esc(title)}</h2><button type="button" class="round" data-close aria-label="Close">${icon('close')}</button></div>`;
/** Any content in a sheet. Returns the sheet element. */
export function show(title, html, cls = '') {
  const el = sheet();
  el.classList.remove('closing');
  el.innerHTML = `<div class="${cls}">${head(title)}<div class="body">${html}</div></div>`;
  if (!el.open) el.showModal();
  el.scrollTop = 0;
  return el;
}
/**
 * Form in a sheet, laid out like iPhone settings: label left, value right.
 * fields: { key, label, type: money|number|text|date|select|check|password|email|note, value, options, hint, big, optional, more, when(values) }
 * live(values) returns HTML shown under the fields. save(values) may return an error message.
 */
export function form({ title, fields, saveText = 'Save', save, remove, removeText = 'Delete', live }) {
  const control = (f) => {
    const id = `f-${f.key}`, hint = f.hint ? `<small>${esc(f.hint)}</small>` : '';
    if (f.type === 'note') return `<p class="hint" data-field="${f.key}">${f.label}</p>`;
    if (f.type === 'check') return `<div class="f" data-field="${f.key}"><div class="in"><label for="${id}">${esc(f.label)}</label><span class="sw"><input type="checkbox" role="switch" id="${id}" ${f.value ? 'checked' : ''}><i></i></span></div>${hint}</div>`;
    const input = f.type === 'select'
      ? `<select id="${id}">${f.options.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(f.value) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
      : `<input id="${id}" type="${{ money: 'text', number: 'text' }[f.type] || f.type}" ${f.type === 'money' || f.type === 'number' ? 'inputmode="decimal"' : ''} autocomplete="${f.type === 'password' ? 'current-password' : f.type === 'email' ? 'username' : 'off'}" value="${esc(f.value ?? '')}" placeholder="${esc(f.placeholder || (f.type === 'money' ? '0' : f.optional ? 'Optional' : ''))}">`;
    const cash = f.type === 'money' ? '<span class="rm" aria-hidden="true">RM</span>' : '';
    if (f.big) return `<div class="f amt" data-field="${f.key}"><label for="${id}">${esc(f.label)}</label><div class="in">${cash}${input}</div>${hint}</div>`;
    return `<div class="f" data-field="${f.key}"><div class="in"><label for="${id}">${esc(f.label)}</label>${cash}${input}</div>${hint}</div>`;
  };
  const notes = fields.filter((f) => f.type === 'note'), more = fields.filter((f) => f.more), rest = fields.filter((f) => f.type !== 'note' && !f.more && !f.big), big = fields.filter((f) => f.big);
  const box = (l) => (l.length ? `<div class="fields">${l.map(control).join('')}</div>` : '');
  const el = sheet();
  el.classList.remove('closing');
  el.innerHTML = `<form novalidate>${head(title)}<div class="body">${notes.map(control).join('')}${box(big)}${box(rest)}
    ${more.length ? `<details><summary>More details</summary>${box(more)}</details>` : ''}
    <div class="live" aria-live="polite"></div><p class="error" role="alert"></p><button class="primary">${esc(saveText)}</button>${remove ? `<button type="button" class="danger" data-remove>${esc(removeText)}</button>` : ''}</div></form>`;
  const fm = el.querySelector('form');
  const read = () => {
    const v = {};
    for (const f of fields) {
      if (f.type === 'note') continue;
      const i = fm.querySelector(`#f-${CSS.escape(f.key)}`);
      if (f.type === 'check') v[f.key] = i.checked;
      else if (f.type === 'money' || f.type === 'number') { const t = i.value.replace(/[,\s]/g, ''); v[f.key] = t === '' ? null : Number(t); }
      else v[f.key] = i.value.trim();
    }
    return v;
  };
  const refresh = () => {
    const v = read();
    for (const f of fields) if (f.when) fm.querySelector(`[data-field="${f.key}"]`).hidden = !f.when(v);
    fm.querySelectorAll('.f:not(.amt) .rm + input').forEach((i) => { i.style.flexBasis = `${Math.max(1, i.value.length) + 0.4}ch`; });
    if (live) fm.querySelector('.live').innerHTML = live(v) || '';
  };
  const fail = (text, key) => { fm.querySelector('.error').textContent = text; if (key) { const i = fm.querySelector(`#f-${CSS.escape(key)}`); i.closest('details')?.setAttribute('open', ''); i.focus(); } };
  fm.addEventListener('click', (e) => { if (e.target.matches('.in, .rm')) e.target.closest('.in').querySelector('input, select')?.focus(); });
  fm.addEventListener('input', () => { fail(''); refresh(); });
  let saving = false;
  fm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    const v = read();
    for (const f of fields) {
      if (f.type === 'note' || f.type === 'check' || (f.when && !f.when(v))) continue;
      const x = v[f.key];
      if ((x === null || x === '' || x === undefined) && !f.optional) return fail(`Fill in "${f.label}".`, f.key);
      if ((f.type === 'money' || f.type === 'number') && x !== null && (!Number.isFinite(x) || x < (f.min ?? 0) || x > (f.max ?? 1e7))) return fail(`Check "${f.label}".`, f.key);
    }
    saving = true;
    try { const bad = await save(v); if (bad) fail(bad); else if (el.contains(fm)) await closeSheet(); } catch (err) { fail(err.message || 'That did not save. Try again.'); } finally { saving = false; }
  });
  if (remove) fm.querySelector('[data-remove]').onclick = async (e) => {
    const b = e.currentTarget;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = `Tap again to ${removeText.toLowerCase()}`; return; }
    try { await remove(); closeSheet(); } catch (err) { fail(err.message); }
  };
  if (more.some((f) => f.value)) fm.querySelector('details').open = !!more.some((f) => f.type !== 'check' && f.value);
  refresh();
  if (!el.open) el.showModal();
  el.scrollTop = 0;
  const focus = fields.find((f) => f.big && !f.value);   // no keyboard when there is already a number
  if (focus) fm.querySelector(`#f-${focus.key}`).focus();
}
let toastTimer;
export function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
}

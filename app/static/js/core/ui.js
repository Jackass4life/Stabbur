// Fælles UI-byggesten: toast, sheet, rækker, ringe. Ingen domænelogik.
import { esc } from './format.js';

export const $ = (s) => document.querySelector(s);

let toastT;
export function toast(text, isErr = false) {
  const t = $('#toast'); t.textContent = text; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, isErr ? 5000 : 2600);
}
export const ok = (t) => toast(t);
export const err = (t) => toast(t, true);

export function sheet(html) { $('#sheetbody').innerHTML = html; $('#sheet').hidden = false; }
export function closeSheet() { $('#sheet').hidden = true; }

/** Farvetone for en procent: ok / warn / crit / bad (ikke købt) / none (uden mål). */
export const tone = (pct, have) => pct === null ? 'none' : pct >= 100 ? 'ok' : (have ?? 0) <= 0 ? 'bad' : pct >= 60 ? 'warn' : 'crit';
const ringColor = (pct) => pct >= 100 ? 'var(--green)' : pct >= 60 ? 'var(--yellow)' : pct >= 30 ? 'var(--orange)' : 'var(--red)';

export function ring(pct) {
  const r = 50, c = 2 * Math.PI * r;
  return `<div class="ring"><svg viewBox="0 0 128 128"><circle class="bgc" cx="64" cy="64" r="${r}"/>
    <circle class="fg" cx="64" cy="64" r="${r}" stroke="${ringColor(pct)}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(pct, 100) / 100)}"/></svg><b>${pct}%</b></div>`;
}
export function miniRing(pct) {
  const r = 15, c = 2 * Math.PI * r;
  return `<svg class="mring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="${r}" stroke="var(--fill)"/><circle cx="20" cy="20" r="${r}" stroke="${ringColor(pct)}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(pct, 100) / 100)}"/></svg>`;
}

/** Række der forudfylder kommandolinjen, når man trykker på den. */
export function fillRow(label, value, fillText, sub = '', cls = '') {
  return `<div class="row" data-fill="${esc(fillText)}"><div class="t"><div class="n ${cls}">${esc(label)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div><div class="r">${esc(value)} ›</div></div>`;
}
export const section = (title, inner, right = '', foot = '') =>
  `<section class="grp"><div class="gh"><h2>${esc(title)}</h2><span>${right}</span></div><div class="card">${inner}</div>${foot ? `<div class="foot">${foot}</div>` : ''}</section>`;
export const back = (label = 'Oversigt', target = 'oversigt') => `<span class="back" data-go="${esc(target)}">‹ ${esc(label)}</span>`;
export const empty = (text) => `<div class="empty">${esc(text)}</div>`;
export const kbd = (t) => `<span class="kbd">${esc(t)}</span>`;

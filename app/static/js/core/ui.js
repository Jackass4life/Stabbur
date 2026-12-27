// Fælles UI-byggesten: toast, sheet, rækker, ringe. Ingen domænelogik.
import { esc } from './format.js';

export const $ = (s) => document.querySelector(s);

const ICONS = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
  cart: '<circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/><path d="M3 4h2l2.5 11h11L21 8H6"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  scan: '<path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M8 8v8M11 8v8M14 8v8M16.5 8v8"/>',
  water: '<path d="M12 3s7 7 7 12a7 7 0 01-14 0c0-5 7-12 7-12z"/>',
  food: '<path d="M7 3v18M4 3v5a3 3 0 006 0V3M17 3c-2 1-3 4-3 8h3v10"/>',
  soap: '<rect x="6" y="9" width="12" height="12" rx="3"/><path d="M10 9V5h5M10 15h4"/>',
  heat: '<path d="M12 3c1 4 6 5 6 11a6 6 0 01-12 0c0-3 2-4 2-6 2 1 3 2 3 4 2-2 2-6 1-9z"/>',
  power: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  med: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V4h6v3M12 10v7M8.5 13.5h7"/>',
  pet: '<circle cx="6" cy="11" r="2"/><circle cx="10" cy="6" r="2"/><circle cx="15" cy="6" r="2"/><circle cx="18" cy="11" r="2"/><path d="M12 12c-3 0-5 4-4 6s3 1 4 1 3 1 4-1-1-6-4-6z"/>',
  card: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/>',
  radio: '<rect x="3" y="9" width="18" height="11" rx="2"/><circle cx="8" cy="14.500" r="2.500"/><path d="M14 13h4M14 16h4M7 9l10-5"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  pdf: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  pin: '<path d="M12 21s7-6 7-11a7 7 0 00-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.500"/>',
};
export const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.box}</svg>`;
/** Række der fører videre til en visning. */
export const goRow = (label, ic, color, go, value = '', args = null) =>
  `<button type="button" class="row" data-go="${esc(go)}"${args ? ` data-args="${esc(JSON.stringify(args))}"` : ''}><span class="badge" style="background:${color}">${icon(ic)}</span><span class="t"><span class="n">${esc(label)}</span></span><span class="r">${esc(value)} ›</span></button>`;

let toastT;
export function toast(text, isErr = false) {
  const t = $('#toast'); t.textContent = text; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, isErr ? 5000 : 2600);
}
export const ok = (t) => toast(t);
export const err = (t) => toast(t, true);

// ---------- panel nedefra ----------
let revision = 0, opener = null, scanHandler = null;
const behind = () => [$('#nav'), $('.page')];          // gøres inert, så Tab bliver i panelet

export function sheet(html) {
  if ($('#sheet').hidden) opener = document.activeElement;
  revision++; scanHandler = null;
  $('#sheetbody').innerHTML = html; $('#sheet').hidden = false;
  behind().forEach((el) => { el.inert = true; });
  const card = $('.sheet-card'), title = $('#sheetbody h2');
  if (title) { title.id = 'sheettitle'; card.setAttribute('aria-labelledby', title.id); } else card.removeAttribute('aria-labelledby');
  card.focus({ preventScroll: true });                 // tastatur og skærmlæser følger med ind i panelet
}
export function closeSheet() {
  if ($('#sheet').hidden) return;                      // kaldes også ved navigation; flyt ikke fokus da
  revision++; scanHandler = null;
  $('#sheet').hidden = true;
  behind().forEach((el) => { el.inert = false; });
  restoreFocus(opener);
}
/** Tab og Shift+Tab går rundt i panelet i stedet for ud i browserens egne felter. */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || $('#sheet').hidden) return;
  const card = $('.sheet-card');
  const list = [...card.querySelectorAll('button, input, select, textarea')].filter((c) => !c.disabled && c.offsetParent !== null);
  if (!list.length) return;
  const first = list[0], last = list.at(-1), at = document.activeElement;
  if (e.shiftKey ? at === first || at === card : at === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
});
/** Tilbage til knappen, der åbnede panelet. Er siden tegnet om, findes den tilsvarende knap, ellers indholdet. */
function restoreFocus(el) {
  // Alle data-attributter skal passe: flere rækker kan have samme handling
  const same = () => el?.dataset?.act && $(Object.entries(el.dataset).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join(''));
  const target = (el?.isConnected && el !== document.body && el.offsetParent !== null) ? el : same() || $('#view');
  target.focus({ preventScroll: true });
}
/** Et panel kan tage imod scanninger selv (sættes efter sheet(); nulstilles, når panelet skiftes). */
export const onSheetScan = (fn) => { scanHandler = fn; };
export const sheetScan = () => scanHandler;
/** Husk panelet nu. Funktionen svarer false, hvis brugeren siden har åbnet, skiftet eller lukket et panel. */
export const panelGuard = () => { const r = revision; return () => r === revision; };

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

/** Række man kan trykke på: act = handling (app.action), data = data-attributter. */
export function row(label, { value = '', sub = '', act = '', data = {}, cls = '' } = {}) {
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return `<button type="button" class="row" data-act="${act}"${attrs}><span class="t"><span class="n ${cls}">${esc(label)}</span>${sub ? `<span class="s">${esc(sub)}</span>` : ''}</span><span class="r">${esc(value)} ›</span></button>`;
}
export const section = (title, inner, right = '', foot = '') =>
  `<section class="grp"><div class="gh"><h2>${esc(title)}</h2><span>${right}</span></div><div class="card">${inner}</div>${foot ? `<div class="foot">${foot}</div>` : ''}</section>`;
export const back = (label = 'Oversigt', target = 'oversigt') => `<span class="back" data-go="${esc(target)}">‹ ${esc(label)}</span>`;
export const empty = (text) => `<div class="empty">${esc(text)}</div>`;

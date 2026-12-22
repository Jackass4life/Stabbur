// Formularer i et panel nedefra. Ét sted for felter, fejlvisning og bekræftelser.
import { esc, iso, toNum } from './format.js';
import { $, closeSheet, err, sheet } from './ui.js';

const today = () => new Date();
const plus = (months) => { const d = today(); d.setMonth(d.getMonth() + months); return iso(d); };
const CHIPS = [['Ingen', ''], ['6 mdr.', 6], ['1 år', 12], ['2 år', 24]];

function control(f) {
  const v = f.value ?? '';
  const at = `name="${f.name}" id="f-${f.name}"`;
  switch (f.type) {
    case 'select':
      return `<select ${at}>${f.options.map(([val, label]) => `<option value="${esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
    case 'switch':
      return `<input type="checkbox" class="switch" ${at}${v ? ' checked' : ''}>`;
    case 'stepper':
      return `<span class="stepper"><button type="button" data-step="-1" aria-label="Færre">−</button><input ${at} inputmode="decimal" value="${esc(v)}"><button type="button" data-step="1" aria-label="Flere">+</button></span>`;
    case 'expiry':
      return `<span class="chips">${CHIPS.map(([label, m]) => `<button type="button" data-date="${m === '' ? '' : plus(m)}">${label}</button>`).join('')}</span><input type="date" ${at} value="${esc(v)}">`;
    default:
      return `<input ${at} type="${f.type === 'number' ? 'text' : f.type || 'text'}"${f.type === 'number' ? ' inputmode="decimal"' : ''} value="${esc(v)}"
        ${f.list ? `list="l-${f.name}"` : ''} autocomplete="${f.type === 'password' ? 'new-password' : 'off'}" autocapitalize="off" spellcheck="false">
        ${f.list ? `<datalist id="l-${f.name}">${f.list.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}`;
  }
}

/** fields: [{ name, label, type, value, options, list, when(values) }] · onSubmit(values) må kaste for at vise en fejl. */
export function form({ title, text = '', fields = [], submit = 'Gem', danger = false, onSubmit }) {
  sheet(`<h2>${esc(title)}</h2>${text ? `<p class="sec">${esc(text)}</p>` : ''}<form class="form" novalidate>
    ${fields.length ? `<div class="card">${fields.map((f) => `<div class="fld ${f.type || 'text'}" data-fld="${f.name}"><label for="f-${f.name}">${esc(f.label)}</label>${control(f)}</div>`).join('')}</div>` : ''}
    <p class="c-bad ferr" role="alert" hidden></p>
    <button type="submit" class="btn${danger ? ' danger' : ''}">${esc(submit)}</button></form>`);
  const el = $('#sheetbody form');
  const values = () => Object.fromEntries(fields.map((f) => {
    const c = el.querySelector(`#f-${f.name}`);       // ikke el.elements: feltet "item" rammer metoden elements.item()
    if (f.type === 'switch') return [f.name, c.checked];
    if (f.type === 'stepper' || f.type === 'number') return [f.name, c.value.trim() === '' ? null : toNum(c.value)];
    return [f.name, f.type === 'password' ? c.value : c.value.trim()];
  }));
  const visible = () => { const v = values(); for (const f of fields) if (f.when) el.querySelector(`[data-fld="${f.name}"]`).hidden = !f.when(v); };
  el.addEventListener('input', visible); el.addEventListener('change', visible); visible();
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-step], button[data-date]'); if (!b) return;
    const c = b.closest('.fld').querySelector('input:not([type=checkbox])');
    if (b.dataset.step) c.value = String(Math.max(0, (toNum(c.value) || 0) + +b.dataset.step));
    else c.value = b.dataset.date;
  });
  let busy = false;                                   // et dobbelttryk må ikke oprette to gange
  el.addEventListener('submit', async (e) => {
    e.preventDefault(); if (busy) return; busy = true;
    const ferr = el.querySelector('.ferr'); ferr.hidden = true;
    try {
      await onSubmit(values());
      if (el.isConnected) closeSheet();               // onSubmit kan have åbnet et nyt panel
    } catch (x) {
      if (x.message) { if (el.isConnected) { ferr.textContent = x.message; ferr.hidden = false; } else err(x.message); }
    } finally { busy = false; }
  });
}

/** Liste af valg: [[tekst, funktion, klasse]]. Tomme poster springes over. */
export function menu(title, entries, html = '') {
  const list = entries.filter(Boolean);
  sheet(`<h2>${esc(title)}</h2>${html}<div class="card gap">${list.map(([label, , cls], i) =>
    `<button type="button" class="row" data-menu="${i}"><span class="t"><span class="n ${cls || ''}">${esc(label)}</span></span><span class="r">›</span></button>`).join('')}</div>`);
  const card = $('#sheetbody').lastElementChild;
  card.addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]'); if (!b) return;
    Promise.resolve(list[+b.dataset.menu][1]()).catch((x) => { if (x.message) err(x.message); });
  });
}

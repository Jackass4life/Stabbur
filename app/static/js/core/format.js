// Rene hjælpefunktioner til formatering og datoer. Ingen tilstand, ingen DOM.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = (n, d = 1) => (n === null || n === undefined) ? '' : Number(n).toLocaleString('da-DK', { maximumFractionDigits: d });
export const toNum = (v) => parseFloat(String(v).replace(',', '.'));
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function amt(v, u) {
  if (u === 'g' && Math.abs(v) >= 1000) return num(v / 1000, 2) + ' kg';
  if (u === 'kr') return num(v, 0) + ' kr.';
  return num(v, u === 'g' ? 0 : 1) + (u ? ' ' + u : '');
}

/** "2 voksne · 1 barn" — kun hvis indstillingerne findes (tjeklistemodulet). */
export const people = (s) => s && s.adults !== undefined
  ? [plural(s.adults, 'voksen', 'voksne'), s.children ? plural(s.children, 'barn', 'børn') : ''].filter(Boolean).join(' · ')
  : '';

// ---------- datoer ----------
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => iso(new Date());

export const isBarcode = (s) => /^\d{6,14}$/.test(s);

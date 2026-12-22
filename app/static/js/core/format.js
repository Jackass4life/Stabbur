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
const endOfMonth = (y, m) => iso(new Date(y, m, 0));
export const NONE = Symbol('none');

/** Forstår 2027-03-01 · 2027-03 · 1/3-27 · 01.03.2027 · 010327 · 03/27 (sidste dag) · +90d · +2u · +6m · +1å · - (ingen).
 *  Returnerer ISO-dato, NONE, null (tom) eller undefined (ulæselig). */
export function parseDate(s) {
  s = (s || '').trim().toLowerCase();
  if (!s) return null;
  if (['-', 'ingen', 'nej'].includes(s)) return NONE;
  if (['i dag', 'idag', 'nu'].includes(s)) return today();
  let m = s.match(/^\+(\d+)\s*([dwumyå]?)$/);
  if (m) {
    const n = +m[1], u = m[2] || 'd', d = new Date();
    if (u === 'd') d.setDate(d.getDate() + n); else if (u === 'w' || u === 'u') d.setDate(d.getDate() + 7 * n);
    else if (u === 'm') d.setMonth(d.getMonth() + n); else d.setFullYear(d.getFullYear() + n);
    return iso(d);
  }
  const fy = (y) => (y < 100 ? 2000 + y : y);
  const valid = (y, mo, da) => { const d = new Date(y, mo - 1, da); return d.getMonth() === mo - 1 && d.getDate() === da ? iso(d) : undefined; };
  if ((m = s.match(/^(\d{2})(\d{2})(\d{2}|\d{4})$/))) return valid(fy(+m[3]), +m[2], +m[1]);
  const p = s.split(/[./-]/);
  if (p.some((x) => !/^\d+$/.test(x))) return undefined;
  if (p.length === 3) return p[0].length === 4 ? valid(+p[0], +p[1], +p[2]) : valid(fy(+p[2]), +p[1], +p[0]);
  if (p.length === 2) {
    if (p[0].length === 4) return endOfMonth(+p[0], +p[1]);
    if (+p[1] > 12 || p[1].length === 4) return endOfMonth(fy(+p[1]), +p[0]);
    const y = new Date().getFullYear(), d = valid(y, +p[1], +p[0]);
    return d && d < today() ? valid(y + 1, +p[1], +p[0]) : d;
  }
  return undefined;
}

// ---------- kommandolinje-parsing ----------
/** Ord; citationstegn holder sammen, også efter præfiks: @"Skur/Hylde 2", lok="Hylde 2". */
export function tokens(s) {
  const r = []; const re = /([^\s"']*)"([^"]*)"|([^\s"']*)'([^']*)'|(\S+)/g; let m;
  while ((m = re.exec(s))) r.push(m[2] !== undefined ? m[1] + m[2] : m[4] !== undefined ? m[3] + m[4] : m[5]);
  return r;
}
/** a=b c=d → {a:'b', c:'d'} + resten. */
export function kv(args) {
  const o = {}, rest = [];
  for (const a of args) { const i = a.indexOf('='); if (i > 0) o[a.slice(0, i).toLowerCase()] = a.slice(i + 1); else rest.push(a); }
  return [o, rest];
}
/** note= tager resten af linjen, så "note=øverste hylde" virker uden citationstegn. */
export function takeNote(args) {
  const i = args.findIndex((a) => /^note=/i.test(a));
  if (i < 0) return [args, undefined];
  return [args.slice(0, i), [args[i].slice(5), ...args.slice(i + 1)].join(' ')];
}
export const isBarcode = (s) => /^\d{6,14}$/.test(s);
export const yes = (v) => ['ja', 'j', 'yes', 'y', '1', 'true'].includes(String(v ?? '').toLowerCase());

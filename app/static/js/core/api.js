// HTTP-klient. Kender intet til domænet; 401 meldes videre via en callback.

export class Abort extends Error {}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export async function api(path, opt = {}) {
  const o = { headers: { 'X-Requested-With': 'stabbur' }, credentials: 'same-origin', ...opt };
  if (o.body && typeof o.body !== 'string') { o.body = JSON.stringify(o.body); o.headers['Content-Type'] = 'application/json'; }
  const r = await fetch('/api' + path, o);
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
  if (r.status === 401 && !path.startsWith('/auth/')) { onUnauthorized(); throw new Abort(); }
  if (!r.ok) throw new Error(data?.detail ? (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)) : r.statusText);
  return data;
}

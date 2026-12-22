// localStorage med fejlhåndtering (kan mangle eller være blokeret).
export const store = {
  get(k, d) { try { const v = localStorage.getItem('bk.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bk.' + k, JSON.stringify(v)); } catch { /* ignoreres */ } },
};

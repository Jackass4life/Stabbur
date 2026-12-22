// Kommandolinjen: spørgsmål (ask), Spotlight-forslag, historik og tastatur. Kommandoerne selv ejes af modulerne.
import { Abort } from './api.js';
import { esc } from './format.js';
import { store } from './store.js';
import { $, closeSheet, toast } from './ui.js';

export function createCmdline(app) {
  const cmd = $('#cmd'), sugg = $('#sugg'), askEl = $('#ask');
  const PLACEHOLDER = cmd.placeholder;
  let pending = null, sel = -1, list = [];
  let history = store.get('history', []), hIdx = history.length;

  const bar = $('#bar');
  const open = () => { bar.hidden = false; };
  function close() { cancelAsk(); document.dispatchEvent(new CustomEvent('cmdclose')); cmd.value = ''; sugg.hidden = true; cmd.blur(); bar.hidden = true; }
  /** Luk linjen igen, når intet venter på svar (spørgsmål, indtastet tekst eller kamera). */
  function idle() { const cam = $('#cam'); if (!pending && !cmd.value && !(cam && !cam.hidden)) { sugg.hidden = true; cmd.blur(); bar.hidden = true; } }

  /** Stil et spørgsmål i feltet. Enter = def. Esc/q = afbryd. options vises som filtrerbare forslag. */
  function ask(label, def = '', options = null, secret = false) {
    return new Promise((resolve, reject) => {
      pending = { resolve, reject, def: String(def ?? ''), label, options };
      cmd.type = secret ? 'password' : 'text';
      askEl.textContent = label; open();
      askEl.hidden = false;
      cmd.placeholder = def !== '' ? String(def) : '';
      cmd.value = ''; cmd.focus(); suggest();
    });
  }
  function cancelAsk() { if (pending) { const p = pending; endAsk(); p.reject(new Abort()); } }
  function endAsk() { pending = null; askEl.hidden = true; cmd.type = 'text'; cmd.placeholder = PLACEHOLDER; }

  function suggestions() {
    const v = cmd.value.trim().toLowerCase();
    if (pending) {
      return (pending.options || []).map((o) => ({ k: o, d: '', fill: o })).filter((o) => !v || o.k.toLowerCase().includes(v)).slice(0, 12);
    }
    if (!v) return [];
    const w = v.split(/\s+/)[0], out = [];
    for (const c of app.commandList()) {
      if (c.name.startsWith(w) || c.aliases.some((a) => a.length > 1 && a.startsWith(w))) out.push({ k: c.name, d: c.help, fill: c.name + ' ' });
    }
    if (v.length > 1 && !/^\d+$/.test(v)) for (const p of app.suggestProviders) out.push(...(p(v) || []));
    return out.slice(0, 8);
  }
  function suggest() {
    list = suggestions(); sel = -1;
    if (!list.length) { sugg.hidden = true; sugg.innerHTML = ''; return; }
    sugg.innerHTML = list.map((s, i) => `<li data-i="${i}"><b>${esc(s.k)}</b><span>${esc(s.d)}</span></li>`).join('');
    sugg.hidden = false;
  }
  function pick(i) {
    const s = list[i]; if (!s) return;
    cmd.value = s.fill;
    if (pending || s.submit) return submit();
    cmd.focus(); suggest();
  }
  const enter = () => { if (!pending && sel >= 0 && list.length && !sugg.hidden) return pick(sel); submit(); };
  const markSel = () => [...sugg.children].forEach((li, i) => li.setAttribute('aria-selected', i === sel));

  function submit() {
    const v = cmd.value; cmd.value = ''; sugg.hidden = true;
    if (pending) {
      const secret = cmd.type === 'password', p = pending;
      endAsk();
      if (!secret && v.trim().toLowerCase() === 'q') return p.reject(new Abort());
      let ans = secret ? (v === '' ? p.def : v) : (v.trim() === '' ? p.def : v.trim());
      if (p.options && sel >= 0 && list[sel]) ans = list[sel].fill;
      return p.resolve(ans);
    }
    if (v.trim()) { history = history.filter((h) => h !== v).concat(v).slice(-200); store.set('history', history); }
    hIdx = history.length;
    app.run(v);
  }

  /** Forudfyld feltet (bruges af rækker med data-fill). */
  function fill(text) {
    closeSheet(); open(); cmd.value = text; cmd.focus(); cmd.setSelectionRange(text.length, text.length); suggest();
  }

  // OK virker som Enter. preventDefault beholder fokus i feltet, så et markeret forslag ikke nulstilles
  $('#cmdok').addEventListener('mousedown', (e) => e.preventDefault());
  $('#cmdok').addEventListener('click', enter);
  $('#cmdclose').addEventListener('click', close);
  sugg.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
  cmd.addEventListener('input', suggest);
  cmd.addEventListener('focus', suggest);
  cmd.addEventListener('blur', () => setTimeout(() => { sugg.hidden = true; }, 120));
  cmd.addEventListener('keydown', (e) => {
    const n = list.length && !sugg.hidden ? list.length : 0;
    if (e.key === 'Enter') { e.preventDefault(); enter(); }
    else if (e.key === 'Escape') {
      if (pending) toast('Afbrudt');
      closeSheet(); close();
    } else if (e.key === 'ArrowDown' && n) { e.preventDefault(); sel = (sel + 1) % n; markSel(); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); sel = (sel - 1 + n) % n; markSel(); }
    else if (e.key === 'ArrowUp' && !pending && hIdx > 0) { hIdx--; cmd.value = history[hIdx]; e.preventDefault(); }
    else if (e.key === 'ArrowDown' && !pending && hIdx < history.length) { hIdx++; cmd.value = history[hIdx] ?? ''; e.preventDefault(); }
    else if (e.key === 'Tab' && n) { e.preventDefault(); cmd.value = list[Math.max(sel, 0)].fill; suggest(); }
  });
  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName);
    const shortcut = (e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing);
    // En USB-/Bluetooth-scanner "taster" stregkoden: åbn linjen ved første ciffer, så intet går tabt
    const scanner = !typing && /^\d$/.test(e.key) && !e.metaKey && !e.ctrlKey && !document.body.classList.contains('anon');
    if (shortcut || scanner) { if (shortcut) e.preventDefault(); open(); cmd.focus(); }
    if (e.key === 'Escape' && document.activeElement !== cmd) closeSheet();
  });

  return { ask, fill, cancelAsk, idle, close, open: () => { open(); cmd.focus(); } };
}

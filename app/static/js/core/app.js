// Appens kerne: registre som modulerne udvider (Open/Closed), navigation og status.
// Kernen kender ingen moduler ved navn. Moduler taler sammen via app.services (Dependency Inversion).
import { Abort, api, setUnauthorizedHandler } from './api.js';
import { form, menu } from './form.js';
import { store } from './store.js';
import * as F from './format.js';
import * as UI from './ui.js';

export function createApp() {
  const view = UI.$('#view');
  const views = new Map();             // navn → render(screen)
  const overview = [], settingsSections = [], headerParts = [], dataRows = [], tabs = [];
  const meta = new Map();              // visning → { title, tab, back }
  let primary = null;                  // den store knap i menuen
  const listeners = new Map();         // hændelse → [fn]
  const actions = new Map();           // data-act → fn(el)

  const app = {
    status: null, me: null, screen: { v: 'oversigt' },
    services: {},
    api, F, UI, store, form, menu, Abort,
    onBarcode: null,                   // sættes af lagermodulet
    showAuth: () => {},                // sættes af auth-modulet

    // ---------- registre ----------
    /** meta: { title } vises som stor overskrift · { tab } markerer menupunktet. */
    view(name, render, m = {}) { views.set(name, render); meta.set(name, m); },
    tab(order, t) { tabs.push({ order, ...t }); tabs.sort((a, b) => a.order - b.order); },
    primaryAction(p) { primary = p; },
    hasView: (name) => views.has(name),
    overview(order, render, col = 0) { overview.push({ order, render, col }); overview.sort((a, b) => a.order - b.order); },
    settings(order, render) { settingsSections.push({ order, render }); settingsSections.sort((a, b) => a.order - b.order); },
    header(order, render) { headerParts.push({ order, render }); headerParts.sort((a, b) => a.order - b.order); },
    /** Rækker på siden Mere. */
    dataRow(order, render) { dataRows.push({ order, render }); dataRows.sort((a, b) => a.order - b.order); },
    action(name, fn) { actions.set(name, fn); },
    on(evt, fn) { listeners.set(evt, [...(listeners.get(evt) || []), fn]); },
    async emit(evt, ...a) { for (const fn of listeners.get(evt) || []) await fn(...a); },

    // ---------- navigation og status ----------
    go(v, extra = {}) { UI.closeSheet(); app.screen = { v, ...extra }; app.render(); window.scrollTo({ top: 0 }); },
    async refresh() {
      try { app.status = await api('/status'); }
      catch (e) { if (!(e instanceof Abort)) UI.$('#sub').textContent = 'Ingen forbindelse: ' + e.message; return; }
      UI.$('#sub').innerHTML = headerParts.map((p) => p.render(app.status)).filter(Boolean).join(' · ');
      await app.emit('status', app.status);
      if (!document.activeElement?.matches('input[type=search]')) await app.render();     // slet ikke det, der skrives
    },
    async render() {
      if (!app.status) return;
      const fn = views.get(app.screen.v) || views.get('oversigt');
      const name = views.has(app.screen.v) ? app.screen.v : 'oversigt';
      try { view.innerHTML = await fn(app.screen, app.status); } catch (e) { return handleErr(e); }
      view.dataset.view = name;
      const m = meta.get(name);
      UI.$('#title').textContent = m.title || 'Stabbur';
      document.body.classList.toggle('sub-page', !m.title);
      renderNav(m.tab);
    },

    /** Indstilling med et heltal. */
    editSettings(title, fields) {
      form({ title, fields: fields.map((f) => ({ type: 'number', ...f, value: app.status.settings[f.name] })), onSubmit: async (v) => {
        for (const f of fields) if (!Number.isInteger(v[f.name])) throw new Error(`${f.label} skal være et heltal`);
        await api('/settings', { method: 'PUT', body: v });
        await app.refresh(); UI.ok('Gemt');
      } });
    },
    handleErr: (e) => handleErr(e),
    sheet: UI.sheet, closeSheet: UI.closeSheet, toast: UI.toast, ok: UI.ok, err: UI.err,
  };

  function handleErr(e) { if (!(e instanceof Abort)) UI.err(e.message || String(e)); }

  setUnauthorizedHandler(() => { app.me = null; app.showAuth(false); });

  function renderNav(current) {
    const item = (t) => `<button type="button" data-go="${t.view}"${t.view === current ? ' aria-current="page"' : ''}>${UI.icon(t.icon)}<span>${t.label}</span></button>`;
    const btns = tabs.map(item);
    if (primary) btns.splice(Math.ceil(btns.length / 2), 0, `<button type="button" class="primary" data-act="${primary.action}" aria-label="${primary.label}">${UI.icon('plus')}<span>${primary.label}</span></button>`);
    UI.$('#nav').innerHTML = '<b class="brand">Stabbur</b>' + btns.join('');
    UI.$('#nav').hidden = false;
  }
  setUnauthorizedHandler(() => { app.me = null; app.showAuth(false); });

  // ---------- kernens egne visninger ----------
  app.view('oversigt', (_s, st) => {
    const cols = [0, 1].map((c) => overview.filter((o) => o.col === c).map((o) => o.render(st)).filter(Boolean).join(''));
    return cols.join('') ? cols.map((c) => `<div class="col">${c}</div>`).join('') : UI.empty('Ingen moduler viser noget her');
  }, { title: 'Hjem', tab: 'oversigt' });
  app.view('mere', () => `<div class="card">${dataRows.map((r) => r.render(app.status)).join('')}</div>
    <div class="card gap">${UI.goRow('Indstillinger', 'more', '#636366', 'indstillinger')}</div>`, { title: 'Mere', tab: 'mere' });
  app.view('indstillinger', async (_s, st) => UI.back('Mere', 'mere') + '<div class="gh"><h2>Indstillinger</h2></div>' +
    (await Promise.all(settingsSections.map((x) => x.render(st)))).filter(Boolean).join(''), { tab: 'mere' });
  app.tab(10, { view: 'oversigt', label: 'Hjem', icon: 'home' });
  app.tab(90, { view: 'mere', label: 'Mere', icon: 'more' });
  app.dataRow(45, () => UI.row('Aktive moduler', { act: 'moduler' }));
  app.action('moduler', async () => {
    const ms = await api('/modules');
    UI.sheet(`<h2>Moduler</h2><div class="card">${ms.map((m) => `<div class="row"><div class="t"><div class="n">${F.esc(m.title)}</div>
      <div class="s">${F.esc(m.description)}</div></div></div>`).join('')}</div>`);
  });

  // En USB-/Bluetooth-scanner "taster" cifre efterfulgt af Enter
  let code = '', codeT;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return UI.closeSheet();
    // Et panel med en formular må ikke forstyrres. Informationspaneler og søgningen i "Tilføj vare" må gerne tage imod en scanning
    const panel = UI.$('#sheet');
    if (!app.me || (!panel.hidden && panel.querySelector('.form:not(#pick)')) || e.metaKey || e.ctrlKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    clearTimeout(codeT); codeT = setTimeout(() => { code = ''; }, 500);
    if (/^\d$/.test(e.key)) code += e.key;
    else if (e.key === 'Enter' && F.isBarcode(code)) { e.preventDefault(); const c = code; code = ''; Promise.resolve((UI.sheetScan() || app.onBarcode)?.(c)).catch(handleErr); }
    else code = '';
  });

  // ---------- klik: data-go navigerer, data-act kalder en modulhandling ----------
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (g) { return app.go(g.dataset.go, g.dataset.args ? JSON.parse(g.dataset.args) : {}); }
    const a = e.target.closest('[data-act]');
    if (a && actions.has(a.dataset.act)) { Promise.resolve(actions.get(a.dataset.act)(a)).catch(handleErr); }
  }, true);
  UI.$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet' || e.target.closest('[data-close]')) UI.closeSheet(); });
  UI.$('#who').innerHTML = UI.icon('person');
  UI.$('#who').addEventListener('click', () => { if (app.me) app.go('mere'); });
  document.addEventListener('submit', (e) => {
    const s = e.target.closest('form[data-search]');
    if (s) { e.preventDefault(); app.go(s.dataset.search, { q: s.elements.q.value.trim() }); }
  });
  setInterval(() => { if (app.me) app.refresh(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && app.me) app.refresh(); });

  return app;
}

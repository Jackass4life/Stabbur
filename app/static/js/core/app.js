// Appens kerne: registre som modulerne udvider (Open/Closed), navigation, status og kommandoafvikling.
// Kernen kender ingen moduler ved navn. Moduler taler sammen via app.services (Dependency Inversion).
import { Abort, api, setUnauthorizedHandler } from './api.js';
import { createCmdline } from './cmdline.js';
import { store } from './store.js';
import * as F from './format.js';
import * as UI from './ui.js';

export function createApp() {
  const view = UI.$('#view');
  const commands = new Map();          // navn → [spec, …]  (flere moduler kan dele et verbum, f.eks. 'ret')
  const aliases = new Map();           // alias → navn
  const views = new Map();             // navn → render(screen)
  const overview = [], settingsSections = [], headerParts = [], dataRows = [], tabs = [];
  const meta = new Map();              // visning → { title, tab, back }
  let primary = null;                  // den store knap i menuen
  const settingAliases = new Map();   // 'voksne' → 'adults' (modulerne registrerer deres egne)
  const listeners = new Map();         // hændelse → [fn]
  const actions = new Map();           // data-act → fn(el)

  const app = {
    status: null, me: null, screen: { v: 'oversigt' },
    services: {}, suggestProviders: [],
    api, Abort, F, UI, store,
    onBarcode: null,                   // sættes af lagermodulet
    fallback: null,                    // fritekst der ikke er en kommando
    showAuth: () => {},                // sættes af auth-modulet

    // ---------- registre ----------
    /** spec: { aliases, help, run(args), match?(args) }. Uden match er det standardhandleren for verbet. */
    command(name, spec) {
      const s = { name, aliases: spec.aliases || [], help: spec.help || '', run: spec.run, match: spec.match };
      commands.set(name, [...(commands.get(name) || []), s].sort((a, b) => !!b.match - !!a.match));
      aliases.set(name, name);
      s.aliases.forEach((a) => aliases.set(a, name));
    },
    commandList() {
      return [...commands.entries()].map(([name, specs]) => ({
        name, aliases: [...new Set(specs.flatMap((s) => s.aliases))], help: specs.map((s) => s.help).filter(Boolean).join(' · '),
      }));
    },
    /** meta: { title } vises som stor overskrift · { tab } markerer menupunktet. */
    view(name, render, m = {}) { views.set(name, render); meta.set(name, m); },
    tab(order, t) { tabs.push({ order, ...t }); tabs.sort((a, b) => a.order - b.order); },
    primaryAction(p) { primary = p; },
    hasView: (name) => views.has(name),
    overview(order, render, col = 0) { overview.push({ order, render, col }); overview.sort((a, b) => a.order - b.order); },
    settings(order, render) { settingsSections.push({ order, render }); settingsSections.sort((a, b) => a.order - b.order); },
    header(order, render) { headerParts.push({ order, render }); headerParts.sort((a, b) => a.order - b.order); },
    suggest(fn) { app.suggestProviders.push(fn); },
    /** Række i fællessektionen "Data" under Indstillinger. */
    dataRow(order, render) { dataRows.push({ order, render }); dataRows.sort((a, b) => a.order - b.order); },
    /** Gør en indstilling tilgængelig for kommandoen sæt: app.settingAlias('voksne', 'adults'). */
    settingAlias(alias, key) { settingAliases.set(alias, key); },
    action(name, fn) { actions.set(name, fn); },
    on(evt, fn) { listeners.set(evt, [...(listeners.get(evt) || []), fn]); },
    async emit(evt, ...a) { for (const fn of listeners.get(evt) || []) await fn(...a); },

    // ---------- navigation og status ----------
    go(v, extra = {}) { UI.closeSheet(); line.close(); app.screen = { v, ...extra }; app.render(); window.scrollTo({ top: 0 }); },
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

    // ---------- kommandoer ----------
    async run(line) {
      line = line.trim(); if (!line) return cmdline.idle();
      const t = F.tokens(line);
      try {
        if (F.isBarcode(t[0]) && app.onBarcode) return await app.onBarcode(t);
        const two = aliases.get((t[0] + ' ' + (t[1] || '')).toLowerCase());
        const [name, args] = two ? [two, t.slice(2)] : [aliases.get(t[0].toLowerCase()), t.slice(1)];
        if (name) {
          const spec = commands.get(name).find((s) => !s.match || s.match(args));
          if (!spec) throw new Error(`${name}: ${commands.get(name).map((s) => s.help).join(' · ')}`);
          return await spec.run(args);
        }
        if (app.fallback) return await app.fallback(line);
        throw new Error(`Ukendt kommando: ${t[0]} — skriv hjælp`);
      } catch (e) { handleErr(e); } finally { cmdline.idle(); }
    },
    handleErr: (e) => handleErr(e),
    sheet: UI.sheet, closeSheet: UI.closeSheet, toast: UI.toast, ok: UI.ok, err: UI.err,
  };

  function handleErr(e) { if (!(e instanceof Abort)) UI.err(e.message || String(e)); }

  const cmdline = createCmdline(app);
  const line = cmdline;
  app.ask = line.ask; app.fill = line.fill; app.cancelAsk = line.cancelAsk;
  app.openCmd = line.open; app.closeCmd = line.close; app.idleCmd = line.idle;

  function renderNav(current) {
    const item = (t) => `<button type="button" data-go="${t.view}"${t.view === current ? ' aria-current="page"' : ''}>${UI.icon(t.icon)}<span>${t.label}</span></button>`;
    const btns = tabs.map(item);
    if (primary) btns.splice(Math.ceil(btns.length / 2), 0, `<button type="button" class="primary" data-act="${primary.action}" aria-label="${primary.label}">${UI.icon('plus')}<span>${primary.label}</span></button>`);
    UI.$('#nav').innerHTML = '<b class="brand">Stabbur</b>' + btns.join('');
    UI.$('#nav').hidden = false;
  }
  setUnauthorizedHandler(() => { app.me = null; app.showAuth(false); });

  // ---------- kernens egne visninger og kommandoer ----------
  app.view('oversigt', (_s, st) => {
    const cols = [0, 1].map((c) => overview.filter((o) => o.col === c).map((o) => o.render(st)).filter(Boolean).join(''));
    return cols.join('') ? cols.map((c) => `<div class="col">${c}</div>`).join('') : UI.empty('Ingen moduler viser noget her');
  }, { title: 'Hjem', tab: 'oversigt' });
  app.view('mere', () => `<div class="card">${dataRows.map((r) => r.render(app.status)).join('')}</div>
    <div class="card gap">${UI.goRow('Indstillinger', 'more', '#636366', 'indstillinger')}
      <button type="button" class="row" data-act="kommando"><span class="t"><span class="n">Skriv en kommando</span></span><span class="r">›</span></button>
      ${UI.fillRow('Hjælp', '', 'hjælp')}${UI.fillRow('Log ud', '', 'log ud', '', 'c-bad')}</div>`, { title: 'Mere', tab: 'mere' });
  app.view('indstillinger', async (_s, st) => UI.back('Mere', 'mere') + '<div class="gh"><h2>Indstillinger</h2></div>' +
    (await Promise.all(settingsSections.map((x) => x.render(st)))).filter(Boolean).join(''), { tab: 'mere' });
  app.tab(10, { view: 'oversigt', label: 'Hjem', icon: 'home' });
  app.tab(90, { view: 'mere', label: 'Mere', icon: 'more' });
  app.action('kommando', () => cmdline.open());
  app.command('sæt', { aliases: ['set'], help: 'sæt <indstilling> <tal>', run: async (args) => {
    if (args.length < 2) return app.go('indstillinger');
    const key = settingAliases.get(args[0].toLowerCase());
    if (!key) throw new Error('sæt ' + [...settingAliases.keys()].join('|') + ' <tal>');
    if (!/^\d+$/.test(args[1])) throw new Error('Værdien skal være et heltal');
    await api('/settings', { method: 'PUT', body: { [key]: +args[1] } });
    await app.refresh(); app.ok(`${args[0]} = ${args[1]}`);
  } });

  app.command('oversigt', { aliases: ['o', 'hjem', 'status', 's'], help: 'Vis oversigten', run: async () => app.go('oversigt') });
  app.command('indstillinger', { aliases: ['settings', 'konto'], help: 'Indstillinger for alle moduler', run: async () => app.go('indstillinger') });
  app.command('mere', { aliases: ['menu'], help: 'Menuen', run: async () => app.go('mere') });
  app.command('luk', { aliases: ['close'], help: 'Luk panel', run: async () => UI.closeSheet() });
  app.command('moduler', { aliases: ['modules'], help: 'Vis aktive moduler', run: async () => {
    const ms = await api('/modules');
    UI.sheet(`<h2>Moduler</h2><div class="card">${ms.map((m) => `<div class="row"><div class="t"><div class="n">${F.esc(m.title)} <span class="sec">${F.esc(m.name)}</span></div>
      <div class="s">${F.esc(m.description)}${m.requires.length ? ' · kræver ' + F.esc(m.requires.join(', ')) : ''}${m.required ? ' · påkrævet' : ''}</div></div></div>`).join('')}</div>
      <div class="foot">Moduler slås til og fra på serveren med ${UI.kbd('MODULES')} og ${UI.kbd('DISABLED_MODULES')}.</div>`);
  } });
  app.command('hjælp', { aliases: ['h', '?', 'help'], help: 'Alle kommandoer', run: async () => {
    UI.sheet(`<h2>Kommandoer</h2><div class="card help">${app.commandList().map((c) =>
      `<div class="row"><div class="t"><div class="n">${F.esc(c.name)}${c.aliases.length ? ` <span class="sec">${F.esc(c.aliases.join(' '))}</span>` : ''}</div><div class="s">${F.esc(c.help)}</div></div></div>`).join('')}</div>
      <div class="foot">Datoer: 2027-03-01 · 1/3-27 · 010327 · 03/27 (sidste dag i måneden) · +90d · +6m · +1å · - (ingen).
      ⌘K eller / fokuserer feltet. ↑↓ vælger forslag, Tab fuldfører, Esc afbryder.</div>`);
  } });

  // ---------- klik: data-fill forudfylder, data-go navigerer, data-act kalder en modulhandling ----------
  document.addEventListener('click', (e) => {
    const f = e.target.closest('[data-fill]');
    if (f) { e.stopPropagation(); return line.fill(f.dataset.fill); }
    const g = e.target.closest('[data-go]');
    if (g) { return app.go(g.dataset.go, g.dataset.args ? JSON.parse(g.dataset.args) : {}); }
    const a = e.target.closest('[data-act]');
    if (a && actions.has(a.dataset.act)) { Promise.resolve(actions.get(a.dataset.act)(a)).catch(handleErr); }
  }, true);
  UI.$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') UI.closeSheet(); });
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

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
  const overview = [], settingsSections = [], headerParts = [], dataRows = [];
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
    view(name, render) { views.set(name, render); },
    hasView: (name) => views.has(name),
    overview(order, render) { overview.push({ order, render }); overview.sort((a, b) => a.order - b.order); },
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
    go(v, extra = {}) { UI.closeSheet(); app.screen = { v, ...extra }; app.render(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
    async refresh() {
      try { app.status = await api('/status'); }
      catch (e) { if (!(e instanceof Abort)) UI.$('#sub').textContent = 'Ingen forbindelse: ' + e.message; return; }
      UI.$('#sub').innerHTML = headerParts.map((p) => p.render(app.status)).filter(Boolean).join(' · ');
      await app.emit('status', app.status);
      await app.render();
    },
    async render() {
      if (!app.status) return;
      const fn = views.get(app.screen.v) || views.get('oversigt');
      try { view.innerHTML = await fn(app.screen, app.status); } catch (e) { handleErr(e); }
    },

    // ---------- kommandoer ----------
    async run(line) {
      line = line.trim(); if (!line) return;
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
      } catch (e) { handleErr(e); }
    },
    handleErr: (e) => handleErr(e),
    sheet: UI.sheet, closeSheet: UI.closeSheet, toast: UI.toast, ok: UI.ok, err: UI.err,
  };

  function handleErr(e) { if (!(e instanceof Abort)) UI.err(e.message || String(e)); }

  const line = createCmdline(app);
  app.ask = line.ask; app.fill = line.fill; app.cancelAsk = line.cancelAsk;
  setUnauthorizedHandler(() => { app.me = null; app.showAuth(false); });

  // ---------- kernens egne visninger og kommandoer ----------
  app.view('oversigt', (_s, st) => {
    const parts = overview.map((o) => o.render(st)).filter(Boolean);
    return parts.length ? parts.join('') : UI.empty('Ingen moduler viser noget her');
  });
  app.view('indstillinger', async (_s, st) => UI.back() + '<div class="gh"><h2>Indstillinger</h2></div>' +
    (await Promise.all(settingsSections.map((x) => x.render(st)))).filter(Boolean).join('') +
    (dataRows.length ? UI.section('Data', dataRows.map((r) => r.render(st)).join('')) : ''));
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
  UI.$('#who').addEventListener('click', () => { if (app.me) app.go('indstillinger'); });
  setInterval(() => { if (app.me) app.refresh(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && app.me) app.refresh(); });

  app.header(90, () => F.esc(new Date().toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long' })));
  return app;
}

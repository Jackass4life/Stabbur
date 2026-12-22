// Husstande: skift, opret, ret og slet. Husstandens personer og døgn ejes af tjeklisten (indstillinger).
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, plural } = F;

  const current = () => app.status?.settings;
  function find(hs, q) {
    const l = String(q || '').trim().toLowerCase(); if (!l) return null;
    const starts = hs.filter((h) => h.name.toLowerCase().startsWith(l));
    return hs.find((h) => h.name.toLowerCase() === l) || (starts.length === 1 ? starts[0] : null);
  }
  /** voksne=2 børn=1 … → husstandsindstillinger (ejes af tjeklistemodulet, men sendes generisk). */
  const SETTING_KEYS = { voksne: 'adults', børn: 'children', barnemad: 'child_food_pct', døgn: 'days' };
  function body(o) {
    const settings = {};
    for (const [k, f] of Object.entries(SETTING_KEYS)) if (o[k] !== undefined) {
      if (!/^\d+$/.test(o[k])) throw new Error(`${k} skal være et heltal`);
      settings[f] = +o[k];
    }
    const b = { settings };
    if (o.navn !== undefined) b.name = o.navn;
    if (o.note !== undefined) b.note = o.note;
    return b;
  }

  async function select(id) {
    const h = await api(`/households/${id}/select`, { method: 'POST' });
    app.screen = { v: 'oversigt' };
    await app.refresh(); window.scrollTo({ top: 0 });
    app.ok('Husstand: ' + h.name);
  }
  app.services.households = { select, find };

  app.header(10, (st) => st.settings.household
    ? `<span class="hh" data-go="husstande">${esc(st.settings.household)}${(st.households || []).length > 1 ? ' ▾' : ''}</span>` : '');
  app.action('hh', (el) => select(+el.dataset.id));

  app.view('husstande', async () => {
    const hs = await api('/households');
    const s = current();
    return UI.back() + `<div class="gh"><h2>Husstande</h2><span>${hs.length}</span></div>
      <div class="card">${hs.map((h) => {
        const facts = [F.people(h), h.days !== undefined ? `${h.days} døgn` : '', h.readiness !== undefined ? `${h.readiness}% klar` : '',
          h.lots !== undefined ? plural(h.lots, 'parti', 'partier') : ''].filter(Boolean).map(esc).join(' · ');
        return `<div class="row" data-act="hh" data-id="${h.id}">${h.readiness !== undefined ? UI.miniRing(h.readiness) : ''}
          <div class="t"><div class="n">${esc(h.name)}${h.current ? ' <span class="c-ok">✓</span>' : ''}</div>
            <div class="s">${facts}${h.expired ? ` · <span class="c-bad">${h.expired} udløbet</span>` : ''}${h.critical ? ` · <span class="c-crit">${h.critical} snart</span>` : ''}</div>
            ${h.note ? `<div class="s">${esc(h.note)}</div>` : ''}</div>
          <div class="r">${h.current ? 'valgt' : 'skift'} ›</div></div>`;
      }).join('')}
        <div class="row" data-fill="hus ny "><div class="t"><div class="n" style="color:var(--blue)">Ny husstand</div><div class="s">hus ny Sommerhus voksne=2 børn=1 døgn=7</div></div></div>
      </div>
      ${UI.section(s.household, UI.fillRow('Omdøb eller ret', '', 'hus ret ', 'navn= voksne= børn= barnemad= døgn= note=') +
        (app.me?.role === 'admin' ? UI.fillRow('Slet husstand', '', `hus slet "${s.household}"`, 'Data flyttes til en anden husstand', 'c-bad') : ''))}
      <div class="foot">Hver husstand har sine egne indstillinger og data. Varekartoteket og tjeklistens mål er fælles.</div>`;
  });

  app.command('husstande', { aliases: ['huse'], help: 'Alle husstande med status', run: async () => app.go('husstande') });
  app.command('hus', { aliases: ['husstand'], help: 'hus <navn> skifter · hus ny <navn> voksne= børn= døgn= · hus ret [navn] … · hus slet <navn>', run: async (args0) => {
    const [args, note] = F.takeNote(args0);
    const [o, rest] = F.kv(args); if (note !== undefined) o.note = note;
    const sub = (rest[0] || '').toLowerCase();
    if (!rest.length && !Object.keys(o).length) return app.go('husstande');
    const hs = await api('/households');
    if (sub === 'ny') {
      const name = rest.slice(1).join(' ');
      if (!name) throw new Error('hus ny <navn> voksne=2 børn=0 døgn=3');
      const r = await api('/households', { method: 'POST', body: { name, ...body(o) } });
      if ((await app.ask(`Skift til ${name} nu? ja/nej`, 'ja', ['ja', 'nej'])).toLowerCase() === 'ja') return select(r.id);
      if (app.screen.v === 'husstande') await app.render(); return app.ok('Husstand oprettet: ' + name);
    }
    if (sub === 'ret') {
      const h = rest.length > 1 ? find(hs, rest.slice(1).join(' ')) : hs.find((x) => x.current);
      if (!h) throw new Error('Ukendt husstand');
      const b = body(o);
      if (!b.name && b.note === undefined && !Object.keys(b.settings).length) throw new Error('hus ret [navn] navn=… voksne=… børn=… barnemad=… døgn=… note=…');
      await api('/households/' + h.id, { method: 'PATCH', body: b });
      await app.refresh(); return app.ok(`${b.name || h.name} opdateret`);
    }
    if (sub === 'slet') {
      if (app.me?.role !== 'admin') throw new Error('Kun administratorer kan slette husstande');
      const h = find(hs, rest.slice(1).join(' '));
      if (!h) throw new Error('Ukendt husstand');
      if (hs.length === 1) throw new Error('Der skal være mindst én husstand');
      const others = hs.filter((x) => x.id !== h.id);
      let q = '';
      if (h.lots || h.locations) {
        const t = find(others, await app.ask(`Hvilken husstand skal ${h.name}s data flyttes til?`, others[0].name, others.map((x) => x.name)));
        if (!t) throw new Error('Ukendt husstand');
        q = '?move_to=' + t.id;
      }
      if ((await app.ask(`Slet husstanden ${h.name}? Skriv ja`, 'nej')).toLowerCase() !== 'ja') return app.toast('Ikke slettet');
      await api('/households/' + h.id + q, { method: 'DELETE' });
      app.screen = { v: 'husstande' }; await app.refresh(); return app.ok('Husstand slettet: ' + h.name);
    }
    const h = find(hs, rest.join(' '));
    if (!h) throw new Error('Ukendt husstand: ' + rest.join(' '));
    return select(h.id);
  } });

  app.suggest((v) => (app.status?.households || [])
    .filter((h) => h.name.toLowerCase().includes(v) && h.id !== current()?.household_id)
    .map((h) => ({ k: h.name, d: 'Skift husstand', fill: `hus ${h.name}`, submit: true })));

  app.settings(10, (st) => UI.section('Husstand',
    UI.fillRow('Valgt husstand', st.settings.household, 'husstande', 'Tryk for at skifte, oprette eller sammenligne') +
    UI.fillRow('Navn', st.settings.household, 'hus ret navn=')));
}

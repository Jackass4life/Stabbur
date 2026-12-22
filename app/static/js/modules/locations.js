// Placeringer: træ pr. husstand, opret/ret/slet, og et lille API som lagermodulet bruger, hvis det findes.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, plural } = F;

  const SEP = /\s*(?:\/|>|›)\s*/;
  const norm = (p) => String(p || '').split(SEP).map((x) => x.trim().toLowerCase()).filter(Boolean).join('/');
  const all = () => app.status?.locations || [];
  const byId = (id) => all().find((l) => l.id === id);
  function find(q) {
    const n = norm(q); if (!n) return null;
    const exact = all().find((l) => norm(l.path) === n); if (exact) return exact;
    const ends = all().filter((l) => norm(l.path).endsWith('/' + n));
    if (ends.length === 1) return ends[0];
    const hits = all().filter((l) => norm(l.path).includes(n));
    return hits.length === 1 ? hits[0] : null;
  }
  /** Tekst → placering. Ukendt sti oprettes efter bekræftelse. null = ingen placering. */
  async function resolve(text) {
    const t = String(text || '').trim();
    if (!t || ['-', 'ingen', 'ingen placering'].includes(t.toLowerCase())) return null;
    const hit = find(t); if (hit) return hit;
    const pretty = t.split(SEP).filter(Boolean).join(' › ');
    if ((await app.ask(`Opret ny placering “${pretty}”? ja/nej`, 'ja', ['ja', 'nej'])).toLowerCase() !== 'ja') throw new app.Abort();
    const r = await api('/locations', { method: 'POST', body: { path: t } });
    app.status.locations = await api('/locations');
    return byId(r.id);
  }
  const options = () => [...all().map((l) => l.path), 'Ingen placering'];
  const ask = async (label, def) => resolve(await app.ask(label, def, options()));
  const actions = (L) => `<div class="card" style="margin-top:10px">
      ${L.note ? `<div class="row"><div class="t"><div class="s">${esc(L.note)}</div></div></div>` : ''}
      ${UI.fillRow('Ny underplacering', '', `sted ny "${L.path}/`, `f.eks. ${L.name}/Øverste hylde`)}
      ${UI.fillRow('Omdøb, flyt eller tilføj note', '', `sted ret "${L.path}" `, 'navn= under= note=')}
      ${UI.fillRow('Slet placering', '', `sted slet "${L.path}"`, '', 'c-bad')}</div>`;
  app.services.locations = { find, resolve, ask, options, byId, actions };

  const count = (l) => (l.lots_total ? plural(l.lots_total, 'parti', 'partier') : 'tom');
  app.action('loc', (el) => app.go('lager', { loc: +el.dataset.id }));

  app.view('steder', () => UI.back() + `<div class="gh"><h2>Placeringer</h2><span>${all().length}</span></div>
    <div class="card">${all().length ? all().map((l) => `<div class="row" data-act="loc" data-id="${l.id}" style="padding-left:${16 + l.depth * 22}px">
        <div class="t"><div class="n">${esc(l.name)}</div>${l.note ? `<div class="s">${esc(l.note)}</div>` : ''}</div><div class="r">${count(l)} ›</div></div>`).join('')
      : UI.empty('Ingen placeringer endnu')}
      <div class="row" data-act="loc" data-id="0"><div class="t"><div class="n sec">Uden placering</div></div><div class="r">›</div></div>
      <div class="row" data-fill="sted ny "><div class="t"><div class="n" style="color:var(--blue)">Ny placering</div><div class="s">sted ny Skur/Hylde 2 · niveauer adskilles med /</div></div></div>
    </div>
    <div class="foot">Placeringer kan have underplaceringer i flere niveauer, f.eks. Bryggers › Skab › Øverste hylde. Et rum viser alle partier i rummet, også dem i underplaceringer.</div>`);

  app.overview(80, () => {
    const roots = all().filter((l) => l.depth === 0);
    return `<section class="grp"><div class="gh"><h2>Placeringer</h2><span data-go="steder" style="color:var(--blue);cursor:pointer">Alle</span></div><div class="card">
      ${roots.length ? roots.map((l) => `<div class="row" data-act="loc" data-id="${l.id}"><div class="t"><div class="n">${esc(l.name)}</div>
        <div class="s">${esc(all().filter((x) => x.parent_id === l.id).map((x) => x.name).join(' · ') || l.note || '')}</div></div><div class="r">${count(l)} ›</div></div>`).join('')
        : '<div class="row" data-fill="sted ny "><div class="t"><div class="n" style="color:var(--blue)">Opret din første placering</div><div class="s">f.eks. sted ny Bryggers/Skab</div></div></div>'}
    </div></section>`;
  });

  app.command('steder', { aliases: ['placeringer'], help: 'Alle placeringer som træ', run: async () => app.go('steder') });
  app.command('sted', { aliases: ['placering', 'lok'], help: 'sted <sti> · sted ny Skur/Hylde 2 [note=…] · sted ret <sti> navn= under= note= · sted slet <sti>', run: async (args0) => {
    const [args, note] = F.takeNote(args0);
    const [o, rest] = F.kv(args); if (note !== undefined) o.note = note;
    const sub = (rest[0] || '').toLowerCase();
    const need = (p) => { const l = find(p); if (!l) throw new Error('Ukendt placering: ' + p); return l; };
    if (!rest.length) return app.go('steder');
    if (sub === 'ny') {
      const path = rest.slice(1).join(' ');
      if (!path) throw new Error('sted ny <sti>, f.eks. sted ny Skur/Hylde 2');
      if (find(path) && norm(find(path).path) === norm(path)) throw new Error('Placeringen findes allerede');
      const r = await api('/locations', { method: 'POST', body: { path, note: o.note } });
      await app.refresh(); return app.ok('Placering oprettet: ' + (byId(r.id)?.path || path));
    }
    if (sub === 'ret') {
      const l = need(rest.slice(1).join(' ')), body = {};
      if (o.navn) body.name = o.navn;
      if (o.note !== undefined) body.note = o.note;
      if (o.under !== undefined) body.parent_id = ['-', ''].includes(o.under) ? 0 : need(o.under).id;
      if (!Object.keys(body).length) throw new Error('sted ret <sti> navn=… under=<sti|-> note=…');
      await api('/locations/' + l.id, { method: 'PATCH', body });
      await app.refresh(); return app.ok('Placering opdateret');
    }
    if (sub === 'slet') {
      const l = need(rest.slice(1).join(' ')), kids = all().filter((x) => x.parent_id === l.id);
      let q = '';
      if (l.lots_here) {
        const target = o.flyt !== undefined ? o.flyt : await app.ask(`${plural(l.lots_here, 'parti', 'partier')} ligger i ${l.path}. Hvor skal de flyttes hen?`, 'Ingen placering',
          options().filter((p) => p !== l.path));
        const t = await resolve(target);
        if (t && (t.id === l.id || norm(t.path).startsWith(norm(l.path) + '/'))) throw new Error('Kan ikke flytte til den placering, der slettes');
        q = '?move_to=' + (t?.id ?? 0);
      }
      const warn = kids.length ? ` ${plural(kids.length, 'underplacering', 'underplaceringer')} rykker et niveau op.` : '';
      if ((await app.ask(`Slet ${l.path}?${warn} Skriv ja`, 'nej')).toLowerCase() !== 'ja') return app.toast('Ikke slettet');
      await api('/locations/' + l.id + q, { method: 'DELETE' });
      if (app.screen.v === 'lager' && app.screen.loc === l.id) app.screen = { v: 'steder' };
      await app.refresh(); return app.ok('Placering slettet: ' + l.path);
    }
    app.go('lager', { loc: need(rest.join(' ')).id });
  } });

  app.suggest((v) => all().filter((x) => x.name.toLowerCase().includes(v)).slice(0, 3)
    .map((l) => ({ k: l.path, d: 'Placering', fill: `sted ${l.path}`, submit: true })));
  app.dataRow(10, () => UI.fillRow('Placeringer', all().length, 'steder'));
}

// Tjeklisten: oversigtens ring, sektioner, indkøbsliste, punktdetaljer, mål og afkrydsning.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, amt, num, plural } = F;

  const items = () => app.status?.items || [];
  const missingList = () => items().filter((x) => !x.optional && x.pct !== null && x.pct < 100)
    .sort((a, b) => (a.kind === 'check') - (b.kind === 'check') || a.pct - b.pct);
  function sectionPct(list) {
    const req = list.filter((x) => x.pct !== null && !(x.optional && x.kind === 'check'));
    return req.length ? Math.round(req.reduce((a, x) => a + Math.min(x.pct, 100), 0) / req.length) : null;
  }

  function itemRow(x) {
    const t = UI.tone(x.pct, x.kind === 'check' ? (x.checked ? 1 : 0) : x.have);
    if (x.kind === 'check') {
      return `<div class="row" data-act="punkt" data-id="${x.id}"><div class="t"><div class="n">${esc(x.name)}</div>${x.source ? `<div class="s">${esc(x.source)}</div>` : ''}</div>
        <div class="r"><button type="button" class="tickbtn" data-act="tjek" data-id="${x.id}" role="checkbox" aria-checked="${x.checked}" aria-label="${esc(x.name)}"><span class="tick ${x.checked ? 'on' : ''}"></span></button></div></div>`;
    }
    const sub = x.pct === null
      ? (x.have > 0 ? `${amt(x.have, x.unit)} · valgfri` : 'Valgfri')
      : `${amt(x.have, x.unit)} af ${amt(x.target, x.unit)}${x.expired > 0 ? ` · ${amt(x.expired, x.unit)} udløbet` : ''}`;
    const right = x.pct === null ? '—' : x.pct >= 100 ? '<span class="tick on"></span>'
      : `<span class="mini"><i class="b-${t}" style="width:${Math.max(x.pct, 3)}%"></i></span><span class="c-${t}">${x.have <= 0 ? 'Mangler' : x.pct + '%'}</span>`;
    return `<div class="row" data-act="punkt" data-id="${x.id}"><div class="t"><div class="n">${esc(x.name)}</div><div class="s">${esc(sub)}</div></div><div class="r">${right}</div></div>`;
  }

  async function showItem(id) {
    const x = items().find((i) => i.id === +id); if (!x) return;
    const t = UI.tone(x.pct, x.have);
    const fresh = UI.panelGuard();
    const lots = (await app.services.inventory?.lotsForItem(x)) ?? '';      // valgfrit: kun med lagermodulet
    if (!fresh()) return;
    app.sheet(`<h2>${esc(x.name)}</h2><div class="sec" style="margin:0 4px">${esc(x.section)}${x.optional ? ' · valgfri' : ''}</div>
      ${x.kind === 'stock' ? `<div class="big"><div><b>${esc(amt(x.have, x.unit))}</b><span>på lager</span></div><div><b>${x.target > 0 ? esc(amt(x.target, x.unit)) : '—'}</b><span>mål</span></div>
      ${x.days_covered !== null ? `<div><b>${num(x.days_covered)}</b><span>døgn</span></div>` : ''}</div>
      ${x.pct !== null ? `<div class="bar-l"><i class="b-${t}" style="width:${Math.min(x.pct, 100)}%"></i></div>` : ''}` : ''}
      <p class="sec" style="margin:12px 4px">${esc(x.source)}</p>${lots}
      <div class="card gap">
        ${x.kind === 'check' ? UI.row(x.checked ? 'Fjern flueben' : 'Sæt flueben', { act: 'tjek', data: { id: x.id } }) : ''}
        ${UI.row('Ret punkt', { act: 'punkt-ret', data: { id: x.id } })}
        ${UI.row('Slet punkt', { act: 'punkt-slet', data: { id: x.id }, cls: 'c-bad' })}
      </div>`);
  }

  async function toggleCheck(id, val) {
    const x = items().find((i) => i.id === id);
    await api('/items/' + id, { method: 'PATCH', body: { checked: val ?? !x.checked } });
    await app.refresh();
    const y = items().find((i) => i.id === id);
    app.closeSheet(); app.ok(`${y.checked ? '✓' : '○'} ${y.name}`);
  }

  const LOOK = {                       // sektion → [ikon, farve, kort navn]
    Drikkevand: ['water', '#0a7aff', 'Vand'], Mad: ['food', '#b25000'], 'Hygiejne og toilet': ['soap', '#5e5ce6', 'Hygiejne'],
    Varme: ['heat', '#d70015'], 'Nødstrøm og lys': ['power', '#8a6100', 'Strøm og lys'], 'Medicin og førstehjælp': ['med', '#c41e58', 'Medicin'],
    Dyr: ['pet', '#8e5a2b'], Betaling: ['card', '#248a3d'], Kommunikation: ['radio', '#00708a'], 'Særlige behov': ['person', '#636366'],
  };
  function categories() {
    return [...new Set(items().map((x) => x.section))].map((sec) => {
      const [ic, color, name = sec] = Object.hasOwn(LOOK, sec) ? LOOK[sec] : ['box', '#636366'];   // egne sektioner kan hedde hvad som helst
      const req = items().filter((x) => x.section === sec && x.pct !== null && !(x.optional && x.kind === 'check'));
      const done = req.filter((x) => x.pct >= 100).length, p = sectionPct(req);
      const bar = p === null ? '' : `<span class="mini"><i class="b-${p >= 100 ? 'ok' : p >= 60 ? 'warn' : 'crit'}" style="width:${p}%"></i></span>`;
      const val = !req.length ? '—' : done === req.length ? 'Klar' : `${done} af ${req.length}`;
      return `<button type="button" class="row" data-go="kategori" data-args="${esc(JSON.stringify({ sec }))}"><span class="badge" style="background:${color}">${UI.icon(ic)}</span>
        <span class="t"><span class="n">${esc(name)}</span></span><span class="r">${bar}<span class="val">${val}</span> ›</span></button>`;
    }).join('');
  }
  app.services.checklist = { showItem, categories };

  // ---------- oversigt og visninger ----------
  app.overview(10, (st) => {
    const s = st.settings, r = st.readiness, miss = missingList();
    return `<div class="card hero">${UI.ring(r.pct)}<div><h3>${r.pct >= 100 ? 'Klar til ' : ''}${s.days} døgn</h3>
      <p>${esc(F.people(s))}</p>
      <button type="button" class="txtbtn strong" data-go="mangler">${miss.length ? `${miss.length} mangler ›` : 'Alt er på plads ›'}</button></div></div>`;
  });
  app.overview(30, () => `<div class="card">${categories()}</div>`, 1);

  app.view('kategori', (s) => {
    const list = items().filter((x) => x.section === s.sec);
    return UI.back('Lager', 'lager') + `<div class="gh"><h2>${esc(s.sec)}</h2></div><div class="card">${list.map(itemRow).join('')}</div><div class="card gap">${UI.row('Nyt punkt', { act: 'punkt-ny', data: { sec: s.sec } })}</div>` +
      (s.sec === 'Mad' ? '<div class="foot">Kog aldrig indendørs på grill eller stormkøkken.</div>' : '');
  }, { tab: 'lager' });

  app.view('mangler', () => {
    const m = missingList(), stock = m.filter((x) => x.kind === 'stock'), chk = m.filter((x) => x.kind === 'check');
    return `<div class="card">${stock.length ? stock.map((x) => `<div class="row" data-act="punkt" data-id="${x.id}"><div class="t"><div class="n">${esc(x.name)}</div></div>
        <div class="r"><span class="c-${UI.tone(x.pct, x.have)}">${esc(amt(x.missing, x.unit))}</span> ›</div></div>`).join('') : UI.empty('Alle varer er på plads')}</div>` +
      (chk.length ? UI.section('Tjek', chk.map(itemRow).join('')) : '');
  }, { title: 'Indkøb', tab: 'mangler' });
  app.tab(30, { view: 'mangler', label: 'Indkøb', icon: 'cart' });

  const help = (title, ...ps) => app.sheet(`<h2>${title}</h2>${ps.map((p) => `<p>${p}</p>`).join('')}`);
  app.action('om-maal', () => help('Om målene', 'Målene bygger på tjeklisten “Dit hjemmeberedskab” og Fødevarestyrelsens forslag pr. person til tre døgn. De skaleres med personer og døgn. Punkter mærket eget skøn er appens antagelser og kan ændres.'));
  app.action('stoette', () => help('Ekstra støtte', 'Lever du med sygdom eller handicap, er afhængig af medicin, behandling, hjælpemidler eller hjælp i hverdagen, er myndighederne særligt forpligtet.', 'Får du kritisk hjælp fra kommune eller region – f.eks. strømdrevet medicinsk udstyr, hjemmepleje eller madlevering – planlægger de, hvordan hjælpen fortsætter under en krise. Mindre kritiske opgaver kan blive skåret ned, og dem med størst behov hjælpes først.'));
  const helpRow = (label, act) => `<button type="button" class="row" data-act="${act}"><span class="t"><span class="n">${label}</span></span><span class="r">›</span></button>`;
  app.dataRow(60, () => helpRow('Om målene', 'om-maal') + helpRow('Ekstra støtte', 'stoette'));

  app.action('punkt', (el) => showItem(el.dataset.id));
  app.action('tjek', (el) => toggleCheck(+el.dataset.id));

  // ---------- formularer ----------
  const sections = () => [...new Set(items().map((x) => x.section))];
  const TARGETS = [['target_fixed', 'Fast mål'], ['target_per_person', 'Mål pr. person'], ['target_per_person_day', 'Mål pr. person pr. døgn']];
  const byId = (id) => items().find((x) => x.id === +id);

  function newItem(section = '') {
    app.form({ title: 'Nyt punkt', submit: 'Opret', fields: [
      { name: 'name', label: 'Navn' }, { name: 'section', label: 'Sektion', value: section, list: sections() },
      { name: 'kind', label: 'Type', type: 'select', options: [['stock', 'Mængde'], ['check', 'Flueben']], value: 'stock' },
      { name: 'unit', label: 'Enhed', value: 'stk', when: (v) => v.kind === 'stock' }], onSubmit: async (v) => {
      if (!v.name || !v.section) throw new Error('Navn og sektion skal udfyldes');
      await api('/items', { method: 'POST', body: { section: v.section, name: v.name, kind: v.kind, unit: v.kind === 'check' ? '' : v.unit || 'stk', optional: v.kind === 'stock' } });
      await app.refresh(); app.ok('Punkt oprettet: ' + v.name);
    } });
  }
  function editItem(x) {
    const stock = x.kind === 'stock';
    app.form({ title: x.name, fields: [
      { name: 'name', label: 'Navn', value: x.name }, { name: 'section', label: 'Sektion', value: x.section, list: sections() },
      ...(stock ? [{ name: 'unit', label: 'Enhed', value: x.unit }, ...TARGETS.map(([name, label]) => ({ name, label, type: 'number', value: x[name] })),
        { name: 'tracks_expiry', label: 'Har udløbsdato', type: 'switch', value: x.tracks_expiry }] : []),
      { name: 'optional', label: 'Valgfri', type: 'switch', value: x.optional }], onSubmit: async (v) => {
      if (!v.name || !v.section) throw new Error('Navn og sektion skal udfyldes');
      const body = { name: v.name, section: v.section, optional: v.optional };
      if (stock) {
        Object.assign(body, { unit: v.unit, tracks_expiry: v.tracks_expiry });
        const changed = TARGETS.filter(([k]) => v[k] !== x[k]);
        for (const [k, label] of changed) { if (!(v[k] >= 0)) throw new Error(label + ' skal være et tal ≥ 0'); body[k] = v[k]; }
        if (changed.length) body.source = (x.source && !x.source.includes('mål sat manuelt') ? x.source + ' · ' : '') + 'mål sat manuelt';
      }
      await api('/items/' + x.id, { method: 'PATCH', body });
      await app.refresh(); app.ok('Punkt opdateret');
    } });
  }
  app.action('punkt-ny', (el) => newItem(el.dataset.sec));
  app.action('punkt-ret', (el) => editItem(byId(el.dataset.id)));
  app.action('punkt-slet', (el) => {
    const x = byId(el.dataset.id);
    app.form({ title: `Slet ${x.name}?`, submit: 'Slet', danger: true, onSubmit: async () => {
      await api('/items/' + x.id, { method: 'DELETE' }); await app.refresh(); app.ok('Punkt slettet: ' + x.name);
    } });
  });
  app.dataRow(30, () => UI.row('Nyt punkt på tjeklisten', { act: 'punkt-ny', data: { sec: '' } }));

  const PERSONS = [{ name: 'adults', label: 'Voksne' }, { name: 'children', label: 'Børn' }, { name: 'child_food_pct', label: 'Børns madbehov (%)' }, { name: 'days', label: 'Klar i døgn' }];
  app.action('set-personer', () => app.editSettings('Personer og døgn', PERSONS));
  app.settings(20, (st) => {
    const s = st.settings;
    return UI.section('Personer og døgn',
      UI.row('Personer', { value: F.people(s), act: 'set-personer', data: { key: 'persons' } }) +
      UI.row('Klar i antal døgn', { value: s.days, sub: 'Myndighederne anbefaler mindst 3', act: 'set-personer', data: { key: 'days' } }));
  });
}

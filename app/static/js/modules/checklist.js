// Tjeklisten: oversigtens ring, sektioner, indkøbsliste, punktdetaljer, mål og afkrydsning.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, amt, num, plural } = F;

  const items = () => app.status?.items || [];
  function findItem(q) {
    const l = String(q || '').toLowerCase().trim(); if (!l) return null;
    return items().find((x) => x.name.toLowerCase() === l) || items().find((x) => x.name.toLowerCase().startsWith(l)) || items().find((x) => x.name.toLowerCase().includes(l));
  }
  const missingList = () => items().filter((x) => !x.optional && x.pct !== null && x.pct < 100)
    .sort((a, b) => (a.kind === 'check') - (b.kind === 'check') || a.pct - b.pct);
  function sectionPct(list) {
    const req = list.filter((x) => x.pct !== null && !(x.optional && x.kind === 'check'));
    return req.length ? Math.round(req.reduce((a, x) => a + Math.min(x.pct, 100), 0) / req.length) : null;
  }

  function itemRow(x) {
    const t = UI.tone(x.pct, x.kind === 'check' ? (x.checked ? 1 : 0) : x.have);
    if (x.kind === 'check') {
      return `<div class="row" data-act="tjek" data-id="${x.id}"><div class="t"><div class="n">${esc(x.name)}</div>${x.source ? `<div class="s">${esc(x.source)}</div>` : ''}</div>
        <div class="r"><span class="tick ${x.checked ? 'on' : ''}"></span></div></div>`;
    }
    const sub = x.pct === null
      ? (x.have > 0 ? `${amt(x.have, x.unit)} · valgfri` : 'Valgfri · sæt mål med “mål”')
      : `${amt(x.have, x.unit)} af ${amt(x.target, x.unit)}${x.days_covered !== null ? ` · ${num(x.days_covered)} døgn` : ''}${x.expired > 0 ? ` · ${amt(x.expired, x.unit)} udløbet` : ''}`;
    const right = x.pct === null ? '—' : x.pct >= 100 ? '<span class="tick on"></span>'
      : `<span class="mini"><i class="b-${t}" style="width:${Math.max(x.pct, 3)}%"></i></span><span class="c-${t}">${x.have <= 0 ? 'Mangler' : x.pct + '%'}</span>`;
    return `<div class="row" data-act="punkt" data-id="${x.id}"><div class="t"><div class="n">${esc(x.name)}</div><div class="s">${esc(sub)}</div></div><div class="r">${right}</div></div>`;
  }

  async function showItem(id) {
    const x = items().find((i) => i.id === +id); if (!x) return;
    const t = UI.tone(x.pct, x.have);
    const lots = (await app.services.inventory?.lotsForItem(x)) ?? '';      // valgfrit: kun med lagermodulet
    app.sheet(`<h2>${esc(x.name)}</h2><div class="sec" style="margin:0 4px">${esc(x.section)}${x.optional ? ' · valgfri' : ''}</div>
      ${x.kind === 'stock' ? `<div class="big"><div><b>${esc(amt(x.have, x.unit))}</b><span>på lager</span></div><div><b>${x.target > 0 ? esc(amt(x.target, x.unit)) : '—'}</b><span>mål</span></div>
      ${x.days_covered !== null ? `<div><b>${num(x.days_covered)}</b><span>døgn</span></div>` : ''}</div>
      ${x.pct !== null ? `<div class="bar-l"><i class="b-${t}" style="width:${Math.min(x.pct, 100)}%"></i></div>` : ''}` : ''}
      <p class="sec" style="margin:12px 4px">${esc(x.source)}</p>${lots}
      <section class="grp"><div class="card">
        ${x.kind === 'stock' ? UI.fillRow('Ret mål', '', `mål "${x.name}" `, `fast ${num(x.target_fixed)} · pr. person ${num(x.target_per_person)} · pr. person pr. døgn ${num(x.target_per_person_day)}`) : ''}
        ${UI.fillRow('Omdøb eller flyt punkt', '', `ret punkt "${x.name}" `, 'navn= sektion= enhed=')}
        ${UI.fillRow(x.optional ? 'Gør påkrævet' : 'Gør valgfri', '', `valgfri "${x.name}" ${x.optional ? 'nej' : 'ja'}`)}
        ${UI.fillRow('Slet punkt', '', `slet punkt "${x.name}"`, '', 'c-bad')}
      </div></section>`);
  }

  async function toggleCheck(id, val) {
    const x = items().find((i) => i.id === id);
    await api('/items/' + id, { method: 'PATCH', body: { checked: val ?? !x.checked } });
    await app.refresh();
    const y = items().find((i) => i.id === id);
    app.ok(`${y.checked ? '✓' : '○'} ${y.name}`);
  }

  async function pickItem(def) {
    const names = items().filter((x) => x.kind === 'stock').map((x) => x.name);
    for (;;) {
      const it = findItem(await app.ask('Hvilket punkt hører varen til?', def || '', names));
      if (it && it.kind === 'stock') return it;
      app.err('Ukendt punkt — vælg fra listen');
    }
  }
  app.services.checklist = { findItem, pickItem, showItem, itemRow };

  // ---------- header, oversigt, visninger ----------
  app.header(20, (st) => F.people(st.settings) ? esc(F.people(st.settings)) + ` · ${st.settings.days} døgn` : '');

  app.overview(10, (st) => {
    const s = st.settings, r = st.readiness, miss = missingList();
    const headline = r.pct >= 100 ? `Klar til ${s.days} døgn` : `${r.done} af ${r.total} punkter er klar`;
    const al = st.alerts ? `<p>${st.alerts.length ? `${plural(st.alerts.length, 'parti', 'partier')} udløber inden for ${s.warn_days} dage` : `Intet udløber inden for ${s.warn_days} dage`}</p>` : '';
    return `<div class="card hero">${UI.ring(r.pct)}<div><h3>${esc(headline)}</h3>
      <p>${esc([s.household, F.people(s)].filter(Boolean).join(' · '))}</p>
      <p>${miss.filter((x) => x.kind === 'stock').length} varer mangler · ${miss.filter((x) => x.kind === 'check').length} punkter ikke afkrydset</p>${al}</div></div>`;
  });
  app.overview(30, () => {
    const next = missingList().filter((x) => x.kind === 'stock').slice(0, 5);
    if (!next.length) return '';
    return `<section class="grp"><div class="gh"><h2>Næste indkøb</h2><span data-go="mangler" style="color:var(--blue);cursor:pointer">Vis alle</span></div>
      <div class="card">${next.map((x) => `<div class="row" data-act="punkt" data-id="${x.id}"><div class="t"><div class="n">${esc(x.name)}</div>
      <div class="s">${esc(x.section)}</div></div><div class="r"><span class="c-${UI.tone(x.pct, x.have)}">${x.have <= 0 ? 'Ikke købt' : esc(amt(x.missing, x.unit)) + ' mangler'}</span></div></div>`).join('')}</div></section>`;
  });
  app.overview(40, () => [...new Set(items().map((x) => x.section))].map((sec) => {
    const list = items().filter((x) => x.section === sec), p = sectionPct(list);
    return UI.section(sec, list.map(itemRow).join(''), p === null ? '' : p + '%',
      sec === 'Mad' ? 'Mængderne er Fødevarestyrelsens forslag pr. person til tre døgn og skaleres med personer og døgn. Kog aldrig med grill eller stormkøkken indendørs.' : '');
  }).join(''));
  app.overview(95, () => `<div class="card note"><h3>Har du brug for ekstra støtte?</h3>
    <p>Lever du med sygdom eller handicap, er afhængig af medicin, behandling, hjælpemidler eller hjælp i hverdagen, er myndighederne særligt forpligtet. Får du kritisk hjælp fra kommune eller region – f.eks. strømdrevet medicinsk udstyr, hjemmepleje eller madlevering – planlægger de, hvordan hjælpen fortsætter under en krise. Mindre kritiske opgaver kan blive skåret ned, og dem med størst behov hjælpes først.</p></div>
    <div class="foot">Målene bygger på tjeklisten “Dit hjemmeberedskab” og Fødevarestyrelsens forslag. Punkter mærket eget skøn er appens antagelser og kan ændres med ${UI.kbd('mål')}. Skriv ${UI.kbd('hjælp')} for kommandoer.</div>`);

  app.view('mangler', (_s, st) => {
    const m = missingList(), stock = m.filter((x) => x.kind === 'stock'), chk = m.filter((x) => x.kind === 'check');
    return UI.back() + `<div class="gh"><h2>Indkøbsliste</h2><span>${esc(F.people(st.settings))} · ${st.settings.days} døgn</span></div>
      <div class="card">${stock.length ? stock.map((x) => `<div class="row" data-act="punkt" data-id="${x.id}"><div class="t"><div class="n">${esc(x.name)}</div><div class="s">${esc(x.section)} · har ${esc(amt(x.have, x.unit))}</div></div>
        <div class="r"><span class="c-${UI.tone(x.pct, x.have)}">${esc(amt(x.missing, x.unit))}</span></div></div>`).join('') : UI.empty('Alle varer er på plads')}</div>` +
      (chk.length ? UI.section('Mangler at blive afkrydset', chk.map(itemRow).join(''), chk.length) : '');
  });

  app.action('punkt', (el) => showItem(el.dataset.id));
  app.action('tjek', (el) => toggleCheck(+el.dataset.id));

  // ---------- kommandoer ----------
  const need = (q, kind) => { const it = findItem(q); if (!it || (kind && it.kind !== kind)) throw new Error('Ukendt punkt: ' + q); return it; };
  app.command('mangler', { aliases: ['m', 'indkøb', 'need'], help: 'Indkøbsliste over det der mangler', run: async () => app.go('mangler') });
  app.command('punkt', { aliases: ['p', 'info'], help: 'Detaljer for et punkt: punkt <navn>', run: async (a) => showItem(need(a.join(' ')).id) });
  app.command('tjek', { aliases: ['x', 'check'], help: 'Afkryds: tjek <punkt> [ja|nej]', run: async (args) => {
    const last = (args.at(-1) || '').toLowerCase();
    const val = ['ja', 'j'].includes(last) ? true : ['nej', 'n'].includes(last) ? false : undefined;
    await toggleCheck(need((val === undefined ? args : args.slice(0, -1)).join(' '), 'check').id, val);
  } });
  app.command('mål', { aliases: ['target'], help: 'mål <punkt> fast=1 pr_person=1 pr_døgn=3', run: async (args) => {
    const [o, rest] = F.kv(args); const it = need(rest.join(' '), 'stock'), body = {};
    if (o.fast !== undefined) body.target_fixed = F.toNum(o.fast);
    if ((o.pr_person ?? o.pp) !== undefined) body.target_per_person = F.toNum(o.pr_person ?? o.pp);
    if ((o['pr_døgn'] ?? o.ppd) !== undefined) body.target_per_person_day = F.toNum(o['pr_døgn'] ?? o.ppd);
    if (!Object.keys(body).length) throw new Error('Angiv fast=, pr_person= eller pr_døgn=');
    if (Object.values(body).some((v) => !(v >= 0))) throw new Error('Værdier skal være tal ≥ 0');
    body.source = (it.source && !it.source.includes('mål sat manuelt') ? it.source + ' · ' : '') + 'mål sat manuelt';
    await api('/items/' + it.id, { method: 'PATCH', body });
    UI.closeSheet(); await app.refresh(); app.ok('Mål opdateret: ' + it.name);
  } });
  app.command('valgfri', { help: 'valgfri <punkt> ja|nej', run: async (args) => {
    const last = (args.at(-1) || '').toLowerCase();
    if (!['ja', 'j', 'nej', 'n'].includes(last)) throw new Error('valgfri <punkt> ja|nej');
    const it = need(args.slice(0, -1).join(' ')), v = ['ja', 'j'].includes(last);
    await api('/items/' + it.id, { method: 'PATCH', body: { optional: v } });
    UI.closeSheet(); await app.refresh(); app.ok(`${it.name} er nu ${v ? 'valgfri' : 'påkrævet'}`);
  } });
  app.command('nyt', { aliases: ['ny'], help: 'Nyt punkt: nyt <sektion> <navn> [enhed] [type=tjek]', run: async (args) => {
    const [o, rest] = F.kv(args);
    if (rest.length < 2) throw new Error('nyt <sektion> <navn> [enhed] [type=tjek]');
    const kind = (o.type || '').startsWith('tjek') ? 'check' : 'stock';
    await api('/items', { method: 'POST', body: { section: rest[0], name: rest[1], unit: kind === 'check' ? '' : (rest[2] || 'stk'), kind, optional: kind === 'stock' } });
    await app.refresh(); app.ok('Punkt oprettet: ' + rest[1]);
  } });
  const isPunkt = (a) => (a[0] || '').toLowerCase() === 'punkt';
  app.command('ret', { match: isPunkt, help: 'ret punkt <navn> navn= sektion= enhed= udløb=ja|nej', run: async (args) => {
    const [o, rest] = F.kv(args); const it = need(rest.slice(1).join(' ')), body = {};
    if (o.navn) body.name = o.navn;
    if (o.sektion) body.section = o.sektion;
    if (o.enhed !== undefined) body.unit = o.enhed;
    if (o['udløb'] !== undefined) body.tracks_expiry = F.yes(o['udløb']);
    if (!Object.keys(body).length) throw new Error('ret punkt <navn> navn=… sektion=… enhed=… udløb=ja|nej');
    await api('/items/' + it.id, { method: 'PATCH', body }); UI.closeSheet(); await app.refresh(); app.ok('Punkt opdateret');
  } });
  app.command('slet', { match: isPunkt, help: 'slet punkt <navn>', run: async (args) => {
    const it = need(args.slice(1).join(' '));
    if ((await app.ask(`Slet punktet “${it.name}” fra tjeklisten? Skriv ja`, 'nej')).toLowerCase() !== 'ja') return app.toast('Ikke slettet');
    await api('/items/' + it.id, { method: 'DELETE' }); UI.closeSheet(); await app.refresh(); app.ok('Punkt slettet: ' + it.name);
  } });

  app.suggest((v) => items().filter((x) => x.name.toLowerCase().includes(v)).slice(0, 4)
    .map((it) => ({ k: it.name, d: it.section, fill: `punkt ${it.name}`, submit: true })));

  for (const [a, k] of [['voksne', 'adults'], ['voksen', 'adults'], ['børn', 'children'], ['barn', 'children'], ['barnemad', 'child_food_pct'], ['døgn', 'days']]) app.settingAlias(a, k);
  app.settings(20, (st) => {
    const s = st.settings;
    return UI.section('Personer og døgn',
      UI.fillRow('Voksne', s.adults, 'sæt voksne ') + UI.fillRow('Børn', s.children, 'sæt børn ') +
      UI.fillRow('Børns madbehov', s.child_food_pct + ' %', 'sæt barnemad ', 'I procent af en voksens. Gælder kun sektionen Mad') +
      UI.fillRow('Klar i antal døgn', s.days, 'sæt døgn ', 'Myndighederne anbefaler mindst 3'),
      esc(F.people(s)), `Gælder kun ${esc(s.household)}. Vand, kontanter, tæpper og øvrige punkter pr. person tæller børn som en hel person.`);
  });
  app.dataRow(30, () => UI.fillRow('Nyt punkt på tjeklisten', '', 'nyt ', 'nyt <sektion> <navn> [enhed] [type=tjek]'));
}

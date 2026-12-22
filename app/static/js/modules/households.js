// Husstande: skift, opret, ret og slet. Husstandens personer og døgn ejes af tjeklisten (indstillinger).
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, plural } = F;

  const PEOPLE = [['adults', 'Voksne', 2], ['children', 'Børn', 0], ['child_food_pct', 'Børns madbehov (%)', 100], ['days', 'Klar i døgn', 3]];
  let list = [];

  async function select(id) {
    const h = await api(`/households/${id}/select`, { method: 'POST' });
    app.closeSheet();
    app.screen = { v: 'oversigt' };
    await app.refresh(); window.scrollTo({ top: 0 });
    app.ok('Husstand: ' + h.name);
  }

  // Personer og døgn vises kun, hvis tjeklistemodulet har de indstillinger
  const peopleFields = (source) => PEOPLE.filter(([k]) => source?.[k] !== undefined).map(([name, label]) => ({ name, label, type: 'number', value: source[name] }));
  function body(v) {
    if (!v.name) throw new Error('Navn mangler');
    const settings = {};
    for (const [k, label] of PEOPLE) if (k in v) {
      if (!Number.isInteger(v[k])) throw new Error(`${label} skal være et heltal`);
      settings[k] = v[k];
    }
    return { name: v.name, note: v.note || null, settings };
  }
  function edit(h) {
    app.form({ title: h.name, fields: [{ name: 'name', label: 'Navn', value: h.name }, ...peopleFields(h), { name: 'note', label: 'Note', value: h.note ?? '' }], onSubmit: async (v) => {
      await api('/households/' + h.id, { method: 'PATCH', body: body(v) });
      await app.refresh(); app.ok(v.name + ' opdateret');
    } });
  }
  function add() {
    const defaults = app.status.settings.adults === undefined ? {} : Object.fromEntries(PEOPLE.map(([k, , d]) => [k, d]));
    app.form({ title: 'Ny husstand', submit: 'Opret', fields: [{ name: 'name', label: 'Navn' }, ...peopleFields(defaults), { name: 'note', label: 'Note' }, { name: 'go', label: 'Skift til den nu', type: 'switch', value: true }], onSubmit: async (v) => {
      const r = await api('/households', { method: 'POST', body: body(v) });
      if (v.go) return select(r.id);
      await app.refresh(); app.ok('Husstand oprettet: ' + v.name);
    } });
  }
  function remove(h) {
    const others = list.filter((x) => x.id !== h.id), hasData = h.lots || h.locations;
    app.form({ title: `Slet ${h.name}?`, submit: 'Slet', danger: true,
      fields: hasData ? [{ name: 'to', label: 'Flyt data til', type: 'select', options: others.map((x) => [x.id, x.name]), value: others[0].id }] : [],
      onSubmit: async (v) => {
        await api(`/households/${h.id}${hasData ? '?move_to=' + v.to : ''}`, { method: 'DELETE' });
        app.screen = { v: 'husstande' }; await app.refresh(); app.ok('Husstand slettet: ' + h.name);
      } });
  }

  app.action('hus', (el) => {
    const h = list.find((x) => x.id === +el.dataset.id); if (!h) return;
    app.menu(h.name, [
      !h.current && ['Skift til', () => select(h.id)],
      ['Ret', () => edit(h)],
      app.me?.role === 'admin' && list.length > 1 && ['Slet husstand', () => remove(h), 'c-bad'],
    ]);
  });
  app.action('hus-ny', add);

  app.header(10, (st) => (st.households || []).length > 1
    ? `<span class="hh" data-go="husstande">${esc(st.settings.household)} ▾</span>` : '');

  app.view('husstande', async () => {
    list = await api('/households');
    return UI.back('Mere', 'mere') + `<div class="gh"><h2>Husstande</h2><span>${list.length}</span></div>
      <div class="card">${list.map((h) => {
        const facts = [F.people(h), h.days !== undefined ? `${h.days} døgn` : '', h.readiness !== undefined ? `${h.readiness}% klar` : '',
          h.lots !== undefined ? plural(h.lots, 'parti', 'partier') : ''].filter(Boolean).map(esc).join(' · ');
        return `<div class="row" data-act="hus" data-id="${h.id}">${h.readiness !== undefined ? UI.miniRing(h.readiness) : ''}
          <div class="t"><div class="n">${esc(h.name)}${h.current ? ' <span class="c-ok">✓</span>' : ''}</div>
            <div class="s">${facts}${h.expired ? ` · <span class="c-bad">${h.expired} udløbet</span>` : ''}${h.critical ? ` · <span class="c-crit">${h.critical} snart</span>` : ''}</div>
            ${h.note ? `<div class="s">${esc(h.note)}</div>` : ''}</div>
          <div class="r">›</div></div>`;
      }).join('')}</div>
      <div class="card gap">${UI.row('Ny husstand', { act: 'hus-ny' })}</div>`;
  }, { tab: 'mere' });

  app.dataRow(5, (st) => UI.goRow('Husstand', 'home', '#0a7aff', 'husstande', st.settings.household));
}

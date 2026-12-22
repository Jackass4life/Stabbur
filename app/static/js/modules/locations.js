// Placeringer: træ pr. husstand, opret/ret/slet, og et lille API som lagermodulet bruger, hvis det findes.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, plural } = F;

  const all = () => app.status?.locations || [];
  const byId = (id) => all().find((l) => l.id === +id);
  const options = (skip = () => false) => [['', 'Ingen'], ...all().filter((l) => !skip(l)).map((l) => [l.id, l.path])];
  const inside = (L) => (l) => l.id === L.id || l.path.startsWith(L.path + ' › ');

  /** Felter til at vælge placering — eller oprette en ny med en sti. */
  const fields = (value = '') => [
    { name: 'location', label: 'Placering', type: 'select', options: [...options(), ['new', 'Ny placering …']], value },
    { name: 'newpath', label: 'Navn (fx Skur/Hylde 2)', when: (v) => v.location === 'new' },
  ];
  async function pick(v) {
    if (v.location !== 'new') return v.location ? +v.location : null;
    if (!v.newpath) throw new Error('Skriv navnet på den nye placering');
    const r = await api('/locations', { method: 'POST', body: { path: v.newpath } });
    app.status.locations = await api('/locations');
    return r.id;
  }

  function add(parent = null) {
    app.form({ title: parent ? 'Ny underplacering' : 'Ny placering', text: 'Niveauer kan adskilles med /', submit: 'Opret',
      fields: [{ name: 'path', label: 'Navn' }, { name: 'note', label: 'Note (valgfri)' }], onSubmit: async (v) => {
        if (!v.path) throw new Error('Navn mangler');
        await api('/locations', { method: 'POST', body: { path: parent ? `${parent.path}/${v.path}` : v.path, ...(v.note ? { note: v.note } : {}) } });
        await app.refresh(); app.ok('Placering oprettet');
      } });
  }
  app.action('sted-ny', (el) => add(el.dataset.id ? byId(el.dataset.id) : null));
  app.action('sted-ret', (el) => {
    const l = byId(el.dataset.id);
    app.form({ title: l.name, fields: [{ name: 'name', label: 'Navn', value: l.name },
      { name: 'parent', label: 'Ligger i', type: 'select', options: options(inside(l)), value: l.parent_id ?? '' },
      { name: 'note', label: 'Note', value: l.note ?? '' }], onSubmit: async (v) => {
        await api('/locations/' + l.id, { method: 'PATCH', body: { name: v.name, note: v.note, parent_id: v.parent ? +v.parent : 0 } });
        await app.refresh(); app.ok('Placering opdateret');
      } });
  });
  app.action('sted-slet', (el) => {
    const l = byId(el.dataset.id), kids = all().filter((x) => x.parent_id === l.id).length;
    app.form({ title: `Slet ${l.name}?`, submit: 'Slet', danger: true,
      text: kids ? `${plural(kids, 'underplacering', 'underplaceringer')} rykker et niveau op.` : '',
      fields: l.lots_here ? [{ name: 'to', label: `Flyt ${plural(l.lots_here, 'parti', 'partier')} til`, type: 'select', options: options(inside(l)), value: '' }] : [],
      onSubmit: async (v) => {
        await api(`/locations/${l.id}${l.lots_here ? '?move_to=' + (v.to || 0) : ''}`, { method: 'DELETE' });
        app.screen = { v: 'steder' }; await app.refresh(); app.ok('Placering slettet');
      } });
  });

  const actions = (L) => `${L.note ? `<p class="foot">${esc(L.note)}</p>` : ''}<div class="card gap">
      ${UI.row('Ny underplacering', { act: 'sted-ny', data: { id: L.id } })}
      ${UI.row('Ret placering', { act: 'sted-ret', data: { id: L.id } })}
      ${UI.row('Slet placering', { act: 'sted-slet', data: { id: L.id }, cls: 'c-bad' })}</div>`;
  app.services.locations = { byId, actions, fields, pick };

  const count = (l) => (l.lots_total ? plural(l.lots_total, 'parti', 'partier') : 'tom');
  app.action('loc', (el) => app.go('lager', { loc: +el.dataset.id }));

  app.view('steder', () => UI.back('Lager', 'lager') + `<div class="gh"><h2>Placeringer</h2><span>${all().length}</span></div>
    <div class="card">${all().map((l) => `<div class="row" data-act="loc" data-id="${l.id}" style="padding-left:${16 + l.depth * 22}px">
        <div class="t"><div class="n">${esc(l.name)}</div>${l.note ? `<div class="s">${esc(l.note)}</div>` : ''}</div><div class="r">${count(l)} ›</div></div>`).join('')}
      <div class="row" data-act="loc" data-id="0"><div class="t"><div class="n sec">Uden placering</div></div><div class="r">›</div></div>
    </div>
    <div class="card gap">${UI.row('Ny placering', { act: 'sted-ny' })}</div>`, { tab: 'lager' });

  app.dataRow(10, () => UI.goRow('Placeringer', 'pin', '#248a3d', 'steder', all().length));
}

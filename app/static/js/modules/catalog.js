// Varekartoteket: find eller opret varer ud fra stregkode eller navn, ret og slet varer.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, amt, num } = F;

  const itemNames = () => (app.status?.items || []).filter((x) => x.kind === 'stock');
  // Varens nuværende punkt skal kunne vælges, også hvis det er blevet til et flueben
  const itemOptions = (current) => [['', 'Vælg …'], ...(app.status?.items || []).filter((x) => x.kind === 'stock' || x.name === current)
    .map((x) => [x.name, `${x.name} (${x.section})`])];
  const unitOf = (name) => itemNames().find((x) => x.name === name)?.unit;
  const fields = (p) => [
    { name: 'name', label: 'Navn', value: p.name },
    { name: 'item', label: 'Punkt', type: 'select', options: itemOptions(p.item), value: p.item },
    { name: 'amount', label: 'Indhold pr. stk (i punktets enhed)', type: 'number', value: p.amount ?? 1, when: (v) => !!v.item },     // også for stk: en pakke kan indeholde flere
    { name: 'shelf_days', label: 'Holdbarhed i dage (valgfri)', type: 'number', value: p.shelf_days ?? '' },
    { name: 'barcode', label: 'Stregkode (valgfri)', value: p.barcode ?? '' },
  ];
  function body(v) {
    if (!v.name) throw new Error('Navn mangler');
    if (!v.item) throw new Error('Vælg et punkt');
    if (!(v.amount > 0)) throw new Error('Indhold skal være et positivt tal');
    return { name: v.name, item: v.item, amount: v.amount, shelf_days: v.shelf_days === null ? null : Math.round(v.shelf_days), barcode: v.barcode || null };
  }

  /** Formular til en ny vare; then(vare) kaldes, når den er oprettet. */
  function newProduct({ name = '', barcode = '', suggestion = null }, then) {
    const p = { name: suggestion?.name || name, barcode, item: suggestion?.item || '' };
    p.amount = suggestion?.amounts?.[unitOf(p.item)] ?? 1;
    app.form({ title: 'Ny vare', submit: 'Fortsæt', fields: fields(p), onSubmit: async (v) => {
      const r = await api('/products', { method: 'POST', body: { ...body(v), brand: suggestion?.brand || null } });
      await then(await api('/products/' + r.id));
    } });
  }
  /** Stregkode → then(vare). Ukendte varer oprettes først. */
  async function byBarcode(code, then, { opensPanel = true } = {}) {
    const fresh = UI.panelGuard();
    const r = await api('/lookup/' + code);
    // Et langsomt opslag må ikke overskrive en formular, brugeren har åbnet imens
    if (!fresh() && (opensPanel || r.source !== 'local')) return app.toast('Scanningen blev droppet. Scan igen');
    if (r.source === 'local') return then(r.product);
    app.toast(r.source === 'off' ? 'Fundet: ' + r.suggestion.name : 'Ukendt stregkode — udfyld varen én gang');
    return newProduct({ barcode: code, suggestion: r.suggestion }, then);
  }
  app.services.catalog = { newProduct, byBarcode };

  let products = [];
  app.view('varer', async () => {
    products = await api('/products');
    return UI.back('Mere', 'mere') + `<div class="gh"><h2>Varekartotek</h2><span>${products.length}</span></div>
      <div class="card">${products.length ? products.map((p) => UI.row(p.name, { act: 'vare', data: { id: p.id }, value: `${num(p.stock)} stk`,
        sub: `${p.item} · ${amt(p.amount, p.unit)}/stk${p.barcode ? ' · ' + p.barcode : ''}` })).join('') : UI.empty('Ingen varer endnu')}</div>`;
  }, { tab: 'mere' });

  app.action('vare', (el) => {
    const p = products.find((x) => x.id === +el.dataset.id); if (!p) return;
    app.menu(p.name, [
      ['Ret', () => app.form({ title: p.name, fields: fields(p), onSubmit: async (v) => {
        await api('/products/' + p.id, { method: 'PATCH', body: body(v) });
        await app.refresh(); app.ok('Varen er opdateret');
      } })],
      ['Slet vare', () => app.form({ title: `Slet ${p.name}?`, text: 'Alle partier af varen slettes også.', submit: 'Slet', danger: true, onSubmit: async () => {
        await api('/products/' + p.id, { method: 'DELETE' });
        await app.refresh(); app.ok('Varen er slettet');
      } }), 'c-bad'],
    ], `<p class="sec">${esc(p.item)}</p>`);
  });
  app.dataRow(20, () => UI.goRow('Varekartotek', 'box', '#636366', 'varer'));
}

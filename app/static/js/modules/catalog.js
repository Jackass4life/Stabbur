// Varekartoteket: find eller opret varer ud fra stregkode eller navn, ret og slet varer.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, amt, num } = F;

  async function createProduct(barcode, nameHint) {
    let sug = null;
    if (barcode) {
      const r = await api('/lookup/' + barcode);
      if (r.source === 'off') { sug = r.suggestion; app.toast('Fundet: ' + sug.name); } else app.toast('Ukendt stregkode — udfyld varen én gang');
    }
    const name = await app.ask('Navn på varen', sug?.name || nameHint || '');
    if (!name) throw new app.Abort();
    const it = await app.services.checklist.pickItem(sug?.item || '');
    const amount = ['stk', ''].includes(it.unit) ? 1 : F.toNum(await app.ask(`Indhold pr. stk (${it.unit})`, sug?.amounts?.[it.unit] ?? 1));
    if (!(amount > 0)) throw new Error('Indhold skal være et positivt tal');
    const r = await api('/products', { method: 'POST', body: { barcode: barcode || null, name, brand: sug?.brand || null, item: it.name, amount } });
    return api('/products/' + r.id);
  }

  /** ref: stregkode, #id eller navn. Opretter varen hvis create=true og den ikke findes. */
  async function resolveProduct(ref, create = true) {
    if (F.isBarcode(ref)) {
      const r = await api('/lookup/' + ref);
      if (r.source === 'local') return r.product;
      if (!create) throw new Error('Ukendt stregkode ' + ref);
      return createProduct(ref);
    }
    const list = await api('/products?q=' + encodeURIComponent(ref.replace(/^#/, '')));
    let p;
    if (/^#\d+$/.test(ref)) p = list.find((x) => x.id === +ref.slice(1));
    else if (list.length === 1) p = list[0];
    else if (list.length > 1) {
      const opts = list.slice(0, 20).map((x) => `${x.name} · #${x.id}`);
      const v = await app.ask('Hvilken vare?', opts[0], opts);
      p = list.find((x) => v.endsWith('#' + x.id)) || list.find((x) => x.name.toLowerCase().startsWith(v.toLowerCase()));
    }
    if (p) return api('/products/' + p.id);
    if (!create) throw new Error('Ingen vare matcher ' + ref);
    return createProduct(null, ref);
  }
  app.services.catalog = { resolveProduct, createProduct };

  app.view('varer', async (s) => {
    const ps = await api('/products?q=' + encodeURIComponent(s.q || ''));
    return UI.back('Mere', 'mere') + `<div class="gh"><h2>Varekartotek</h2><span>${ps.length} ${ps.length === 1 ? 'vare' : 'varer'}</span></div>
      <div class="card">${ps.length ? ps.map((p) => `<div class="row" data-fill="ret #${p.id} "><div class="t"><div class="n">${esc(p.name)}</div>
        <div class="s">#${p.id} · ${esc(p.item)} · ${esc(amt(p.amount, p.unit))}/stk${p.barcode ? ' · ' + esc(p.barcode) : ''}${p.shelf_days ? ' · holdbar ' + p.shelf_days + ' d' : ''}</div></div>
        <div class="r">${num(p.stock)} stk${p.stock_all > p.stock ? ` <span class="sec">(${num(p.stock_all)} i alt)</span>` : ''} ›</div></div>`).join('') : UI.empty('Ingen varer endnu')}</div>
      <div class="foot">Tryk for at rette: ${UI.kbd('navn=')} ${UI.kbd('punkt=')} ${UI.kbd('indhold=')} ${UI.kbd('holdbar=')} ${UI.kbd('stregkode=')}. Slet med ${UI.kbd('slet #id')}.</div>`;
  }, { tab: 'mere' });

  const isProduct = (a) => /^#\d+$/.test(a[0] || '');
  app.command('varer', { aliases: ['produkter'], help: 'Varekartotek: varer [søgning]', run: async (a) => app.go('varer', { q: a.join(' ') }) });
  app.command('ret', { match: isProduct, help: 'ret #3 navn= punkt= indhold= holdbar= stregkode=', run: async (args) => {
    const [o, rest] = F.kv(args); const body = {};
    if (o.navn) body.name = o.navn;
    if (o.punkt) body.item = o.punkt;
    if (o.indhold) body.amount = F.toNum(o.indhold);
    if (o.holdbar !== undefined) body.shelf_days = o.holdbar === '-' ? null : parseInt(o.holdbar, 10);
    if (o.stregkode !== undefined) body.barcode = o.stregkode === '-' ? null : o.stregkode;
    if (!Object.keys(body).length) throw new Error('ret #id navn=… punkt=… indhold=… holdbar=… stregkode=…');
    await api('/products/' + rest[0].slice(1), { method: 'PATCH', body });
    await app.refresh(); app.ok(rest[0] + ' opdateret');
  } });
  app.command('slet', { match: isProduct, help: 'slet #3 (varen og alle dens partier)', run: async (args) => {
    if ((await app.ask(`Slet ${args[0]} og alle dens partier? Skriv ja`, 'nej')).toLowerCase() !== 'ja') return app.toast('Ikke slettet');
    await api('/products/' + args[0].slice(1), { method: 'DELETE' });
    await app.refresh(); app.ok(args[0] + ' slettet');
  } });
  app.dataRow(20, () => UI.fillRow('Varekartotek', '', 'varer'));
}

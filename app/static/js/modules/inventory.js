// Lageret: registrér og brug varer (også via scanner/kamera), udløbsvarsler, lager- og udløbsvisning.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, num, NONE, plural } = F;
  const { store } = app;
  let mode = store.get('mode', 'tilføj');            // hvad en scannet stregkode gør: tilføj | hurtig | brug | info
  let camStop = null, camRun = 0;                     // camRun skifter ved stop, så en igangværende start opgiver

  const loc = () => app.services.locations;           // valgfrit modul
  const catalog = () => app.services.catalog;
  const lotTone = (st) => ({ expired: 'bad', critical: 'crit', warning: 'warn', ok: 'ok', none: 'none' }[st]);
  const daysTxt = (d) => d === null ? '—' : d < 0 ? `${-d} d over` : d === 0 ? 'i dag' : d + ' d';
  const lots = new Map();                             // id → parti, så et tryk kan åbne det

  function lotRow(l) {
    lots.set(l.id, l);
    return `<div class="row" data-act="parti" data-id="${l.id}"><div class="t"><div class="n">${esc(l.name)}</div>
      <div class="s">${esc([`${num(l.qty)} stk`, l.location, l.expires].filter(Boolean).join(' · '))}</div></div>
      <div class="r">${l.expires ? `<span class="pill b-${lotTone(l.status)}">${esc(daysTxt(l.days_left))}</span>` : '<span>holder</span>'}</div></div>`;
  }
  async function lotsForItem(item) {
    if (item.kind !== 'stock') return '';
    const l = (await api('/lots?' + new URLSearchParams({ item: item.name }))).filter((x) => x.item_id === item.id);
    return `<div class="card">${l.length ? l.map(lotRow).join('') : UI.empty('Intet registreret endnu')}</div>`;
  }
  app.services.inventory = { lotsForItem };

  // ---------- tilføj ----------
  const qtyOk = (q) => { if (!(q > 0)) throw new Error('Antal skal være over 0'); return q; };
  const shelfDate = (p) => { if (!p.shelf_days) return ''; const d = new Date(); d.setDate(d.getDate() + p.shelf_days); return F.iso(d); };
  const lastLocKey = () => 'lastLoc.' + app.status.settings.household_id;
  const lastLoc = () => { const id = store.get(lastLocKey(), ''); return loc()?.byId(id) ? id : ''; };

  async function save(p, v, place) {
    await api('/lots', { method: 'POST', body: { product_id: p.id, qty: v.qty, purchased: v.purchased || F.today(), expires: v.expires || null, location_id: place } });
    store.set(lastLocKey(), place ?? '');
    await app.refresh();
    app.ok(`+${num(v.qty)} ${p.name}`);
  }
  function addForm(p) {
    const onHand = (p.stock || []).reduce((a, l) => a + l.qty, 0);
    app.form({ title: p.name, text: `${num(onHand)} på lager`, fields: [
      { name: 'qty', label: 'Antal', type: 'stepper', value: 1 },
      ...(p.tracks_expiry ? [{ name: 'expires', label: 'Holdbar til', type: 'expiry', value: shelfDate(p) }] : []),
      { name: 'purchased', label: 'Købt', type: 'date', value: F.today() },
      ...(loc() ? loc().fields(lastLoc()) : []),
    ], onSubmit: async (v) => { qtyOk(v.qty); await save(p, v, loc() ? await loc().pick(v) : null); } });
  }
  const addBarcode = (code) => catalog().byBarcode(code, addForm);

  async function addSheet() {
    const products = await api('/products');
    app.sheet(`<h2>Tilføj vare</h2><div class="choices one"><button type="button" class="btn" data-act="tilfoj-scan">${UI.icon('scan')}Scan</button></div>
      <form class="form" id="pick"><input class="search" type="search" name="q" placeholder="Navn eller stregkode" aria-label="Navn eller stregkode" enterkeyhint="go" autocomplete="off"></form>
      <div class="card" id="hits"></div>`);
    const form = UI.$('#pick'), input = form.elements.q, hits = UI.$('#hits');
    const matches = () => { const q = input.value.trim().toLowerCase(); return { q: input.value.trim(), list: products.filter((p) => !q || [p.name, p.barcode, p.item].some((v) => String(v || '').toLowerCase().includes(q))).slice(0, 8) }; };
    const draw = () => {
      const { q, list } = matches();
      hits.innerHTML = list.map((p) => `<button type="button" class="row" data-p="${p.id}"><span class="t"><span class="n">${esc(p.name)}</span><span class="s">${esc(p.item)}</span></span><span class="r">›</span></button>`).join('') +
        `<button type="button" class="row" data-p="new"><span class="t"><span class="n" style="color:var(--blue)">${q ? `Ny vare: ${esc(q)}` : 'Ny vare'}</span></span><span class="r">›</span></button>`;
    };
    const fail = (e) => app.handleErr(e);
    UI.onSheetScan(addBarcode);                       // en scanning her tilføjer altid, uanset scanningstilstanden
    input.addEventListener('input', draw); draw();
    hits.addEventListener('click', (e) => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      const q = input.value.trim();
      if (b.dataset.p === 'new') return F.isBarcode(q) ? addBarcode(q).catch(fail) : catalog().newProduct({ name: q }, addForm);
      const fresh = UI.panelGuard();
      api('/products/' + b.dataset.p).then((p) => { if (fresh()) addForm(p); }).catch(fail);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const { q } = matches();
      if (F.isBarcode(q)) addBarcode(q).catch(fail); else input.blur();
    });
  }

  // ---------- scanning ----------
  async function scanned(code) {
    if (mode === 'tilføj') return addBarcode(code);
    if (mode === 'hurtig') return addBarcodeQuick(code);
    const fresh = UI.panelGuard();
    const r = await api('/lookup/' + code);
    if (!fresh()) return app.toast('Scanningen blev droppet. Scan igen');
    if (mode === 'info') {
      if (r.source === 'local') return app.services.checklist?.showItem(r.product.item_id);
      return app.toast(r.source === 'off' ? 'Ikke på lager: ' + r.suggestion.name : 'Ukendt stregkode');
    }
    if (r.source !== 'local') throw new Error('Ukendt stregkode ' + code);
    useForm(r.product.name, { product_id: r.product.id });
  }
  /** Ét stk. uden spørgsmål: holdbarhed fra varen, placering som sidst. */
  const addBarcodeQuick = (code) => catalog().byBarcode(code, (p) => save(p, { qty: 1, expires: p.tracks_expiry ? shelfDate(p) : '' }, lastLoc() ? +lastLoc() : null), { opensPanel: false });
  app.onBarcode = scanned;

  // ---------- parti ----------
  function useForm(name, target) {
    app.form({ title: 'Brug ' + name, submit: 'Brug', fields: [{ name: 'qty', label: 'Antal', type: 'stepper', value: 1 }], onSubmit: async (v) => {
      const r = await api('/consume', { method: 'POST', body: { ...target, qty: qtyOk(v.qty) } });
      await app.refresh();
      if (r.short > 0) app.err(`Brugte ${num(v.qty - r.short)} — ${r.name} er nu opbrugt`); else app.ok(`−${num(v.qty)} ${r.name}`);
    } });
  }
  function editLot(l) {
    app.form({ title: l.name, fields: [
      { name: 'qty', label: 'Antal', type: 'stepper', value: l.qty },
      { name: 'expires', label: 'Holdbar til', type: 'expiry', value: l.expires ?? '' },
      { name: 'purchased', label: 'Købt', type: 'date', value: l.purchased ?? '' },
      ...(loc() ? loc().fields(l.location_id ?? '') : []),
      { name: 'note', label: 'Note', value: l.note ?? '' },
    ], onSubmit: async (v) => {
      const body = { qty: qtyOk(v.qty), expires: v.expires || null, note: v.note || null };
      if (v.purchased) body.purchased = v.purchased;
      if (loc()) body.location_id = await loc().pick(v);
      await api('/lots/' + l.id, { method: 'PATCH', body });
      await app.refresh(); app.ok('Gemt');
    } });
  }
  async function moveLot(l) {
    const others = (await api('/households')).filter((h) => !h.current);
    app.form({ title: 'Flyt til husstand', submit: 'Flyt', fields: [{ name: 'to', label: 'Husstand', type: 'select', options: others.map((h) => [h.id, h.name]), value: others[0]?.id }], onSubmit: async (v) => {
      await api('/lots/' + l.id, { method: 'PATCH', body: { household_id: +v.to } });
      await app.refresh(); app.ok(l.name + ' er flyttet');
    } });
  }
  app.action('parti', (el) => {
    const l = lots.get(+el.dataset.id); if (!l) return;
    const facts = [`${num(l.qty)} stk`, l.item, l.location, l.expires && 'holdbar til ' + l.expires, l.note].filter(Boolean).join(' · ');
    app.menu(l.name, [
      ['Brug', () => useForm(l.name, { lot_id: l.id })],
      ['Ret', () => editLot(l)],
      (app.status.households || []).length > 1 && ['Flyt til anden husstand', () => moveLot(l)],
      ['Slet', () => app.form({ title: `Slet ${l.name}?`, submit: 'Slet', danger: true, onSubmit: async () => {
        await api('/lots/' + l.id, { method: 'DELETE' }); await app.refresh(); app.ok('Slettet');
      } }), 'c-bad'],
    ], `<p class="sec">${esc(facts)}</p>`);
  });

  // ---------- kamera ----------
  /** add: scanningen kommer fra "Tilføj vare" og tilføjer altid, uanset den valgte scanningstilstand. */
  async function startCam(add = false) {
    stopCam();
    if (!window.isSecureContext || !navigator.mediaDevices) return app.err('Kameraet kræver HTTPS. Brug en stregkodescanner, eller kør appen bag en TLS-proxy.');
    const box = UI.$('#cam'), video = box.querySelector('video'); box.hidden = false;
    const run = ++camRun, cancelled = () => run !== camRun;
    const done = (code) => { stopCam(); (add ? addBarcode(code) : scanned(code)).catch(app.handleErr); };
    let stream;
    const release = () => stream?.getTracks().forEach((t) => t.stop());
    try {
      const native = 'BarcodeDetector' in window;
      if (!native && !(await loadZXing())) throw new Error('ingen stregkodemotor');
      if (cancelled()) return;
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (cancelled()) return release();
      if (native) {
        const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'] });
        camStop = release;
        video.srcObject = stream; await video.play();
        const tick = async () => { if (cancelled()) return; try { const b = await det.detect(video); if (b.length && !cancelled()) return done(b[0].rawValue); } catch { /* næste */ } setTimeout(tick, 150); };
        tick();
      } else {
        const reader = new ZXing.BrowserMultiFormatReader(); camStop = () => { reader.reset(); release(); };
        await reader.decodeFromStream(stream, video, (res) => { if (res && !cancelled()) done(res.getText()); });
      }
      if (!cancelled()) app.toast('Hold stregkoden foran kameraet');
    } catch (e) { release(); if (!cancelled()) { stopCam(); app.err('Kamera: ' + e.message); } }
  }
  /** ZXing (~400 kB) hentes først, når kameraet bruges i en browser uden indbygget BarcodeDetector. */
  function loadZXing() {
    if (window.ZXing) return Promise.resolve(true);
    return new Promise((res) => {
      const s = document.createElement('script');
      s.src = 'vendor/zxing.min.js'; s.onload = () => res(!!window.ZXing); s.onerror = () => res(false);
      document.head.appendChild(s);
    });
  }
  function stopCam() { camRun++; if (camStop) { camStop(); camStop = null; } const b = UI.$('#cam'); if (b) b.hidden = true; }
  app.on('logout', stopCam);
  UI.$('#camclose').addEventListener('click', stopCam);

  // ---------- menu ----------
  app.tab(20, { view: 'lager', label: 'Lager', icon: 'box' });
  app.primaryAction({ action: 'tilfoj', label: 'Tilføj vare' });
  app.action('tilfoj', addSheet);
  app.action('tilfoj-scan', () => { UI.closeSheet(); return startCam(true); });
  app.dataRow(12, () => UI.row('Scan en stregkode', { act: 'scan', value: mode }));
  app.action('scan', () => startCam(false));
  app.overview(40, (st) => {
    const l = (st.alerts || []).slice(0, 4);
    return l.length ? `<div class="wide-only">${UI.section('Udløber først', l.map(lotRow).join(''))}</div>` : '';
  }, 1);

  // ---------- oversigt og visninger ----------
  app.on('status', (st) => {
    const n = st.counts.expired + st.counts.critical;
    document.title = (n ? `(${n}) ` : '') + 'Stabbur';
  });
  app.overview(11, (st) => {
    const s = st.settings, c = st.counts;
    const tile = (v, label, cls) => `<div class="tile ${v ? '' : 'zero'}" data-go="udløb"><b class="${v ? cls : ''}">${v}</b><span>${label}</span></div>`;
    return `<div class="tiles">${tile(c.expired, 'Udløbet', 'c-bad')}${tile(c.critical, `${s.crit_days} dage`, 'c-crit')}${tile(c.warning, `${s.warn_days} dage`, 'c-warn')}</div>`;
  });

  app.view('lager', async (s) => {
    const search = `<form data-search="lager" role="search"><input class="search" name="q" type="search" enterkeyhint="search" placeholder="Søg" aria-label="Søg i lageret" value="${esc(s.q || '')}"></form>`;
    if (!s.q && !s.all && s.loc === undefined) {
      const cats = app.services.checklist?.categories() || '';
      return search + (cats ? `<div class="card">${cats}</div>` : '') + `<div class="card gap">
        ${UI.goRow('Alle varer', 'box', '#636366', 'lager', '', { all: true })}
        ${loc() ? UI.goRow('Placeringer', 'pin', '#248a3d', 'steder') : ''}</div>`;
    }
    const params = { q: s.q || '' }; if (s.loc !== undefined) params.location_id = s.loc;
    const lots = await api('/lots?' + new URLSearchParams(params));
    const secs = [...new Set(lots.map((l) => l.section))];
    const L = s.loc ? loc()?.byId(s.loc) : null;
    const title = s.loc === 0 ? 'Uden placering' : L ? L.path : s.q ? s.q : 'Alle varer';
    return (s.loc !== undefined ? UI.back('Placeringer', 'steder') : UI.back('Lager', 'lager') + search) +
      `<div class="gh"><h2>${esc(title)}</h2><span>${lots.length}</span></div>` + (L ? loc().actions(L) : '') +
      (lots.length ? secs.map((sec) => UI.section(sec, lots.filter((l) => l.section === sec).map((l) => lotRow(l)).join(''))).join('') : `<div class="card">${UI.empty('Intet fundet')}</div>`);
  }, { tab: 'lager', title: 'Lager' });
  app.view('udløb', (s, st) => {
    const lim = s.lim ?? st.settings.warn_days, l = st.alerts.filter((x) => x.days_left <= lim);
    return UI.back() + `<div class="gh"><h2>Udløber inden for ${lim} dage</h2><span>${l.length}</span></div>
      <div class="card">${l.length ? l.map(lotRow).join('') : UI.empty('Intet udløber inden for perioden')}</div>
`;
  }, { tab: 'oversigt' });

  const MODES = [['tilføj', 'Tilføj vare'], ['hurtig', 'Tilføj 1 stk. uden spørgsmål'], ['brug', 'Brug af lageret'], ['info', 'Vis varen']];
  app.action('set-varsler', () => app.editSettings('Varsler', [{ name: 'warn_days', label: 'Varsel (dage før)' }, { name: 'crit_days', label: 'Kritisk (dage før)' }]));
  app.action('set-scan', () => app.form({ title: 'Scanning', fields: [{ name: 'mode', label: 'En scanning gør', type: 'select', options: MODES, value: mode }], onSubmit: async (v) => {
    mode = v.mode; store.set('mode', mode); await app.render();
  } }));
  app.settings(30, (st) => UI.section('Varsler og scanning',
    UI.row('Varsel før udløb', { value: st.settings.warn_days + ' dage', sub: 'Gælder alle husstande', act: 'set-varsler', data: { key: 'warn' } }) +
    UI.row('Kritisk før udløb', { value: st.settings.crit_days + ' dage', act: 'set-varsler', data: { key: 'crit' } }) +
    UI.row('Scanning gør', { value: MODES.find(([k]) => k === mode)[1], sub: 'Gælder denne enhed', act: 'set-scan' })));
}

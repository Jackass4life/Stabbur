// Lageret: registrér og brug varer (også via scanner/kamera), udløbsvarsler, lager- og udløbsvisning.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, num, NONE, plural } = F;
  const { store } = app;
  let mode = store.get('mode', 'tilføj');            // en bar stregkode: tilføj | hurtig | brug | info
  let camStop = null, camRun = 0;                     // camRun skifter ved stop, så en igangværende start opgiver

  const loc = () => app.services.locations;           // valgfrit modul
  const lotTone = (st) => ({ expired: 'bad', critical: 'crit', warning: 'warn', ok: 'ok', none: 'none' }[st]);
  const daysTxt = (d) => d === null ? '—' : d < 0 ? `${-d} d over` : d === 0 ? 'i dag' : d + ' d';
  const isLot = (a) => /^l\d+$/i.test(a[0] || '');

  function lotRow(l, edit = false) {
    return `<div class="row" ${edit ? `data-fill="ret L${l.id} "` : `data-act="punkt" data-id="${l.item_id}"`}><div class="t"><div class="n">${esc(l.name)}</div>
      <div class="s">${esc(num(l.qty))} stk · ${esc(l.item)}${l.location ? ' · ' + esc(l.location) : ''} · L${l.id}${l.expires ? ' · ' + esc(l.expires) : ''}</div></div>
      <div class="r">${l.expires ? `<span class="pill b-${lotTone(l.status)}">${esc(daysTxt(l.days_left))}</span>` : '<span>holder</span>'}</div></div>`;
  }
  async function lotsForItem(item) {
    const lots = (await api('/lots?' + new URLSearchParams({ item: item.name }))).filter((l) => l.item_id === item.id);
    if (item.kind !== 'stock') return '';
    return `<div class="card">${lots.length ? lots.map((l) => lotRow(l, true)).join('') : UI.empty('Intet registreret endnu')}</div>
      <div class="foot">Tryk på et parti for at rette det.${loc() ? ` Flyt: ${UI.kbd('flyt L12 Skur/Hylde 2')}` : ''}</div>`;
  }
  app.services.inventory = { lotRow, lotsForItem };

  // ---------- registrering ----------
  async function addFlow(args, quick = false) {
    if (!args.length) args = [await app.ask('Stregkode eller navn')];
    const [o, rest] = F.kv(args);
    const ref = rest.shift();
    let qty, exp = o['udløb'] ?? o.u, bought = o['købt'] ?? o.k, where = o.lok ?? o.sted;
    for (let i = 0; i < rest.length; i++) {
      const t = rest[i];
      if (t.startsWith('@')) where = t.slice(1);
      else if (['udløb', 'u', 'exp'].includes(t)) exp = rest[++i];
      else if (['købt', 'k'].includes(t)) bought = rest[++i];
      else if (/^\d{1,4}([.,]\d+)?$/.test(t) && qty === undefined) qty = F.toNum(t);
      else if (F.parseDate(t) !== undefined && exp === undefined) exp = t;
    }
    const inline = rest.length > 0 || Object.keys(o).length > 0;
    const p = await app.services.catalog.resolveProduct(ref, true);
    const onHand = (p.stock || []).reduce((a, l) => a + l.qty, 0);
    if (qty === undefined) qty = quick ? 1 : F.toNum(await app.ask(`Antal · ${p.name} (${num(onHand)} på lager)`, 1));
    if (!(qty > 0)) throw new Error('Antal skal være over 0');

    let expires;
    if (exp !== undefined) { expires = F.parseDate(exp); if (expires === undefined) throw new Error('Ugyldig udløbsdato: ' + exp); }
    else if (p.tracks_expiry) {
      const def = p.shelf_days ? (() => { const d = new Date(); d.setDate(d.getDate() + p.shelf_days); return F.iso(d); })() : '';
      for (;;) { expires = F.parseDate((await app.ask('Holdbar til (03/27, 1/3-27, +6m, - = ingen)', def)) || '-'); if (expires !== undefined) break; app.err('Datoen kunne ikke læses'); }
    } else expires = NONE;

    let purchased = bought ? F.parseDate(bought) : (quick || inline) ? F.today() : undefined;
    while (purchased === undefined) { purchased = F.parseDate(await app.ask('Indkøbsdato', 'i dag')); if (purchased === undefined) app.err('Datoen kunne ikke læses'); }
    if (purchased === NONE) purchased = F.today();

    let place = null;
    if (loc()) {
      const key = 'lastLoc.' + app.status.settings.household_id, last = store.get(key, '');
      if (where !== undefined) place = await loc().resolve(where);
      else if (quick || inline) place = loc().find(last);
      else place = await loc().ask('Hvor står det? (fx Skur/Hylde 2)', loc().find(last)?.path || '');
      store.set(key, place?.path || '');
    }
    await api('/lots', { method: 'POST', body: { product_id: p.id, qty, purchased, expires: expires === NONE ? null : expires, location_id: place?.id ?? null } });
    await app.refresh();
    app.ok(`+${num(qty)} ${p.name}${expires && expires !== NONE ? ' · ' + expires : ''}${place ? ' · ' + place.path : ''}`);
  }

  async function useFlow(args) {
    if (!args.length) args = [await app.ask('Stregkode, vare eller L-nummer')];
    const ref = args[0];
    let qty = args[1] ? F.toNum(args[1]) : undefined, body, name = ref;
    if (isLot([ref])) body = { lot_id: +ref.slice(1) };
    else { const p = await app.services.catalog.resolveProduct(ref, false); body = { product_id: p.id }; name = p.name; }
    if (qty === undefined) qty = F.toNum(await app.ask(`Hvor mange er brugt · ${name}`, 1));
    if (!(qty > 0)) throw new Error('Antal skal være over 0');
    const r = await api('/consume', { method: 'POST', body: { ...body, qty } });
    await app.refresh();
    if (r.short > 0) app.err(`Brugte ${num(qty - r.short)} — ${r.name} er nu opbrugt`); else app.ok(`−${num(qty)} ${r.name}`);
  }

  async function scanned(code) {
    if (mode === 'brug') return useFlow([code]);
    if (mode === 'info') {
      const r = await api('/lookup/' + code);
      if (r.source === 'local') return app.services.checklist?.showItem(r.product.item_id);
      return app.toast(r.source === 'off' ? 'Ikke på lager: ' + r.suggestion.name : 'Ukendt stregkode');
    }
    return addFlow([code], mode === 'hurtig');
  }
  app.onBarcode = (t) => (t.length === 1 ? scanned(t[0]) : addFlow(t));
  app.fallback = (line) => app.go('lager', { q: line });          // fritekst = søgning i lageret

  // ---------- kamera ----------
  /** add: scanningen kommer fra "Tilføj vare" og tilføjer altid, uanset den valgte scanningstilstand. */
  async function startCam(add = false) {
    stopCam();
    if (!window.isSecureContext || !navigator.mediaDevices) return app.err('Kameraet kræver HTTPS. Brug en stregkodescanner, eller kør appen bag en TLS-proxy.');
    let box = UI.$('#cam');
    if (!box) { box = document.createElement('div'); box.id = 'cam'; box.innerHTML = '<video playsinline muted></video>'; UI.$('#bar').appendChild(box); }
    const video = box.querySelector('video'); box.hidden = false;
    app.openCmd();
    const run = ++camRun, cancelled = () => run !== camRun;
    const done = (code) => { stopCam(); (add ? addFlow([code]) : scanned(code)).catch(app.handleErr).finally(app.idleCmd); };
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
      if (!cancelled()) app.toast('Hold stregkoden foran kameraet · tryk Luk for at stoppe');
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
  document.addEventListener('cmdclose', stopCam);

  // ---------- menu ----------
  app.tab(20, { view: 'lager', label: 'Lager', icon: 'box' });
  app.primaryAction({ action: 'tilfoj', label: 'Tilføj vare' });
  app.action('tilfoj', () => app.sheet(`<h2>Tilføj vare</h2><div class="choices">
    <button type="button" class="btn" data-act="tilfoj-scan">${UI.icon('scan')}Scan</button>
    <button type="button" class="btn alt" data-act="tilfoj-navn">${UI.icon('box')}Skriv navn</button></div>`));
  app.action('tilfoj-scan', () => { UI.closeSheet(); return app.run('scan tilføj'); });
  app.action('tilfoj-navn', () => { UI.closeSheet(); return app.run('tilføj'); });
  app.overview(40, (st) => {
    const l = (st.alerts || []).slice(0, 4);
    return l.length ? `<div class="wide-only">${UI.section('Udløber først', l.map((x) => lotRow(x)).join(''))}</div>` : '';
  }, 1);

  // ---------- oversigt og visninger ----------
  app.on('status', (st) => {
    const n = st.counts.expired + st.counts.critical;
    document.title = (n ? `(${n}) ` : '') + 'Stabbur';
    UI.$('#modechip').textContent = 'scan: ' + mode;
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
      <div class="card">${l.length ? l.map((x) => lotRow(x)).join('') : UI.empty('Intet udløber inden for perioden')}</div>
`;
  }, { tab: 'oversigt' });

  // ---------- kommandoer ----------
  app.command('tilføj', { aliases: ['t', 'add', '+'], help: 'Tilføj vare: t <stregkode|navn> [antal] [dato] [@sted]', run: (a) => addFlow(a) });
  app.command('brug', { aliases: ['b', 'use', '-'], help: 'Brug vare: b <stregkode|navn|L12> [antal]', run: useFlow });
  app.command('lager', { aliases: ['vis', 'ls', 'v'], help: 'Hele lageret, eller søg: lager <tekst>', run: async (a) => app.go('lager', { q: a.join(' ') }) });
  app.command('udløb', { aliases: ['u', 'exp'], help: 'Udløber snart: udløb [dage]', run: async (a) => app.go('udløb', { lim: a[0] ? +a[0] : undefined }) });
  app.command('scan', { aliases: ['kamera'], help: 'Start kamerascanner (kræver HTTPS)', run: (a) => startCam(a[0] === 'tilføj') });
  app.command('stop', { help: 'Stop kamera', run: async () => stopCam() });
  app.command('tilstand', { aliases: ['mode'], help: 'Hvad en scanning gør: tilføj | hurtig | brug | info', run: async (args) => {
    const m = { tilføj: 'tilføj', add: 'tilføj', hurtig: 'hurtig', brug: 'brug', use: 'brug', info: 'info' }[(args[0] || '').toLowerCase()];
    if (!m) return app.toast(`Scanning: ${mode}. Vælg tilføj, hurtig, brug eller info`);
    mode = m; store.set('mode', mode); UI.$('#modechip').textContent = 'scan: ' + mode; app.ok('Scanning → ' + mode);
  } });
  app.command('ret', { match: isLot, help: 'ret L12 antal= udløb= købt= lok= note=', run: async (args) => {
    const [o, rest] = F.kv(args); const body = {};
    if (o.antal) body.qty = F.toNum(o.antal);
    for (const [k, f] of [['udløb', 'expires'], ['købt', 'purchased']]) if (o[k] !== undefined) {
      const d = F.parseDate(o[k]); if (d === undefined) throw new Error('Ugyldig dato: ' + o[k]); body[f] = d === NONE ? null : d;
    }
    if ((o.lok ?? o.sted) !== undefined) {
      if (!loc()) throw new Error('Placeringer er slået fra');
      body.location_id = (await loc().resolve(o.lok ?? o.sted))?.id ?? null;
    }
    if (o.note !== undefined) body.note = o.note;
    if (!Object.keys(body).length) throw new Error('ret L12 antal=… udløb=… købt=… lok=… note=…');
    await api('/lots/' + rest[0].slice(1), { method: 'PATCH', body });
    UI.closeSheet(); await app.refresh(); app.ok(rest[0].toUpperCase() + ' opdateret');
  } });
  app.command('slet', { match: isLot, help: 'slet L12', run: async (args) => {
    if ((await app.ask(`Slet ${args[0].toUpperCase()}? Skriv ja`, 'nej')).toLowerCase() !== 'ja') return app.toast('Ikke slettet');
    await api('/lots/' + args[0].slice(1), { method: 'DELETE' });
    UI.closeSheet(); await app.refresh(); app.ok(args[0].toUpperCase() + ' slettet');
  } });
  app.command('flyt', { match: isLot, aliases: ['move'], help: 'flyt L12 <placering> · flyt L12 hus=<husstand> [placering]', run: async (args) => {
    const [o, rest] = F.kv(args); const ref = rest[0];
    if (o.hus !== undefined) {
      const hs = await api('/households'), h = app.services.households.find(hs, o.hus);
      if (!h) throw new Error('Ukendt husstand: ' + o.hus);
      await api('/lots/' + ref.slice(1), { method: 'PATCH', body: { household_id: h.id } });
      let msg = `${ref.toUpperCase()} → ${h.name}`;
      if (rest.length > 1 && loc()) {                 // placering i den anden husstand: skift midlertidigt
        const cur = app.status.settings.household_id;
        await api(`/households/${h.id}/select`, { method: 'POST' });
        try {
          app.status.locations = await api('/locations');
          const t = await loc().resolve(rest.slice(1).join(' '));
          await api('/lots/' + ref.slice(1), { method: 'PATCH', body: { location_id: t?.id ?? null } });
          if (t) msg += ' › ' + t.path;
        } finally { await api(`/households/${cur}/select`, { method: 'POST' }); }
      }
      await app.refresh(); return app.ok(msg);
    }
    if (!loc()) throw new Error('Placeringer er slået fra');
    const t = await loc().resolve(rest.length > 1 ? rest.slice(1).join(' ') : await app.ask('Flyt til', '', loc().options()));
    await api('/lots/' + ref.slice(1), { method: 'PATCH', body: { location_id: t?.id ?? null } });
    await app.refresh(); app.ok(`${ref.toUpperCase()} → ${t ? t.path : 'ingen placering'}`);
  } });

  app.settingAlias('varsel', 'warn_days'); app.settingAlias('kritisk', 'crit_days');
  app.settings(30, (st) => UI.section('Varsler og scanning',
    UI.fillRow('Varsel før udløb', st.settings.warn_days + ' dage', 'sæt varsel ', 'Gælder alle husstande') +
    UI.fillRow('Kritisk før udløb', st.settings.crit_days + ' dage', 'sæt kritisk ') +
    UI.fillRow('Scanning gør', mode, 'tilstand ', 'tilføj · hurtig · brug · info')));
}

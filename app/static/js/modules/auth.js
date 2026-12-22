// Login, første opsætning, konto og brugeradministration.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc } = F;
  const { $ } = UI;

  function showAuth(setup) {
    UI.closeSheet(); app.cancelAsk(); app.emit('logout');
    $('#bar').hidden = true; $('#who').textContent = '';
    $('#sub').textContent = setup ? 'Første gang: opret administrator' : 'Log ind for at fortsætte';
    document.title = 'Stabbur';
    $('#view').innerHTML = `<form id="auth" class="card auth" autocomplete="on">
        <h3>${setup ? 'Opret den første bruger' : 'Log ind'}</h3>
        <p class="sec">${setup ? 'Denne bruger bliver administrator og kan oprette flere brugere under Indstillinger.' : 'Brug dit brugernavn og din adgangskode.'}</p>
        <label>Brugernavn<input id="au" name="username" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
        <label>Adgangskode<input id="ap" name="password" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required minlength="${setup ? 8 : 1}"></label>
        ${setup ? '<label>Gentag adgangskode<input id="ap2" type="password" autocomplete="new-password" required></label>' : ''}
        <p id="aerr" class="c-bad" hidden></p>
        <p class="foot">Tryk Enter for at ${setup ? 'oprette' : 'logge ind'}.</p>
      </form>`;
    const f = $('#auth');
    $('#au').focus();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const u = $('#au').value.trim(), p = $('#ap').value, ae = $('#aerr');
      ae.hidden = true;
      try {
        if (setup) {
          if (p.length < 8) throw new Error('Adgangskoden skal være mindst 8 tegn');
          if (p !== $('#ap2').value) throw new Error('Adgangskoderne er ikke ens');
        }
        await api(setup ? '/auth/setup' : '/auth/login', { method: 'POST', body: { username: u, password: p } });
        await app.boot();
      } catch (x) { if (!(x instanceof app.Abort)) { ae.textContent = x.message; ae.hidden = false; $('#ap').select(); } }
    });
    // Enter går til næste felt og sender fra det sidste (formularen har ingen knap)
    f.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const next = { au: '#ap', ap: setup ? '#ap2' : null }[e.target.id];
      if (next && !(e.target.id === 'au' && !$('#au').value)) $(next).focus(); else if (!next) f.requestSubmit();
    });
  }
  app.showAuth = showAuth;

  app.boot = async () => {
    let st;
    try { st = await api('/auth/state'); } catch (e) { $('#sub').textContent = 'Ingen forbindelse: ' + e.message; return; }
    if (!st.user) return showAuth(st.setup_needed);
    app.me = st.user;
    $('#bar').hidden = false;
    $('#who').textContent = app.me.username;
    app.screen = { v: 'oversigt' };
    await app.emit('login', app.me);
    await app.refresh();
  };

  async function newPassword(label) {
    const a = await app.ask(label, '', null, true);
    if (a.length < 8) throw new Error('Adgangskoden skal være mindst 8 tegn');
    const b = await app.ask('Gentag adgangskoden', '', null, true);
    if (a !== b) throw new Error('Adgangskoderne er ikke ens');
    return a;
  }
  const confirm = async (q) => (await app.ask(q + ' Skriv ja', 'nej')).toLowerCase() === 'ja';
  const rerender = () => (app.screen.v === 'indstillinger' ? app.render() : null);

  app.command('log ud', { aliases: ['logud', 'logout'], help: 'Log ud', run: async () => {
    await api('/auth/logout', { method: 'POST' });
    app.me = null; app.status = null; showAuth(false);
  } });

  app.command('adgangskode', { aliases: ['password', 'kode'], help: 'Skift din adgangskode', run: async () => {
    const old = await app.ask('Nuværende adgangskode', '', null, true);
    const pw = await newPassword('Ny adgangskode');
    await api('/auth/password', { method: 'POST', body: { old, new: pw } });
    app.ok('Adgangskoden er skiftet · andre enheder er logget ud');
  } });

  app.command('bruger', { aliases: ['user'], help: 'bruger ny <navn> [admin] | ret <navn> rolle= navn= adgangskode | slet <navn>', run: async (args) => {
    const [o, rest] = F.kv(args); const sub = (rest[0] || 'liste').toLowerCase(), name = rest[1];
    if (app.me?.role !== 'admin') throw new Error('Kun administratorer kan styre brugere');
    const users = await api('/users');
    const find = () => { const u = users.find((x) => x.username.toLowerCase() === (name || '').toLowerCase()); if (!u) throw new Error('Ukendt bruger: ' + (name || '')); return u; };
    if (sub === 'liste' || sub === 'ls') return app.go('indstillinger');
    if (sub === 'ny') {
      if (!name) throw new Error('bruger ny <navn> [admin]');
      const role = rest[2] === 'admin' || o.rolle === 'admin' ? 'admin' : 'medlem';
      await api('/users', { method: 'POST', body: { username: name, password: await newPassword(`Adgangskode til ${name}`), role } });
      await rerender(); return app.ok(`Bruger oprettet: ${name} (${role})`);
    }
    if (sub === 'ret') {
      const u = find(), body = {};
      if (o.rolle) body.role = o.rolle;
      if (o.navn) body.username = o.navn;
      if (rest.includes('adgangskode') || o.adgangskode !== undefined) body.password = await newPassword(`Ny adgangskode til ${u.username}`);
      if (!Object.keys(body).length) throw new Error('bruger ret <navn> rolle=admin|medlem navn=… adgangskode');
      await api('/users/' + u.id, { method: 'PATCH', body });
      if (u.id === app.me.id) Object.assign(app.me, body.role ? { role: body.role } : {}, body.username ? { username: body.username } : {});
      await rerender(); return app.ok(`${u.username} opdateret${body.password ? ' · logget ud alle steder' : ''}`);
    }
    if (sub === 'slet') {
      const u = find();
      if (!(await confirm(`Slet brugeren ${u.username}?`))) return app.toast('Ikke slettet');
      await api('/users/' + u.id, { method: 'DELETE' });
      await rerender(); return app.ok('Bruger slettet: ' + u.username);
    }
    throw new Error('bruger liste | ny | ret | slet');
  } });

  app.settings(80, () => UI.section('Konto',
    UI.fillRow('Skift adgangskode', '', 'adgangskode') + UI.fillRow('Log ud', '', 'log ud'),
    `${esc(app.me?.username || '')} · ${esc(app.me?.role || '')}`));

  app.settings(85, async () => {
    if (app.me?.role !== 'admin') return '';
    const users = await api('/users');
    return UI.section('Brugere',
      users.map((u) => UI.fillRow(u.username, u.role, `bruger ret ${u.username} `, u.last_login ? 'Sidst logget ind ' + u.last_login.slice(0, 16) : 'Aldrig logget ind')).join('') +
      UI.fillRow('Ny bruger', '', 'bruger ny ', 'bruger ny <navn> [admin]'),
      users.length, `Tryk på en bruger: ${UI.kbd('rolle=admin')}, ${UI.kbd('adgangskode')}, ${UI.kbd('navn=…')} eller ${UI.kbd('bruger slet <navn>')}.`);
  });
}

// Login, første opsætning, konto og brugeradministration.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc } = F;
  const { $ } = UI;

  function showAuth(setup) {
    UI.closeSheet(); app.emit('logout');
    document.body.classList.add('anon');
    $('#nav').hidden = true; $('#who').hidden = true;
    $('#title').textContent = 'Stabbur';
    $('#sub').textContent = '';
    document.title = 'Stabbur';
    $('#view').innerHTML = `<form id="auth" class="auth" autocomplete="on">
        ${setup ? '<p class="sec">Opret den første bruger. Den bliver administrator.</p>' : ''}
        <div class="card fields">
          <input id="au" name="username" aria-label="Brugernavn" placeholder="Brugernavn" autocomplete="username" autocapitalize="off" spellcheck="false" required>
          <input id="ap" name="password" type="password" aria-label="Adgangskode" placeholder="Adgangskode" autocomplete="${setup ? 'new-password' : 'current-password'}" required minlength="${setup ? 8 : 1}">
          ${setup ? '<input id="ap2" type="password" aria-label="Gentag adgangskode" placeholder="Gentag adgangskode" autocomplete="new-password" required>' : ''}
        </div>
        <p id="aerr" class="c-bad" role="alert" hidden></p>
        <button type="submit" class="btn">${setup ? 'Opret bruger' : 'Log ind'}</button>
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
    // Enter går til næste felt og sender fra det sidste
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
    document.body.classList.remove('anon');
    $('#who').hidden = false;
    app.screen = { v: 'oversigt' };
    await app.emit('login', app.me);
    await app.refresh();
  };

  const pwFields = (label) => [{ name: 'pw', label, type: 'password' }, { name: 'pw2', label: 'Gentag', type: 'password' }];
  function checkPassword(v) {
    if (v.pw.length < 8) throw new Error('Adgangskoden skal være mindst 8 tegn');
    if (v.pw !== v.pw2) throw new Error('Adgangskoderne er ikke ens');
    return v.pw;
  }
  const ROLES = [['medlem', 'Medlem'], ['admin', 'Administrator']];
  const rerender = () => (app.screen.v === 'indstillinger' ? app.render() : null);
  let users = [];

  app.action('adgangskode', () => app.form({ title: 'Skift adgangskode', fields: [{ name: 'old', label: 'Nuværende', type: 'password' }, ...pwFields('Ny')], onSubmit: async (v) => {
    await api('/auth/password', { method: 'POST', body: { old: v.old, new: checkPassword(v) } });
    app.ok('Adgangskoden er skiftet · andre enheder er logget ud');
  } }));
  app.action('logud', async () => {
    await api('/auth/logout', { method: 'POST' });
    app.me = null; app.status = null; showAuth(false);
  });

  app.action('bruger-ny', () => app.form({ title: 'Ny bruger', submit: 'Opret', fields: [{ name: 'username', label: 'Brugernavn' }, { name: 'role', label: 'Rolle', type: 'select', options: ROLES, value: 'medlem' }, ...pwFields('Adgangskode')], onSubmit: async (v) => {
    await api('/users', { method: 'POST', body: { username: v.username, role: v.role, password: checkPassword(v) } });
    await rerender(); app.ok('Bruger oprettet: ' + v.username);
  } }));
  app.action('bruger', (el) => {
    const u = users.find((x) => x.id === +el.dataset.id); if (!u) return;
    app.menu(u.username, [
      ['Ret', () => app.form({ title: u.username, fields: [{ name: 'username', label: 'Brugernavn', value: u.username }, { name: 'role', label: 'Rolle', type: 'select', options: ROLES, value: u.role }, ...pwFields('Ny adgangskode (valgfri)')], onSubmit: async (v) => {
        const body = {};
        if (v.username !== u.username) body.username = v.username;
        if (v.role !== u.role) body.role = v.role;
        if (v.pw || v.pw2) body.password = checkPassword(v);
        if (!Object.keys(body).length) return;
        await api('/users/' + u.id, { method: 'PATCH', body });
        if (u.id === app.me.id) Object.assign(app.me, body.role ? { role: body.role } : {}, body.username ? { username: body.username } : {});
        await rerender(); app.ok(`${v.username} opdateret${body.password ? ' · logget ud alle steder' : ''}`);
      } })],
      ['Slet bruger', () => app.form({ title: `Slet ${u.username}?`, submit: 'Slet', danger: true, onSubmit: async () => {
        await api('/users/' + u.id, { method: 'DELETE' });
        await rerender(); app.ok('Bruger slettet: ' + u.username);
      } }), 'c-bad'],
    ]);
  });

  app.dataRow(90, () => UI.row('Skift adgangskode', { act: 'adgangskode' }) + UI.row('Log ud', { act: 'logud', sub: app.me?.username || '', cls: 'c-bad' }));

  app.settings(85, async () => {
    if (app.me?.role !== 'admin') return '';
    users = await api('/users');
    return UI.section('Brugere',
      users.map((u) => UI.row(u.username, { value: u.role, sub: u.last_login ? 'Sidst logget ind ' + u.last_login.slice(0, 16) : 'Aldrig logget ind', act: 'bruger', data: { id: u.id } })).join('') +
      UI.row('Ny bruger', { act: 'bruger-ny' }), users.length);
  });
}

// Historik: hvem gjorde hvad, i hvilken husstand.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc } = F;
  app.action('log', async () => {
    const l = await api('/log?limit=100');
    app.sheet(`<h2>Historik</h2><div class="card">${l.length ? l.map((x) => `<div class="row"><div class="t"><div class="n">${esc(x.text)}</div>
      <div class="s">${esc([x.ts, x.kind, x.username, x.household].filter(Boolean).join(' · '))}</div></div></div>`).join('') : UI.empty('Ingen hændelser')}</div>`);
  });
  app.dataRow(40, () => UI.row('Historik', { act: 'log' }));
}

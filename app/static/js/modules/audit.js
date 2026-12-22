// Historik: hvad der er lagt på lager og taget af, dag for dag.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc } = F;
  const KIND = { add: 'Tilføjet', use: 'Brugt', delete: 'Slettet', qty: 'Antal rettet' };
  const dayName = (iso) => {
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    if (iso === F.today()) return 'I dag';
    if (iso === F.iso(yesterday)) return 'I går';
    return new Date(iso + 'T12:00').toLocaleDateString('da-DK', { day: 'numeric', month: 'long', year: 'numeric' });
  };
  const row = (x) => `<div class="row"><div class="t"><div class="n">${esc(x.text)}</div>
    <div class="s">${esc([KIND[x.kind], x.ts.slice(11, 16), x.username].filter(Boolean).join(' · '))}</div></div></div>`;

  app.action('log', async () => {
    const list = await api('/log?stock=true&limit=200');
    const days = [...new Set(list.map((x) => x.ts.slice(0, 10)))];
    app.sheet('<h2>Historik</h2>' + (list.length
      ? days.map((d) => UI.section(dayName(d), list.filter((x) => x.ts.startsWith(d)).map(row).join(''))).join('')
      : `<div class="card">${UI.empty('Intet tilføjet eller slettet endnu')}</div>`));
  });
  app.dataRow(16, () => UI.row('Historik', { act: 'log', sub: 'Tilføjet og slettet' }));
}

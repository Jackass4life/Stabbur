// Eksport (JSON fra alle moduler) og backup af hele databasen.
export default function register(app) {
  const { UI } = app;
  app.action('eksport', (el) => { location.href = '/api/' + (el.dataset.kind === 'db' ? 'backup' : 'export'); });
  app.dataRow(50, () => app.me?.role !== 'admin' ? '' : UI.row('Eksportér JSON', { act: 'eksport', data: { kind: 'json' } }) + UI.row('Backup af database', { act: 'eksport', data: { kind: 'db' } }));
}

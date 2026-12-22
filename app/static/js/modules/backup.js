// Eksport (JSON fra alle moduler) og backup af hele databasen.
export default function register(app) {
  const { UI } = app;
  app.command('eksport', { aliases: ['export', 'backup'], help: 'Download: eksport json | eksport db', run: async (a) => {
    if (app.me?.role !== 'admin') throw new Error('Kun administratorer kan eksportere og tage backup');
    location.href = '/api/' + (a[0] === 'db' ? 'backup' : 'export');
  } });
  app.dataRow(50, () => app.me?.role !== 'admin' ? '' : UI.fillRow('Eksportér JSON', '', 'eksport json') + UI.fillRow('Backup af database', '', 'eksport db'));
}

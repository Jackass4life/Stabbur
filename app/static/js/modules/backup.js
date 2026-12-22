// Eksport (JSON fra alle moduler) og backup af hele databasen.
export default function register(app) {
  const { UI } = app;
  app.command('eksport', { aliases: ['export', 'backup'], help: 'Download: eksport json | eksport db', run: async (a) => {
    location.href = '/api/' + (a[0] === 'db' ? 'backup' : 'export');
  } });
  app.dataRow(50, () => UI.fillRow('Eksportér JSON', '', 'eksport json') + UI.fillRow('Backup af database', '', 'eksport db'));
}

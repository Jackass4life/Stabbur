// SKABELON for frontenden af et modul. Hører sammen med app/modules/_template/.
// Et modul eksporterer én funktion, der får `app` og registrerer sig. Det importerer aldrig andre moduler;
// brug app.services.<navn>?.funktion() for valgfrit samarbejde.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc } = F;
  let notes = [];

  // En visning: app.go('noter')
  app.view('noter', async () => {
    notes = await api('/notes');
    return UI.back('Mere', 'mere') + UI.section('Noter', notes.map((n) => UI.row(n.text, { act: 'note', data: { id: n.id } })).join('') +
      UI.row('Ny note', { act: 'note-ny' }), esc(notes.length));
  }, { tab: 'mere' });

  app.action('note-ny', () => app.form({ title: 'Ny note', fields: [{ name: 'text', label: 'Tekst' }], onSubmit: async (v) => {
    await api('/notes', { method: 'POST', body: v }); await app.refresh(); app.ok('Note gemt');
  } }));
  app.action('note', (el) => app.form({ title: 'Slet noten?', submit: 'Slet', danger: true, onSubmit: async () => {
    await api('/notes/' + el.dataset.id, { method: 'DELETE' }); await app.refresh(); app.ok('Note slettet');
  } }));

  // En række under Mere
  app.dataRow(60, () => UI.goRow('Noter', 'box', '#636366', 'noter'));
}

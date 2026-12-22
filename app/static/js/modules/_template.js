// SKABELON for frontenden af et modul. Hører sammen med app/modules/_template/.
// Et modul eksporterer én funktion, der får `app` og registrerer sig. Det importerer aldrig andre moduler;
// brug app.services.<navn>?.funktion() for valgfrit samarbejde.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc } = F;

  // Et kort på oversigten (order bestemmer placeringen: 10 ring, 15 lager, 30 indkøb, 40 tjekliste, 80 placeringer, 95 bund)
  app.overview(50, (st) => (st.notes?.length
    ? UI.section('Noter', st.notes.map((n) => `<div class="row" data-fill="note slet ${n.id}"><div class="t"><div class="n">${esc(n.text)}</div></div></div>`).join(''))
    : ''));

  // En visning: app.go('noter')
  app.view('noter', async () => {
    const notes = await api('/notes');
    return UI.back() + UI.section('Noter', notes.length ? notes.map((n) => `<div class="row"><div class="t"><div class="n">${esc(n.text)}</div><div class="s">${esc(n.created_at)}</div></div></div>`).join('') : UI.empty('Ingen noter'));
  });

  // Kommandoer: note <tekst> · note slet <id> · noter
  app.command('noter', { help: 'Vis alle noter', run: async () => app.go('noter') });
  app.command('note', { match: (a) => a[0] === 'slet', help: 'note slet <id>', run: async (a) => {
    await api('/notes/' + a[1], { method: 'DELETE' }); await app.refresh(); app.ok('Note slettet');
  } });
  app.command('note', { help: 'note <tekst>', run: async (a) => {
    await api('/notes', { method: 'POST', body: { text: a.join(' ') } }); await app.refresh(); app.ok('Note gemt');
  } });

  // En række under Indstillinger → Data
  app.dataRow(60, () => UI.fillRow('Noter', '', 'noter'));
}

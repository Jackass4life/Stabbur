// Nødprint: hent PDF, og mind om det, når det trykte ikke længere passer.
export default function register(app) {
  const { api, F, UI } = app;
  const { esc, plural } = F;

  const changes = (p) => [p.added && plural(p.added, 'nyt parti', 'nye partier'), p.removed && `${p.removed} brugt eller slettet`,
    p.changed && `${p.changed} ændret`].filter(Boolean).join(', ');
  const age = (d) => d === 0 ? 'i dag' : d === 1 ? 'i går' : `for ${d} dage siden`;

  async function download() {
    const r = await fetch('/api/printout', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'stabbur' } });
    if (!r.ok) throw new Error('PDF kunne ikke laves (' + r.status + ')');
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: /filename="([^"]+)"/.exec(r.headers.get('content-disposition'))?.[1] || 'stabbur.pdf' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    await app.refresh(); app.ok('PDF hentet. Print den, og læg den frem');
  }
  app.action('printout', download);
  app.command('print', { aliases: ['pdf', 'udskriv'], help: 'Hent PDF af lageret til print', run: download });

  app.overview(12, (st) => {
    const p = st.printout; if (!p) return '';
    const button = (label, sub, cls = '') => `<section class="grp"><div class="card"><div class="row" data-act="printout"><div class="t"><div class="n ${cls}">${esc(label)}</div>
      <div class="s">${esc(sub)}</div></div><div class="r">Hent PDF ›</div></div></div></section>`;
    if (!p.printed_at) return p.outdated ? button('Du har intet nødprint', 'Uden strøm og net er papiret det eneste, du har', 'c-crit') : '';
    const what = changes(p);
    if (p.outdated) return button('Dit print er forældet', `Printet ${age(p.days)}. Siden da: ${what}`, 'c-crit');
    return button('Nødprint', `Printet ${age(p.days)}${what ? ' · siden da: ' + what : ' · passer stadig'}`);
  });

  app.settingAlias('printdage', 'print_days'); app.settingAlias('printændringer', 'print_changes');
  app.settings(35, (st) => UI.section('Nødprint',
    UI.fillRow('Forældet efter', st.settings.print_days + ' dage', 'sæt printdage ', 'Kun hvis lageret er ændret') +
    UI.fillRow('Forældet ved', st.settings.print_changes + ' ændringer', 'sæt printændringer ', 'Uanset alder')));
}

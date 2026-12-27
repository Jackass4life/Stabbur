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

  const card = (sub, cls = '') => `<div class="card printc"><span class="badge" style="background:#8e8e93">${UI.icon('pdf')}</span>
    <span class="t"><span class="n">Nødprint</span><span class="s ${cls}">${esc(sub)}</span></span><button type="button" class="pillbtn" data-act="printout">Print</button></div>`;
  app.overview(12, (st) => {
    const p = st.printout; if (!p) return '';
    if (!p.printed_at) return card('Aldrig printet', p.outdated ? 'c-crit' : '');
    if (p.outdated) return card(changes(p) || `Printet ${age(p.days)}`, 'c-crit');
    return card(`Printet ${age(p.days)}`);
  });
  app.dataRow(15, () => `<button type="button" class="row" data-act="printout"><span class="badge" style="background:#8e8e93">${UI.icon('pdf')}</span><span class="t"><span class="n">Nødprint (PDF)</span></span><span class="r">›</span></button>`);

  app.settings(35, (st) => UI.section('Nødprint',
    UI.row('Forældet efter', { value: st.settings.print_days + ' dage', sub: 'Kun hvis lageret er ændret', act: 'set-print', data: { key: 'age' } }) +
    UI.row('Forældet ved', { value: st.settings.print_changes + ' ændringer', sub: 'Uanset alder', act: 'set-print', data: { key: 'changes' } })));
  app.action('set-print', () => app.editSettings('Nødprint', [{ name: 'print_days', label: 'Dage' }, { name: 'print_changes', label: 'Ændringer' }]));
}

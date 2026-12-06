// ---------- templates gallery ----------
const G = { cat: 'All', data: null };
async function openGallery() {
  if (!G.data) G.data = await window.cd.templatesList();
  $('#gallery').hidden = false; renderGallery();
}
const closeGallery = () => { $('#gallery').hidden = true; focusInput(); };
const SKIP_RULE = /Never send|Treat web|Be honest about what you do not/;
function renderGallery() {
  const card = $('#gallery .addons-card'); card.textContent = '';
  const cats = ['All', ...G.data.categories];
  const grid = h('div', { class: 'g-grid' });
  const draw = () => {
    grid.textContent = '';
    G.data.items.filter((t) => G.cat === 'All' || t.category === G.cat).forEach((t, i) => {
      const has = S.agents.some((a) => a.name === t.name);
      const btn = h('button', { class: 'pill' + (has ? ' ghost' : '') }, has ? 'Add another' : 'Add');
      const act = h('div', { class: 'g-act' }, btn);
      btn.onclick = async () => {
        btn.disabled = true;
        const r = await window.cd.templatesAdd(t.id);
        if (r && r.error) { btn.disabled = false; return toast(r.error); }
        await refreshAgents(); act.textContent = '';
        act.append(h('span', { style: 'color:var(--good)' }, '✓ Added'), h('button', { class: 'pill ghost', onclick: () => { closeGallery(); selectAgent(r.id); } }, 'Open'));
      };
      const points = t.instructions.split('\n').filter((l) => l.startsWith('- ') && !SKIP_RULE.test(l)).slice(0, 4);
      grid.append(h('div', { class: 'g-card', style: `animation-delay:${Math.min(i, 8) * 30}ms` },
        h('div', { class: 'g-top' }, avatar({ name: t.name, icon: t.icon, color: t.color }), h('b', {}, t.name)),
        h('p', {}, t.blurb),
        h('details', {}, h('summary', {}, 'What it does'), h('div', {}, points.map((l) => h('div', {}, '• ' + l.slice(2))))),
        (t.skills || []).length ? h('div', { class: 'g-skills', title: t.skills.map((x) => x.label + ': ' + x.about).join('\n') }, h('span', {}, 'Skills included'), t.skills.map((x) => h('i', {}, x.label))) : null,
        act));
    });
  };
  const chips = h('div', { class: 'g-cats' }, cats.map((c) => h('button', { class: c === G.cat ? 'on' : '', onclick: (e) => { G.cat = c; $$('.g-cats button', card).forEach((b) => b.classList.toggle('on', b === e.currentTarget)); draw(); } }, c)));
  card.append(h('div', { class: 'addons-head' }, h('h2', {}, 'Agent templates'), h('button', { class: 'icon-btn', title: 'Close', onclick: closeGallery }, '✕')),
    h('p', { class: 'ap-note', style: 'margin:0 0 6px' }, 'Ready-made agents. Add one and it appears in your sidebar. You can change its guidelines any time.'), chips, grid);
  draw();
}
$('#btn-gallery').onclick = openGallery;
$('#gallery').addEventListener('mousedown', (e) => { if (e.target === $('#gallery')) closeGallery(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#gallery').hidden) { e.preventDefault(); closeGallery(); } });

'use strict';
// The screen around the drawing board: tools, predicted signals, and the step to a spectrum in the figure.
const Sketch = (() => {
  let tables = null, result = null, busy = 0, problem = null, invented = false;
  const board = Board.create($('board'), { change, label: (n) => t('boardAlt', { n }) });
  const atomsText = (r) => Predict.numbers(result, r.atoms).join(', '), title = () => $('molName').value.trim() || t('molNone');

  // Benzocaine, the substance of the invented measurements.
  function benzocaine() {
    const mol = { atoms: [], bonds: [] };
    Board.ring(mol, 6, true, { atom: -1, x: 0, y: 0 });
    const on = (i, el, n = 1) => { const a = Board.freeAngle(mol, i), p = mol.atoms[i]; mol.atoms.push({ x: p.x + Math.cos(a), y: p.y + Math.sin(a), el, q: 0 }); mol.bonds.push({ a: i, b: mol.atoms.length - 1, n }); return mol.atoms.length - 1; };
    on(3, 'N');
    const c = on(0, 'C'), o = on(c, 'O');
    on(c, 'O', 2);
    on(on(o, 'C'), 'C');
    return mol;
  }
  async function change(mol) {
    if (!invented) seal(); // from now on the browser makes no connection
    const mine = ++busy;
    if (!mol.atoms.length) result = null;
    else {
      tables ??= await Predict.load();
      if (mine !== busy) return; // the drawing changed again
      result = Predict.run(mol, tables);
    }
    show();
  }
  function open(text, name) {
    const mol = Molecule.parse(text);
    if (!mol || mol.atoms.length > Board.MAX) return mol ? 'errMolLarge' : 'errMol';
    problem = null; invented = false;
    $('molName').value = name.slice(0, 80);
    toggle(true); board.load(mol);
    return null;
  }
  function toggle(on) { $('sketch').hidden = !on; render(); }

  function show() {
    const drawn = board.mol.atoms.length > 0;
    for (const b of $('boardTools').querySelectorAll('button')) b.ariaPressed = String(b.dataset.tool === board.tool && (b.dataset.tool !== 'draw' || b.dataset.el === board.element));
    $('boardHint').textContent = t(`board_${board.tool}`);
    $('undo').disabled = !board.canUndo;
    for (const id of ['wipe', 'molSave', 'molPicture']) $(id).disabled = !drawn;
    for (const [id, n] of [['putH', '1H'], ['putC', '13C']]) $(id).disabled = !result?.rows.some((r) => r.nucleus === n && r.ppm !== null) || result.over.length > 0;
    $('predicted').hidden = !drawn || !result;
    const notes = problem ? [t(problem)] : [];
    if (result) {
      const list = (atoms) => Predict.numbers(result, atoms).join(', ');
      if (result.over.length) notes.push(t('noteOver', { atoms: list(result.over) }));
      if (result.loose.length) notes.push(t('noteLoose', { atoms: list(result.loose) }));
      if (result.fluorine || result.phosphorus) notes.push(t('noteFluorine'));
      if (result.rows.some((r) => r.ppm === null)) notes.push(t('noteUnknown'));
      for (const [id, n] of [['predH', '1H'], ['predC', '13C']]) $(id).replaceChildren(...result.rows.filter((r) => r.nucleus === n).map((r) => {
        const digits = n === '1H' ? 2 : 1, cell = (s, c = '') => el('td', { className: c }, s), kind = r.carbonH > 1 ? `CH${'₂₃₄'[r.carbonH - 2]}` : r.carbonH ? 'CH' : 'C';
        const pin = el('button', { type: 'button', className: 'mini', ariaLabel: t('markAtoms', { atoms: atomsText(r) }), onfocus: () => board.mark(r.atoms), onblur: () => board.mark([]) }, atomsText(r));
        const row = el('tr', { onpointerenter: () => board.mark(r.atoms), onpointerleave: () => board.mark([]) }, cell(pin), cell(r.ppm === null ? '?' : plain(r.ppm, digits), 'n'), cell(r.ppm === null ? '' : `± ${plain(r.error, digits)}`, 'n'),
          ...(n === '1H' ? [cell(`${r.H}H`, 'n'), cell(r.name), cell(r.J.map((j) => num(j, 1)).join(lang === 'nl' ? '; ' : ', '), 'n')] : [cell(kind), cell(String(r.atoms.length), 'n')]), cell(r.step < 0 ? '' : String(Math.ceil(r.step / 2)), 'n'));
        if (r.step >= 0 && r.step < 3) row.className = 'weak';
        return row;
      }));
    }
    $('boardNotes').replaceChildren(...notes.map((n) => el('li', {}, n)));
  }
  function screen() { // after a change of language, and after the panel opens or closes
    $('sketchToggle').ariaExpanded = String(!$('sketch').hidden);
    if (!$('sketch').hidden) { board.draw(); show(); }
  }
  // The frequency of a hydrogen measurement that is open, else what is filled in.
  function frequency() { const v = Kit.number($('predMHz').value); if (v >= 20 && v <= 1500) { $('predMHz').removeAttribute('aria-invalid'); return v; } $('predMHz').setAttribute('aria-invalid', 'true'); return null; }
  function toFigure(nucleus) {
    const own = items.find((i) => i.d.nucleus === nucleus && !i.d.predicted), typed = frequency();
    if (typed === null) return;
    const obs = own?.d.obs ?? (nucleus === '1H' ? typed : typed * 0.2514502), old = items.findIndex((i) => i.d.predicted && i.d.nucleus === nucleus); // ratio of the frequencies of 13C and 1H (IUPAC 2008)
    if (old >= 0) items.splice(old, 1);
    messages = [];
    put([Predict.spectrum(result, nucleus, obs, t('predictedName', { name: title() }))], []);
    said = null;
    render();
    $('work').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  for (const [tool, e, text] of [...Board.ELEMENTS.map((e) => ['draw', e, e]), ['benzene', '', '⌬'], ['ring6', '', '⬡'], ['ring5', '', '⬠'], ['plus', '', '+'], ['minus', '', '−'], ['erase', '', '✕']])
    $('boardTools').append(el('button', { type: 'button', onclick: () => { if (e) board.element = e; else board.tool = tool; show(); } }, text)), Object.assign($('boardTools').lastChild.dataset, { tool, el: e });
  $('sketchToggle').onclick = () => toggle($('sketch').hidden);
  $('sketchStart').onclick = () => toggle(true);
  $('sketchClose').onclick = () => { toggle(false); $('sketchToggle').focus(); };
  $('undo').onclick = () => board.undo();
  $('wipe').onclick = () => { problem = null; board.wipe(); };
  $('molExample').onclick = () => { invented = true; problem = null; $('molName').value = lang === 'nl' ? 'Benzocaïne' : 'Benzocaine'; board.load(benzocaine()); invented = false; };
  $('molFile').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { seal(); problem = open(await f.text(), f.name.replace(/\.\w+$/, '')); show(); } };
  $('molSave').onclick = () => download(`${t('outMol')}.mol`, Board.molfile(board.mol, $('molName').value.normalize('NFD').replace(/[^\x20-\x7e]/g, '')), 'chemical/x-mdl-molfile');
  $('molPicture').onclick = () => download(`${t('outMol')}.svg`, board.picture(), 'image/svg+xml');
  $('atomNumbers').onchange = () => board.numbers($('atomNumbers').checked);
  $('putH').onclick = () => toFigure('1H');
  $('putC').onclick = () => toFigure('13C');
  return { open, screen, get used() { return board.mol.atoms.length > 0; } };
})();

'use strict';
// The drawing board. Bonds are 1 long; y points up, as in .mol files. The number of an atom is its place in the list.
const Board = (() => {
  const COLOUR = { N: '#2b50c8', O: '#c8201c', S: '#8a6d00', F: '#2a7d3a', Cl: '#2a7d3a', Br: '#8c3a16', I: '#6a2a8c', P: '#b35c00' }, ELEMENTS = ['C', 'N', 'O', 'S', 'F', 'Cl', 'Br', 'I', 'P'];
  const NS = 'http://www.w3.org/2000/svg', MAX = 150;
  const make = (tag, set, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in set) e.setAttribute(k, set[k]); e.append(...kids); return e; };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // Brings any drawing to bonds of 1 and to the middle.
  function tidy(mol) {
    const len = mol.bonds.map((b) => dist(mol.atoms[b.a], mol.atoms[b.b])).filter((d) => d > 0).sort((a, b) => a - b), k = 1 / (len[len.length >> 1] || 1);
    const xs = mol.atoms.map((a) => a.x * k), ys = mol.atoms.map((a) => a.y * k), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    mol.atoms.forEach((a, i) => { a.x = xs[i] - cx; a.y = ys[i] - cy; });
    return mol;
  }
  const neighbours = (mol, i) => mol.bonds.filter((b) => b.a === i || b.b === i).map((b) => (b.a === i ? b.b : b.a));
  // The direction in which a new bond has the most room; a chain goes on in a zigzag.
  function freeAngle(mol, i) {
    const p = mol.atoms[i], angles = neighbours(mol, i).map((k) => Math.atan2(mol.atoms[k].y - p.y, mol.atoms[k].x - p.x)).sort((a, b) => a - b);
    if (!angles.length) return Math.PI / 6;
    if (angles.length === 1) { const a = angles[0] + 2 * Math.PI / 3, b = angles[0] - 2 * Math.PI / 3; return Math.abs(Math.sin(a)) < Math.abs(Math.sin(b)) - 0.01 ? a : Math.cos(b) > Math.cos(a) + 0.01 ? b : a; }
    let best = 0, gap = -1;
    angles.forEach((a, k) => { const g = (angles[k + 1] ?? angles[0] + 2 * Math.PI) - a; if (g > gap + 1e-6) { gap = g; best = a + g / 2; } });
    return best;
  }
  const nearest = (mol, p, reach) => { let best = -1, d = reach; mol.atoms.forEach((a, i) => { const q = dist(a, p); if (q < d) { d = q; best = i; } }); return best; };
  function atomAt(mol, x, y, el = 'C') { const i = nearest(mol, { x, y }, 0.35); if (i >= 0) return i; mol.atoms.push({ x, y, el, q: 0 }); return mol.atoms.length - 1; }
  const bondOf = (mol, a, b) => mol.bonds.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a));
  function join(mol, a, b, n = 1) { if (a !== b && !bondOf(mol, a, b)) mol.bonds.push({ a, b, n }); }
  function remove(mol, i) {
    mol.atoms.splice(i, 1);
    mol.bonds = mol.bonds.filter((b) => b.a !== i && b.b !== i).map((b) => ({ ...b, a: b.a - (b.a > i), b: b.b - (b.b > i) }));
  }
  // A ring of `size` atoms on a bond, on an atom, or on an empty place.
  function ring(mol, size, double, on) {
    const R = 0.5 / Math.sin(Math.PI / size), turn = 2 * Math.PI / size;
    let cx, cy, start, way = 1;
    if (on.bond) {
      const p = mol.atoms[on.bond.a], q = mol.atoms[on.bond.b], h = R * Math.cos(Math.PI / size), nx = -(q.y - p.y) / dist(p, q), ny = (q.x - p.x) / dist(p, q);
      const used = [on.bond.a, on.bond.b].flatMap((i) => neighbours(mol, i)).filter((k) => k !== on.bond.a && k !== on.bond.b).reduce((s, k) => s + Math.sign((mol.atoms[k].x - p.x) * nx + (mol.atoms[k].y - p.y) * ny), 0), s = used > 0 ? -1 : 1;
      cx = (p.x + q.x) / 2 + nx * h * s; cy = (p.y + q.y) / 2 + ny * h * s; start = Math.atan2(p.y - cy, p.x - cx); way = s; // the second atom of the ring is q
    } else if (on.atom >= 0) { const p = mol.atoms[on.atom], a = freeAngle(mol, on.atom); cx = p.x + R * Math.cos(a); cy = p.y + R * Math.sin(a); start = a + Math.PI; } else { cx = on.x; cy = on.y; start = Math.PI / 2; }
    const ids = Array.from({ length: size }, (_, k) => atomAt(mol, cx + R * Math.cos(start + way * k * turn), cy + R * Math.sin(start + way * k * turn)));
    const full = (i) => mol.bonds.some((b) => (b.a === i || b.b === i) && b.n > 1);
    for (let k = 0; k < size; k++) join(mol, ids[k], ids[(k + 1) % size]);
    if (double) { // three double bonds, as far as the atoms that were there allow it
      let best = [];
      for (const first of [0, 1]) { const list = []; for (let k = first; k < size; k += 2) { const a = ids[k], b = ids[(k + 1) % size]; if (!full(a) && !full(b)) list.push(bondOf(mol, a, b)); } if (list.length > best.length) best = list; }
      for (const b of best) b.n = 2;
    }
  }

  function create(svg, { change, label }) {
    let mol = { atoms: [], bonds: [] }, past = [], tool = 'draw', element = 'C', numbers = true, marks = new Set(), from = null, view = null, info = null;
    const copy = () => JSON.stringify(mol), save = (before) => { if (before !== copy()) { past.push(before); if (past.length > 100) past.shift(); return true; } return false; };
    const done = (before) => { if (save(before)) { marks = new Set(); frame(); draw(); change(mol); } else draw(); };
    function frame(fresh) { // the board grows with the drawing, but does not move while it fits
      const xs = mol.atoms.map((a) => a.x), ys = mol.atoms.map((a) => a.y), box = [Math.min(-6, ...xs.map((x) => x - 1.2)), Math.min(-3.8, ...ys.map((y) => y - 1.2)), Math.max(6, ...xs.map((x) => x + 1.2)), Math.max(3.8, ...ys.map((y) => y + 1.2))];
      if (fresh || !view || box.some((v, k) => (k < 2 ? v < view[k] : v > view[k]))) view = box;
      svg.setAttribute('viewBox', `${view[0]} ${-view[3]} ${view[2] - view[0]} ${view[3] - view[1]}`);
    }
    function draw(ghost) {
      info = Molecule.analyse(mol);
      const kids = [], text = (a, i) => a.el !== 'C' || a.q || !neighbours(mol, i).length || mol.atoms.length === 1;
      let n = 0;
      for (const b of mol.bonds) {
        const p = mol.atoms[b.a], q = mol.atoms[b.b], L = dist(p, q) || 1, ux = (q.x - p.x) / L, uy = (q.y - p.y) / L, cutA = text(p, b.a) ? 0.27 : 0, cutB = text(q, b.b) ? 0.27 : 0;
        const line = (off, short) => make('line', { x1: p.x + ux * (cutA + (cutA ? 0 : short)) - uy * off, y1: -(p.y + uy * (cutA + (cutA ? 0 : short)) + ux * off), x2: q.x - ux * (cutB + (cutB ? 0 : short)) - uy * off, y2: -(q.y - uy * (cutB + (cutB ? 0 : short)) + ux * off) });
        if (b.n === 2) {
          const r = info.rings.find((x) => x.includes(b.a) && x.includes(b.b) && x.length < 8);
          let s = 0; // inside the ring, else on the side with more atoms
          const mid = (k) => (mol.atoms[k].x - p.x) * -uy + (mol.atoms[k].y - p.y) * ux;
          if (r) s = Math.sign(r.reduce((t, k) => t + mid(k), 0)); else { const near = [...neighbours(mol, b.a), ...neighbours(mol, b.b)].filter((k) => k !== b.a && k !== b.b); s = Math.sign(Math.round(near.reduce((t, k) => t + Math.sign(mid(k)), 0))); }
          if (s) kids.push(line(0, 0), line(0.15 * s, 0.12)); else kids.push(line(0.075, 0), line(-0.075, 0));
        } else { kids.push(line(0, 0)); if (b.n === 3) kids.push(line(0.13, 0.05), line(-0.13, 0.05)); }
      }
      mol.atoms.forEach((a, i) => {
        const at = info.at[i], number = at.hydrogen ? 0 : ++n;
        if (marks.has(i)) kids.unshift(make('circle', { cx: a.x, cy: -a.y, r: 0.36, class: 'mark' }));
        if (at.over || !at.known) kids.push(make('circle', { cx: a.x, cy: -a.y, r: 0.36, class: 'wrong' }));
        if (text(a, i)) {
          const left = neighbours(mol, i).reduce((t, k) => t + mol.atoms[k].x - a.x, 0) > 0.1 && a.el !== 'C', h = at.H ? [make('tspan', {}, 'H'), ...(at.H > 1 ? [make('tspan', { class: 'sub', dy: '.12' }, String(at.H))] : [])] : [], back = at.H > 1;
          const charge = a.q ? [make('tspan', { class: 'sub', dy: '-.2' }, (Math.abs(a.q) > 1 ? Math.abs(a.q) : '') + (a.q > 0 ? '+' : '−'))] : [];
          const body = left ? [...h, make('tspan', back ? { dy: '-.12' } : {}, a.el), ...charge] : [make('tspan', {}, a.el), ...h, ...charge];
          const w = a.el.length * 0.17; // the letter of the element stays on the end of the bond, the hydrogens stick out
          kids.push(make('text', { x: a.x + (left ? w : -w), y: -a.y + 0.17, 'text-anchor': left ? 'end' : 'start', fill: COLOUR[a.el] ?? 'currentColor', 'data-el': a.el }, ...body));
        }
        if (numbers && number) { const up = neighbours(mol, i).reduce((s, k) => s + mol.atoms[k].y - a.y, 0) > 0.1, wide = text(a, i) && at.H, f = wide ? (up ? -Math.PI / 2 : Math.PI / 2) : freeAngle(mol, i), far = text(a, i) ? 0.5 : 0.28; // letters with hydrogens get the number above or below
           kids.push(make('text', { x: a.x + far * Math.cos(f), y: -(a.y + far * Math.sin(f)) + 0.08, 'text-anchor': 'middle', class: 'number' }, String(number))); }
      });
      if (ghost) kids.push(make('line', { x1: ghost[0].x, y1: -ghost[0].y, x2: ghost[1].x, y2: -ghost[1].y, class: 'ghost' }));
      svg.replaceChildren(...kids);
      svg.setAttribute('aria-label', label(n));
    }
    const place = (e) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()); return { x: p.x, y: -p.y }; };
    const hitBond = (p) => { let best = null, d = 0.28; for (const b of mol.bonds) { const u = mol.atoms[b.a], v = mol.atoms[b.b], L = dist(u, v) ** 2 || 1, t = Math.max(0.15, Math.min(0.85, ((p.x - u.x) * (v.x - u.x) + (p.y - u.y) * (v.y - u.y)) / L)), q = Math.hypot(u.x + t * (v.x - u.x) - p.x, u.y + t * (v.y - u.y) - p.y); if (q < d) { d = q; best = b; } } return best; };
    // Where a dragged bond ends: on an atom, else one bond away in steps of 15 degrees.
    function end(start, p) { const i = nearest(mol, p, 0.4); if (i >= 0) return { ...mol.atoms[i], i }; const s = Math.PI / 12, a = Math.round(Math.atan2(p.y - start.y, p.x - start.x) / s) * s; return { x: start.x + Math.cos(a), y: start.y + Math.sin(a), i: -1 }; }
    svg.onpointerdown = (e) => { if (e.button) return; e.preventDefault(); svg.focus(); const p = place(e); from = { p, atom: nearest(mol, p, 0.4), moved: false }; svg.setPointerCapture(e.pointerId); };
    svg.onpointermove = (e) => { if (!from || tool !== 'draw') return; const p = place(e), s = from.atom >= 0 ? mol.atoms[from.atom] : from.p; from.moved = dist(p, s) > 0.45; draw(from.moved ? [s, end(s, p)] : null); };
    svg.onpointercancel = () => { from = null; draw(); };
    svg.onpointerup = (e) => {
      if (!from) return;
      const f = from, p = place(e), before = copy(), bond = f.atom < 0 ? hitBond(f.p) : null;
      from = null;
      if (mol.atoms.length >= MAX && tool !== 'erase') return draw();
      if (tool === 'erase') { if (f.atom >= 0) remove(mol, f.atom); else if (bond) mol.bonds.splice(mol.bonds.indexOf(bond), 1); } else if (tool === 'plus' || tool === 'minus') { if (f.atom >= 0) { const a = mol.atoms[f.atom], q = a.q + (tool === 'plus' ? 1 : -1); a.q = Math.abs(q) > 2 ? 0 : q; } } else if (tool !== 'draw') ring(mol, tool === 'ring5' ? 5 : 6, tool === 'benzene', { bond, atom: f.atom, ...f.p });
      else if (f.moved) {
        if (f.atom < 0) f.atom = mol.atoms.push({ x: f.p.x, y: f.p.y, el: 'C', q: 0 }) - 1;
        const to = end(mol.atoms[f.atom], p), i = to.i >= 0 ? to.i : atomAt(mol, to.x, to.y, element), there = bondOf(mol, f.atom, i);
        if (there) there.n = there.n % 3 + 1; else join(mol, f.atom, i);
      } else if (f.atom >= 0) {
        const a = mol.atoms[f.atom];
        if (a.el !== element) { a.el = element; a.q = 0; } else { const w = freeAngle(mol, f.atom); join(mol, f.atom, atomAt(mol, a.x + Math.cos(w), a.y + Math.sin(w), element)); }
      } else if (bond) bond.n = bond.n % 3 + 1;
      else mol.atoms.push({ x: f.p.x, y: f.p.y, el: element, q: 0 });
      done(before);
    };
    const undo = () => { if (past.length) { mol = JSON.parse(past.pop()); marks = new Set(); frame(); draw(); change(mol); } };
    svg.onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); } };
    frame(true); draw();
    return {
      get mol() { return mol; }, get tool() { return tool; }, get element() { return element; }, get canUndo() { return past.length > 0; }, undo,
      set tool(v) { tool = v; }, set element(v) { element = v; tool = 'draw'; },
      load(m) { const before = copy(); mol = m.atoms.length ? tidy(m) : m; frame(true); save(before); marks = new Set(); draw(); change(mol); },
      wipe() { mol = { atoms: [], bonds: [] }; past = []; marks = new Set(); frame(true); draw(); change(mol); },
      mark(list) { marks = new Set(list); draw(); }, draw: () => draw(),
      numbers(on) { numbers = on; draw(); },
      picture() { // the drawing on its own, tightly cut, for a report
        const s = svg.cloneNode(true), xs = mol.atoms.map((a) => a.x), ys = mol.atoms.map((a) => a.y), w = Math.max(...xs) - Math.min(...xs) + 2, h = Math.max(...ys) - Math.min(...ys) + 1.6;
        for (const a of ['id', 'tabindex', 'role', 'aria-label', 'class']) s.removeAttribute(a);
        s.querySelectorAll('.mark,.wrong').forEach((x) => x.remove());
        s.setAttribute('viewBox', `${Math.min(...xs) - 1} ${-Math.max(...ys) - 0.8} ${w} ${h}`); s.setAttribute('width', `${(w * 7).toFixed(1)}mm`); s.setAttribute('height', `${(h * 7).toFixed(1)}mm`); s.setAttribute('xmlns', NS); s.setAttribute('color', '#1a1a1a');
        s.prepend(make('style', {}, STYLE));
        return new XMLSerializer().serializeToString(s);
      },
    };
  }
  const STYLE = 'line{stroke:currentColor;stroke-width:.05;stroke-linecap:round}text{font:.48px Arial,Helvetica,sans-serif}.sub{font-size:.33px}.number{font-size:.27px;fill:#777}';
  function molfile(mol, name = '') {
    const p = (v, n) => String(v).padStart(n), c = (v) => p((v || 0).toFixed(4), 10), charged = mol.atoms.map((a, i) => [i + 1, a.q]).filter((x) => x[1]), out = [name.slice(0, 80), '  NMRviewer', '', `${p(mol.atoms.length, 3)}${p(mol.bonds.length, 3)}  0  0  0  0            999 V2000`];
    for (const a of mol.atoms) out.push(`${c(a.x * 1.4)}${c(a.y * 1.4)}${c(0)} ${a.el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
    for (const b of mol.bonds) out.push(`${p(b.a + 1, 3)}${p(b.b + 1, 3)}${p(b.n, 3)}  0  0  0  0`);
    for (let i = 0; i < charged.length; i += 8) { const l = charged.slice(i, i + 8); out.push(`M  CHG${p(l.length, 3)}${l.map(([k, q]) => p(k, 4) + p(q, 4)).join('')}`); }
    return [...out, 'M  END', ''].join('\n');
  }
  return { create, ring, freeAngle, tidy, molfile, ELEMENTS, MAX };
})();
globalThis.Board = Board;

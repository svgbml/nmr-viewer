'use strict';
// A structure without a screen: reading .mol files, hydrogens, rings, aromatic atoms, and a number that describes the surroundings of an atom.
// mol: { atoms: [{ x, y, el, q }], bonds: [{ a, b, n }] }; n is 1, 2 or 3; y points up.
const Molecule = (() => {
  const VALENCE = { H: [1], B: [3], C: [4], N: [3, 5], O: [2], F: [1], Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1], Se: [2, 4, 6], Br: [1], I: [1, 3, 5] };
  const LIGHTER = { N: 'C', O: 'N', F: 'O', P: 'Si', S: 'P', Cl: 'S', C: 'B' }, HEAVIER = { B: 'C', C: 'N', N: 'O', O: 'F', S: 'Cl', P: 'S' };
  // Hydrogens that are not drawn. A plus or minus gives an atom the valence of its neighbour in the periodic system; C+ and C- have three bonds.
  function hydrogens(el, q, sum) {
    if (q && el === 'C') return Math.max(0, 3 - sum);
    const list = q > 0 ? VALENCE[LIGHTER[el]] : q < 0 ? VALENCE[HEAVIER[el]] : VALENCE[el];
    return Math.max(0, (list?.find((v) => v >= sum) ?? sum) - sum);
  }

  function parse(text) { // molfile V2000, the first structure of an .sdf
    const lines = text.replace(/\r\n?/g, '\n').split('\n'), head = lines.findIndex((l) => /V2000/.test(l));
    if (head < 0) return null;
    const n = Number(lines[head].slice(0, 3)), m = Number(lines[head].slice(3, 6)), atoms = [], bonds = [];
    if (!(n > 0) || !(m >= 0) || lines.length < head + 1 + n + m) return null;
    for (let i = 0; i < n; i++) {
      const l = lines[head + 1 + i], el = l.slice(31, 34).trim(), code = Number(l.slice(36, 39)) || 0;
      atoms.push({ x: Number(l.slice(0, 10)), y: Number(l.slice(10, 20)), el: el === 'D' || el === 'T' ? 'H' : el, q: code && code !== 4 ? 4 - code : 0 });
    }
    for (let i = 0; i < m; i++) {
      const l = lines[head + 1 + n + i], a = Number(l.slice(0, 3)) - 1, b = Number(l.slice(3, 6)) - 1, k = Number(l.slice(6, 9));
      if (!atoms[a] || !atoms[b] || a === b) return null;
      bonds.push({ a, b, n: k });
    }
    let fresh = true;
    for (const l of lines.slice(head + 1 + n + m)) {
      if (/^M {2}END|^\$\$\$\$/.test(l)) break;
      if (!/^M {2}CHG/.test(l)) continue;
      if (fresh) { for (const a of atoms) a.q = 0; fresh = false; }
      const v = l.slice(9).trim().split(/\s+/).map(Number);
      for (let i = 0; i + 1 < v.length; i += 2) if (atoms[v[i] - 1]) atoms[v[i] - 1].q = v[i + 1];
    }
    if (atoms.some((a) => !Number.isFinite(a.x + a.y))) return null;
    return kekule({ atoms, bonds });
  }
  // Some files mark aromatic bonds with a 4. This turns them into single and double bonds; null if that does not work out.
  function kekule(mol) {
    if (!mol.bonds.some((b) => b.n > 3)) return mol;
    const need = mol.atoms.map((a, i) => { const own = mol.bonds.filter((b) => b.a === i || b.b === i), arom = own.filter((b) => b.n === 4).length; return arom && (a.el === 'C' || (a.el === 'N' && own.length === 2 && !a.q) || (a.el === 'N' && a.q > 0)) && !own.some((b) => b.n === 2); });
    const arom = mol.bonds.filter((b) => b.n === 4), mate = mol.atoms.map(() => -1);
    const next = mol.atoms.map((_, i) => arom.filter((b) => b.a === i || b.b === i).map((b) => (b.a === i ? b.b : b.a)).filter((k) => need[k]));
    const grow = (i, seen) => { for (const k of next[i]) if (!seen.has(k)) { seen.add(k); if (mate[k] < 0 || grow(mate[k], seen)) { mate[k] = i; mate[i] = k; return true; } } return false; };
    for (let i = 0; i < need.length; i++) if (need[i] && mate[i] < 0) grow(i, new Set([i]));
    for (const b of arom) b.n = mate[b.a] === b.b ? 2 : 1;
    return mol;
  }

  // Adds what follows from the drawing. Drawn hydrogens are counted with their atom and left out of `heavy`.
  function analyse(mol) {
    const n = mol.atoms.length, next = Array.from({ length: n }, () => []);
    mol.bonds.forEach((b, k) => { next[b.a].push({ to: b.b, n: b.n, k }); next[b.b].push({ to: b.a, n: b.n, k }); });
    const isH = mol.atoms.map((a, i) => a.el === 'H' && !a.q && next[i].length === 1 && mol.atoms[next[i][0].to].el !== 'H');
    const at = mol.atoms.map((a, i) => {
      const heavy = next[i].filter((q) => !isH[q.to]), drawn = next[i].length - heavy.length, sum = next[i].reduce((s, q) => s + q.n, 0);
      return { el: a.el, q: a.q, next: heavy, H: drawn + hydrogens(a.el, a.q, sum), sum, ring: 0, arom: false, hydrogen: isH[i], over: !!VALENCE[a.el] && sum > Math.max(...(a.q && a.el === 'C' ? [3] : (a.q > 0 ? VALENCE[LIGHTER[a.el]] : a.q < 0 ? VALENCE[HEAVIER[a.el]] : VALENCE[a.el]) ?? [9])), known: !!VALENCE[a.el] };
    });
    const rings = findRings(at);
    for (const r of rings) for (const i of r) at[i].ring = at[i].ring ? Math.min(at[i].ring, r.length) : r.length;
    // A ring of five, six or seven atoms with 4n + 2 electrons that can go round is aromatic (Hückel).
    const inRing = new Set(rings.flatMap((r) => r.map((i, k) => key(i, r[(k + 1) % r.length]))));
    const flat = new Set();
    for (const r of rings) {
      if (r.length < 5 || r.length > 7) continue;
      let e = 0;
      for (const i of r) {
        const a = at[i], dbl = a.next.find((q) => q.n === 2);
        if (a.next.some((q) => q.n === 3) || a.next.filter((q) => q.n === 2).length > 1) { e = NaN; break; }
        if (dbl && inRing.has(key(i, dbl.to))) e += 1;
        else if (dbl) e += /^(O|N|S|Se)$/.test(at[dbl.to].el) ? 0 : NaN;
        else if (/^(N|O|S|Se|P)$/.test(a.el) && a.q <= 0) e += 2;
        else if (a.el === 'C' && a.q < 0) e += 2;
        else if (a.el === 'C' && a.q > 0) e += 0;
        else if (a.el === 'B') e += 0;
        else e = NaN;
      }
      if (e % 4 === 2) r.forEach((i, k) => { at[i].arom = true; flat.add(key(i, r[(k + 1) % r.length])); });
    }
    at.forEach((a, i) => { for (const q of a.next) { q.arom = flat.has(key(i, q.to)); q.ring = inRing.has(key(i, q.to)); } });
    return { at, rings };
  }
  const key = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a);
  // For every bond the smallest rings through it, up to eight atoms.
  function findRings(at) {
    const found = new Map();
    at.forEach((a, i) => {
      for (const { to } of a.next) {
        if (to < i) continue;
        // all shortest ways from i to `to` that do not use the bond itself
        let ways = [[i]], done = [];
        const far = new Map([[i, 0]]);
        for (let step = 1; step < 8 && ways.length && !done.length; step++) {
          const more = [];
          for (const w of ways) for (const q of at[w.at(-1)].next) {
            if (step === 1 && q.to === to) continue;
            if ((far.get(q.to) ?? step) < step || w.includes(q.to)) continue;
            far.set(q.to, step);
            (q.to === to ? done : more).push([...w, q.to]);
          }
          ways = more.slice(0, 400);
        }
        for (const r of done) found.set([...r].sort((x, y) => x - y).join(), r);
      }
    });
    return [...found.values()];
  }

  // ---------- surroundings ----------
  const mix = (h, v) => { h = Math.imul(h ^ v, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca77); return (h ^ (h >>> 13)) >>> 0; };
  const element = (s) => s.charCodeAt(0) * 256 + (s.charCodeAt(1) || 0);
  // For every atom a list of numbers, from a rough to a precise description of what is around it. Two atoms with the same number have the same surroundings.
  // [0] the atom itself, then for every step further out twice: with only the elements of the outermost atoms, and with those atoms in full.
  function codes({ at }, depth) {
    const full = at.map((a) => { let h = mix(17, element(a.el)); for (const v of [a.q + 8, a.H, a.next.length, a.arom ? 1 : 0, Math.min(a.ring, 7)]) h = mix(h, v); return h; });
    const out = full.map((h) => [h]);
    const step = (from) => at.map((a, i) => { let h = full[i]; for (const v of a.next.map((q) => mix(q.arom ? 5 : q.n, from[q.to])).sort((x, y) => x - y)) h = mix(h, v); return mix(h, 99); });
    let rough = at.map((a) => mix(mix(23, element(a.el)), a.arom ? 1 : 0)), exact = full;
    for (let d = 1; d <= depth; d++) { rough = step(rough); exact = step(exact); at.forEach((_, i) => out[i].push(rough[i], exact[i])); }
    return out;
  }
  return { parse, analyse, codes, hydrogens, VALENCE };
})();
globalThis.Molecule = Molecule;

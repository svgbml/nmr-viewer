'use strict';
// Predicts shifts and couplings for a drawn structure, and calculates a spectrum from them. No screen needed.
// The shifts come from SHIFTS (shifts.js): the median of measured values for atoms with the same surroundings, up to three bonds away.
const Predict = (() => {
  const DEPTH = 3, STEPS = 2 * DEPTH + 1; // see Molecule.codes
  const SCALE = { '1H': 1000, '13C': 100 };
  let tables = null;

  // ---------- table ----------
  // Per nucleus and step: count, differences between sorted keys (varints), values (two bytes). Packed with deflate.
  function pack(list) { // [[Map key -> value] per step]
    const out = [];
    const varint = (v) => { while (v > 127) { out.push((v & 127) | 128); v = Math.floor(v / 128); } out.push(v); };
    for (const map of list) {
      const keys = [...map.keys()].sort((a, b) => a - b);
      varint(keys.length);
      let last = 0;
      for (const k of keys) { varint(k - last); last = k; }
      for (const k of keys) out.push((map.get(k) + 32768) & 255);
      for (const k of keys) out.push((map.get(k) + 32768) >> 8);
    }
    return Uint8Array.from(out);
  }
  function unpack(b) {
    let at = 0;
    const varint = () => { let v = 0, m = 1; for (;;) { const c = b[at++]; v += (c & 127) * m; if (c < 128) return v; m *= 128; } };
    return Array.from({ length: STEPS }, () => {
      const n = varint(), keys = new Uint32Array(n), map = new Map();
      let last = 0;
      for (let i = 0; i < n; i++) keys[i] = last += varint();
      for (let i = 0; i < n; i++) map.set(keys[i], b[at + i] + 256 * b[at + n + i] - 32768);
      at += 2 * n;
      return map;
    });
  }
  async function load(data = globalThis.SHIFTS) {
    if (tables && data === globalThis.SHIFTS) return tables;
    const out = {};
    for (const nucleus of Object.keys(SCALE)) {
      const packed = Uint8Array.from(atob(data[nucleus]), (c) => c.charCodeAt(0));
      out[nucleus] = { steps: unpack(new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())), error: data.error[nucleus] };
    }
    return (tables = out);
  }
  // The value of the most precise description that is in the table. Rough ones are always in it; precise ones only where they change the value.
  function look(steps, codes) { let step = -1; for (let d = 0; d < steps.length; d++) if (steps[d].has(codes[d])) step = d; return step < 0 ? null : { step, value: steps[step].get(codes[step]) }; }

  // ---------- one structure ----------
  // Rows for hydrogen and carbon: { nucleus, atoms, H, ppm, error, step, name, J, parts }; parts: [{ share, split: [[J, neighbours]] }].
  // atoms are numbers in mol.atoms. loose: atoms with a hydrogen on O, N, S and so on, whose shift depends on the sample.
  function run(mol, tables) {
    const info = Molecule.analyse(mol), { at } = info, codes = Molecule.codes(info, DEPTH), whole = Molecule.codes(info, Math.min(24, Math.max(DEPTH, at.length))).map((c) => c.at(-1));
    const heavy = at.map((a, i) => i).filter((i) => !at[i].hydrogen), rows = [], groups = new Map();
    for (const i of heavy) if (at[i].el === 'C') { const k = whole[i]; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
    for (const nucleus of ['1H', '13C']) for (const atoms of groups.values()) {
      const i = atoms[0], n = nucleus === '1H' ? at[i].H : 1, found = n ? look(tables[nucleus].steps, codes[i]) : null;
      if (!n) continue;
      const row = { nucleus, atoms, H: nucleus === '1H' ? n * atoms.length : null, carbonH: at[i].H, ppm: found ? found.value / SCALE[nucleus] : null, error: found ? tables[nucleus].error[found.step] : null, step: found?.step ?? -1, name: 's', J: [], parts: [{ share: 1, split: [] }] };
      if (nucleus === '1H') couple(row, i, mol, info, whole);
      rows.push(row);
    }
    rows.sort((a, b) => (b.ppm ?? -99) - (a.ppm ?? -99));
    return { rows, loose: heavy.filter((i) => at[i].el !== 'C' && at[i].H > 0 && at[i].el !== 'H'), over: heavy.filter((i) => at[i].over), fluorine: at.some((a) => a.el === 'F'), phosphorus: at.some((a) => a.el === 'P'), info };
  }

  // ---------- couplings, in Hz ----------
  // Usual values: Reich (University of Wisconsin) and Rzepa (Imperial College). Those next to N and in rings of five are rough.
  const flat = (a) => a.arom || a.next.some((q) => q.n === 2);
  function vicinal(i, j, bond, mol, at) {
    const a = at[i], b = at[j];
    if (bond.arom) { const five = a.ring === 5 && b.ring === 5, N = [a, b].some((c) => c.next.some((q) => q.arom && at[q.to].el === 'N')); return five ? 3.5 : N ? 5 : 8; }
    if (bond.n === 2) return bond.ring ? (Math.min(a.ring, b.ring) <= 5 ? 5.6 : 10) : side(i, j, mol, at) === 0 ? null : side(i, j, mol, at) > 0 ? 10 : 17;
    const aldehyde = (c) => c.H === 1 && c.next.some((q) => q.n === 2 && at[q.to].el === 'O');
    if (aldehyde(a) || aldehyde(b)) return flat(a) && flat(b) ? 8 : 2;
    return flat(a) && flat(b) ? 10 : 7;
  }
  // Are the hydrogens of CH=CH on the same side? They lie across from the other bond of each carbon. 1: same side, -1: opposite, 0: not both one hydrogen.
  function side(i, j, mol, at) {
    if (at[i].H !== 1 || at[j].H !== 1) return 0;
    const p = mol.atoms, other = (x, y) => at[x].next.find((q) => q.to !== y)?.to, k = other(i, j), l = other(j, i);
    if (k === undefined || l === undefined) return 0;
    const turn = (m) => (p[j].x - p[i].x) * (p[m].y - p[i].y) - (p[j].y - p[i].y) * (p[m].x - p[i].x);
    return Math.sign(turn(k) * turn(l)) || 0;
  }
  function couple(row, i, mol, { at, rings }, whole) {
    const a = at[i], common = [], parts = [[], []];
    let ends = false; // =CH2: its two hydrogens differ
    const add = (list, J, n) => { const same = list.find((q) => q[0] === J); if (same) same[1] += n; else list.push([J, n]); };
    for (const q of a.next) {
      const b = at[q.to];
      if (b.el !== 'C' || !b.H || whole[q.to] === whole[i]) continue;
      if (q.n === 2 && !q.ring && a.H === 2 && b.H === 1) { ends = true; add(parts[0], 17, 1); add(parts[1], 10, 1); }
      else if (q.n === 2 && !q.ring && a.H === 1 && b.H === 2) { add(common, 17, 1); add(common, 10, 1); }
      else { const J = vicinal(i, q.to, q, mol, at); if (J) add(common, J, b.H); }
    }
    for (const r of rings) if (r.length === 6 && a.arom && r.includes(i) && r.every((k) => at[k].arom)) for (const d of [2, 4]) { // across one carbon in a benzene ring
      const k = r[(r.indexOf(i) + d) % 6];
      if (at[k].el === 'C' && at[k].H && whole[k] !== whole[i]) add(common, 2, at[k].H);
    }
    for (const l of [common, ...parts]) l.sort((x, y) => y[0] - x[0]);
    if (ends) { for (const l of parts) add(l, 2, 1); row.parts = parts.map((l) => ({ share: 0.5, split: [...l, ...common] })); row.name = 'm'; return; }
    row.parts = [{ share: 1, split: common }];
    const NAMES = ['', 'd', 't', 'q', 'quint', 'sext', 'sept'], names = common.map(([, n]) => NAMES[n]);
    if (!common.length) return;
    if (common.length > 3 || names.includes(undefined) || (names.length > 1 && names.some((s) => s.length > 1))) { row.name = 'm'; return; }
    row.name = names.join(''); row.J = common.map(([J]) => J);
  }
  function lines(row, obs) { // [ppm, height], heights add up to 1
    let out = [];
    for (const { share, split } of row.parts) {
      let l = [[row.ppm, share]];
      for (const [J, n] of split) for (let k = 0; k < n; k++) l = l.flatMap(([p, h]) => [[p + J / 2 / obs, h / 2], [p - J / 2 / obs, h / 2]]);
      const sum = new Map();
      for (const [p, h] of l) { const k = Math.round(p * 1e5); sum.set(k, (sum.get(k) ?? 0) + h); } // equal lines fall together
      out.push(...[...sum].map(([k, h]) => [k / 1e5, h]));
    }
    return out.sort((a, b) => b[0] - a[0]);
  }

  // A measurement like those of read.js, with borders and names of the signals already known.
  function spectrum(result, nucleus, obs, name) {
    const H = nucleus === '1H', rows = result.rows.filter((r) => r.nucleus === nucleus && r.ppm !== null), all = rows.map((r) => r.ppm), width = H ? 1 : 2;
    const left = Math.max(H ? 14 : 230, ...all.map((v) => v + (H ? 1 : 10))), right = Math.min(H ? -1 : -10, ...all.map((v) => v - (H ? 1 : 10))), n = 65536, step = (left - right) / (n - 1), re = new Float64Array(n), half = width / 2 / obs / step;
    const signals = rows.map((r, k) => {
      const l = lines(r, obs), size = H ? r.H : r.atoms.length * (r.carbonH ? 1 : 0.4); // carbon without hydrogen gives a low line
      for (const [p, h] of l) { const at = (left - p) / step, reach = Math.ceil(half * 200); for (let i = Math.max(0, Math.floor(at - reach)), e = Math.min(n - 1, at + reach); i <= e; i++) re[i] += 1000 * size * h / (1 + ((i - at) / half) ** 2); }
      const room = (H ? 12 : 60) / obs;
      return { id: `p${k}`, a: l[0][0] + room, b: l.at(-1)[0] - room, label: `${H ? 'H' : 'C'}-${numbers(result, r.atoms).join('/')}`, mult: null, kind: 'signal', fixed: { ppm: r.ppm, H: r.H, name: r.name, J: r.J } };
    });
    return { warn: [], kind: 'predicted', predicted: true, name, nucleus, obs, sf: obs, solvent: '', scans: null, spec: { re, im: null, left, step }, signals, needsMHz: false };
  }
  // Numbers as drawn: heavy atoms, counted from 1.
  function numbers({ info }, atoms) { let n = 0; const own = info.at.map((a) => (a.hydrogen ? 0 : ++n)); return atoms.map((i) => own[i]); }
  return { DEPTH, STEPS, SCALE, pack, unpack, load, look, run, lines, spectrum, numbers };
})();
globalThis.Predict = Predict;

'use strict';
// Makes shifts.js from the file nmrshiftdb2withsignals.sd of nmrshiftdb2 (https://sourceforge.net/projects/nmrshiftdb2/files/data/).
//   node data/make-shifts.js <path to the .sd file>
// First a table is made from 9 of every 10 structures and tried on the rest, which gives the errors that the program shows.
// The table that goes into the program is then made from all structures.
const fs = require('node:fs'), zlib = require('node:zlib');
for (const f of ['molecule', 'predict']) require(`../${f}.js`);
const text = fs.readFileSync(process.argv[2], 'latin1').replaceAll('\r', '');
const LIMITS = { '13C': [-20, 260], '1H': [-3, 18] }, SAME = { '13C': [1, 0.4], '1H': [0.1, 0.04] }; // a value is left out if a rougher description gives the same within this: seen once, seen more often
const median = (a) => { a.sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const structures = [];
let left = 0;
for (const r of text.split('$$$$\n')) {
  const mol = Molecule.parse(r);
  if (!mol) continue;
  const { at } = Molecule.analyse(mol);
  if (at.some((a) => a.over)) { left++; continue; } // more bonds than the element can have
  const calculated = new Set(); // some shifts were calculated and not measured
  for (const m of r.matchAll(/> <(?:NMRMethod|NMRProgram)>\n(.*)/g)) for (const q of m[1].matchAll(/(\d+):\s*([^\s\d][^:]*?)(?= \d+:|\s*$)/g)) calculated.add(q[1]);
  const spectra = [];
  for (const m of r.matchAll(/> <Spectrum (1H|13C) (\d+)>\n(.*)/g)) {
    if (calculated.has(m[2])) { left++; continue; }
    const per = new Map();
    for (const s of m[3].split('|')) {
      const f = s.split(';');
      if (f.length < 3 || f[2] === '') continue;
      const v = Number(f[0]);
      let i = Number(f[2]);
      if (at[i]?.hydrogen) { const b = mol.bonds.find((q) => q.a === i || q.b === i); i = b.a === i ? b.b : b.a; }
      if (!at[i] || at[i].el !== 'C' || (m[1] === '1H' && !at[i].H) || !(v >= LIMITS[m[1]][0] && v <= LIMITS[m[1]][1])) continue;
      if (!per.has(i)) per.set(i, []);
      per.get(i).push(v);
    }
    spectra.push({ nucleus: m[1], list: [...per].map(([i, v]) => [i, v.reduce((a, b) => a + b) / v.length]) });
  }
  if (spectra.length) structures.push({ key: (/<INChI key>\n(\S{14})/.exec(r)?.[1] ?? String(structures.length)), codes: Molecule.codes({ at }, Predict.DEPTH), spectra });
}
const part = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 10; }; // the same structure is always in the same part
const values = (nucleus, use) => structures.filter((s) => use(part(s.key))).flatMap((s) => s.spectra.filter((q) => q.nucleus === nucleus).flatMap((q) => q.list.map(([i, v]) => [s.codes[i], v])));
function table(nucleus, list) {
  const scale = Predict.SCALE[nucleus], all = Array.from({ length: Predict.STEPS }, () => new Map()), out = all.map(() => new Map());
  for (const [c, v] of list) all.forEach((m, d) => { if (!m.has(c[d])) m.set(c[d], []); m.get(c[d]).push(v); });
  for (const m of all) for (const [k, a] of m) m.set(k, [median(a), a.length]);
  for (let d = 0; d < Predict.STEPS; d++) for (const [c] of list) {
    if (out[d].has(c[d])) continue;
    const [v, n] = all[d].get(c[d]), rough = d > 2 ? Predict.look(out.slice(0, d), c).value / scale : null;
    if (rough === null || Math.abs(v - rough) > SAME[nucleus][n > 1 ? 1 : 0]) out[d].set(c[d], Math.round(v * scale));
  }
  return out;
}
const result = { error: {} };
for (const nucleus of ['1H', '13C']) {
  const tried = table(nucleus, values(nucleus, (p) => p !== 0)), off = Array.from({ length: Predict.STEPS }, () => []), all = [];
  for (const [c, v] of values(nucleus, (p) => p === 0)) { const p = Predict.look(tried, c); if (!p) continue; const e = Math.abs(p.value / Predict.SCALE[nucleus] - v); off[p.step].push(e); all.push(e); }
  const at = (a, f) => a.sort((x, y) => x - y)[Math.floor(a.length * f)], round = (v) => Number(v.toPrecision(2));
  result.error[nucleus] = off.map((a, d) => round(at(a.length > 30 ? a : off[d + 1], 0.8)));
  const full = table(nucleus, values(nucleus, () => true));
  result[nucleus] = zlib.deflateRawSync(Predict.pack(full), { level: 9 }).toString('base64');
  console.log(nucleus, 'values', values(nucleus, () => true).length, 'tried on', all.length, 'mean error', (all.reduce((a, b) => a + b) / all.length).toFixed(3), 'median', at(all, 0.5).toFixed(3), '80%', at(all, 0.8).toFixed(2), '90%', at(all, 0.9).toFixed(2), 'per step', off.map((a) => a.length).join(' '), result.error[nucleus].join(' '), 'entries', full.map((m) => m.size).join(' '), 'kB', (result[nucleus].length / 1024).toFixed(0));
}
console.log('structures', structures.length, 'left out', left);
fs.writeFileSync(`${__dirname}/../shifts.js`, `'use strict';
// A table of measured shifts, made with data/make-shifts.js.
// Contains information from nmrshiftdb2 (www.nmrshiftdb.org), which is made available here under the nmrshiftdb2 Database License: see data/LICENSE-nmrshiftdb2.txt.
globalThis.SHIFTS = ${JSON.stringify(result)};
`);

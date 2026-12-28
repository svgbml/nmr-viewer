// node --test    (only invented data)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const TOOL = require('./tool.js');
for (const f of ['kit-text', 'kit', 'read', 'calc', 'signals', 'figure', 'example', 'text', 'molecule', 'shifts', 'predict', 'board']) require(`./${f}.js`);
const read = (f) => fs.readFileSync(`${__dirname}/${f}`, 'utf8');

const near = (a, b, d, what = '') => assert.ok(Math.abs(a - b) <= d, `${what} ${a} is not within ${d} of ${b}`);
const enc = (s) => new TextEncoder().encode(s);
const run = (d, change = {}) => { const set = Object.assign(Signals.settings(d), change), s = Signals.process(d, set); return { set, s, r: Signals.derive(d, set, s) }; };
const own = (r) => r.signals.filter((q) => q.kind === 'signal');
// An invented raw signal of two lines: 7.00 ppm (area 1) and 2.00 ppm (area 3), at 400 MHz around 5 ppm, that starts `late` points late.
const SW = 4000, OBS = 400;
function raw(n, late = 0, turn = 0.7) {
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = Math.ceil(late); i < n; i++) for (const [ppm, h] of [[7, 1], [2, 3]]) { const x = i - late, w = 2 * Math.PI * (ppm - 5) * OBS / SW, a = h * 1e5 * Math.exp(-x * Math.PI * 1.5 / SW); re[i] += a * Math.cos(w * x + turn); im[i] += a * Math.sin(w * x + turn); }
  return { re, im };
}
function twoLines(d, what) {
  const { r } = run(d, { solvent: '' }), list = own(r).filter((q) => q.H > 0.3);
  assert.deepEqual(list.map((q) => q.center.toFixed(2)), ['7.00', '2.00'], what);
  near(list[1].area / list[0].area, 3, 0.1, what);
}
const only = async (files) => { const { found, refused } = await Read.files(files); assert.deepEqual(refused, []); assert.equal(found.length, 1); return found[0]; };
const refusal = async (files) => { const { found, refused } = await Read.files(files); assert.equal(found.length, 0); return refused[0].why; };

// ---------- files, as bytes made here ----------
function brukerFiles(at, extra = {}) {
  const n = 4096, { re, im } = raw(n, 0), b = new DataView(new ArrayBuffer(n * 8));
  for (let i = 0; i < n; i++) { b.setInt32(i * 8, re[i], true); b.setInt32(i * 8 + 4, im[i], true); }
  const acqus = { NUC1: '<1H>', SOLVENT: '<CDCl3>', BF1: OBS, SFO1: OBS * (1 + 5e-6), SW_h: SW, TD: 2 * n, BYTORDA: 0, DTYPA: 0, AQ_mod: 3, NS: 16, GRPDLY: 0, DECIM: 1, DSPFVS: 0, ...extra };
  return [{ path: `${at}/fid`, bytes: new Uint8Array(b.buffer) }, { path: `${at}/acqus`, bytes: enc('##TITLE= Parameter file\n' + Object.entries(acqus).map(([k, v]) => `##$${k}= ${v}`).join('\n') + '\n##END=') }, { path: `${at}/pdata/1/title`, bytes: enc('Invented sample\n') }];
}
function varianFiles() {
  const n = 4096, { re, im } = raw(n), b = new DataView(new ArrayBuffer(60 + n * 8));
  [1, 1, 2 * n, 4, 8 * n, 8 * n + 28].forEach((v, i) => b.setInt32(4 * i, v)); b.setInt16(26, 1 + 8); b.setInt32(28, 1);
  for (let i = 0; i < n; i++) { b.setFloat32(60 + i * 8, re[i]); b.setFloat32(64 + i * 8, im[i]); }
  const line = (k, v) => `${k} 1 1 1 1 1 1 1 1 1 1\n1 ${typeof v === 'string' ? `"${v}"` : v}\n0`;
  const p = { sfrq: OBS, reffrq: OBS, sw: SW, rfl: SW / 2, rfp: 5 * OBS, tn: 'H1', solvent: 'cdcl3', nt: 8, ct: 8 };
  return [{ path: 'v.fid/fid', bytes: new Uint8Array(b.buffer) }, { path: 'v.fid/procpar', bytes: enc(Object.entries(p).map(([k, v]) => line(k, v)).join('\n') + '\n') }, { path: 'v.fid/text', bytes: enc('Invented') }];
}
function jeolFile() {
  const n = 4096, { re, im } = raw(n), data = 4096, params = 1360, b = new DataView(new ArrayBuffer(data + n * 16)), u = new Uint8Array(b.buffer);
  u.set(enc('JEOL.NMR'), 0); u[8] = 1; u[12] = 1; u[14] = 1; u[24] = 3; b.setInt8(33, 28);
  u.set(enc('Invented'), 48); b.setUint32(176, n); b.setUint32(240, n - 1); b.setFloat64(272, 0); b.setFloat64(336, n / SW); b.setUint32(1212, params); b.setUint32(1284, data);
  const list = [['x_freq', OBS * 1e6], ['x_sweep', SW], ['x_offset', 5], ['x_domain', 'Proton'], ['solvent', 'CHLOROFORM-D']];
  b.setUint32(params + 8, list.length - 1, true);
  list.forEach(([k, v], i) => { const at = params + 16 + 64 * i; if (typeof v === 'string') u.set(enc(v), at + 16); else { b.setInt32(at + 32, 2, true); b.setFloat64(at + 16, v, true); } u.set(enc(k.padEnd(28)), at + 36); });
  for (let i = 0; i < n; i++) { b.setFloat64(data + i * 8, re[i], true); b.setFloat64(data + (n + i) * 8, -im[i], true); }
  return { path: 'invented.jdf', bytes: u };
}
const jcampSpec = (rows, n, type = 'NMR SPECTRUM', more = '') => ({ path: 'a.jdx', bytes: enc(`##TITLE= Invented\n##JCAMP-DX= 5.01\n##DATA TYPE= ${type}\n##.OBSERVE FREQUENCY= 400\n##.OBSERVE NUCLEUS= ^1H\n${more}##XUNITS= HZ\n##FIRSTX= 4000\n##LASTX= 0\n##XFACTOR= 1\n##YFACTOR= 1\n##NPOINTS= ${n}\n##XYDATA= (X++(Y..Y))\n${rows}\n##END=\n`) });
function zip(files) { // stored, not packed
  const parts = [], list = [];
  let at = 0;
  for (const f of files) {
    const name = enc(f.path), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); h.setUint32(18, f.bytes.length, true); h.setUint32(22, f.bytes.length, true); h.setUint16(26, name.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint32(20, f.bytes.length, true); c.setUint32(24, f.bytes.length, true); c.setUint16(28, name.length, true); c.setUint32(42, at, true);
    parts.push(new Uint8Array(h.buffer), name, f.bytes); list.push(new Uint8Array(c.buffer), name); at += 30 + name.length + f.bytes.length;
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(10, files.length, true); e.setUint32(16, at, true);
  return Uint8Array.from(Buffer.concat([...parts, ...list, new Uint8Array(e.buffer)]));
}

test('Bruker folder, also in a zip: shifts, areas and description', async () => {
  const files = brukerFiles('sample/1'), d = await only(files);
  assert.deepEqual([d.nucleus, d.solvent, d.scans, d.name, d.fid.re.length], ['1H', 'CDCl3', 16, 'Invented sample', 4096]);
  twoLines(d, 'folder');
  twoLines(await only([{ path: 'sample.zip', bytes: zip(files) }]), 'zip');
  assert.equal(await refusal([...files.slice(0, 2), { path: 'sample/1/acqu2s', bytes: enc('##$TD= 256') }]), 'err2D');
  const late = await only(brukerFiles('s/1', { GRPDLY: -1, DECIM: 16, DSPFVS: 12 }));
  assert.equal(late.fid.delay, 71.625);
});
test('Varian folder', async () => { const d = await only(varianFiles()); assert.deepEqual([d.nucleus, d.name], ['1H', 'Invented']); twoLines(d); });
test('JEOL .jdf', async () => { const d = await only([jeolFile()]); assert.deepEqual([d.nucleus, d.name, Calc.solvent(d.solvent)], ['1H', 'Invented', 'CDCl3']); twoLines(d); });

test('JCAMP-DX: packed numbers, axis in Hz, and what is refused', async () => {
  // The short forms of the standard. The second line starts with the last value of the first, as a check.
  const d = await only([jcampSpec('4000A00JJ%TJ\n2000A03j\n1600A02E0b0@Tb1\n0A0A1A2A3A4', 17)]);
  assert.deepEqual([...d.spec.re], [100, 101, 102, 102, 102, 103, 102, 50, -20, 0, 0, -21, 10, 11, 12, 13, 14]);
  assert.deepEqual(d.warn, []);
  assert.equal(d.spec.left, 10);
  near(d.spec.step, 10 / 16, 1e-9);
  assert.equal(await refusal([jcampSpec('1 2 3', 3, 'INFRARED SPECTRUM')]), 'errOther');
  assert.equal(await refusal([jcampSpec('1 2 3', 3, 'nD NMR SPECTRUM')]), 'err2D');
  assert.equal(await refusal([{ path: 'x.mnova', bytes: new Uint8Array(500) }]), 'errMnova');
  assert.equal(await refusal([{ path: 'notes.txt', bytes: enc('nothing to see') }]), 'errOther');
});

test('own table can be opened again, with nucleus and frequency', async () => {
  const rows = Array.from({ length: 2000 }, (_, i) => [10 - i * 0.005, 1000 / (1 + ((i - 600) / 2) ** 2)]);
  for (const lang of ['nl', 'en']) {
    const d = await only([{ path: 'points.csv', bytes: enc(Kit.toCsv([['ppm', `height (1H, ${lang === 'nl' ? '400,13' : '400.13'} MHz)`], ...rows], lang)) }]);
    assert.deepEqual([d.nucleus, d.obs, d.needsMHz], ['1H', 400.13, false]);
    near(run(d).r.signals[0].center, 7, 0.002);
  }
});

test('damaged and cut files give a refusal or a warning, never a crash', async () => {
  let seed = 5;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const make of [() => brukerFiles('s/1'), varianFiles, () => [jeolFile()]]) for (let k = 0; k < 12; k++) {
    const files = make().map((f) => ({ path: f.path, bytes: f.bytes.slice() })), f = files[k % files.length];
    if (k % 2) f.bytes = f.bytes.slice(0, Math.floor(random() * f.bytes.length)); else for (let q = 0; q < 30; q++) f.bytes[Math.floor(random() * Math.min(1500, f.bytes.length))] = Math.floor(random() * 256);
    const { found, refused } = await Read.files(files);
    assert.ok(found.length + refused.length > 0);
    for (const r of refused) assert.ok(r.why in TEXT.nl, r.why);
  }
});

// ---------- calculation ----------
test('Fourier transform equals the definition', () => {
  const re = Float64Array.from({ length: 16 }, (_, i) => Math.sin(i * i)), im = Float64Array.from({ length: 16 }, (_, i) => Math.cos(3 * i)), a = re.slice(), b = im.slice();
  Calc.fft(a, b);
  for (let k = 0; k < 16; k++) { let x = 0, y = 0; for (let i = 0; i < 16; i++) { const w = -2 * Math.PI * i * k / 16; x += re[i] * Math.cos(w) - im[i] * Math.sin(w); y += re[i] * Math.sin(w) + im[i] * Math.cos(w); } near(a[k], x, 1e-9); near(b[k], y, 1e-9); }
});
test('delay of the digital filter: a signal that starts later gives the same spectrum', () => {
  for (const late of [0, 20, 67.98]) twoLines({ nucleus: '1H', obs: OBS, sf: OBS, solvent: '', fid: { ...raw(4096, late), sw: SW, center: 5, delay: late } }, `delay ${late}`);
});
test('automatic phase: small lines next to a very high one, with a large difference over the width', () => {
  const n = 8192, re = new Float64Array(n), im = new Float64Array(n), sw = 25000, obs = 100;
  for (const [ppm, h] of [[160, 1], [145, 1.2], [120, 0.8], [100, 1], [70, 1.1], [40, 60], [18, 1]]) for (let i = 0; i < n; i++) { const x = i + 2.5, w = 2 * Math.PI * (ppm - 100) * obs / sw, a = h * Math.exp(-x * Math.PI * 3 / sw); re[i] += a * Math.cos(w * x + 1); im[i] += a * Math.sin(w * x + 1); }
  const { s, r } = run({ nucleus: '13C', obs, sf: obs, solvent: '', fid: { re, im, sw, center: 100, delay: 0 } });
  assert.ok(-s.min < 0.2 * s.max / 60, 'small lines hang down');
  assert.deepEqual(r.signals.map((q) => Math.round(q.center)), [160, 145, 120, 100, 70, 40, 18]);
});
test('baseline: a slow wave goes, the line stays', () => {
  const n = 16384, y = Float64Array.from({ length: n }, (_, i) => 5 * Math.sin(i / 3000) + 100 / (1 + ((i - 5000) / 6) ** 2) + 0.1 * Math.sin(i * 12.9)), b = Calc.baseline(y);
  near(y[5000] - b[5000], 100, 1.5); near(y[12000] - b[12000], 0, 0.4);
});
test('patterns of the first order', () => {
  const m = (at, height) => Calc.multiplicity(at.map((x, i) => ({ at: x, height: height[i], width: 1 })), 1);
  assert.equal(m([0], [1]).name, 's');
  assert.deepEqual(m([0, 8], [1, 0.9]), { name: 'd', J: [8] });
  assert.equal(m([0, 7, 14], [1, 2, 1]).name, 't');
  assert.equal(m([0, 7, 14, 21], [1, 3, 3, 1]).name, 'q');
  assert.deepEqual(m([0, 2, 8, 10], [1, 1, 1, 1]), { name: 'dd', J: [8, 2] });
  assert.equal(m([0, 3, 11, 13, 20], [1, 3, 1, 2, 1]).name, 'm');
});
test('area of one hydrogen', () => {
  near(Calc.oneH([20, 20, 30]), 10, 0.01); near(Calc.oneH([10.1, 29.7, 19.8, 0.2]), 10, 0.2);
  assert.equal(Calc.oneH([]), null);
});

test('example: benzocaine gives the shifts, couplings and hydrogens it was made from', () => {
  const d = Example.proton(), { set, s, r } = run(d), list = own(r);
  assert.deepEqual(list.map((q) => [q.center.toFixed(2), q.name, Math.round(q.H)]), [['7.86', 'd', 2], ['6.63', 'd', 2], ['4.32', 'q', 2], ['4.05', 'br s', 2], ['1.36', 't', 3]]);
  near(list[0].J[0], 8.7, 0.1); near(list[2].J[0], 7.1, 0.1);
  assert.deepEqual(r.signals.filter((q) => q.kind !== 'signal').map((q) => q.kind), ['solvent', 'water']);
  near(Signals.findSolvent(d, set, s).at, 7.26, 0.002);
  assert.equal(Signals.report(d, set, r, false), '¹H-NMR (400 MHz, CDCl₃) δ 7.86 (d, J = 8.7 Hz, 2H), 6.63 (d, J = 8.7 Hz, 2H), 4.32 (q, J = 7.1 Hz, 2H), 4.05 (br s, 2H), 1.36 (t, J = 7.1 Hz, 3H).');
  const c = Example.carbon(), x = run(c);
  assert.match(Signals.report(c, x.set, x.r, false), /δ 166\.7, 150\.8, 131\.5, 120\.1, 113\.8, 60\.3, 14\.4\.$/);
});
test('a doublet at the place of the solvent stays a signal; a shifted scale moves along', () => {
  const d = { nucleus: '1H', obs: OBS, sf: OBS, solvent: 'CDCl3', fid: null }, n = 8192, re = new Float64Array(n), im = new Float64Array(n);
  for (const ppm of [7.25, 7.27, 2]) for (let i = 0; i < n; i++) { const w = 2 * Math.PI * (ppm - 5) * OBS / SW, a = Math.exp(-i * Math.PI / SW); re[i] += a * Math.cos(w * i); im[i] += a * Math.sin(w * i); }
  d.fid = { re, im, sw: SW, center: 5, delay: 0 };
  assert.equal(run(d).r.signals[0].kind, 'signal');
  const { set, r } = run(d, { shift: 0.5 });
  assert.match(Signals.report(d, set, r, true), /7,76 \(d; J = 8,0 Hz/);
});

// ---------- figure ----------
test('figure: names are escaped, labels do not overlap, and the integral line ends at its area', () => {
  const d = Example.proton(), { s, r } = run(d), row = { y: s.y, left: s.left, step: s.step, top: r.top, name: '<b>&"', colour: '#111111', peaks: r.labels.map((p) => ({ ppm: p.ppm, height: p.height, s: p.ppm.toFixed(2) })), signals: own(r) };
  const opt = { w: 160, h: 95, font: 8, line: 0.8, from: 8.5, to: 0.5, zoom: 1, labels: true, integrals: true, curves: true, names: true, hDigits: 2, comma: true, accent: '#b8322a', xLabel: 'δ (ppm)', single: true }, fig = Figure.draw([row], opt);
  assert.ok(fig.svg.includes('&lt;b&gt;&amp;') && !fig.svg.includes('<b>'));
  assert.doesNotMatch(fig.svg, /NaN|undefined|Infinity/);
  const boxes = fig.hits.map((h) => h.box).sort((a, b) => a[0] - b[0]);
  boxes.forEach((b, i) => i && assert.ok(b[0] >= boxes[i - 1][2] - 0.01));
  const heights = [...fig.svg.matchAll(/<path d="(M[^"]+)"[^>]*stroke="#b8322a" stroke-width="0.7"/g)].map((m) => { const y = [...m[1].matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((q) => Number(q[1])); return y[0] - y.at(-1); });
  assert.equal(heights.length, 5);
  near(heights[4] / heights[0], row.signals[4].area / row.signals[0].area, 0.03);
  near(fig.fromX(fig.toX(4.32)), 4.32, 1e-9);
});
test('resolution in the PNG', () => {
  const png = new Uint8Array(40), out = Figure.withDpi(png, 300), v = new DataView(out.buffer);
  assert.equal(out.length, 61); assert.equal(v.getUint32(41), 11811); assert.equal(String.fromCharCode(...out.slice(37, 41)), 'pHYs');
});

// ---------- the same in every tool: keep these ----------

// ---------- structures ----------
// Atoms as 'C C O', bonds as '1-2 2=3 3#4'; places on a zigzag unless given.
const draw = (atoms, bonds, places) => ({ atoms: atoms.split(' ').map((el, i) => ({ el, q: 0, x: places?.[i][0] ?? i * 0.87, y: places?.[i][1] ?? (i % 2) / 2 })), bonds: bonds.split(' ').map((b) => { const [, a, n, c] = /(\d+)([-=#])(\d+)/.exec(b); return { a: a - 1, b: c - 1, n: '-=#'.indexOf(n) + 1 }; }) });
const predict = async (mol) => { const r = Predict.run(mol, await Predict.load()), of = (n) => r.rows.filter((x) => x.nucleus === n); return { r, H: of('1H'), C: of('13C') }; };
const benzene = (extra = []) => { const mol = { atoms: [], bonds: [] }; Board.ring(mol, 6, true, { atom: -1, x: 0, y: 0 }); for (const [i, el] of extra) { mol.atoms.push({ x: mol.atoms[i].x * 2, y: mol.atoms[i].y * 2, el, q: 0 }); mol.bonds.push({ a: i, b: mol.atoms.length - 1, n: 1 }); } return mol; };

test('structure: hydrogens, aromatic rings, charges and too many bonds', () => {
  const at = (m) => Molecule.analyse(m).at;
  assert.deepEqual(at(draw('C C O', '1-2 2-3')).map((a) => a.H), [3, 2, 1]);
  assert.ok(at(benzene()).every((a) => a.arom && a.H === 1));
  assert.ok(at(draw('C C C C C C', '1=2 2-3 3=4 4-5 5-6 6-1')).every((a) => !a.arom)); // cyclohexadiene
  assert.deepEqual(at(draw('C O C C C C', '1=2 1-3 1-4 1-5 5-6')).map((a) => !!a.over), [true, false, false, false, false, false]);
  const salt = draw('C N', '1-2'); salt.atoms[1].q = 1;
  assert.deepEqual(at(salt).map((a) => a.H), [3, 3]);
});
test('structure file: written and read again, and broken files refused', () => {
  const mol = benzene([[0, 'N'], [3, 'O']]); mol.atoms[6].q = 1;
  const back = Molecule.parse(Board.molfile(mol, 'Invented'));
  assert.deepEqual(back.atoms.map((a) => [a.el, a.q]), mol.atoms.map((a) => [a.el, a.q]));
  assert.deepEqual(back.bonds, mol.bonds);
  for (const s of ['', 'nope', Board.molfile(mol).slice(0, 300), Board.molfile(mol).replace('V2000', 'V3000')]) assert.equal(Molecule.parse(s), null);
});
test('drawing: a second ring on a bond gives naphthalene, whichever bond', () => {
  for (let k = 0; k < 6; k++) {
    const mol = benzene(); Board.ring(mol, 6, true, { bond: mol.bonds[k] });
    const { at } = Molecule.analyse(mol);
    assert.equal(mol.atoms.length, 10); assert.equal(mol.bonds.length, 11);
    assert.ok(at.every((a) => a.arom && !a.over), `bond ${k}`);
    assert.equal(at.reduce((s, a) => s + a.H, 0), 8);
  }
});
test('the order in which a structure is drawn does not matter', async () => {
  const order = [4, 0, 5, 2, 1, 3], a = draw('C C C O C C', '1-2 2=3 2-4 4-5 5-6'), b = { atoms: order.map((i) => a.atoms[i]), bonds: a.bonds.map((q) => ({ a: order.indexOf(q.b), b: order.indexOf(q.a), n: q.n })) };
  const short = (p) => p.r.rows.map((r) => [r.nucleus, r.ppm, r.H, r.name, r.atoms.length]);
  assert.deepEqual(short(await predict(a)), short(await predict(b)));
});
test('table: packing and unpacking', () => {
  const steps = Array.from({ length: Predict.STEPS }, (_, k) => new Map([[0, -300], [127, 5], [4294967295 - k, 7990]]));
  assert.deepEqual(Predict.unpack(Predict.pack(steps)), steps);
});
test('prediction: ethyl acetate, near the values in the table of Fulmer', async () => { // 1H in CDCl3: 2.05 s, 4.12 q, 1.26 t; 13C: 171.36, 60.49, 21.04, 14.19
  const { H, C } = await predict(draw('C C O O C C', '1-2 2=3 2-4 4-5 5-6'));
  assert.deepEqual(H.map((r) => [r.H, r.name, ...r.J]), [[2, 'q', 7], [3, 's'], [3, 't', 7]]);
  [4.12, 2.05, 1.26].forEach((v, i) => near(H[i].ppm, v, 0.3, '1H'));
  [171.36, 60.49, 21.04, 14.19].forEach((v, i) => near(C[i].ppm, v, 4, '13C'));
});
test('couplings: benzene ring, double bond on one side or across, and hydrogens that differ', async () => {
  const para = await predict(benzene([[0, 'Cl'], [3, 'N']]));
  assert.deepEqual(para.H.map((r) => [r.H, r.name, ...r.J]), [[2, 'd', 8], [2, 'd', 8]]);
  assert.equal(para.r.loose.length, 1);
  const J = async (y) => (await predict(draw('Cl C C Br', '1-2 2=3 3-4', [[-0.87, 0.5], [0, 0], [1, 0], [1.87, y]]))).H.map((r) => r.J[0]);
  assert.deepEqual([await J(0.5), await J(-0.5)], [[10, 10], [17, 17]]);
  const vinyl = (await predict(draw('Cl C C', '1-2 2=3'))).H;
  assert.deepEqual(vinyl.map((r) => [r.H, r.name]).sort(), [[1, 'dd'], [2, 'm']]);
  for (const r of vinyl) near(Predict.lines(r, 400).reduce((s, l) => s + l[1], 0), 1, 1e-9);
});
test('predicted spectrum: areas, names and shapes as they went in, also after moving a border', async () => {
  const { r } = await predict(draw('C C O O C C', '1-2 2=3 2-4 4-5 5-6')), d = Predict.spectrum(r, '1H', 400, 'Invented');
  const p = run(d, { base: false, signals: d.signals });
  assert.deepEqual(p.r.signals.map((q) => [q.H, q.name, q.label]), [[2, 'q', 'H-5'], [3, 's', 'H-1'], [3, 't', 'H-6']]);
  near(p.r.signals[0].area / p.r.signals[1].area, 2 / 3, 0.02);
  assert.equal(p.r.labels.length, 8);
  assert.equal(p.r.guessed, false);
  assert.equal(Predict.spectrum(r, '13C', 100, 'x').signals.length, 4);
});

test('tables: separators, quotes and numbers', () => {
  assert.deepEqual(Kit.parseCsv('\uFEFFa;b\r\n"x;1";"say ""hi"""\r\n\r\n'), [['a', 'b'], ['x;1', 'say "hi"']]);
  assert.deepEqual(Kit.parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(['12,4', '1.234,5', '1,234.5', '1.234.567', '-0.5', '1e-3', 'A1', '', '1,2,3'].map(Kit.number), [12.4, 1234.5, 1234.5, 1234567, -0.5, 0.001, null, null, null]);
  assert.equal(Kit.toCsv([['a;b', 1.5, '=1+1', '-3', null]], 'nl'), `\uFEFF"a;b";1,5;'=1+1;-3;\r\n`);
  assert.ok(Kit.isNewer('1.10.0', '1.9.3') && !Kit.isNewer('1.0.0', '1.0.0') && !Kit.isNewer('0.9.9', '1.0.0'));
});

test('Dutch and English have the same texts, and every text that is used exists', () => {
  const gaps = (s) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const T of [TEXT, KIT_TEXT]) {
    assert.deepEqual(Object.keys(T.nl).sort(), Object.keys(T.en).sort());
    for (const k of Object.keys(T.nl)) {
      assert.deepEqual(gaps(T.nl[k]), gaps(T.en[k]), k);
      assert.equal(Array.isArray(T.nl[k]) && T.nl[k].length, Array.isArray(T.en[k]) && T.en[k].length, k);
    }
  }
  const source = read('index.html') + read('app.js') + read('sketch.js') + read('kit.js');
  for (const [, k] of source.matchAll(/(?:data-t="|\bt\(')(\w+)["']/g)) if (!k.endsWith('_')) assert.ok(k in TEXT.nl || k in KIT_TEXT.nl, k);
});

test('every element that the code asks for is on the page', () => {
  const html = read('index.html');
  for (const [, id] of (read('app.js') + read('sketch.js') + read('kit.js')).matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('the build is one file that loads nothing from elsewhere', () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  const html = read(`dist/${TOOL.file}`);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!data:)|@import/);
});

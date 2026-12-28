'use strict';
// Invented measurements for the example buttons: raw signals calculated from rounded shifts of ethyl 4-aminobenzoate (benzocaine).
// Never put real data here: it ends up in a public repository.
const Example = (() => {
  // lines: [ppm, hydrogens or height, coupling pattern as [J, neighbours] or null, width in Hz]
  function fid(lines, { obs, sw, n, center, noise }) {
    const re = new Float64Array(n), im = new Float64Array(n);
    for (const [ppm, area, split, width] of lines) {
      const [J, count] = split ?? [0, 0];
      let c = [1];
      for (let k = 0; k < count; k++) c = [1, ...c.slice(1).map((v, i) => v + c[i]), 1];
      const total = c.reduce((a, b) => a + b);
      c.forEach((v, k) => {
        const w = 2 * Math.PI * ((ppm - center) * obs + (k - count / 2) * J) / sw, decay = Math.exp(-Math.PI * width / sw);
        let a = area * v / total * 1000;
        for (let i = 0; i < n; i++, a *= decay) { re[i] += a * Math.cos(w * i + 0.9); im[i] += a * Math.sin(w * i + 0.9); }
      });
    }
    let seed = 20261228;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
    for (let i = 0; i < n; i++) { re[i] += noise * gauss(); im[i] += noise * gauss(); }
    return { re, im, sw, center, delay: 0 };
  }
  const about = { warn: [], kind: 'example', solvent: 'CDCl3', scans: null, invented: true };
  return {
    proton: () => ({ ...about, name: 'Benzocaïne', nucleus: '1H', obs: 400.13, sf: 400.13, fid: fid([[7.86, 2, [8.7, 1], 1], [7.26, 0.25, null, 0.9], [6.63, 2, [8.7, 1], 1], [4.32, 2, [7.1, 3], 0.9], [4.05, 2, null, 9], [1.56, 0.18, null, 3], [1.36, 3, [7.1, 2], 0.9]], { obs: 400.13, sw: 6400, n: 16384, center: 5, noise: 14 }) }),
    carbon: () => ({ ...about, name: 'Benzocaïne', nucleus: '13C', obs: 100.61, sf: 100.61, fid: fid([[166.7, 0.5, null, 1.5], [150.8, 0.55, null, 1.5], [131.5, 2, null, 1.5], [120.1, 0.5, null, 1.5], [113.8, 2, null, 1.5], [77.16, 2.4, null, 1.5], [77.48, 2.4, null, 1.5], [76.84, 2.4, null, 1.5], [60.3, 1, null, 1.5], [14.4, 1, null, 1.5]], { obs: 100.61, sw: 24000, n: 32768, center: 100, noise: 60 }) }),
  };
})();
globalThis.Example = Example;

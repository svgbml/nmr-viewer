'use strict';
// From raw signal to a list of signals, without anything from the screen.
const Calc = (() => {
  // ---------- Fourier transform ----------
  const twiddles = new Map();
  function fft(re, im) { // in place; the length must be a power of 2
    const n = re.length;
    if (!twiddles.has(n)) twiddles.set(n, [Float64Array.from({ length: n / 2 }, (_, i) => Math.cos(2 * Math.PI * i / n)), Float64Array.from({ length: n / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / n))]);
    const [c, s] = twiddles.get(n);
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let q = re[i]; re[i] = re[j]; re[j] = q; q = im[i]; im[i] = im[j]; im[j] = q; }
    }
    for (let len = 2; len <= n; len *= 2) for (let half = len / 2, step = n / len, i = 0; i < n; i += len) for (let k = 0; k < half; k++) {
      const a = i + k, b = a + half, wr = c[k * step], wi = s[k * step], xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
  const power2 = (n) => 2 ** Math.ceil(Math.log2(n));

  // Line broadening in Hz, zero filling to at least twice the measured length, Fourier transform.
  function transform(fid, sf, { lb = 0, mirror = false, points = Infinity } = {}) {
    const m = Math.min(fid.re.length, points), n = power2(m) * 2, re = new Float64Array(n), im = new Float64Array(n), d = fid.delay;
    // The mean of the last part is an offset of the receiver, which would give a spike in the middle.
    const from = Math.floor(m * 0.9);
    let or = 0, oi = 0;
    for (let i = from; i < m; i++) { or += fid.re[i]; oi += fid.im[i]; }
    or /= m - from; oi /= m - from;
    // A digital filter puts the start of the signal d points later. The part before it is moved to the end, where negative times belong.
    const whole = Math.floor(d), part = d - whole;
    for (let i = 0; i < m; i++) {
      const w = Math.exp(-Math.PI * lb * Math.abs(i - d) / fid.sw) * (d === 0 && i === 0 ? 0.5 : 1), to = (i - whole + n) % n;
      re[to] = (fid.re[i] - or) * w; im[to] = (fid.im[i] - oi) * w * (mirror ? -1 : 1);
    }
    fft(re, im);
    // Highest shift first, as spectra are drawn.
    const outR = new Float64Array(n), outI = new Float64Array(n), half = n / 2, sign = mirror ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const f = half - 1 - i, k = (f + n) % n, a = sign * 2 * Math.PI * part * f / n, c = Math.cos(a), s = Math.sin(a);
      outR[i] = re[k] * c - im[k] * s; outI[i] = re[k] * s + im[k] * c;
    }
    const step = fid.sw / sf / n;
    return { re: outR, im: outI, left: fid.center + (half - 1) * step, step };
  }

  // ---------- phase ----------
  // p0 and p1 in degrees; p1 is the change over the whole width, around the pivot (a fraction from the left).
  function phase({ re, im }, p0, p1, pivot = 0) {
    const n = re.length, out = new Float64Array(n), d = p1 * Math.PI / 180 / n, a0 = p0 * Math.PI / 180 - d * pivot * n, cd = Math.cos(d), sd = Math.sin(d);
    let c = Math.cos(a0), s = Math.sin(a0);
    for (let i = 0; i < n; i++) { out[i] = re[i] * c - im[i] * s; const q = c * cd - s * sd; s = s * cd + c * sd; c = q; }
    return out;
  }
  function minimise(f, start, size, rounds = 120) { // Nelder and Mead, two variables
    let pts = [start, [start[0] + size[0], start[1]], [start[0], start[1] + size[1]]].map((x) => ({ x, v: f(x) }));
    for (let k = 0; k < rounds; k++) {
      pts.sort((a, b) => a.v - b.v);
      const [a, b, c] = pts;
      if (Math.abs(a.x[0] - c.x[0]) + Math.abs(a.x[1] - c.x[1]) < 0.02) break;
      const mid = [(a.x[0] + b.x[0]) / 2, (a.x[1] + b.x[1]) / 2], at = (t) => { const x = [mid[0] + t * (c.x[0] - mid[0]), mid[1] + t * (c.x[1] - mid[1])]; return { x, v: f(x) }; };
      const r = at(-1);
      if (r.v < a.v) { const e = at(-2); pts[2] = e.v < r.v ? e : r; } else if (r.v < b.v) pts[2] = r;
      else { const q = at(r.v < c.v ? -0.5 : 0.5); if (q.v < Math.min(c.v, r.v)) pts[2] = q; else pts = [a, ...[b, c].map((p) => { const x = [(p.x[0] + a.x[0]) / 2, (p.x[1] + a.x[1]) / 2]; return { x, v: f(x) }; })]; }
    }
    return pts.sort((a, b) => a.v - b.v)[0];
  }
  // The phase of every clear line: the sum over a line keeps only its upright part. cost: 0 if all lines are upright, 2 if all hang down.
  function linePhases({ re, im }) {
    const n = re.length, size = Float64Array.from(re, (v, i) => Math.hypot(v, im[i])), list = [];
    for (const p of peaks(size, 7 * median(size))) {
      const w = Math.max(2, Math.min(200, p.width)), a = p.i - w, b = p.i + w;
      if (a < 0 || b >= n) continue;
      let x = 0, y = 0;
      const ex = (re[a] + re[b]) / 2, ey = (im[a] + im[b]) / 2;
      for (let i = a; i <= b; i++) { x += re[i] - ex; y += im[i] - ey; }
      list.push({ at: p.i / n, angle: Math.atan2(y, x), weight: Math.sqrt(p.prominence) });
    }
    // The foot of a much higher line turns the phase of a small one, so those do not count. No line counts more than three ordinary ones.
    const use = list.filter((l) => !list.some((h) => h.weight > 2.5 * l.weight && Math.abs(h.at - l.at) < 0.02)), most = 3 * median(use.map((l) => l.weight));
    for (const l of use) l.weight = Math.min(l.weight, most);
    const total = use.reduce((q, l) => q + l.weight, 0) || 1, turn = Math.PI / 180;
    return { count: use.length, cost: ([p0, p1]) => use.reduce((q, l) => q + l.weight * (1 - Math.cos(l.angle + (p0 + p1 * l.at) * turn)), 0) / total + Math.abs(p1) * 3e-5 + Math.max(0, Math.abs(p1) - 1000) * 0.001 };
  }
  // Entropy of the first derivative plus a penalty for negative points: Chen, Weng, Goh and Garland (2002).
  function autoPhase(spec) {
    const k = Math.max(1, Math.floor(spec.re.length / 16384)), n = Math.floor(spec.re.length / k), re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) { for (let q = 0; q < k; q++) { re[i] += spec.re[i * k + q]; im[i] += spec.im[i * k + q]; } }
    if (!re.some((v) => v) && !im.some((v) => v)) return { p0: 0, p1: 0 };
    const cost = ([p0, p1]) => {
      const y = phase({ re, im }, p0, p1);
      let sum = 0, plog = 0, neg = 0, all = 0;
      for (let i = 1; i < n; i++) { const d = Math.abs(y[i] - y[i - 1]); sum += d; if (d > 0) plog += d * Math.log(d); if (y[i] < 0) neg += y[i] * y[i]; all += y[i] * y[i]; }
      return Math.log(sum) - plog / sum + 40 * neg / all + Math.max(0, Math.abs(p1) - 360) * 0.001;
    };
    let best = null;
    const tries = [];
    for (let p0 = 0; p0 < 360; p0 += 40) for (const p1 of [-300, -180, -90, -30, 0, 30, 90, 180, 300]) tries.push({ x: [p0, p1], v: cost([p0, p1]) });
    tries.sort((a, b) => a.v - b.v);
    for (const { x } of tries.slice(0, 5)) { const r = minimise(cost, x, [15, 15]); if (!best || r.v < best.v) best = r; }
    // With one very high line the entropy hardly sees the small ones. If those end up out of phase, the phases of the lines themselves decide.
    const lines = linePhases(spec), wrong = lines.cost(best.x);
    if (lines.count > 4 && wrong > 0.1) {
      let own = null;
      for (let a = 0; a < 360; a += 40) for (let b = -1000; b <= 1000; b += 50) { const x = [a, b], v = lines.cost(x); if (!own || v < own.v) own = { x, v }; }
      own = minimise(lines.cost, own.x, [10, 10]);
      if (own.v < 0.5 * wrong) best = own;
    }
    const p0 = ((best.x[0] + 180) % 360 + 360) % 360 - 180;
    return { p0: Math.round(p0 * 10) / 10, p1: Math.round(best.x[1] * 10) / 10 };
  }

  // ---------- noise and baseline ----------
  const median = (a) => { const s = Float64Array.from(a).sort(), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
  // Standard deviation of the quietest quarter of the spectrum, from differences so that a slope does not count.
  function noise(y) {
    const parts = 64, len = Math.floor(y.length / parts), list = [];
    for (let k = 1; k < parts - 1; k++) {
      let mean = 0, m2 = 0, sx = 0;
      for (let i = 0; i < len; i++) { const v = y[k * len + i], x = i - (len - 1) / 2; mean += v; sx += x * v; }
      mean /= len;
      const slope = sx / (len * (len * len - 1) / 12);
      for (let i = 0; i < len; i++) { const r = y[k * len + i] - mean - slope * (i - (len - 1) / 2); m2 += r * r; }
      const sd = Math.sqrt(m2 / len);
      if (sd > 0) list.push(sd);
    }
    list.sort((a, b) => a - b);
    return list.length ? median(list.slice(0, Math.max(1, list.length >> 2))) : 0;
  }
  // The spectrum is cut into short pieces. Pieces with a signal are left out, and a stiff smooth line is laid through the rest (Whittaker).
  function baseline(y) {
    const bins = Math.min(1024, y.length >> 2), len = y.length / bins, mid = new Float64Array(bins), sd = new Float64Array(bins);
    for (let k = 0; k < bins; k++) {
      const part = y.subarray(Math.floor(k * len), Math.floor((k + 1) * len));
      mid[k] = median(part);
      let m = 0, v = 0;
      for (const q of part) m += q;
      m /= part.length;
      for (const q of part) v += (q - m) ** 2;
      sd[k] = Math.sqrt(v / part.length);
    }
    const quiet = median(Float64Array.from(sd).sort().subarray(0, bins >> 2)), w = Float64Array.from(sd, (v) => (v <= 3 * quiet ? 1 : 0));
    // Feet of high peaks look quiet: leave out the neighbours too.
    const open = w.slice();
    for (let k = 0; k < bins; k++) if (!open[k]) for (let q = -2; q <= 2; q++) if (k + q >= 0 && k + q < bins) w[k + q] = 0;
    if (w.reduce((a, b) => a + b) < bins * 0.1) return null;
    let z = whittaker(mid, w, 2e4);
    for (let round = 0; round < 4; round++) {
      const rest = [...mid].map((v, k) => v - z[k]), spread = 1.4826 * median(rest.filter((_, k) => w[k]).map(Math.abs)) || quiet;
      for (let k = 0; k < bins; k++) if (w[k] && rest[k] > 3 * spread) w[k] = 0.02;
      z = whittaker(mid, w, 2e4);
    }
    const out = new Float64Array(y.length);
    for (let i = 0; i < y.length; i++) { const p = Math.min(bins - 1, Math.max(0, (i + 0.5) / len - 0.5)), k = Math.min(bins - 2, Math.floor(p)); out[i] = z[k] + (z[k + 1] - z[k]) * (p - k); }
    return out;
  }
  function whittaker(y, w, stiff) { // second differences; a band of five, solved directly
    const n = y.length, d = new Float64Array(n), e = new Float64Array(n), f = new Float64Array(n), z = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let a = w[i] + 1e-9 + stiff * ((i > 1 ? 1 : 0) + (i > 0 && i < n - 1 ? 4 : 0) + (i < n - 2 ? 1 : 0)), b = i < n - 1 ? stiff * -((i > 0 ? 2 : 0) + (i < n - 2 ? 2 : 0)) : 0;
      if (i > 0) { a -= e[i - 1] ** 2 * d[i - 1]; b -= e[i - 1] * f[i - 1] * d[i - 1]; }
      if (i > 1) a -= f[i - 2] ** 2 * d[i - 2];
      d[i] = a; e[i] = b / a; f[i] = i < n - 2 ? stiff / a : 0;
      z[i] = w[i] * y[i] - (i > 0 ? e[i - 1] * z[i - 1] : 0) - (i > 1 ? f[i - 2] * z[i - 2] : 0);
    }
    for (let i = n - 1; i >= 0; i--) z[i] = z[i] / d[i] - (i < n - 1 ? e[i] * z[i + 1] : 0) - (i < n - 2 ? f[i] * z[i + 2] : 0);
    return z;
  }

  // ---------- peaks ----------
  // Tops that stand out at least `least` above the valleys next to them. at: position in points, between the measured points.
  function peaks(y, least) {
    const tops = [], up = [];
    for (let i = 1; i < y.length - 1; i++) if (y[i] > least && y[i] > y[i - 1] && y[i] >= y[i + 1]) up.push(i);
    // Lowest point between a top and the nearest higher point on each side, with a stack: fast for long lists.
    const low = (order) => {
      const out = new Map(), stack = [];
      let last = null;
      for (const i of order) {
        let floor = Infinity;
        for (let k = last ?? (order[0] === up[0] ? 0 : y.length - 1); k !== i; k += Math.sign(i - k)) floor = Math.min(floor, y[k]);
        while (stack.length && y[stack[stack.length - 1].i] <= y[i]) floor = Math.min(floor, stack.pop().floor);
        out.set(i, floor);
        stack.push({ i, floor });
        last = i;
      }
      return out;
    };
    const a = low(up), b = low([...up].reverse());
    for (const i of up) {
      const prominence = y[i] - Math.max(a.get(i), b.get(i));
      if (prominence < least) continue;
      const l = y[i - 1], c = y[i], r = y[i + 1], q = l - 2 * c + r, shift = q < 0 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * q))) : 0;
      let u = i, v = i;
      while (u > 0 && y[u] > c / 2) u--;
      while (v < y.length - 1 && y[v] > c / 2) v++;
      tops.push({ i, at: i + shift, height: c - (l - r) * shift / 4, prominence, width: v - u });
    }
    return tops;
  }

  // ---------- signals ----------
  // Peaks closer than `gap` Hz belong together. Returns borders in points.
  function group(list, hzPerPoint, n, gap) {
    const groups = [];
    for (const p of list) { const g = groups[groups.length - 1]; if (g && (p.at - g[g.length - 1].at) * hzPerPoint < gap) g.push(p); else groups.push([p]); }
    const edges = groups.map((g) => { const wide = Math.max(12 / hzPerPoint, 10 * median(g.map((p) => p.width))); return [g[0].at - wide, g[g.length - 1].at + wide]; });
    return edges.map(([a, b], k) => [Math.max(0, k ? Math.max(a, (groups[k - 1].at(-1).at + groups[k][0].at) / 2) : a), Math.min(n - 1, k < edges.length - 1 ? Math.min(b, (groups[k].at(-1).at + groups[k + 1][0].at) / 2) : b)]);
  }
  function sum(y, a, b) { let s = 0; for (let i = Math.max(0, Math.ceil(a)), e = Math.min(y.length - 1, Math.floor(b)); i <= e; i++) s += y[i]; return s; }

  const NAMES = { 5: 'quint', 6: 'sext', 7: 'sept' };
  // Only patterns of the first order with a clear shape get a name; the rest is a multiplet.
  function multiplicity(lines, hz) { // lines: { at, height } in points, hz: per point
    const high = Math.max(...lines.map((l) => l.height)), use = lines.filter((l) => l.height > 0.06 * high), n = use.length;
    if (n < 2) return { name: use[0] && use[0].width * hz > 8 ? 'br s' : 's', J: [] };
    const gaps = use.slice(1).map((l, i) => (l.at - use[i].at) * hz), mean = gaps.reduce((a, b) => a + b) / gaps.length, h = use.map((l) => l.height / high);
    if (mean > 0 && Math.min(...gaps) < 0.4) return { name: 'm', J: [] };
    const even = gaps.every((g) => Math.abs(g - mean) < Math.max(0.35, 0.08 * mean));
    if (n === 2) return h[0] > 0.45 && h[1] > 0.45 && mean < 20 ? { name: 'd', J: [mean] } : { name: 'm', J: [] };
    if (n <= 7 && even) {
      let c = [1];
      for (let k = 1; k < n; k++) c = [1, ...c.slice(1).map((v, i) => v + c[i]), 1];
      const most = Math.max(...c);
      if (c.every((v, i) => h[i] > 0.55 * v / most - 0.03 && h[i] < 1.6 * v / most + 0.03)) return { name: n === 3 ? 't' : n === 4 ? 'q' : NAMES[n], J: [mean] };
    }
    if (n === 4 && Math.min(...h) > 0.4 && Math.abs(gaps[0] - gaps[2]) < Math.max(0.4, 0.1 * gaps[0])) return { name: 'dd', J: [gaps[0] + gaps[1], (gaps[0] + gaps[2]) / 2] };
    return { name: 'm', J: [] };
  }

  // Which area is one hydrogen? Tries every larger signal as 1, 2, 3, 6 or 9 hydrogens and takes the unit that makes the areas closest to
  // whole numbers, with as few hydrogens as possible. Something below half a hydrogen counts as an impurity, at a price.
  function oneH(areas) {
    const high = Math.max(0, ...areas), a = areas.filter((v) => v > 0.04 * high);
    if (!a.length) return null;
    let best = null;
    for (const v of a) for (const k of [1, 2, 3, 6, 9]) {
      const unit = v / k;
      let off = 0, total = 0;
      for (const q of a) { const h = q / unit; total += h; off += h < 0.6 ? 0.3 : Math.abs(h - Math.round(h)) / Math.sqrt(h); }
      const cost = off / a.length + 0.006 * total;
      if (!best || cost < best.cost) best = { unit, cost };
    }
    // The unit that fits all whole numbers best, not just the signal it started from.
    let top = 0, low = 0;
    for (const q of a) { const n = Math.round(q / best.unit); if (n) { top += q; low += n; } }
    return low ? top / low : best.unit;
  }

  // ---------- solvents ----------
  // Shifts in ppm of the solvent that is left (H), the solvent carbon (C) and water in it (W): Fulmer et al. (2010).
  const SOLVENTS = {
    CDCl3: { is: /cdcl3|chloroform/, H: [7.26], C: [77.16], W: 1.56 }, CD2Cl2: { is: /cd2cl2|methylene|dichloromethane/, H: [5.32], C: [53.84], W: 1.52 },
    'DMSO-d6': { is: /dmso|dimethylsulf/, H: [2.5], C: [39.52], W: 3.33 }, CD3OD: { is: /meod|cd3od|methanol/, H: [3.31], C: [49], W: 4.87 },
    'acetone-d6': { is: /acetone/, H: [2.05], C: [29.84, 206.26], W: 2.84 }, CD3CN: { is: /cd3cn|acetonitril/, H: [1.94], C: [1.32, 118.26], W: 2.13 },
    C6D6: { is: /c6d6|benzene/, H: [7.16], C: [128.06], W: 0.4 }, D2O: { is: /d2o|deuteriumoxide|water/, H: [4.79], C: [], W: null },
    'THF-d8': { is: /thf|tetrahydrofuran/, H: [3.58, 1.72], C: [67.21, 25.31], W: 2.46 }, 'toluene-d8': { is: /tol/, H: [2.08], C: [20.43], W: 0.43 },
  };
  const solvent = (s) => { s = String(s).toLowerCase().replace(/[\s_-]/g, ''); return Object.keys(SOLVENTS).find((k) => k.toLowerCase().replace('-', '') === s) ?? Object.keys(SOLVENTS).find((k) => SOLVENTS[k].is.test(s)) ?? ''; };

  function ticks(from, to, most) {
    const rough = (to - from) / Math.max(1, most), ten = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].map((k) => k * ten).find((s) => s >= rough * 0.999);
    const values = [];
    for (let k = Math.ceil(from / step - 1e-9); k * step <= to + step * 1e-9; k++) values.push(k * step);
    return { step, values, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
  }
  return { fft, transform, phase, autoPhase, noise, baseline, peaks, group, sum, multiplicity, oneH, SOLVENTS, solvent, ticks, median };
})();
globalThis.Calc = Calc;

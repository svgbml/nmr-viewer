'use strict';
// From one opened measurement and its settings to a spectrum with named signals. No screen needed.
// Positions in the settings are the ppm of the file; `shift` is added when they are shown.
const Signals = (() => {
  const isH = (d) => d.nucleus === '1H', isC = (d) => d.nucleus === '13C';
  const counts = (d) => d.nucleus === '1H' || d.nucleus === '19F'; // nuclei of which the areas say something

  function settings(d) {
    return { source: d.spec ? 'spec' : 'fid', lb: isH(d) ? 0.3 : d.nucleus === '19F' ? 0.5 : 2, mirror: !!d.fid?.mirror, base: true,
      phase: { fid: null, spec: { p0: 0, p1: 0 } }, shift: 0, solvent: Calc.solvent(d.solvent), least: isH(d) ? 45 : 34, negative: null, added: [], removed: [], signals: null, unit: null };
  }
  // ---------- spectrum ----------
  // cache keeps what does not change while a slider moves.
  function process(d, set, cache = {}) {
    const key = [set.source, set.lb, set.mirror].join();
    if (cache.key !== key) {
      cache.key = key;
      cache.spec = set.source === 'fid' ? Calc.transform(d.fid, d.sf, { lb: set.lb, mirror: set.mirror }) : d.spec;
      let top = 0, at = 0;
      const { re, im } = cache.spec;
      for (let i = 0; i < re.length; i++) { const m = im ? re[i] * re[i] + im[i] * im[i] : re[i] * re[i]; if (m > top) { top = m; at = i; } }
      cache.pivot = at / re.length;
    }
    const { spec, pivot } = cache, problems = [];
    let phase = set.phase[set.source];
    if (!phase) { const a = Calc.autoPhase(spec); phase = set.phase[set.source] = { p0: wrap(a.p0 + a.p1 * pivot), p1: a.p1, auto: true }; }
    const y = spec.im ? Calc.phase(spec, phase.p0, phase.p1, pivot) : spec.re.slice();
    if (set.base) { const b = Calc.baseline(y); if (b) for (let i = 0; i < y.length; i++) y[i] -= b[i]; else problems.push('noteBase'); }
    const noise = Calc.noise(y);
    let max = 0, min = 0;
    for (const v of y) { if (v > max) max = v; if (v < min) min = v; }
    return { y, left: spec.left, step: spec.step, hz: spec.step * d.sf, noise, max, min, phase, pivot, hasImaginary: !!spec.im, problems };
  }
  const wrap = (a) => Math.round((((a + 180) % 360 + 360) % 360 - 180) * 10) / 10;
  const least = (set) => 0.0005 * 1000 ** (set.least / 100); // slider 0..100 becomes 0.05 % .. 50 % of the highest signal

  // ---------- peaks ----------
  function findPeaks(d, set, s) {
    const negative = set.negative ?? (set.source === 'spec' && !isH(d) && -s.min > 0.3 * s.max);
    const list = (y, sign) => { // the solvent does not decide what counts as small
      const all = Calc.peaks(y, Math.max(5 * s.noise, least(set) * 0.02 * Math.max(s.max, -s.min))).map((p) => ({ ...p, height: p.height * sign, ppm: s.left - p.at * s.step }));
      return all;
    };
    const all = [...list(s.y, 1), ...(negative ? list(s.y.map((v) => -v), -1) : [])].sort((a, b) => a.at - b.at);
    const own = all.filter((p) => !inSolvent(d, set, p.ppm + set.shift)), high = Math.max(0, ...(own.length ? own : all).map((p) => Math.abs(p.height)));
    return { negative, high, all: all.filter((p) => Math.abs(p.prominence) >= least(set) * high) };
  }
  // The window in which the signal of the solvent is expected, in ppm.
  const windows = (d, set) => { const s = Calc.SOLVENTS[set.solvent]; return !s ? [] : isH(d) ? [...s.H.map((p) => [p, 0.035, 'solvent']), ...(s.W ? [[s.W, 0.06, 'water']] : [])] : isC(d) ? s.C.map((p) => [p, 1.1, 'solvent']) : []; };
  const inSolvent = (d, set, ppm) => windows(d, set).find(([p, wide]) => Math.abs(ppm - p) <= wide)?.[2] ?? null;

  // ---------- signals ----------
  let nextId = 1;
  function autoSignals(d, set, s, found) {
    if (counts(d)) return Calc.group(found.all.filter((p) => p.height > 0), s.hz, s.y.length, 18).map(([a, b]) => {
      const sig = { id: `a${Math.round(a)}`, a: s.left - a * s.step, b: s.left - b * s.step, label: '', mult: null };
      // A solvent is one line or a narrow bundle. A doublet of 7 Hz at the same place is a signal of the sample.
      const inside = found.all.filter((p) => p.ppm <= sig.a && p.ppm >= sig.b), high = inside.reduce((x, y) => (y.height > x.height ? y : x), inside[0]);
      const main = inside.filter((p) => p.height > 0.15 * high.height), narrow = main.every((p, i) => !i || (main[i - 1].ppm - p.ppm) * d.sf < 3.5);
      return { ...sig, kind: (narrow ? inSolvent(d, set, middle(main) + set.shift) : null) ?? 'signal' };
    });
    const out = [], half = 6 / d.sf;
    for (const p of found.all) {
      const kind = inSolvent(d, set, p.ppm + set.shift) ?? 'signal', last = out.at(-1);
      if (kind === 'solvent' && last?.kind === 'solvent') last.b = p.ppm - half; else out.push({ id: `a${Math.round(p.at)}`, a: p.ppm + half, b: p.ppm - half, label: '', mult: null, kind });
    }
    out.forEach((q, i) => { const next = out[i + 1]; if (next && next.a > q.b) q.b = next.a = (next.a + q.b) / 2; });
    return out;
  }
  const middle = (list) => { let w = 0, m = 0; for (const p of list) { w += Math.abs(p.height); m += Math.abs(p.height) * p.ppm; } return w ? m / w : NaN; };

  function derive(d, set, s) {
    const found = findPeaks(d, set, s), near = 2.5 / d.sf;
    const auto = !set.signals, list = (set.signals ?? autoSignals(d, set, s, found)).map((q) => ({ ...q })).sort((x, y) => y.a - x.a);
    const labels = found.all.filter((p) => !set.removed.some((r) => Math.abs(r - p.ppm) < 0.15 * near));
    for (const ppm of set.added) if (!labels.some((p) => Math.abs(p.ppm - ppm) < 0.15 * near)) labels.push({ ppm, at: (s.left - ppm) / s.step, height: s.y[Math.round((s.left - ppm) / s.step)] ?? 0, width: 0, added: true });
    for (const q of list) {
      const a = (s.left - q.a) / s.step, b = (s.left - q.b) / s.step;
      q.lines = found.all.filter((p) => p.at >= a && p.at <= b);
      q.area = Calc.sum(s.y, a, b) * s.step;
      const high = Math.max(0, ...q.lines.map((p) => Math.abs(p.height))), main = q.lines.filter((p) => Math.abs(p.height) > 0.06 * high);
      const m = counts(d) ? Calc.multiplicity(q.lines, s.hz) : { name: 's', J: [] };
      if (q.fixed) Object.assign(m, { name: q.fixed.name, J: q.fixed.J }); // predicted: known, not measured from the lines
      q.found = m.name;
      q.name = q.mult ?? m.name;
      q.J = q.name === m.name ? m.J : [];
      q.center = main.length ? (q.name === 'm' ? (main[0].ppm + main.at(-1).ppm) / 2 : middle(main)) : (q.a + q.b) / 2;
      q.edges = main.length ? [main[0].ppm, main.at(-1).ppm] : [q.a, q.b];
      q.empty = !main.length;
      if (q.fixed) q.center = q.fixed.ppm;
      q.H = null;
    }
    let unit = null, guessed = false;
    if (counts(d)) {
      const real = list.filter((q) => q.kind === 'signal' && q.area > 0), chosen = set.unit && real.find((q) => q.id === set.unit.id);
      if (chosen) unit = chosen.area / set.unit.H; else { unit = Calc.oneH(real.map((q) => q.area)); guessed = !d.predicted; }
      if (unit) for (const q of list) if (q.kind === 'signal') q.H = q.fixed ? q.fixed.H : q.area / unit;
    }
    // The highest point that is not solvent sets the height of the figure.
    let top = 0;
    for (const p of found.all) if (!list.some((q) => q.kind !== 'signal' && p.ppm <= q.a && p.ppm >= q.b)) top = Math.max(top, p.height);
    if (found.negative) top = Math.max(top, 0.35 * -s.min);
    return { signals: list, labels: labels.sort((x, y) => y.ppm - x.ppm), auto, guessed, unit, top: top || s.max || 1, negative: found.negative, least: least(set) };
  }

  // Where is the solvent in this file? Looks around the expected place for the highest signal and takes the middle of its lines.
  function findSolvent(d, set, s) {
    const spec = Calc.SOLVENTS[set.solvent], expected = isH(d) ? spec?.H[0] : isC(d) ? spec?.C[0] : undefined;
    if (expected === undefined) return null;
    const reach = isH(d) ? 0.35 : 3.5, from = Math.floor((s.left - expected - reach) / s.step), to = Math.ceil((s.left - expected + reach) / s.step);
    if (from < 0 || to >= s.y.length) return null;
    const list = Calc.peaks(s.y.subarray(from, to), 8 * s.noise).map((p) => ({ ...p, ppm: s.left - (p.at + from) * s.step }));
    if (!list.length) return null;
    const there = list.filter((p) => Math.abs(p.ppm - expected) < (isH(d) ? 0.015 : 0.12)), best = (there.length ? there : list).reduce((a, b) => (b.height > a.height ? b : a)), gap = (isH(d) ? 3.5 : 45) / d.sf, k = list.indexOf(best);
    let a = k, b = k;
    while (a > 0 && list[a - 1].ppm - list[a].ppm < gap && list[a - 1].height > 0.08 * best.height) a--;
    while (b < list.length - 1 && list[b].ppm - list[b + 1].ppm < gap && list[b + 1].height > 0.08 * best.height) b++;
    return { at: middle(list.slice(a, b + 1)), expected, lines: b - a + 1 };
  }

  // ---------- text for a report ----------
  const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', SUB = '₀₁₂₃₄₅₆₇₈₉';
  const nucleusText = (n) => n.replace(/^\d+/, (m) => [...m].map((c) => SUP[c]).join(''));
  const solventText = (s) => (/^(CDCl3|CD2Cl2|CD3OD|CD3CN|C6D6|D2O)$/.test(s) ? s.replace(/\d/g, (c) => SUB[c]) : s.replace(/d(\d)$/, (_, c) => `d${SUB[c]}`));
  function report(d, set, r, comma) {
    const n = (v, k) => { const t = v.toFixed(k).replace(/^-(?=0\.?0*$)/, '').replace('-', '−'); return comma ? t.replace('.', ',') : t; }, digits = counts(d) ? 2 : 1, sep = comma ? '; ' : ', ';
    const head = [`${Math.round(d.obs)} MHz`, solventText(set.solvent) || d.solvent].filter(Boolean).join(sep);
    const items = r.signals.filter((q) => q.kind === 'signal' && !q.empty && (q.H === null || q.H >= 0.5)).map((q) => {
      const at = q.center + set.shift, note = q.label ? `${sep}${q.label}` : '';
      if (!counts(d)) return n(at, digits) + (q.label ? ` (${q.label})` : '');
      const [x, y] = q.edges.map((v) => n(v + set.shift, digits)), place = q.name === 'm' && x !== y ? `${x}${/−/.test(x + y) ? ' – ' : '–'}${y}` : n(at, digits);
      const J = q.J.length ? `${sep}J = ${q.J.map((v) => n(v, 1)).join(sep)} Hz` : '';
      return `${place} (${q.name}${J}${q.H === null ? '' : `${sep}${Math.max(1, Math.round(q.H))}${d.nucleus === '1H' ? 'H' : 'F'}`}${note})`;
    });
    return `${nucleusText(d.nucleus)}${d.nucleus ? '-' : ''}NMR (${head}) δ ${items.join(sep)}.`;
  }
  return { settings, process, derive, findSolvent, report, counts, nucleusText, solventText, wrap, near: (p, q, d) => Math.abs(p - q) < 0.4 / d.sf };
})();
globalThis.Signals = Signals;

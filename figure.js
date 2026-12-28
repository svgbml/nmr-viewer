'use strict';
// Draws the figure as SVG text. All sizes are in points (1/72 inch); the figure gets its real size in millimetres.
// Every spectrum gets its own band, from top to bottom: shifts, spectrum, integrals, names of the signals.
const Figure = (() => {
  const PT = 72 / 25.4, INK = '#1a1a1a';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
  const f = (n) => String(Math.round(n * 100) / 100);
  const guess = (s, size) => [...s].reduce((w, c) => w + (/[ilj.,:;'|!]/.test(c) ? 0.28 : /[mwMW%]/.test(c) ? 0.86 : /[A-Z]/.test(c) ? 0.68 : 0.556), 0) * size; // when there is no browser to measure in

  // Moves labels sideways, as little as possible, until none overlap. list: { x, w }; adds `to`.
  function spread(list, left, right, gap) {
    const blocks = [];
    for (const p of [...list].sort((a, b) => a.x - b.x)) {
      blocks.push({ items: [p], w: p.w, want: p.x });
      for (;;) {
        const b = blocks.at(-1), a = blocks.at(-2), at = (q) => Math.min(right - q.w / 2, Math.max(left + q.w / 2, q.want));
        if (!a || at(a) + a.w / 2 + gap <= at(b) - b.w / 2) break;
        blocks.splice(-2);
        const items = [...a.items, ...b.items], w = a.w + gap + b.w;
        let off = -w / 2, sum = 0;
        for (const q of items) { sum += q.x - (off + q.w / 2); off += q.w + gap; }
        blocks.push({ items, w, want: sum / items.length });
      }
    }
    for (const b of blocks) { let at = Math.min(right - b.w / 2, Math.max(left + b.w / 2, b.want)) - b.w / 2; for (const q of b.items) { q.to = at + q.w / 2; at += q.w + gap; } }
    return blocks.length ? blocks[0].w <= right - left + 0.01 : true;
  }

  // rows: { y, left, step, top, name, colour, peaks: [{ ppm, height, s }], signals: [{ a, b, area, H, label }] }; ppm values and left include the reference shift.
  function draw(rows, opt) {
    const measure = opt.measure ?? guess, size = opt.font, W = opt.w * PT, H = opt.h * PT, out = [], hits = [], pad = size * 0.5, line = size * 1.3;
    const cut = (s, max) => { if (measure(s, size) <= max) return s; while (s.length > 1 && measure(s + '…', size) > max) s = s.slice(0, -1); return s.trimEnd() + '…'; };
    const text = (x, y, s, { anchor = 'start', fill = INK, rotate = 0 } = {}) => out.push(`<text x="${f(x)}" y="${f(y)}" font-size="${f(size)}" fill="${fill}"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}${rotate ? ` transform="rotate(${rotate} ${f(x)} ${f(y)})"` : ''}>${esc(s)}</text>`);
    const stroke = (d, colour, w) => { if (d) out.push(`<path d="${d}" fill="none" stroke="${colour}" stroke-width="${f(w)}" stroke-linejoin="round" stroke-linecap="round"/>`); };
    const number = (v, digits) => { const s = Math.abs(v).toFixed(digits); return (v < 0 && Number(s) !== 0 ? '−' : '') + (opt.comma ? s.replace('.', ',') : s); };
    const left = pad + size * 0.6, right = W - pad - size * 0.6, span = opt.from - opt.to; // from: highest shift
    const toX = (ppm) => left + (opt.from - ppm) / span * (right - left), inside = (ppm) => ppm <= opt.from && ppm >= opt.to;

    // ---------- axis ----------
    const axis = H - pad - line * 2.1, tick = size * 0.4;
    const widest = Math.max(measure(number(opt.from, 1), size), measure(number(opt.to, 1), size)), xt = Calc.ticks(opt.to, opt.from, (right - left) / Math.max(size * 3.2, widest * 1.7));
    let minor = '';
    const parts = /^[15]/.test(String(xt.step).replace(/[0.]/g, '')) ? 5 : 4;
    for (let k = Math.ceil(opt.to / (xt.step / parts) - 1e-9); k * xt.step / parts <= opt.from + 1e-9; k++) minor += `M${f(toX(k * xt.step / parts))} ${f(axis)}v${f(tick * 0.55)}`;
    stroke(`M${f(left)} ${f(axis)}H${f(right)}${minor}` + xt.values.map((v) => `M${f(toX(v))} ${f(axis)}v${f(tick)}`).join(''), INK, 0.7);
    xt.values.forEach((v) => text(toX(v), axis + tick + size * 0.95, number(v, xt.digits), { anchor: 'middle' }));
    text((left + right) / 2, H - pad - size * 0.2, opt.xLabel, { anchor: 'middle' });

    // ---------- one band per spectrum ----------
    let unplaced = 0, crowded = false;
    const each = (axis - pad - size * 0.4) / rows.length, bands = [];
    rows.forEach((row, k) => {
      const top = pad + k * each, end = top + each, small = size * 1.02;
      // Shifts, written upright above the spectrum, with a bent line to their peak.
      let marks = opt.labels ? row.peaks.filter((p) => inside(p.ppm)).map((p) => ({ ...p, x: toX(p.ppm), w: small })) : [];
      const same = new Map(); // two lines with the same number get one label
      for (const p of marks) if (!same.has(p.s) || Math.abs(same.get(p.s).height) < Math.abs(p.height)) same.set(p.s, p);
      marks = [...same.values()];
      const room = Math.floor((right - left) / (small + 0.6));
      if (marks.length > room) { unplaced += marks.length - room; marks = marks.sort((a, b) => Math.abs(b.height) - Math.abs(a.height)).slice(0, room); }
      spread(marks, left, right, 0.6);
      const nameH = opt.names ? line : 0, signals = row.signals.filter((s) => s.b < opt.from && s.a > opt.to);
      let withH = opt.integrals ? signals.filter((s) => s.H !== null) : [], named = signals.filter((s) => s.label);
      // Many spectra in a low figure: first the shifts give way, then the integrals and names.
      const over = (labels, below) => each - nameH - (labels ? Math.max(0, ...marks.map((p) => measure(p.s, size))) + size * 1.85 : 0) - below, need = size * 3;
      let foot = (withH.length ? size * 0.6 + line : 0) + (named.length ? line : 0) + (withH.length || named.length ? size * 0.3 : size * 0.2);
      if (marks.length && over(true, foot) < need) { marks = []; crowded = true; }
      if (foot > size && over(false, foot) < need) { withH = []; named = []; foot = size * 0.2; crowded = true; }
      const long = Math.max(0, ...marks.map((p) => measure(p.s, size)));
      const bend = top + nameH + long + size * 0.35, ceiling = marks.length ? bend + size * 1.5 : top + nameH + size * 0.3;
      if (opt.names) text(left, top + size * 0.95, cut(row.name, right - left), { fill: row.colour });
      for (const p of marks) {
        const edge = p.to + size * 0.36;
        text(edge, bend - size * 0.3, p.s, { rotate: -90, fill: opt.single ? INK : row.colour });
        hits.push({ row: k, ppm: p.ppm, box: [p.to - small / 2, bend - long - size * 0.3, p.to + small / 2, bend + size * 0.3] });
      }
      stroke(marks.map((p) => `M${f(p.to)} ${f(bend)}L${f(p.x)} ${f(bend + size * 0.8)}V${f(ceiling - size * 0.15)}`).join(''), '#777777', 0.4);

      // Room below the baseline.
      const below = foot;
      let lo = 0;
      const i0 = Math.max(0, Math.floor((row.left - opt.from) / row.step)), i1 = Math.min(row.y.length - 1, Math.ceil((row.left - opt.to) / row.step)), high = row.top / opt.zoom;
      for (let i = i0; i <= i1; i++) lo = Math.min(lo, row.y[i]);
      const free = Math.max(10, end - below - ceiling), down = Math.min(0.5, Math.max(0.02, -lo / (high - lo))), zero = ceiling + free * (1 - down), scale = (zero - ceiling) / high, floor = zero + free * down;
      const Y = (v) => zero - v * scale;

      // At most four points per 0.1 pt: first, highest, lowest and last. That keeps every peak and makes the file small.
      const P = [];
      let bin = null, g = null;
      const flush = () => { if (g) { const s = [g.first, g.min, g.max, g.last].sort((a, b) => a[2] - b[2]); s.forEach((p, i) => { if (!i || p[2] !== s[i - 1][2]) P.push(p); }); } g = null; };
      for (let i = i0; i <= i1; i++) {
        const x = toX(row.left - i * row.step);
        if (x < left - 0.01 || x > right + 0.01) continue;
        const p = [x, Y(row.y[i]), i], b = Math.floor(x * 10);
        if (b !== bin) { flush(); bin = b; }
        if (!g) g = { first: p, min: p, max: p, last: p }; else { if (p[1] < g.min[1]) g.min = p; if (p[1] > g.max[1]) g.max = p; g.last = p; }
      }
      flush();
      let d = '', pen = false;
      for (let i = 1; i < P.length; i++) { // lines that leave the band are cut at its edge
        let [xa, ya] = P[i - 1], [xb, yb] = P[i];
        if ((ya < ceiling && yb < ceiling) || (ya > floor && yb > floor)) { pen = false; continue; }
        const clip = (x, q, x2, q2) => { for (const e of [ceiling, floor]) if (e === ceiling ? q < e : q > e) { x += (x2 - x) * (e - q) / (q2 - q); q = e; } return [x, q]; };
        const a = clip(xa, ya, xb, yb), b = clip(xb, yb, xa, ya);
        if (!pen || a[1] !== ya) d += `M${f(a[0])} ${f(a[1])}`;
        d += `L${f(b[0])} ${f(b[1])}`;
        pen = b[1] === yb;
      }

      // Integrals: a rising line over each signal, a bracket below it and the number.
      const base = floor + size * 0.25;
      if (opt.curves && withH.length) {
        const most = Math.max(...withH.map((s) => s.area));
        for (const s of withH) {
          const a = Math.max(i0, Math.ceil((row.left - s.a) / row.step)), b = Math.min(i1, Math.floor((row.left - s.b) / row.step)), h = free * 0.3 / most, every = Math.max(1, Math.floor((b - a) / 200));
          let run = 0, path = '';
          for (let i = a; i <= b; i++) { run += row.y[i] * row.step; if ((i - a) % every === 0 || i === b) path += `${path ? 'L' : 'M'}${f(toX(row.left - i * row.step))} ${f(Math.max(ceiling, zero - free * 0.06 - Math.max(0, run) * h))}`; }
          stroke(path, opt.accent, 0.7);
        }
      }
      stroke(d, row.colour, opt.line);
      const put = (list, y, get, fill) => {
        const items = list.map((s) => ({ s, t: get(s), x: toX(Math.min(opt.from, Math.max(opt.to, (s.a + s.b) / 2))) })).map((q) => ({ ...q, w: measure(q.t, size) }));
        // Names that do not fit in the width are left out, the smallest signals first.
        let sum = items.reduce((n, q) => n + q.w + size * 0.35, 0);
        const order = [...items].sort((p, q) => p.s.area - q.s.area);
        while (sum > right - left && order.length) { const q = order.shift(); sum -= q.w + size * 0.35; items.splice(items.indexOf(q), 1); unplaced++; }
        spread(items, left, right, size * 0.35);
        for (const q of items) text(q.to, y, q.t, { anchor: 'middle', fill });
        return items;
      };
      if (withH.length) {
        const placed = put(withH, base + size * 1.55, (s) => number(s.H, opt.hDigits), INK);
        stroke(placed.map(({ s, to }) => { const a = Math.max(left, toX(s.a)), b = Math.min(right, toX(s.b)), y = base + size * 0.3, mid = (a + b) / 2; return `M${f(a)} ${f(base)}V${f(y)}H${f(b)}V${f(base)}M${f(mid)} ${f(y)}L${f(to)} ${f(y + size * 0.4)}`; }).join(''), opt.accent, 0.6);
      }
      if (named.length) put(named, base + (withH.length ? size * 0.6 + line : 0) + size * 0.9, (s) => s.label, INK);
      bands.push({ top, end, ceiling, zero });
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${f(opt.w)}mm" height="${f(opt.h)}mm" viewBox="0 0 ${f(W)} ${f(H)}" font-family="Arial, Helvetica, 'Liberation Sans', sans-serif"><rect width="${f(W)}" height="${f(H)}" fill="#fff"/>${out.join('')}</svg>`;
    return { svg, W, H, left, right, axis, bands, hits, unplaced, crowded, toX, fromX: (x) => opt.from - (x - left) / (right - left) * span };
  }

  // Writes the resolution into a PNG, so that Word gives the picture its real size.
  function withDpi(bytes, dpi) {
    const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
    const chunk = new Uint8Array(21), v = new DataView(chunk.buffer), ppm = Math.round(dpi / 0.0254);
    v.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); chunk[16] = 1; // "pHYs", per metre
    let crc = 0xffffffff;
    for (const b of chunk.subarray(4, 17)) crc = table[(crc ^ b) & 255] ^ (crc >>> 8);
    v.setUint32(17, (crc ^ 0xffffffff) >>> 0);
    const out = new Uint8Array(bytes.length + 21); // directly after the header, which always takes 33 bytes
    out.set(bytes.subarray(0, 33)); out.set(chunk, 33); out.set(bytes.subarray(33), 54);
    return out;
  }
  return { draw, withDpi, spread };
})();
globalThis.Figure = Figure;

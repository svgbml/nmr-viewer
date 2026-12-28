'use strict';
// Reads NMR data. Read.files(list) takes [{ path, bytes }] and returns { found, refused }.
// Every measurement in found has, next to its description:
//   fid:  { re, im, sw, center, delay }  the raw signal; sw in Hz, center in ppm, delay in points
//   spec: { re, im, left, step }         a spectrum made by the instrument; point i lies at left - i * step ppm
// obs is the frequency of the nucleus in MHz, sf the frequency at 0 ppm.
const Read = (() => {
  class ReadError extends Error {} // message: a key in text.js
  const fail = (key) => { throw new ReadError(key); };
  const latin = (b) => new TextDecoder('windows-1252').decode(b);
  const text = (b) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return latin(b); } };
  const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const base = (p) => p.slice(p.lastIndexOf('/') + 1), folder = (p) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
  const MAX_POINTS = 2 ** 21;

  // '<13C>', '^13C', 'C13', 'Carbon13' and 'Proton' all become '13C' or '1H'.
  function nucleus(s) {
    s = String(s ?? '').replace(/[<>^\s"_-]/g, '');
    if (/^(proton|h1?|1h)$/i.test(s)) return '1H';
    const names = { carbon: 'C', nitrogen: 'N', fluorine: 'F', phosphorus: 'P', silicon: 'Si', boron: 'B', deuterium: 'H' };
    const m = /^(\d+)([a-z]+)$/i.exec(s) ?? /^([a-z]+)(\d+)$/i.exec(s);
    if (!m) return '';
    let [mass, el] = /\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
    el = names[el.toLowerCase()] ?? el[0].toUpperCase() + el.slice(1).toLowerCase();
    return el.length > 2 ? '' : mass + el;
  }
  const checked = (d) => {
    for (const part of [d.fid, d.spec]) {
      if (!part) continue;
      if (part.re.length < 16) fail('errShort');
      if (part.re.length > MAX_POINTS) fail('errLarge');
      if (part.re.some((v) => !Number.isFinite(v)) || part.im?.some((v) => !Number.isFinite(v))) fail('errBroken');
      if (!part.re.some((v) => v !== 0)) fail('errEmpty');
    }
    if (!d.fid && !d.spec) fail('errNoData');
    if (d.fid && !(d.fid.sw > 0)) fail('errBroken');
    if (d.spec && !(d.spec.step > 0 && Number.isFinite(d.spec.left))) fail('errBroken');
    if (!(d.obs > 0)) fail('errFrequency');
    if (d.fid && !Number.isFinite(d.fid.center)) { d.fid.center = 0; d.warn.push('warnReference'); }
    d.nucleus ||= '';
    d.name = String(d.name ?? '').replace(/\s+/g, ' ').trim();
    d.solvent = String(d.solvent ?? '').replace(/[<>"]/g, '').trim();
    if (/^(none|undefined|unknown|n\/a|)$/i.test(d.solvent)) d.solvent = '';
    return d;
  };

  // ---------- Bruker ----------
  function bruker(s) { // acqus and procs
    const p = {};
    for (const m of s.replace(/\r\n?/g, '\n').matchAll(/^##\$?([^=\n]+)=[ \t]*([^\n]*)/gm)) p[m[1].trim()] ??= m[2].trim().replace(/^<(.*)>$/, '$1');
    return p;
  }
  // Group delay in points for consoles that do not store it: DSPFVS 10 to 13, then DECIM.
  // The values are those of W. M. Westler and F. Abildgaard (1996).
  const DECIMS = [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048];
  const DELAYS = {
    10: [44.75, 33.5, 66.625, 59.0833, 68.5625, 60.375, 69.5313, 61.0208, 70.0156, 61.3438, 70.2578, 61.5052, 70.3789, 61.5859, 70.4395, 61.6263, 70.4697, 61.6465, 70.4849, 61.6566, 70.4924],
    11: [46, 36.5, 48, 50.1667, 53.25, 69.5, 72.25, 70.1667, 72.75, 70.5, 73, 70.6667, 72.5, 71.3333, 72.25, 71.6667, 72.125, 71.8333, 72.0625, 71.9167, 72.0313],
    12: [46, 36.5, 48, 50.1667, 53.25, 69.5, 71.625, 70.1667, 72.125, 70.5, 72.375, 70.6667, 72.5, 71.3333, 72.25, 71.6667, 72.125, 71.8333, 72.0625, 71.9167, 72.0313],
    13: [2.75, 2.8333, 2.875, 2.9167, 2.9375, 2.9583, 2.9688, 2.9792, 2.9844, 2.9896, 2.9922, 2.9948],
  };
  function groupDelay(p) {
    const g = Number(p.GRPDLY);
    if (g > 0) return g;
    if (Number(p.DECIM) <= 1 || Number(p.DSPFVS) >= 14 || !p.DSPFVS || !p.DECIM) return 0;
    return DELAYS[p.DSPFVS]?.[DECIMS.indexOf(Number(p.DECIM))] ?? null;
  }
  function brukerFid(b, p, warn) {
    if (!/^[13]$/.test(p.AQ_mod ?? '3')) return null; // one receiver channel, or sequential
    const v = view(b), little = Number(p.BYTORDA) === 0, wide = Number(p.DTYPA) === 2, size = wide ? 8 : 4;
    const n = Math.min(Math.floor(b.length / size), Number(p.TD) || Infinity) >> 1;
    if (n > MAX_POINTS) fail('errLarge');
    const re = new Float64Array(n), im = new Float64Array(n), get = wide ? (i) => v.getFloat64(i * 8, little) : (i) => v.getInt32(i * 4, little);
    for (let i = 0; i < n; i++) { re[i] = get(2 * i); im[i] = get(2 * i + 1); }
    let delay = groupDelay(p);
    if (delay === null) { delay = 0; warn.push('warnDelay'); }
    return { re, im, sw: Number(p.SW_h), delay };
  }
  function brukerSpec(b, imag, q) {
    const v = view(b), little = Number(q.BYTORDP) === 0, wide = Number(q.DTYPP) === 2, size = wide ? 8 : 4, n = Math.floor(b.length / size);
    if (n > MAX_POINTS) fail('errLarge');
    const get = (w) => Float64Array.from({ length: n }, (_, i) => (wide ? w.getFloat64(i * 8, little) : w.getInt32(i * 4, little)));
    const re = get(v), scale = Number(q.SW_p) / Number(q.SF);
    return { re, im: imag?.length === b.length ? get(view(imag)) : null, left: Number(q.OFFSET), step: scale / n };
  }
  function brukerFolder(at, all) {
    const get = (name) => all.get(at ? `${at}/${name}` : name);
    const p = bruker(text(get('acqus') ?? get('acqu')));
    if (get('ser') || get('acqu2s')) fail('err2D');
    if (!get('fid') && ![...all.keys()].some((k) => k.startsWith(at ? `${at}/pdata/` : 'pdata/') && k.endsWith('/1r'))) return []; // prepared, not measured
    // The lowest number under pdata is what the operator looks at; higher ones are often copies for reports.
    const found = [...all.keys()].map((k) => k.startsWith(at ? `${at}/pdata/` : 'pdata/') && /pdata\/(\d+)\/1r$/.exec(k)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
    const procs = (n) => get(`pdata/${n}/procs`) ?? get(`pdata/${n}/proc`), no = found.find((n) => procs(n)) ?? null;
    const settings = procs(no ?? 1), q = settings ? bruker(text(settings)) : {};
    const warn = [], d = { warn, kind: 'Bruker', nucleus: nucleus(p.NUC1 || p.NUCLEUS), solvent: p.SOLVENT, scans: Number(p.NS) || null };
    d.obs = Number(p.BF1) || Number(p.SFO1);
    const sf = Number(q.SF) > 0 && Math.abs(Number(q.SF) / d.obs - 1) < 1e-3 ? Number(q.SF) : d.obs;
    d.sf = sf;
    const raw = get('fid');
    if (raw) { d.fid = brukerFid(raw, p, warn); if (d.fid) d.fid.center = (Number(p.SFO1) - sf) / sf * 1e6; else warn.push('warnMode'); }
    if (no !== null) { const r = get(`pdata/${no}/1r`); if (r.length >= 64) d.spec = brukerSpec(r, get(`pdata/${no}/1i`), q); }
    const title = get(`pdata/${no ?? 1}/title`);
    d.name = (title && text(title).split(/\r?\n/).find((s) => s.trim())) || at.split('/').slice(-2).join(' ');
    d.pulse = p.PULPROG;
    return checked(d);
  }

  // ---------- Varian and Agilent ----------
  function procpar(s) {
    const p = {}, lines = s.split(/\r?\n/);
    for (let i = 0; i + 1 < lines.length; i++) {
      const head = /^([A-Za-z_]\w*)((?: +\S+){10})\s*$/.exec(lines[i]);
      if (!head) continue;
      const rest = lines[i + 1].replace(/^\d+ +/, '');
      p[head[1]] = rest.startsWith('"') ? /"((?:[^"\\]|\\.)*)"/.exec(rest)?.[1] ?? '' : Number(rest.trim().split(/\s+/)[0]);
      p[head[1]] ??= '';
    }
    return p;
  }
  function varianFolder(at, all) {
    const get = (name) => all.get(at ? `${at}/${name}` : name), b = get('fid') ?? fail('errNoData'), p = procpar(text(get('procpar')));
    const v = view(b), warn = [];
    if (b.length < 60) fail('errBroken');
    const blocks = v.getInt32(0), traces = v.getInt32(4), np = v.getInt32(8), status = v.getInt16(26), heads = v.getInt32(28);
    if (p.ni > 1 || p.ni2 > 1) fail('err2D');
    if (np < 32 || heads < 1 || heads > 9 || blocks < 1) fail('errBroken');
    if (blocks * traces > 1) warn.push('warnArray');
    const float = !!(status & 8), wide = !!(status & 4), size = float || wide ? 4 : 2, start = 32 + 28 * heads, n = Math.min(np, Math.floor((b.length - start) / size)) >> 1;
    if (!(status & 1) || n < 16) fail('errBroken');
    const get1 = float ? (i) => v.getFloat32(start + 4 * i) : wide ? (i) => v.getInt32(start + 4 * i) : (i) => v.getInt16(start + 2 * i);
    const re = Float64Array.from({ length: n }, (_, i) => get1(2 * i)), im = Float64Array.from({ length: n }, (_, i) => get1(2 * i + 1));
    const obs = p.sfrq, sf = p.reffrq > 0 ? p.reffrq : obs;
    // rfl and rfp say how far, in Hz, the reference lies from the right edge, and its shift.
    const center = Number.isFinite(p.rfl) && Number.isFinite(p.rfp) ? (p.sw / 2 - p.rfl + p.rfp) / sf : NaN;
    const comment = get('text');
    return checked({ warn, kind: 'Varian', nucleus: nucleus(p.tn), solvent: p.solvent, scans: p.ct || p.nt || null, obs, sf, pulse: p.seqfil,
      name: (comment && text(comment).split(/\r?\n/).find((s) => s.trim())) || base(at).replace(/\.fid$/i, ''), fid: { re, im, sw: p.sw, center, delay: 0 } });
  }

  // ---------- JEOL .jdf ----------
  const JEOL_TIME = 28, JEOL_PPM = 26, JEOL_HZ = 13;
  function jdf(name, b) {
    const v = view(b), str = (at, n) => latin(b.subarray(at, at + n)).replace(/\0[^]*$/, '').trim();
    if (b.length < 1400) fail('errBroken');
    const little = b[8] === 1, wide = b[14] >> 6 === 0, format = b[14] & 63;
    if (b[12] > 1 || format !== 1) fail('err2D');
    const axis = b[24], unit = v.getInt8(33), points = v.getUint32(176), from = v.getUint32(208), to = v.getUint32(240);
    const start = v.getFloat64(272), stop = v.getFloat64(336), params = v.getUint32(1212), data = v.getUint32(1284), size = wide ? 8 : 4;
    const complex = axis === 3 || axis === 4, n = to - from + 1;
    if (![1, 3, 4].includes(axis)) fail('errKind');
    if (n < 16 || to >= points || points > MAX_POINTS || data + points * size * (complex ? 2 : 1) > b.length) fail('errBroken');
    const p = {}, count = v.getUint32(params + 8, little);
    for (let i = 0, at = params + 16; i <= count && at + 64 <= b.length; i++, at += 64) {
      const kind = v.getInt32(at + 32, little), key = str(at + 36, 28).toLowerCase(), prefix = v.getInt8(at + 6) >> 4;
      const scale = 10 ** (v.getInt16(at + 4, little) - 3 * prefix);
      p[key] = kind === 0 ? str(at + 16, 16) : kind === 1 ? v.getInt32(at + 16, little) * scale : kind === 2 ? v.getFloat64(at + 16, little) * scale : null;
    }
    const get = (at) => Float64Array.from({ length: n }, (_, i) => (wide ? v.getFloat64(at + (from + i) * 8, little) : v.getFloat32(at + (from + i) * 4, little)));
    const re = get(data), im = complex ? get(data + points * size).map((q) => -q) : null;
    const obs = p.x_freq / 1e6, warn = [], d = { warn, kind: 'JEOL', nucleus: nucleus(p.x_domain), solvent: p.solvent, scans: p.scans || p.total_scans || null, obs, sf: obs, name: str(48, 124) || p.sample_id || name, pulse: p.experiment };
    if (unit === JEOL_TIME) {
      if (!im) fail('errMode');
      d.fid = { re, im, sw: p.x_sweep, center: p.x_offset, delay: jeolDelay(p, warn) };
    } else if (unit === JEOL_PPM || unit === JEOL_HZ) {
      const k = unit === JEOL_HZ ? 1 / obs : 1, a = start * k, z = stop * k, flip = a < z;
      if (flip) { re.reverse(); im?.reverse(); }
      d.spec = { re, im, left: Math.max(a, z), step: Math.abs(a - z) / (n - 1) };
    } else fail('errKind');
    return checked(d);
  }
  // The digital filter has several stages; orders and factors list their lengths and decimation.
  function jeolDelay(p, warn) {
    const orders = String(p.orders ?? '').replace(/\s/g, ''), factors = String(p.factors ?? '').replace(/\s/g, '');
    if (!orders) return 0;
    const n = Number(orders[0]), len = (orders.length - 1) / n;
    if (!(n > 0) || len % 1 || factors.length < n) { warn.push('warnDelay'); return 0; }
    let sum = 0;
    for (let i = 0; i < n; i++) sum += (Number(orders.slice(1 + i * len, 1 + (i + 1) * len)) - 1) / [...factors.slice(i, n)].reduce((a, f) => a * Number(f), 1);
    const delay = sum / 2;
    if (!Number.isFinite(delay)) { warn.push('warnDelay'); return 0; }
    // The filter works at the full rate, which can be higher than the stored one.
    return p.x_sweep > 0 && p.x_acq_time > 0 && p.x_points > 1 ? delay / p.x_sweep / p.x_acq_time * (p.x_points - 1) : delay;
  }

  // ---------- JCAMP-DX ----------
  const SQZ = '@ABCDEFGHI', sqz = 'abcdefghi', DIF = '%JKLMNOPQR', dif = 'jklmnopqr', DUP = 'STUVWXYZs';
  // One line of (X++(Y..Y)): pushes the values onto y.
  function asdf(line, y, state) {
    const tokens = line.match(/[@A-Ia-i%J-Rj-rS-Zs?]\d*(?:\.\d+)?|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]\d+)?/g);
    if (!tokens) return;
    const check = state.dif; // after a line that ends in differences, the next line repeats its last value
    let first = true, last = null, step = null;
    const push = (v) => { if (first && check) { first = false; last = v; if (y.length && Math.abs(v - y[y.length - 1]) > 1e-6 * Math.max(1, Math.abs(v))) state.bad = true; return; } first = false; y.push(v); last = v; };
    for (let k = 1; k < tokens.length; k++) {
      const tok = tokens[k], c = tok[0], rest = tok.slice(1);
      let i;
      if (c === '?') { push(0); step = null; }
      else if ((i = SQZ.indexOf(c)) >= 0) { push(Number(i + rest)); step = null; }
      else if ((i = sqz.indexOf(c)) >= 0) { push(-Number(i + 1 + rest)); step = null; }
      else if ((i = DIF.indexOf(c)) >= 0) { step = Number(i + rest); push(last + step); }
      else if ((i = dif.indexOf(c)) >= 0) { step = -Number(i + 1 + rest); push(last + step); }
      else if ((i = DUP.indexOf(c)) >= 0) { for (let q = Number(i + 1 + rest); q > 1; q--) push(step === null ? last : last + step); }
      else { push(Number(tok)); step = null; }
    }
    state.dif = step !== null;
  }
  const list = (s) => String(s ?? '').split(',').map((x) => x.trim());
  function jcamp(name, content) {
    const found = [], blocks = [{}];
    let why = 'errNoData';
    for (const part of content.replace(/\r\n?/g, '\n').split(/^\s*##/m).slice(1)) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      const key = part.slice(0, eq).toUpperCase().replace(/[\s\-/_]/g, ''), value = part.slice(eq + 1).replace(/\$\$.*$/gm, '');
      if (key === 'TITLE') { blocks.push({ TITLE: value.trim().split('\n')[0], pages: [] }); continue; }
      const b = blocks[blocks.length - 1];
      if (key === 'END') {
        if (blocks.length < 2) continue;
        try { const d = jcampBlock(name, blocks.pop()); if (d) found.push(d); } catch (e) { if (!(e instanceof ReadError)) throw e; why = e.message; }
        continue;
      }
      if (['XYDATA', 'XYPOINTS', 'PEAKTABLE', 'DATATABLE'].includes(key)) (b.pages ??= []).push([b.PAGE, value]);
      else if (key === 'PAGE') b.PAGE = value.trim();
      else b[key] ??= value.trim();
    }
    while (blocks.length > 1) { try { const d = jcampBlock(name, blocks.pop()); if (d) found.push(d); } catch (e) { if (!(e instanceof ReadError)) throw e; why = e.message; } } // a file without ##END=
    if (!found.length) fail(why);
    return found;
  }
  function jcampBlock(name, b) {
    const type = (b.DATATYPE ?? '').toUpperCase();
    if (!b.pages?.length) return null;
    if (!/NMR/.test(type) || /ASSIGNMENT/.test(type)) { if (/NMR/.test(type)) return null; fail('errOther'); }
    if (Number(b.NUMDIM) > 1 || /[23]\s*D|\bND\b/.test(type)) fail('err2D');
    const isFid = /FID/.test(type) || /^FID/i.test(b.DATACLASS ?? ''), symbols = list(b.SYMBOL), at = (field, s) => Number(list(b[field])[symbols.indexOf(s)]);
    const warn = [], columns = {};
    const pages = b.pages.filter(([page]) => !/F1/i.test(page ?? ''));
    for (const [, value] of pages) {
      const [form, ...rows] = value.trim().split('\n'), which = b.SYMBOL ? /\(([A-Z])\.\.\1\)/i.exec(form.replace(/\s/g, ''))?.[1].toUpperCase() ?? 'R' : 'R';
      if (columns[which]) continue; // more than one measurement in a file: the first
      const y = [], state = { dif: false, bad: false };
      if (/XY\.\.XY/i.test(form.replace(/\s/g, ''))) { // pairs: only useful here if they are an evenly measured line
        const v = (rows.join(' ').match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? []).map(Number), m = v.length >> 1, step = (v[2 * m - 2] - v[0]) / (m - 1);
        if (m < 512 || isFid) fail('errForm');
        for (let i = 0; i < m; i++) { if (Math.abs(v[0] + i * step - v[2 * i]) > Math.abs(step)) fail('errForm'); y.push(v[2 * i + 1]); }
        b.FIRSTX = v[0]; b.LASTX = v[2 * m - 2];
      } else for (const row of rows) if (row.trim()) asdf(row, y, state);
      const n = at('VARDIM', which) || Number(b.NPOINTS);
      if (state.bad) warn.push('warnCheck');
      if (n > 0 && Math.round(n) !== y.length) warn.push('warnPoints');
      const f = b.SYMBOL ? at('FACTOR', which) || 1 : Number(b.YFACTOR) || 1;
      columns[which] = Float64Array.from(y, (q) => q * f);
    }
    if (pages.length > 2) warn.push('warnArray');
    const re = columns.R ?? columns.Y ?? fail('errNoData'), im = columns.I?.length === re.length ? columns.I : null, n = re.length;
    const obs = parseFloat(b['.OBSERVEFREQUENCY']) || Number(b['$SFO1']) || Number(b['$SF']), own = Number(b['$SF']), sf = own > 0 && Math.abs(own / obs - 1) < 1e-3 ? own : obs;
    const d = { warn, kind: 'JCAMP-DX', nucleus: nucleus(b['.OBSERVENUCLEUS']), solvent: b['.SOLVENTNAME'] || b['.SOLVENT'], scans: parseFloat(b['.AVERAGES']) || null, obs, sf, name: b.TITLE || name, pulse: b['.PULSESEQUENCE'] };
    let x0 = b.SYMBOL ? at('FIRST', 'X') : Number(b.FIRSTX), x1 = b.SYMBOL ? at('LAST', 'X') : Number(b.LASTX);
    const unit = (b.SYMBOL ? list(b.UNITS)[symbols.indexOf('X')] : b.XUNITS ?? '').toUpperCase();
    // .SHIFT REFERENCE: kind, substance, point, ppm at that point
    const ref = list((b['.SHIFTREFERENCE'] ?? '').replace(/[()]/g, '')).slice(-2).map(Number), known = ref.length === 2 && ref.every(Number.isFinite);
    if (isFid) {
      if (!im) fail('errMode');
      const time = Math.abs(x1 - x0), sw = Number(b['$SW_H']?.replace(',', '.') ?? NaN) || Number(b['$SWH']) || (n - 1) / time;
      const carrier = Number(b['$SFO1']);
      let center = Number(b['$SF']) > 0 && carrier > 0 ? (carrier - sf) / sf * 1e6 : NaN;
      if (!Number.isFinite(center) && known) center = ref[1] - (n / 2 - ref[0]) * sw / n / sf;
      const delay = b['$DSPFVS'] || b['$GRPDLY'] ? groupDelay({ GRPDLY: b['$GRPDLY'], DECIM: b['$DECIM'], DSPFVS: b['$DSPFVS'] }) : Math.min(0, Number(b['$TDOFF']) || 0) / 2; // Oxford: a negative TDoff counts the values that are missing at the start
      if (delay === null) warn.push('warnDelay');
      d.fid = { re, im, sw, center, delay: delay ?? 0, mirror: /^yes/i.test(b['$REVERSE'] ?? '') };
    } else {
      if (!Number.isFinite(x0) || !Number.isFinite(x1) || x0 === x1) fail('errBroken');
      const k = /PPM/.test(unit) ? 1 : /HZ|HERTZ/.test(unit) ? 1 / sf : fail('errKind');
      let left = x0 * k, right = x1 * k;
      if (left < right) { re.reverse(); im?.reverse(); [left, right] = [right, left]; }
      const step = (left - right) / (n - 1);
      if (known && k !== 1 && ref[0] <= 1 && ref[0] >= 0) left = ref[1]; // the axis itself starts at any number
      d.spec = { re, im, left, step };
    }
    return checked(d);
  }

  // ---------- two columns: ppm and height ----------
  function table(name, s) {
    const rows = [];
    let mhz = null, nuc = '';
    for (const line of s.split(/\r?\n/)) {
      const f = /(\d+(?:[.,]\d+)?)\s*MHz/i.exec(line);
      if (f) mhz ??= Number(f[1].replace(',', '.'));
      nuc ||= nucleus(/\b(1H|\d{1,3}(?:C|N|F|P|Si|B))\b/.exec(line)?.[1]);
      const cells = line.trim().split(/\t|;|\s{1,}|,(?=\s)|(?<=\.\d+),|(?<=\d),(?=-?\d+\.)/).filter(Boolean).map((c) => Kit.number(c));
      if (cells.length >= 2 && cells[0] !== null && cells[1] !== null) rows.push(cells);
    }
    if (rows.length < 64) fail('errOther');
    if (rows[0][0] < rows[1][0]) rows.reverse();
    const n = rows.length, left = rows[0][0], step = (left - rows[n - 1][0]) / (n - 1);
    if (!(step > 0) || rows.some((r, i) => Math.abs(left - i * step - r[0]) > Math.max(1.5 * step, 2e-4)) || Math.abs(left) > 2000) fail('errOther');
    const warn = [];
    if (!mhz || !nuc) warn.push('warnMHz');
    return checked({ warn, kind: 'table', nucleus: nuc, solvent: '', scans: null, obs: mhz ?? 400, sf: mhz ?? 400, name: name.replace(/\.\w+$/, ''), spec: { re: Float64Array.from(rows, (r) => r[1]), im: null, left, step }, needsMHz: !mhz || !nuc });
  }

  // ---------- zip ----------
  async function unzip(path, b) {
    const v = view(b), out = [];
    let end = b.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) fail('errZip');
    let total = 0;
    for (let i = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true); i > 0; i--) {
      if (at + 46 > b.length || v.getUint32(at, true) !== 0x02014b50) fail('errZip');
      const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
      const len = v.getUint16(at + 28, true), more = v.getUint16(at + 30, true) + v.getUint16(at + 32, true), head = v.getUint32(at + 42, true);
      const name = text(b.subarray(at + 46, at + 46 + len)).replaceAll('\\', '/');
      at += 46 + len + more;
      if (name.endsWith('/') || !wanted(name)) continue;
      total += size;
      if (flags & 1 || total > 1.5e9 || head + 30 > b.length) fail('errZip');
      const start = head + 30 + v.getUint16(head + 26, true) + v.getUint16(head + 28, true), part = b.subarray(start, start + packed);
      if (method !== 0 && method !== 8) fail('errZip');
      out.push({ path: `${path.replace(/\.zip$/i, '')}/${name}`, bytes: method === 0 ? part : new Uint8Array(await new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) });
    }
    return out;
  }
  // A measurement folder holds many files that are of no use here; those stay closed.
  const PARTS = /(^|\/)(fid|ser|acqus?|acqu2s|procpar|text|pdata\/\d+\/(1r|1i|2rr|procs?|title))$/i, WHOLE = /\.(jdf|jdx|dx|jcamp|zip)$/i, TABLE = /\.(csv|txt|tsv|asc|xy)$/i;
  const wanted = (path) => !/(^|\/)(__MACOSX\/|\.)/.test(path) && (PARTS.test(path) || WHOLE.test(path));

  async function files(input) {
    const all = new Map(), found = [], refused = [];
    const attempt = async (path, fn) => { try { const r = await fn(); for (const d of [].concat(r)) found.push({ ...d, path }); } catch (e) { if (!(e instanceof ReadError) && !(e instanceof RangeError) && !(e instanceof TypeError)) throw e; refused.push({ path, why: e instanceof ReadError ? e.message : 'errBroken' }); } };
    let queue = [...input];
    for (const f of input) if (/\.zip$/i.test(f.path)) { try { queue.push(...await unzip(f.path, f.bytes)); } catch (e) { refused.push({ path: f.path, why: e instanceof ReadError ? e.message : 'errZip' }); } }
    queue = queue.filter((f) => !/\.zip$/i.test(f.path));
    for (const f of queue) all.set(f.path, f.bytes);
    const used = new Set();
    for (const at of new Set(queue.filter((f) => /(^|\/)(acqus|acqu|procpar)$/.test(f.path)).map((f) => folder(f.path)))) {
      const varian = all.has(at ? `${at}/procpar` : 'procpar');
      used.add(at);
      await attempt(at, () => (varian ? varianFolder : brukerFolder)(at, all));
    }
    for (const f of queue) {
      if (/(^|\/)pdata\/\d+\/[^/]+$/.test(f.path) && [...used].some((at) => !at || f.path.startsWith(`${at}/`))) continue;
      const name = base(f.path), head = latin(f.bytes.subarray(0, 400));
      if ([...used].some((at) => !at || f.path.startsWith(`${at}/`)) && !WHOLE.test(name)) continue;
      if (/^JEOL\.NMR|^RMN\.LOEJ/.test(head)) await attempt(f.path, () => jdf(name.replace(/\.jdf$/i, ''), f.bytes));
      else if (/^\s*##\s*TITLE/im.test(head)) await attempt(f.path, () => jcamp(name.replace(/\.\w+$/, ''), text(f.bytes)));
      else if (/^(fid|ser|1r)$/.test(name)) refused.push({ path: f.path, why: 'errAcqus' });
      else if (/\.mnova$/i.test(name)) refused.push({ path: f.path, why: 'errMnova' });
      else if (TABLE.test(name)) await attempt(f.path, () => table(name, text(f.bytes)));
      else if (!PARTS.test(f.path)) refused.push({ path: f.path, why: 'errOther' });
    }
    if (!found.length && !refused.length && input.length) refused.push({ path: input[0].path.split('/')[0], why: 'errNoData' });
    return { found, refused };
  }
  return { files, wanted, nucleus, ReadError, jcamp };
})();
globalThis.Read = Read;

'use strict';
// The screen. kit.js supplies $, el, t, num, download, onFiles, seal, recall, remember and start.
const MAX = 8, COLOURS = ['#111111', '#b8322a', '#1f4e8c', '#2d7a3e', '#7a3f99', '#9a5b00', '#0f7480', '#a8336f'];
const SIZES = { page: [160, 95, 8, 0.8], half: [80, 65, 7, 0.7], slide: [254, 135, 15, 1.4] };
const items = []; // { id, d, set, cache, s, r, name, colour, shown }
let active = null, nextId = 1, messages = [], said = null, tool = 'zoom', shown = null, whole = null;
const opt = { from: null, to: null, zoom: 0, labels: true, integrals: true, curves: false, names: null, digits: null, size: 'page', w: 160, h: 95, font: 8, line: 0.8, dpi: 300, ...recall('look', {}) };

// ---------- opening ----------
function put(found, refused) {
  let n = 0;
  for (const d of found) {
    if (items.length >= MAX) { messages.push(() => t('tooMany', { max: MAX })); break; }
    const free = COLOURS.find((c) => !items.some((i) => i.colour === c)) ?? COLOURS[0];
    const it = { id: nextId++, d, set: Signals.settings(d), cache: {}, name: d.name || t('spectrum'), colour: free, shown: !items.length || (items.filter((i) => i.shown).length < 3 && items.some((i) => i.shown && i.d.nucleus === d.nucleus)) };
    if (d.signals) Object.assign(it.set, { base: false, signals: d.signals.map((q) => ({ ...q })) }); // predicted
    items.push(it); n++;
    for (const w of new Set(d.warn)) messages.push(() => t(w, { name: it.name }));
    if (d.invented) messages.push(() => t('noteInvented'));
    active ??= it;
  }
  if (n) { active = items[items.length - n]; if (items.length === n) active.shown = true; if (!active.shown) for (const i of items) i.shown = i === active; opt.from = opt.to = null; }
  for (const r of refused.slice(0, 6)) messages.push(() => t('refused', { name: r.path, why: t(r.why) }));
  if (refused.length > 6) messages.push(() => t('refusedMore', { n: refused.length - 6 }));
  said = n === 1 ? ['openedOne', {}] : n ? ['opened', { n }] : ['nothing', {}];
}
async function open(list) { // [{ path, read }]
  messages = []; said = ['busy', {}]; $('status').textContent = t('busy');
  await new Promise((done) => setTimeout(done, 30)); // lets the browser show the message
  const drawings = list.filter((f) => /\.(mol|sdf|sd)$/i.test(f.path) && !f.path.includes('/'));
  if (drawings.length) {
    const f = drawings[0], why = Sketch.open(new TextDecoder().decode(await f.read()), f.path.replace(/\.\w+$/, ''));
    list = list.filter((x) => !drawings.includes(x));
    if (why) messages.push(() => t('refused', { name: f.path, why: t(why) }));
    if (!list.length) { said = null; render(); return; }
  }
  try {
    const single = list.length <= 50, use = list.filter((f) => single || Read.wanted(f.path)); // in a large folder only what belongs to a measurement
    const input = [];
    for (const f of use) input.push({ path: f.path, bytes: await f.read() });
    const { found, refused } = await Read.files(input);
    put(found, refused);
  } catch (e) { console.error(e); said = ['nothing', {}]; messages.push(() => t('errBroken')); }
  render();
}
const asInput = (files) => [...files].map((f) => ({ path: f.webkitRelativePath || f.name, read: async () => new Uint8Array(await f.arrayBuffer()) }));
$('files').onchange = $('folder').onchange = async (e) => { const list = asInput(e.target.files); e.target.value = ''; if (list.length) { seal(); await open(list); } };
// Chrome and Edge refuse the older way (walk) on a page that was opened from disk, so handles come first.
const useful = (path) => Read.wanted(path) || !path.includes('/');
async function walkHandle(handle, path = handle.name) {
  if (handle.kind === 'file') return useful(path) ? [{ path, read: async () => new Uint8Array(await (await handle.getFile()).arrayBuffer()) }] : [];
  const out = [];
  for await (const child of handle.values()) out.push(...await walkHandle(child, `${path}/${child.name}`));
  return out;
}
async function walk(entry) {
  const path = entry.fullPath.slice(1);
  if (entry.isFile) return useful(path) ? [{ path, read: async () => new Uint8Array(await (await new Promise((ok, no) => entry.file(ok, no))).arrayBuffer()) }] : [];
  const reader = entry.createReader(), out = [];
  for (;;) { // readEntries gives at most 100 at a time
    const part = await new Promise((ok, no) => reader.readEntries(ok, no));
    if (!part.length) return out;
    for (const e of part) out.push(...await walk(e));
  }
}
let depth = 0;
const hint = (on) => { $('hint').hidden = !on; }, isDrop = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (isDrop(e)) { e.preventDefault(); depth++; hint(true); } });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; hint(false); } });
addEventListener('dragover', (e) => { if (isDrop(e)) e.preventDefault(); });
addEventListener('drop', async (e) => {
  if (!isDrop(e)) return;
  e.preventDefault(); depth = 0; hint(false); seal();
  const parts = [...e.dataTransfer.items].filter((i) => i.kind === 'file'), plain = asInput(e.dataTransfer.files); // read them all before the first await
  const entries = parts.map((i) => i.webkitGetAsEntry?.()).filter(Boolean), handles = parts.map((i) => i.getAsFileSystemHandle?.());
  let list;
  if (!entries.some((x) => x.isDirectory)) list = plain;
  else try { list = (await Promise.all((await Promise.all(handles)).map((h) => walkHandle(h)))).flat(); } catch {
    try { list = (await Promise.all(entries.map(walk))).flat(); } catch { said = ['dropFailed', {}]; render(); return; }
  }
  await open(list.length ? list : [{ path: entries[0]?.name ?? '', read: async () => new Uint8Array(1) }]);
});
const example = (make) => { messages = []; put([make()], []); render(); };
$('example').onclick = () => example(Example.proton);
$('example2').onclick = () => example(Example.carbon);

// ---------- from settings to figure ----------
const shiftOf = (it) => it.set.shift;
const plain = (v, digits) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits).replace('.', lang === 'nl' ? ',' : '.').replace('-', '−');
const digitsFor = () => opt.digits ?? (Signals.counts(active.d) ? 2 : 1);
const zoomOf = () => 10 ** (opt.zoom / 50); // slider 0..100 becomes 1..100 times
const pen = document.createElement('canvas').getContext('2d');
function measure(s, size) { pen.font = '100px Arial, Helvetica, "Liberation Sans", sans-serif'; return pen.measureText(s).width * size / 100; }

function compute(it, only) { // only 'signals': the spectrum itself did not change
  if (only !== 'signals' || !it.s) it.s = Signals.process(it.d, it.set, it.cache);
  it.r = Signals.derive(it.d, it.set, it.s);
}
function wholeRange(rows) {
  const left = Math.max(...rows.map((i) => i.s.left + shiftOf(i))), right = Math.min(...rows.map((i) => i.s.left - i.s.step * (i.s.y.length - 1) + shiftOf(i)));
  // Start with the part that holds the signals, with some room; for hydrogen and carbon in round numbers.
  const all = rows.flatMap((i) => i.r.signals.filter((q) => i.r.unit === null || q.H === null || q.H > 0.05).flatMap((q) => [q.a, q.b].map((v) => v + shiftOf(i))));
  if (!all.length) return { all: [left, right], start: [left, right] };
  const H = rows[0].d.nucleus === '1H', room = H ? 0.5 : Math.max(5, (Math.max(...all) - Math.min(...all)) * 0.06), r = H ? 0.5 : 10;
  return { all: [left, right], start: [Math.min(left, Math.ceil((Math.max(...all) + room) / r) * r), Math.max(right, Math.floor((Math.min(...all) - room) / r) * r)] };
}
function prepare() {
  const rows = items.filter((i) => i.shown && i.d.nucleus === active.d.nucleus);
  if (!rows.length) return null;
  whole = wholeRange(rows);
  let from = opt.from ?? whole.start[0], to = opt.to ?? whole.start[1];
  if (!(from > to)) [from, to] = whole.start;
  const single = rows.length === 1, counts = Signals.counts(active.d), digits = digitsFor();
  const fig = Figure.draw(rows.map((i) => ({
    y: i.s.y, left: i.s.left + shiftOf(i), step: i.s.step, top: i.r.top, name: i.name, colour: i.colour,
    peaks: i.r.labels.map((p) => ({ ppm: p.ppm + shiftOf(i), height: p.height, s: plain(p.ppm + shiftOf(i), digits) })),
    signals: i.r.signals.map((q) => ({ a: q.a + shiftOf(i), b: q.b + shiftOf(i), area: Math.abs(q.area), H: q.H !== null && q.H >= 0.05 ? q.H : null, label: q.label })),
  })), { w: opt.w, h: opt.h, font: opt.font, line: opt.line, from, to, zoom: zoomOf(), labels: opt.labels, integrals: opt.integrals && counts, curves: opt.curves, names: opt.names ?? (!single || !!active.d.predicted), single, hDigits: 2, comma: lang === 'nl', xLabel: t('xLabel'), accent: '#b8322a', measure });
  return { rows, from, to, fig, counts };
}
function caption(r) {
  const it = active, nucleus = `${Signals.nucleusText(it.d.nucleus)}${it.d.nucleus ? '-' : ''}NMR`, out = [];
  const what = [`${plain(it.d.obs, 0)} MHz`, Signals.solventText(it.set.solvent) || it.d.solvent, it.d.scans ? t('cap_scans', { n: it.d.scans }) : ''].filter(Boolean).join(', ');
  if (r.rows.length === 1) out.push(t('cap', { nucleus, name: r.rows[0].name, what }));
  else { const names = r.rows.map((i) => i.name), last = names.pop(); out.push(t('capMore', { nucleus, name: `${names.join(', ')} ${t('and')} ${last}` })); }
  for (const i of r.rows) {
    if (i.d.predicted) { out.push((r.rows.length > 1 ? `${i.name}: ` : '') + t('cap_predicted')); continue; }
    const p = [], ph = i.set.phase[i.set.source];
    p.push(i.set.source === 'fid' ? t('cap_fid', { lb: num(i.set.lb), phase: t(ph.auto ? 'phase_auto' : 'phase_hand') }) : t('cap_spec'));
    if (i.set.base && !i.s.problems.includes('noteBase')) p.push(t('cap_base'));
    if (i.set.shift) p.push(t('cap_shift', { v: plain(i.set.shift, 2) }));
    out.push((r.rows.length > 1 ? `${i.name}: ` : '') + p.join(' '));
  }
  if (r.counts && opt.integrals) out.push(t('cap_int'));
  return out.join(' ');
}

// ---------- screen ----------
const options = (id, keys, prefix, value) => { $(id).replaceChildren(...keys.map((k) => el('option', { value: k }, t(prefix + k)))); $(id).value = value; };
const setField = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
function render() { // called at the start, after a change of language and after opening
  const any = items.length > 0;
  $('start').hidden = any || !$('sketch').hidden;
  $('work').hidden = !any;
  $('clear').disabled = !any && !messages.length && !Sketch.used;
  document.querySelectorAll('[data-label]').forEach((e) => { e.ariaLabel = t(e.dataset.label); });
  $('fid').ariaLabel = t('fidAlt');
  $('kinds').replaceChildren(...TEXT[lang].kinds.map((x) => el('li', {}, x)));
  $('sources').replaceChildren(...TEXT[lang].sources.map((x) => { const [, a, u] = /^(.*, )(\S+)$/.exec(x); return el('li', {}, a, el('a', { href: u, target: '_blank', rel: 'noreferrer' }, u.replace('https://', ''))); }));
  $('status').textContent = [said ? t(...said) : '', ...(any ? [] : messages.map((m) => m()))].filter(Boolean).join(' ');
  Sketch.screen();
  if (!any) return;
  for (const i of items) if (!i.r) compute(i);
  renderList();
  update();
}
function renderList() {
  $('list').replaceChildren(...items.map((i) => {
    const v = { name: i.name };
    const pick = el('input', { type: 'radio', name: 'active', checked: i === active, ariaLabel: t('choose', v), title: t('choose', v), onchange: () => { active = i; if (!i.shown || !items.some((q) => q.shown && q.d.nucleus === i.d.nucleus)) i.shown = true; opt.from = opt.to = null; renderList(); update(); $('list').querySelector('input:checked')?.focus(); } });
    const show = el('input', { type: 'checkbox', checked: i.shown, ariaLabel: t('show', v), title: t('show', v), onchange: () => { i.shown = show.checked; update(); } });
    const name = el('input', { type: 'text', value: i.name, ariaLabel: t('name'), maxLength: 80, oninput: () => { i.name = name.value; draw(); } });
    const colour = el('input', { type: 'color', value: i.colour, ariaLabel: t('colour', v), title: t('colour', v), oninput: () => { i.colour = colour.value; draw(); } });
    const gone = el('button', { type: 'button', className: 'mini', ariaLabel: t('remove', v), title: t('remove', v), onclick: () => { items.splice(items.indexOf(i), 1); if (active === i) active = items[0] ?? null; opt.from = opt.to = null; if (active && !items.some((q) => q.shown && q.d.nucleus === active.d.nucleus)) active.shown = true; if (!active) { said = null; messages = []; } render(); } }, '✕');
    return el('li', { className: i === active ? 'on' : '' }, pick, show, name, colour, gone);
  }));
}
// what: 'signals' when only peaks, borders or the reference changed
let waiting = null;
function change(what) { // at most one calculation per frame while a slider moves
  waiting = waiting === 'all' || what !== 'signals' ? 'all' : 'signals';
  if (change.busy) return;
  change.busy = true;
  requestAnimationFrame(() => { change.busy = false; const w = waiting; waiting = null; if (!active) return; compute(active, w); update(); });
}
function update() { draw(); controls(); table(); }

function draw() {
  const r = shown = prepare(), notes = [];
  for (const m of messages) notes.push(el('li', {}, m()));
  for (const i of items) {
    if (i.shown && i.d.nucleus !== active.d.nucleus) notes.push(el('li', {}, t('noteNucleus', { name: i.name })));
    for (const p of i.s.problems) notes.push(el('li', {}, t(p, { name: i.name })));
  }
  const at = active.d.predicted ? null : Signals.findSolvent(active.d, active.set, active.s), off = at && at.at + active.set.shift - at.expected;
  if (at && Math.abs(off) > (active.d.nucleus === '1H' ? 0.02 : 0.15)) notes.push(el('li', {}, t('noteSolvent', { name: active.name, solvent: Signals.solventText(active.set.solvent), at: plain(at.at + active.set.shift, 2), expected: plain(at.expected, 2) }),
    el('button', { type: 'button', onclick: () => shiftTo(at.expected - at.at) }, t('solventYes', { expected: plain(at.expected, 2) }))));
  if (!r) notes.push(el('li', {}, t('noteEmpty')));
  else {
    if (r.fig.crowded) notes.push(el('li', {}, t('noteCrowded')));
    if (r.fig.unplaced) notes.push(el('li', {}, t('noteUnplaced', { n: r.fig.unplaced })));
    if (r.counts && active.r.guessed && active.r.unit) notes.push(el('li', {}, t('noteGuess')));
    if (r.counts && active.r.signals.some((q) => q.kind === 'signal' && q.H !== null && q.H < 0.5)) notes.push(el('li', {}, t('noteSmall')));
  }
  $('notes').replaceChildren(...notes);
  $('sheet').innerHTML = r ? r.fig.svg : ''; // Figure.draw escapes every name and label
  $('paper').style.maxWidth = `${Math.min(1200, opt.w * 7)}px`;
  $('caption').textContent = r ? caption(r) : '';
  for (const id of ['png', 'svg', 'copy', 'copyCaption']) $(id).disabled = !r;
}
function shiftTo(shift) { active.set.shift = Number(shift.toFixed(4)); opt.from = opt.to = null; change('signals'); }

function controls() {
  const { d, set, s, r } = active, fid = set.source === 'fid';
  options('source', d.predicted ? ['pred'] : ['fid', 'spec'].filter((k) => d[k]), 'source_', d.predicted ? 'pred' : set.source);
  $('source').disabled = !(d.fid && d.spec);
  $('fidBox').hidden = !fid; $('fid').hidden = !fid;
  $('mhzBox').hidden = !d.needsMHz;
  $('nucleus').replaceChildren(...['', '1H', '13C', '19F', '31P', '15N', '11B', '29Si'].map((n) => el('option', { value: n }, n ? Signals.nucleusText(n) : '?'))); $('nucleus').value = d.nucleus;
  setField('mhz', num(d.obs, 3)); setField('lb', num(set.lb, 2)); $('mirror').checked = set.mirror;
  if (fid) drawFid();
  $('phaseBox').hidden = !s.hasImaginary; $('phaseNone').hidden = s.hasImaginary; $('phaseSet').hidden = !!d.predicted;
  for (const k of ['p0', 'p1']) { $(k).value = s.phase[k]; $(`${k}Out`).textContent = `${num(s.phase[k], 1)}°`; }
  $('base').checked = set.base;
  $('solvent').replaceChildren(el('option', { value: '' }, t('noSolvent')), ...Object.keys(Calc.SOLVENTS).map((k) => el('option', { value: k }, Signals.solventText(k)))); $('solvent').value = set.solvent;
  $('refNow').textContent = set.shift ? t('refNow', { v: plain(set.shift, 3) }) : ''; $('refReset').disabled = !set.shift;
  $('least').value = set.least; $('leastOut').textContent = `${num(r.least * 100, r.least < 0.01 ? 2 : 1)}%`;
  $('labels').checked = opt.labels; $('integrals').checked = opt.integrals; $('curves').checked = opt.curves; $('curves').disabled = !opt.integrals; $('negative').checked = r.negative; $('names').checked = opt.names ?? (shown?.rows.length > 1 || !!active.d.predicted);
  $('digits').value = digitsFor();
  options('size', ['page', 'half', 'slide', 'own'], 'size_', opt.size);
  for (const id of ['w', 'h', 'font', 'line']) setField(id, num(opt[id]));
  $('dpi').value = opt.dpi;
  $('tools').replaceChildren(...['zoom', 'signal', 'peak'].map((k) => el('button', { type: 'button', ariaPressed: String(k === tool), onclick: () => { tool = k; controls(); $('tools').querySelector('[aria-pressed="true"]').focus(); } }, t(`tool_${k}`))));
  $('hintTool').textContent = t(`hint_${tool}`);
  $('zoom').value = opt.zoom; $('zoomOut').textContent = `${num(zoomOf(), 1)}×`;
  if (shown) { setField('from', plain(shown.from, 2)); setField('to', plain(shown.to, 2)); }
}
function drawFid() {
  const c = $('fid'), g = c.getContext('2d'), { re, sw, delay } = active.d.fid, W = c.width, H = c.height, css = getComputedStyle(document.documentElement);
  let high = 0;
  for (const v of re) high = Math.max(high, Math.abs(v));
  g.clearRect(0, 0, W, H);
  g.strokeStyle = css.getPropertyValue('--ink'); g.lineWidth = 1; g.beginPath();
  for (let x = 0; x < W; x++) { let lo = Infinity, hi = -Infinity; for (let i = Math.floor(x * re.length / W), e = Math.max(i + 1, Math.floor((x + 1) * re.length / W)); i < e; i++) { lo = Math.min(lo, re[i]); hi = Math.max(hi, re[i]); } g.moveTo(x + 0.5, H / 2 - hi / high * H * 0.46 - 0.5); g.lineTo(x + 0.5, H / 2 - lo / high * H * 0.46 + 0.5); }
  g.stroke();
  g.strokeStyle = '#d0483f'; g.lineWidth = 2; g.beginPath();
  for (let x = 0; x < W; x++) g.lineTo(x, H / 2 - H * 0.46 * Math.exp(-Math.PI * active.set.lb * Math.abs(x * re.length / W - delay) / sw));
  g.stroke();
}

// ---------- signals ----------
const own = () => (active.set.signals ??= active.r.signals.map(({ id, a, b, label, mult, kind, fixed }) => ({ id, a, b, label, mult, kind, fixed }))); // from now on the borders stay as they are
function edit(id, change_) { const q = own().find((x) => x.id === id); if (q) change_(q); change('signals'); }
function addSignal(a, b) { // in ppm as shown
  [a, b] = [Math.max(a, b), Math.min(a, b)].map((v) => v - active.set.shift);
  const list = own().filter((q) => !(q.a <= a && q.b >= b) || q.a - q.b > 3 * (a - b)), over = list.find((q) => Math.min(q.a, a) - Math.max(q.b, b) > 0.5 * Math.min(q.a - q.b, a - b)); // drawing over a signal gives it new borders
  if (over) { over.a = a; over.b = b; active.set.signals = list; } else active.set.signals = [...list, { id: `m${nextId++}`, a, b, label: '', mult: null, kind: 'signal' }];
  change('signals');
}
function table() {
  const { r, set, d } = active, counts = Signals.counts(d), k = digitsFor();
  if (!$('rows').contains(document.activeElement) || table.force) {
    $('signalBox').classList.toggle('nocount', !counts);
    $('rows').replaceChildren(...r.signals.map((q) => {
      const v = { ppm: plain(q.center + set.shift, k) }, cell = (e, c = '') => el('td', { className: c }, e);
      const H = el('input', { type: 'text', className: 'count', inputMode: 'decimal', ariaLabel: t('hFor', v), value: q.H === null ? '' : plain(q.H, 2), disabled: q.kind !== 'signal' || !!d.predicted, onchange: () => { const n = Kit.number(H.value.replace('−', '-')); if (n > 0) { own(); set.unit = { id: q.id, H: n }; H.blur(); change('signals'); } else H.setAttribute('aria-invalid', 'true'); } });
      const shapes = [...new Set([q.found, 's', 'br s', 'd', 't', 'q', 'quint', 'sext', 'sept', 'dd', 'dt', 'td', 'ddd', 'm'])];
      const mult = el('select', { ariaLabel: t('multFor', v), onchange: () => { const m = mult.value; mult.blur(); edit(q.id, (x) => { x.mult = m === q.found ? null : m; }); } }, ...shapes.map((s) => el('option', { value: s }, s)));
      mult.value = q.name;
      const label = el('input', { type: 'text', className: 'label', value: q.label, maxLength: 40, ariaLabel: t('labelFor', v), oninput: () => { own().find((x) => x.id === q.id).label = label.value; change('signals'); } });
      const kind = el('select', { ariaLabel: t('kindFor', v), onchange: () => { const m = kind.value; kind.blur(); edit(q.id, (x) => { x.kind = m; }); } }, ...['signal', 'solvent', 'water', 'impurity'].map((s) => el('option', { value: s }, t(`kind_${s}`))));
      kind.value = q.kind;
      const gone = el('button', { type: 'button', className: 'mini', ariaLabel: t('removeSignal', v), title: t('removeSignal', v), onclick: () => { set.signals = own().filter((x) => x.id !== q.id); gone.blur(); change('signals'); } }, '✕');
      return el('tr', { className: q.kind === 'signal' ? '' : 'other' }, cell(v.ppm, 'n'), cell(`${plain(q.a + set.shift, k)} – ${plain(q.b + set.shift, k)}`, 'n'), cell(H, 'countCol'), cell(mult, 'countCol'), cell(q.J.map((j) => plain(j, 1)).join(lang === 'nl' ? '; ' : ', '), 'n countCol'), cell(label), cell(kind), cell(gone));
    }));
  }
  $('reset').disabled = (!set.signals || !!d.predicted) && !set.added.length && !set.removed.length && !set.unit;
  $('report').textContent = (d.predicted ? `${t('reportPredicted')} ` : '') + Signals.report(d, set, r, lang === 'nl');
}
$('reset').onclick = () => { Object.assign(active.set, { signals: active.d.signals?.map((q) => ({ ...q })) ?? null, added: [], removed: [], unit: null }); change('signals'); };
$('addSignal').onclick = () => {
  const v = ['addFrom', 'addTo'].map((id) => ppmOf(id));
  if (v.includes(null) || v[0] === v[1]) return;
  addSignal(...v);
  $('addFrom').value = $('addTo').value = '';
};
function ppmOf(id) { const n = Kit.number($(id).value.replace('−', '-')); if (n === null) $(id).setAttribute('aria-invalid', 'true'); else $(id).removeAttribute('aria-invalid'); return n; }

// ---------- dragging and clicking in the figure ----------
const place = (e) => { const b = $('sheet').getBoundingClientRect(), k = shown.fig.W / b.width; return { x: (e.clientX - b.left) * k, y: (e.clientY - b.top) * k, k }; };
let drag = null;
$('paper').onpointerdown = (e) => {
  if (!shown || e.button) return;
  const p = place(e), row = shown.fig.bands.findIndex((b) => p.y >= b.top && p.y < b.end);
  if (row >= 0 && shown.rows[row] !== active && tool !== 'zoom') { active = shown.rows[row]; renderList(); update(); }
  drag = p;
  $('paper').setPointerCapture(e.pointerId);
};
$('paper').onpointermove = (e) => {
  if (!drag || tool === 'peak') return;
  const p = place(e), a = Math.min(drag.x, p.x) / p.k, w = Math.abs(p.x - drag.x) / p.k;
  $('band').hidden = w < 4;
  $('band').style.left = `${a}px`; $('band').style.width = `${w}px`;
};
$('paper').onpointerup = (e) => {
  if (!drag || !shown) return;
  const from = drag, p = place(e), { fig } = shown, cut = (x) => fig.fromX(Math.min(fig.right, Math.max(fig.left, x)));
  drag = null; $('band').hidden = true;
  if (tool === 'peak') return clickPeak(p);
  if (Math.abs(p.x - from.x) / p.k < 4) return;
  const a = Math.max(cut(from.x), cut(p.x)), b = Math.min(cut(from.x), cut(p.x));
  if (tool === 'zoom') { opt.from = a; opt.to = b; update(); } else addSignal(a, b);
};
$('paper').onpointercancel = () => { drag = null; $('band').hidden = true; };
$('paper').ondblclick = () => { if (tool === 'zoom') wholeView(); };
function clickPeak(p) {
  const { fig, rows } = shown, { set, s, r } = active, hit = fig.hits.find((h) => rows[h.row] === active && p.x >= h.box[0] && p.x <= h.box[2] && p.y >= h.box[1] && p.y <= h.box[3]);
  if (hit) {
    const at = hit.ppm - set.shift, near = (v) => Signals.near(v, at, active.d);
    set.added = set.added.filter((v) => !near(v));
    if (r.labels.some((q) => !q.added && near(q.ppm))) set.removed.push(at);
    return change('signals');
  }
  if (p.x < fig.left || p.x > fig.right) return;
  const at = (x) => (s.left + set.shift - fig.fromX(x)) / s.step, a = Math.max(1, Math.floor(at(p.x - 5))), b = Math.min(s.y.length - 2, Math.ceil(at(p.x + 5)));
  let best = a;
  for (let i = a; i <= b; i++) if ((r.negative ? Math.abs(s.y[i]) : s.y[i]) > (r.negative ? Math.abs(s.y[best]) : s.y[best])) best = i;
  const l = s.y[best - 1], c = s.y[best], q = s.y[best + 1], bend = l - 2 * c + q, ppm = s.left - (best + (bend ? Math.max(-0.5, Math.min(0.5, (l - q) / (2 * bend))) : 0)) * s.step;
  set.removed = set.removed.filter((v) => !Signals.near(v, ppm, active.d));
  set.added.push(ppm);
  change('signals');
}

// ---------- settings ----------
$('settings').onsubmit = (e) => e.preventDefault();
const wholeView = () => { opt.from = opt.to = null; update(); };
$('whole').onclick = wholeView;
$('source').onchange = () => { active.set.source = $('source').value; Object.assign(active.set, { signals: null, added: [], removed: [], unit: null }); change(); };
$('nucleus').onchange = () => { active.d.nucleus = $('nucleus').value; active.d.needsMHz = true; active.set = { ...Signals.settings(active.d), phase: active.set.phase, shift: active.set.shift, solvent: active.set.solvent }; opt.from = opt.to = null; change(); };
$('lb').onchange = () => { const v = ppmOf('lb'); if (v !== null && v >= 0 && v <= 200) { active.set.lb = v; change(); } else $('lb').setAttribute('aria-invalid', 'true'); };
$('mirror').onchange = () => { active.set.mirror = $('mirror').checked; active.set.phase.fid = null; change(); };
$('mhz').onchange = () => { const v = ppmOf('mhz'); if (v > 1 && v < 2000) { active.d.obs = active.d.sf = v; active.d.needsMHz = true; change(); } else $('mhz').setAttribute('aria-invalid', 'true'); };
for (const k of ['p0', 'p1']) $(k).oninput = () => { const { p0, p1 } = active.set.phase[active.set.source]; active.set.phase[active.set.source] = { p0, p1, [k]: Number($(k).value) }; change(); };
$('phaseAuto').onclick = () => { active.set.phase[active.set.source] = null; change(); };
$('base').onchange = () => { active.set.base = $('base').checked; change(); };
$('solvent').onchange = () => { active.set.solvent = $('solvent').value; change('signals'); };
$('refSet').onclick = () => { const a = ppmOf('refAt'), b = ppmOf('refTo'); if (a === null || b === null) return; $('refAt').value = $('refTo').value = ''; shiftTo(active.set.shift + b - a); };
$('refReset').onclick = () => shiftTo(0);
$('least').oninput = () => { active.set.least = Number($('least').value); change('signals'); };
$('negative').onchange = () => { active.set.negative = $('negative').checked; change('signals'); };
for (const k of ['labels', 'integrals', 'curves', 'names']) $(k).onchange = () => { opt[k] = $(k).checked; update(); };
$('digits').onchange = () => { opt.digits = Number($('digits').value); update(); };
$('zoom').oninput = () => { opt.zoom = Number($('zoom').value); draw(); $('zoomOut').textContent = `${num(zoomOf(), 1)}×`; };
for (const k of ['from', 'to']) $(k).onchange = () => { const v = ppmOf(k); if (v === null) return; opt.from ??= shown?.from ?? null; opt.to ??= shown?.to ?? null; opt[k] = v; $(k).blur(); update(); };
const keep = () => { const { size, w, h, font, line, dpi } = opt; remember('look', { size, w, h, font, line, dpi }); };
$('size').onchange = () => { opt.size = $('size').value; if (SIZES[opt.size]) [opt.w, opt.h, opt.font, opt.line] = SIZES[opt.size]; keep(); update(); };
for (const k of ['w', 'h', 'font', 'line']) $(k).onchange = () => { const e = $(k), v = ppmOf(k); if (v === null || v < Number(e.getAttribute('min')) || v > Number(e.getAttribute('max'))) { e.setAttribute('aria-invalid', 'true'); return; } opt[k] = v; opt.size = 'own'; keep(); update(); };
$('dpi').onchange = () => { opt.dpi = Number($('dpi').value); keep(); };

// ---------- saving ----------
const tell = (key) => { $('done').textContent = t(key); clearTimeout(tell.timer); tell.timer = setTimeout(() => { $('done').textContent = ''; }, 6000); };
async function png() {
  const { svg, W, H } = shown.fig, k = opt.dpi / 72, image = new Image();
  image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await image.decode();
    const c = el('canvas', { width: Math.round(W * k), height: Math.round(H * k) });
    c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
    const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
    if (!blob) throw new Error('too large');
    return new Blob([Figure.withDpi(new Uint8Array(await blob.arrayBuffer()), opt.dpi)], { type: 'image/png' });
  } finally { URL.revokeObjectURL(image.src); }
}
$('png').onclick = async () => { try { download(`${t('outFile')}.png`, await png(), 'image/png'); tell('saved'); } catch { tell('saveFail'); } };
$('svg').onclick = () => { download(`${t('outFile')}.svg`, shown.fig.svg, 'image/svg+xml'); tell('saved'); };
$('copy').onclick = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]); tell('copied'); } catch { tell('copyFail'); } };
for (const [button, from] of [['copyReport', 'report'], ['copyCaption', 'caption']]) $(button).onclick = async () => { try { await navigator.clipboard.writeText($(from).textContent); tell('copied'); } catch { tell('copyFail'); } };
const round = (v, k) => Number(v.toFixed(k));
$('saveTable').onclick = () => {
  const { r, set } = active;
  download(`${t('outTable')}.csv`, Kit.toCsv([['col_ppm', 'from', 'to', 'col_H', 'col_mult', 'col_J', 'col_label', 'col_kind'].map((k) => t(k)), ...r.signals.map((q) => [round(q.center + set.shift, 4), round(q.a + set.shift, 4), round(q.b + set.shift, 4), q.H === null ? '' : round(q.H, 3), q.name, q.J.map((j) => plain(j, 2)).join(' '), q.label, t(`kind_${q.kind}`)])], lang));
  tell('saved');
};
$('saveSpectrum').onclick = () => { const { s, set } = active; download(`${t('outSpectrum')}.csv`, Kit.toCsv([['ppm', `${t('heightHead')} (${[active.d.nucleus, `${num(active.d.obs, 3)} MHz`].filter(Boolean).join(', ')})`], ...Array.from(s.y, (v, i) => [round(s.left - i * s.step + set.shift, 5), Number(v.toPrecision(6))])], lang)); tell('saved'); };

// The line on the start screen: a signal that dies out, like the raw measurement.
$('decayLine').setAttribute('pathLength', '1');
$('decayLine').setAttribute('d', Array.from({ length: 1201 }, (_, x) => `${x ? 'L' : 'M'}${x} ${(110 - 100 * Math.exp(-x / 330) * (0.62 * Math.cos(x / 6.1) + 0.38 * Math.cos(x / 7.3))).toFixed(1)}`).join(''));
start();

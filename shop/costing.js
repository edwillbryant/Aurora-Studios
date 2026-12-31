/* Costing screen of the shop app: what each gang sheet costs to print, what is left over, and how many
   have to be sold to pay off the UV DTF printer. app.js draws it (CostingScreen.view()) and shares its
   helpers through window.AuroraShop. The sums are the ones from Edwill's "UV DTF Printer Payback" page.
   This file is public, so it holds NO rand amounts: what Michelle pays is kept in the Script Property
   COSTING (see tools/gang-sheet/SETUP.md) and only comes with admin_load. */
window.CostingScreen = (() => {
'use strict';
const app = () => window.AuroraShop, data = () => app().D && app().D.costing;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rand = (n, d = 0) => (n < 0 ? '-R' : 'R') + Math.abs(n).toLocaleString('en-ZA', { minimumFractionDigits: d, maximumFractionDigits: d });
const num = v => { const n = parseFloat(v); return isFinite(n) && n >= 0 ? n : 0; };
const FILM = 30;   // cm that can be printed across the film

/* Things bought in packs: key, name, note, colour dot, unit of the pack, used per metre ('m'), per A4 page ('pg') or per month ('mo'), use is from the quote ('q') or an estimate ('a').
   Each has three figures: key_p (pack price), key_s (pack size), key_u (how much is used). */
const PACKS = [
  ['film', 'A/B film roll', '31 cm wide', '', 'm', 'm', 'q'],
  ['inkC', 'Cyan ink', '', '#00a3e0', 'ml', 'm', 'a'], ['inkM', 'Magenta ink', '', '#e0007a', 'ml', 'm', 'a'],
  ['inkY', 'Yellow ink', '', '#f2c200', 'ml', 'm', 'a'], ['inkK', 'Black ink', '', '#111', 'ml', 'm', 'a'],
  ['inkW', 'White ink', '', '#fff', 'ml', 'm', 'a'], ['inkV', 'Varnish', '', '#cfd8dc', 'ml', 'm', 'a'],
  ['jet', 'Brother BTD100 ink', 'set of 4 bottles', '', 'ml', 'pg', 'a'],
  ['clean', 'UV ink cleaner', '', '', 'ml', 'mo', 'a'], ['spray', 'Alcohol spray cleaner', '', '', 'ml', 'mo', 'a'],
  ['wipes', 'Microfibre wipes', '', '', 'pcs', 'mo', 'a']];

const PER = { m: 'metre', pg: 'page', mo: 'month' };

/* ---------- The sums ---------- */
const per = (k, s) => num(s[k + '_s']) > 0 ? num(s[k + '_p']) / num(s[k + '_s']) * num(s[k + '_u']) : 0;
function costs(s) {
  const packs = b => PACKS.filter(p => p[5] === b).reduce((t, p) => t + per(p[0], s), 0);
  const raw = packs('m'), consM = raw * (1 + num(s.waste) / 100);
  const kwhM = num(s.speed) > 0 ? (num(s.kwP) + num(s.kwL) * num(s.duty) / 100) / num(s.speed) : 0, powM = kwhM * num(s.rate);
  const heads = num(s.headLife) > 0 ? num(s.headP) * num(s.heads) / num(s.headLife) : 0;
  const stand = num(s.standW) / 1000 * num(s.standH) * num(s.rate), service = num(s.visit) * num(s.visits) / 12;
  return { cap: num(s.quote) + num(s.train), raw, consM, kwhM, powM, metre: consM + powM, heads, stand, service, fix: packs('mo') + heads + stand + service + num(s.other) };
}
/* Labels printed with the inkjet printer on A4 paper (photo sticker paper or iron-on paper): what one page costs, and how many of w x h mm fit on it (sizes in mm). */
const A4 = { name: 'A4 sticker paper', w: 210, h: 297, margin: 5, gap: 2 };   // 2 mm between stickers: enough to cut, and 8 of 70 x 70 fit instead of 6
const PAPERS = { paper: 'Photo sticker paper', iron: 'Iron-on paper', dtf: 'Too Cute DTF print' };   // key_p (pack price) and key_s (sheets in the pack), like PACKS. dtf comes printed, so no ink
const sheetCost = (s, k) => num(s[k + '_s']) > 0 ? num(s[k + '_p']) / num(s[k + '_s']) : 0;
const pageCost = (s, k = 'paper') => sheetCost(s, k) + (k === 'dtf' ? 0 : per('jet', s));
function perPage(w, h) {
  const g = A4.gap, W = A4.w - 2 * A4.margin + g, H = A4.h - 2 * A4.margin + g, n = (x, y) => Math.floor(x / (y + g) + 1e-9);
  // Columns one way, then columns turned a quarter in what is left of the page, on the page's width or its height.
  const best = (across, down) => Math.max(...Array.from({ length: n(across, w) + 1 }, (_, c) => c * n(down, h) + n(across - c * (w + g), h) * n(down, w)));
  return Math.max(best(W, H), best(H, W));
}
/* Metres of film a sheet takes, turned the way that uses the least. */
function filmLength(z) {
  const a = Math.min(z.w, z.h), b = Math.max(z.w, z.h);
  return (b <= FILM ? a : b) / 100;
}
/* Metres of film for n prints of w x h cm laid side by side in rows, turned the way that uses the least. */
function filmFor(w, h, n) {
  const row = (a, l) => a > FILM ? Infinity : Math.ceil(n / Math.floor(FILM / a + 1e-9)) * l;
  return Math.min(row(w, h), row(h, w)) / 100;
}
/* How many to sell a month to pay the printer off in n months. */
const need = (c, margin, n) => margin > 0 ? Math.ceil((c.cap / n + c.fix) / margin) : Infinity;

/* ---------- What is on the screen ---------- */
let sel = '', prices = {}, plans = {}, open = {};
const S = () => data().now;
function sheets() {
  const std = AURORA_GANG.DEFAULTS.sizes;
  return app().D.sizes.map(z => { const d = std.find(x => x.name === z.name) || {}; return { name: z.name, price: num(z.price), w: num(z.w || d.width_cm), h: num(z.h || d.height_cm) }; })
    .filter(z => z.w && z.h).map(z => ({ ...z, len: filmLength(z) }));
}
const many = z => /metre$/i.test(z.name) ? z.name + ' sheets' : z.name + 's';
const now = () => {
  const all = sheets(), z = all.find(x => x.name === sel) || all.find(x => x.name === 'A3') || all[0];
  const c = costs(S()), price = prices[z.name] ?? z.price, cost = c.metre * z.len;
  return { z, c, price, cost, margin: price - cost, plan: plans[z.name] ?? Math.round(40 * 0.42 / z.len) };
};
/* The discount the checkout gives by itself on this sheet, if that code is on today. */
function autoCode(z) {
  const code = (AURORA_GANG.AUTO_CODES || {})[z.name], d = code && app().D.discounts.find(x => x.code === code), t = new Date().toLocaleDateString('en-CA');
  if (!d || !d.active || (d.start && d.start > t) || (d.end && d.end < t) || num(d.min) > z.price || (d.max && d.used >= d.max)) return null;
  const off = d.type === '%' ? z.price * num(d.amount) / 100 : d.type === 'R' ? num(d.amount) : 0;
  return off ? { code, price: Math.max(0, z.price - off) } : null;
}

/* ---------- One print: any size, what was charged, what is left ---------- */
let job = { sheet: '', w: '', h: '', n: 1, price: null, other: '' };   // sheet '' = own size
const known = v => String(v).trim() !== '' && num(v) > 0;
function jobSums() {
  const z = sheets().find(x => x.name === job.sheet), n = Math.max(0, num(job.n));
  if (!z && !(known(job.w) && known(job.h))) return { why: 'Type how wide and how high the print was.' };
  const size = z || { w: num(job.w), h: num(job.h) };
  if (Math.min(size.w, size.h) > FILM) return { why: `That is wider than the film. One side must be ${FILM} cm or less.` };
  const len = z ? z.len * n : filmFor(size.w, size.h, n), print = costs(S()).metre * len, other = num(job.other), total = print + other;
  const price = job.price ?? (z ? z.price * n : null);
  return { len, print, other, total, price, profit: price == null ? null : price - total };
}
function jobView() {
  const f = (k, name, v, unit, pre = '', ph = '') => `<label>${name}<span class="co-in">${pre}<input type="number" inputmode="decimal" min="0" step="any" data-cojob="${k}" value="${v ?? ''}" placeholder="${ph}">${unit ? `<span>${unit}</span>` : ''}</span></label>`;
  return `<div class="card"><h2>Cost one UV DTF print</h2><p class="note" style="margin-top:0">For a print you made or want to quote. Stickers on A4 paper have their own card below.</p>
    <div class="filters">${['', ...sheets().map(z => z.name)].map(x => `<button type="button" data-cosize="${esc(x)}" class="${x === job.sheet ? 'on' : ''}" aria-pressed="${x === job.sheet}">${esc(x) || 'Own size'}</button>`).join('')}</div>
    <div class="co-job">${job.sheet ? '' : f('w', 'Width', job.w, 'cm') + f('h', 'Height', job.h, 'cm')}${f('n', 'How many', job.n)}${f('price', 'You charged, in total', job.price, '', 'R', job.sheet ? 'website price' : '')}${f('other', 'Other costs, in total', job.other, '', 'R', '0')}</div>
    <p class="note">Other costs: the cup or blank it went on, packaging, anything else you paid. Leave delivery out of both amounts. Small prints are placed next to each other across the film.</p>
    <div id="coJob" role="status"></div></div>`;
}
function jobShow() {
  const r = jobSums(), line = (a, b, c = '') => `<div class="${c}"><dt>${a}</dt><dd>${b}</dd></div>`;
  put('coJob', r.why ? `<p class="note">${r.why}</p>` : `<dl class="co-sum">${line(`Printing (${r.len.toLocaleString('en-ZA', { maximumFractionDigits: 2 })} m of film)`, rand(r.print, 2))}${r.other ? line('Other costs', rand(r.other, 2)) : ''}${line('It cost you', rand(r.total, 2), 'b')}${r.price == null ? '' : line('You charged', rand(r.price, 2)) + line(r.profit < 0 ? 'Your loss' : 'Your profit', rand(Math.abs(r.profit), 2) + (r.price > 0 && r.profit >= 0 ? ` <small>${Math.round(r.profit / r.price * 100)}% of the price</small>` : ''), 'big ' + (r.profit < 0 ? 'loss' : 'keep'))}</dl><p class="note" style="margin-bottom:0">${r.price == null ? 'Type what you charged to see the profit. ' : ''}Before your time and the monthly running costs. To keep half of the price, charge ${rand(Math.ceil(r.total * 2))}.</p>`);
}
/* ---------- Labels on A4 paper (inkjet) ---------- */
let stick = { on: 'paper', dark: false, way: null, id: null, w: '', h: '', n: 8, price: null, other: '' };   // id '' = own size
const IRON = [{ id: 'cloth', name: 'Clothing label', w: 40, h: 15 }];
const paperLabels = () => stick.on === 'iron' ? IRON : window.AuroraSchool.withSizes(app().D.school && app().D.school.settings.labels).filter(l => l.paper);
/* Two ways to make iron-on labels. The iron-on paper is see-through and made for light cotton, so anything else needs DTF; otherwise the cheapest. */
const canUse = k => sheetCost(S(), k) > 0 && !(k === 'iron' && stick.dark);
const bestWay = () => ['iron', 'dtf'].filter(canUse).sort((a, b) => pageCost(S(), a) - pageCost(S(), b))[0] || null;
function stickSums() {
  const l = paperLabels().find(x => x.id === stick.id), n = Math.ceil(num(stick.n));
  if (!l && !(known(stick.w) && known(stick.h))) return { why: 'Type how wide and how high one label is.' };
  const best = bestWay(), way = stick.on === 'paper' ? 'paper' : stick.way || best;
  if (!way || !sheetCost(S(), way)) return { why: 'First fill in what the A4 sheets cost, under What you pay.' };
  const fit = perPage(num(l ? l.w : stick.w), num(l ? l.h : stick.h));
  if (!fit) return { why: 'That is too big for an A4 page.' };
  const pages = Math.ceil(n / fit), page = pageCost(S(), way), print = pages * page, other = num(stick.other), total = print + other;
  return { n, fit, pages, page, way, best, print, other, total, price: stick.price, profit: stick.price == null ? null : stick.price - total };
}
function stickView() {
  const ls = paperLabels(); if (stick.id == null || (stick.id && !ls.some(l => l.id === stick.id))) stick.id = ls.length ? ls[0].id : '';
  const f = (k, name, unit, pre = '', ph = '') => `<label>${name}<span class="co-in">${pre}<input type="number" inputmode="decimal" min="0" step="any" data-costick="${k}" value="${stick[k] ?? ''}" placeholder="${ph}">${unit ? `<span>${unit}</span>` : ''}</span></label>`;
  return `<div class="card"><h2>Labels on A4 paper</h2><p class="note" style="margin-top:0">For labels you print with the inkjet printer: book labels on photo sticker paper, clothing labels on iron-on paper, or on DTF sheets you buy printed. No UV DTF film or ink is counted.</p>
    <div class="filters">${[['paper', 'Photo sticker paper'], ['iron', 'Iron-on labels']].map(([k, n]) => `<button type="button" data-copaper="${k}" class="${k === stick.on ? 'on' : ''}" aria-pressed="${k === stick.on}">${n}</button>`).join('')}</div>
    ${stick.on === 'iron' ? `<p class="co-q">What are the clothes?</p><div class="filters co-wrap">${[['', 'White or light cotton'], ['1', 'Dark, or not cotton']].map(([k, n]) => `<button type="button" data-codark="${k}" class="${!!k === stick.dark ? 'on' : ''}" aria-pressed="${!!k === stick.dark}">${n}</button>`).join('')}</div>` : ''}
    <div class="filters">${[...ls, { id: '', name: 'Own size' }].map(l => `<button type="button" data-costicker="${l.id}" class="${l.id === stick.id ? 'on' : ''}" aria-pressed="${l.id === stick.id}">${esc(l.name)}${l.id ? ` (${l.w} × ${l.h} mm)` : ''}</button>`).join('')}</div>
    <div class="co-job">${stick.id ? '' : f('w', 'Width', 'mm') + f('h', 'Height', 'mm')}${f('n', 'How many labels')}${f('price', 'You charge, in total', '', 'R')}${f('other', 'Other costs, in total', '', 'R', '0')}</div>
    <div id="coStick" role="status"></div></div>`;
}
/* The ways to make this order side by side, with the best one marked. Tap one to use it in the sums below. */
function waysView(r) {
  const why = r.best === 'dtf' ? (stick.dark ? 'The iron-on paper is see-through and made for light cotton, so use DTF for these clothes.' : 'It costs the least for this order.') : canUse('dtf') ? `Printing it yourself saves ${rand((pageCost(S(), 'dtf') - pageCost(S(), 'iron')) * r.pages, 2)} on this order.` : '';
  return `<div class="co-ways">${['iron', 'dtf'].map(k => { const p = pageCost(S(), k) * r.pages, ok = canUse(k); return `<button type="button" data-coway="${k}" aria-pressed="${k === r.way}" ${ok ? '' : 'disabled'}><b>${PAPERS[k]}</b>${k === r.best ? '<em>Best for this order</em>' : ''}<span>${ok ? `${rand(p, 2)} for ${r.pages} sheet${r.pages === 1 ? '' : 's'}` : sheetCost(S(), k) ? 'Not for these clothes' : 'No price yet'}</span></button>`; }).join('')}</div><p class="note">${why}</p>`;
}
function stickShow() {
  const r = stickSums(), line = (a, b, c = '') => `<div class="${c}"><dt>${a}</dt><dd>${b}</dd></div>`;
  put('coStick', r.why ? `<p class="note">${r.why}</p>` : `${stick.on === 'iron' ? waysView(r) : ''}<dl class="co-sum">${line('Fit on one A4 page', r.fit)}${line(`${r.pages} page${r.pages === 1 ? '' : 's'} at ${rand(r.page, 2)}`, rand(r.print, 2))}${r.other ? line('Other costs', rand(r.other, 2)) : ''}${line('It costs you', rand(r.total, 2) + (r.n ? ` <small>${rand(r.total / r.n, 2)} a label</small>` : ''), 'b')}${r.n % r.fit ? line('Each, if you fill the page', rand(r.page / r.fit, 2)) : ''}${r.price == null ? '' : line('You charge', rand(r.price, 2)) + line(r.profit < 0 ? 'Your loss' : 'Your profit', rand(Math.abs(r.profit), 2) + (r.price > 0 && r.profit >= 0 ? ` <small>${Math.round(r.profit / r.price * 100)}% of the price</small>` : ''), 'big ' + (r.profit < 0 ? 'loss' : 'keep'))}</dl><p class="note" style="margin-bottom:0">${r.way === 'dtf' ? 'Collecting or courier from Too Cute is not counted, so add it under Other costs. ' : per('jet', S()) ? 'The ink is an estimate. ' : '<b>Ink is not counted yet.</b> Fill it in under What you pay. '}${r.price == null ? 'Type what you charge to see the profit. ' : ''}Whole pages are counted, with ${A4.gap} mm between labels. Your time still comes off the profit.</p>`);
}
/* Cost and profit of a gang sheet order. Delivery is left out: the customer pays it and it goes to the courier. */
function orderCost(o) {
  if (!data() || !num(S().film_p)) return null;
  const len = n => sheets().find(x => x.name.toLowerCase() === String(n).trim().toLowerCase())?.len;
  /* A moved school quote: its gang sheets and A4 pages. Tags and timetables have no cost here, so then it is not known. */
  const sq = window.SchoolScreen.prints(o.no); if (sq && (sq.tags || sq.pages && !sheetCost(S(), 'paper'))) return null;
  const film = (sq ? sq.sheets : [o.sheet]).reduce((t, n) => t + (len(n) ?? NaN), 0); if (isNaN(film)) return null;
  const cost = costs(S()).metre * film * (o.qty || 1) + (sq ? sq.pages * pageCost(S()) : 0), profit = o.due - o.ship - cost;
  return { cost, profit, text: `${rand(cost, 2)} to print, ${profit < 0 ? 'loss' : 'profit'} ${rand(Math.abs(profit), 2)}` };
}

/* Gross and net of the paid orders of one month. Net = gross less delivery, printing and the running costs of the whole month. */
function monthSums(orders) {
  if (!data() || !num(S().film_p)) return null;
  const gross = orders.reduce((t, o) => t + o.paid, 0), ship = orders.reduce((t, o) => t + o.ship, 0), run = costs(S()).fix;
  const each = orders.map(orderCost), print = each.reduce((t, x) => t + (x ? x.cost : 0), 0);
  return { gross, ship, print, run, net: gross - ship - print - run, unknown: each.filter(x => !x).length };
}

const tag = x => `<span class="co-src ${x}">${x === 'q' ? 'quote' : 'estimate'}</span>`;
const inp = (k, name, unit = '', pre = '') => `<span class="co-in">${pre}<input type="number" inputmode="decimal" min="0" step="any" data-co="${k}" value="${S()[k] ?? USE[k] ?? ''}" aria-label="${esc(name)}">${unit ? `<span>${unit}</span>` : ''}</span>`;
const packRow = ([k, n, note, dot, unit, b, src]) => `<div class="co-row"><div class="n">${dot ? `<i style="background:${dot}"></i>` : ''}${n}${note ? ` <small>${note}</small>` : ''}</div>
  <label>Pack price${inp(k + '_p', n + ' pack price', '', 'R')}</label><label>Pack size${inp(k + '_s', n + ' pack size', unit)}</label><label>Use per ${PER[b]} ${src === 'a' ? '(est.)' : ''}${inp(k + '_u', n + ' used', unit)}</label><div class="c" id="co-${k}"></div></div>`;
const oneRow = (k, n, note, src, unit, pre, out) => `<div class="co-row one"><div class="n">${n} ${tag(src)}${note ? `<small>${note}</small>` : ''}</div>${inp(k, n, unit, pre)}<div class="c" ${out ? `id="co-${out}"` : ''}></div></div>`;
/* What one school label of l.w x l.h mm costs, with its share of the printer (paid off over `life` years), the printheads and the service visits, spread over the film printed in a month (`mpm` metres).
   On sticker paper (A4, inkjet): its share of a full page. null = the figures are not filled in yet. */
const USE = { life: 5, mpm: 20 };   // Claude's guesses, until Michelle types her own
const use = (s, k) => num(s[k]) || USE[k];
const wear = (s, c = costs(s)) => (c.cap / (12 * use(s, 'life')) + c.heads + c.service) / use(s, 'mpm');
function labelCost(l, gap, paper) {
  if (!data() || !(l.w > 0 && l.h > 0)) return null; const s = S();
  if (paper) { const n = perPage(l.w, l.h); return num(s.paper_p) && n ? pageCost(s) / n : null; }
  const c = costs(s); return c.raw ? (l.w + gap) * (l.h + gap) / (FILM * 10 - 10) / 990 * (c.metre + wear(s, c)) : null;   // 5 mm border on every side of a metre of film
}
const group = (id, title, body) => `<details class="co-group" data-cogroup="${id}" ${open[id] ? 'open' : ''}><summary><b>${title}</b><span id="co-t-${id}"></span></summary>${body}</details>`;

function view() {
  const all = sheets(); if (!all.length) return '<p class="empty">No sheet sizes found.</p>';
  const { z, price } = now();
  return `<button type="button" class="btn co-back" data-tab="more">← More</button>
  <div class="top"><div><h1>Costing</h1><p>What each gang sheet costs you to print, what you keep, and how many pay off the printer.</p></div></div>
  <div class="co-stack">
  <div class="card"><h2>What you keep on each sheet</h2><div class="co-scroll"><table class="co-table"><thead><tr><th>Sheet</th><th>Price</th><th>Costs you</th><th>You keep</th></tr></thead><tbody id="co-sheets"></tbody></table></div>
    <p class="note" style="margin-bottom:0">Prices are the ones on the website, before delivery. The cost is film, ink, waste and power. Your time and the monthly running costs still come off what you keep.</p></div>
  ${jobView()}
  ${stickView()}
  <div class="card"><h2>Paying off the printer</h2>
    <div class="filters">${all.map(x => `<button type="button" data-cosheet="${esc(x.name)}" class="${x.name === z.name ? 'on' : ''}" aria-pressed="${x.name === z.name}">${esc(x.name)}</button>`).join('')}</div>
    <label for="coPrice">Try a price for ${esc(z.name)} (this doesn't change the website)</label><span class="co-in co-price">R<input id="coPrice" type="number" inputmode="decimal" min="0" step="5" value="${price}"></span>
    <p class="err" id="coWarn" role="alert" hidden></p>
    <div class="co-targets">${[[12, 's-new'], [24, 's-print']].map(([n, c]) => `<div class="stat ${c}"><span>Paid off in ${n} months</span><b id="co-n${n}"></b><span>${esc(many(z))} a month</span><dl><dt>Each working day</dt><dd id="co-d${n}"></dd><dt>Sales a month</dt><dd id="co-r${n}"></dd><dt>Film a month</dt><dd id="co-m${n}"></dd></dl></div>`).join('')}</div>
    <p class="note" id="coMargin"></p>
    <div class="co-plan"><label for="coPlan">If you sell <span id="coPlanN"></span> a month</label><b id="coBack"></b></div>
    <input id="coPlan" type="range" min="0" step="1"><p class="note" id="coPlanNote" style="margin-top:0"></p>
    <svg id="coChart" role="img" aria-label="Money recovered over 24 months against the cost of the printer"></svg>
    <p class="note co-key"><span><i style="border-color:var(--wine)"></i>Money recovered</span><span><i style="border-color:var(--ink);border-top-style:dashed"></i>Printer fully paid</span></p></div>
  <div class="card"><h2>If ${esc(z.name)} had another price</h2><div class="co-scroll"><table class="co-table"><thead><tr><th>Price</th><th>You keep</th><th>Sell a month for 12 months</th><th>For 24 months</th></tr></thead><tbody id="co-sens"></tbody></table></div></div>
  <div class="card"><h2>What you pay</h2><p class="note" style="margin-top:0">Tap a heading to see or change its figures. ${tag('q')} comes from the printer quote. ${tag('a')} (or est.) is a guess, so put in your own once you have printed for a month. <b id="coSaved" role="status"></b></p>
    ${group('cap', 'The printer', oneRow('quote', 'Printer quote total', 'printer, stabiliser, adapter, tools, travel', 'q', '', 'R') + oneRow('train', 'Training consumables fee', '', 'q', '', 'R') + oneRow('life', 'Years the printer lasts', 'spreads its price over your labels', 'a', 'years') + oneRow('mpm', 'Film you print a month', 'type your real metres once you know them', 'a', 'm', '', 'wear'))}
    ${group('ink', 'Film and ink', PACKS.filter(p => p[5] === 'm').map(packRow).join('') + oneRow('waste', 'Waste and test prints', 'added on top of film and ink', 'a', '%', '', 'waste'))}
    ${group('paper', 'A4 paper and DTF', Object.entries(PAPERS).map(([k, n]) => `<div class="co-row"><div class="n">${n} <small>A4</small></div><label>Pack price${inp(k + '_p', n + ' pack price', '', 'R')}</label><label>Sheets in a pack${inp(k + '_s', n + ' sheets in a pack')}</label><span></span><div class="c" id="co-${k}"></div></div>`).join('') + PACKS.filter(p => p[5] === 'pg').map(packRow).join(''))}
    ${group('pow', 'Electricity', oneRow('rate', 'Electricity price', 'on your municipal or Eskom bill', 'a', '/kWh', 'R', 'rate') + oneRow('kwP', 'Printer while printing', '', 'q', 'kW') + oneRow('kwL', 'Laminator heater', '', 'q', 'kW') + oneRow('duty', 'Laminator heater on', 'share of the printing time', 'a', '%') + oneRow('speed', 'Print speed', 'metres an hour', 'q', 'm/h', '', 'speed') + oneRow('standW', 'Standby power', 'without the laminator', 'q', 'W') + oneRow('standH', 'Hours on standby a month', '', 'a', 'h', '', 'stand'))}
    ${group('fix', 'Running costs', PACKS.filter(p => p[5] === 'mo').map(packRow).join('') + `<div class="co-row"><div class="n">Printheads <small>no warranty</small></div><label>Price each${inp('headP', 'Printhead price', '', 'R')}</label><label>In the machine${inp('heads', 'Printheads in the machine')}</label><label>Months they last (est.)${inp('headLife', 'Months a printhead lasts')}</label><div class="c" id="co-heads"></div></div>` + oneRow('visit', 'Service visit', 'call-out and travel', 'q', '', 'R') + oneRow('visits', 'Service visits a year', '', 'a', '', '', 'service') + oneRow('other', 'Packaging and marketing', 'bags, adverts, samples', 'a', '/month', 'R') + oneRow('days', 'Working days a month', 'for the figures per working day', 'a', 'days'))}
    ${data().start ? '<div class="acts"><button type="button" class="btn" data-coreset>Go back to the starting figures</button></div>' : ''}</div>
  </div>`;
}
const put = (id, t) => { const e = $(id); if (e) e.innerHTML = t; };
/* Fill in every sum without redrawing the boxes being typed in. */
function sums() {
  const s = S(), { z, c, price, cost, margin, plan } = now(), all = sheets(), ok = margin > 0;
  put('co-sheets', all.map(x => { const k = c.metre * x.len, a = autoCode(x), tr = (n, p) => `<tr><td>${n}</td><td>${rand(p, 2)}</td><td>${rand(k, 2)}</td><td class="${p > k ? 'keep' : 'loss'}">${rand(p - k, 2)}</td></tr>`;
    return tr(`<b>${esc(x.name)}</b>`, x.price) + (a ? tr(`<small>with ${esc(a.code)}</small>`, a.price) : ''); }).join(''));
  $('coWarn').hidden = ok; $('coWarn').textContent = ok ? '' : `At ${rand(price, 2)} you don't cover the film, ink and power (${rand(cost, 2)}). Put the price up.`;
  for (const n of [12, 24]) {
    const q = need(c, margin, n);
    put('co-n' + n, ok ? q.toLocaleString('en-ZA') : '–'); put('co-d' + n, ok ? (q / Math.max(1, num(s.days))).toLocaleString('en-ZA', { maximumFractionDigits: 1 }) : '–');
    put('co-r' + n, ok ? rand(q * price) : '–'); put('co-m' + n, ok ? (q * z.len).toLocaleString('en-ZA', { maximumFractionDigits: 1 }) + ' m' : '–');
  }
  $('coMargin').textContent = ok ? `Each ${z.name} costs ${rand(cost, 2)} to print, so you keep ${rand(margin, 2)}. Running costs of ${rand(c.fix)} a month are paid first, then the printer.` : '';
  const r = $('coPlan'); r.max = Math.min(2000, Math.max(60, plan, Math.ceil((ok ? need(c, margin, 12) : 100) / 5) * 10)); r.value = plan;
  const left = plan * margin - c.fix, months = c.cap / left;
  $('coPlanN').textContent = `${plan} ${plan === 1 ? z.name : many(z)}`;
  $('coBack').textContent = left <= 0 ? 'Never paid off' : months > 99 ? 'More than 99 months' : `${Math.ceil(months)} month${Math.ceil(months) === 1 ? '' : 's'}`;
  $('coPlanNote').textContent = left > 0 ? `That leaves ${rand(left)} a month for the printer, after print and running costs.` : `That is ${rand(-left)} a month too little to cover the running costs.`;
  const base = price || z.price;
  put('co-sens', [...new Set([0.6, 0.8, 1, 1.2, 1.5, 2].map(f => f === 1 ? base : Math.round(base * f / 5) * 5))].map(p => { const m = p - cost, q = n => m > 0 ? need(c, m, n).toLocaleString('en-ZA') : 'loss';
    return `<tr class="${p === base ? 'cur' : ''}"><td>${rand(p, p % 1 ? 2 : 0)}</td><td>${rand(m, 2)}</td><td>${q(12)}</td><td>${q(24)}</td></tr>`; }).join(''));
  PACKS.forEach(([k, , , , , b]) => put('co-' + k, `${rand(per(k, s), 2)} <small>a ${PER[b]}</small>`));
  put('co-wear', `${rand(wear(s, c), 2)} <small>wear a metre</small>`);
  put('co-waste', `${rand(c.consM - c.raw, 2)} <small>a metre</small>`); put('co-rate', `${rand(c.powM, 2)} <small>a metre</small>`);
  put('co-speed', `${c.kwhM.toLocaleString('en-ZA', { maximumFractionDigits: 2 })} kWh <small>a metre</small>`);
  for (const k of ['stand', 'heads', 'service']) put('co-' + k, `${rand(c[k], 2)} <small>a month</small>`);
  for (const k in PAPERS) put('co-' + k, `${rand(sheetCost(s, k), 2)} <small>a page</small>`);
  put('co-t-paper', !Object.keys(PAPERS).some(k => sheetCost(s, k)) ? '' : 'from ' + rand(Math.min(...Object.keys(PAPERS).filter(k => sheetCost(s, k)).map(k => pageCost(s, k))), 2) + ' a page');
  put('co-t-cap', rand(c.cap)); put('co-t-ink', rand(c.consM, 2) + ' a metre'); put('co-t-pow', rand(c.powM, 2) + ' a metre'); put('co-t-fix', rand(c.fix) + ' a month');
  jobShow(); stickShow(); chart(c.cap, left);
}
function chart(cap, left) {
  const svg = $('coChart'), W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const end = 24 * left, top = Math.max(cap * 1.15, end) || 1, bot = Math.min(0, end), L = 50, x = m => L + (W - L - 14) * m / 24, y = v => 12 + (H - 40) * (1 - (v - bot) / (top - bot));
  let g = [0, cap / 2, cap].map(v => `<line x1="${L}" x2="${W - 14}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v ? 'R' + Math.round(v / 1000) + 'k' : 'R0'}</text>`).join('');
  g += [0, 12, 24].map(m => `<text x="${x(m)}" y="${H - 6}" text-anchor="${m === 24 ? 'end' : 'middle'}">${m ? m + ' months' : 'Start'}</text>`).join('');
  g += `<line x1="${L}" x2="${W - 14}" y1="${y(cap)}" y2="${y(cap)}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="6 4"/><line x1="${x(0)}" y1="${y(0)}" x2="${x(24)}" y2="${y(end)}" stroke="var(--wine)" stroke-width="3"/>`;
  if (left > 0 && cap / left <= 24) g += `<circle cx="${x(cap / left)}" cy="${y(cap)}" r="6" fill="var(--wine)" stroke="var(--card)" stroke-width="2"/>`;
  svg.innerHTML = g;
}

/* ---------- Saving: a moment after the last change ---------- */
let timer = 0, waiting = false, sending = 0;
const say = t => { const e = $('coSaved'); if (e) e.textContent = t; };
function later() { waiting = true; clearTimeout(timer); timer = setTimeout(flush, 900); say('Saving…'); }
async function flush() {
  clearTimeout(timer); if (!waiting || !data()) return; waiting = false; sending++;
  try { await app().api({ action: 'admin_costing', figures: S() }); if (!waiting) say('Saved'); }
  catch (e) { waiting = true; say('Not saved. Check your connection, then change something to try again.'); }
  finally { sending--; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
document.addEventListener('input', e => {
  const t = e.target; if (!$('coPrice')) return;
  if (t.dataset.co) { S()[t.dataset.co] = num(t.value); sums(); later(); }
  else if (t.dataset.cojob) { job[t.dataset.cojob] = t.dataset.cojob === 'price' && t.value === '' ? null : t.value === '' ? '' : num(t.value); jobShow(); }
  else if (t.dataset.costick) { stick[t.dataset.costick] = t.value === '' ? (t.dataset.costick === 'price' ? null : '') : num(t.value); stickShow(); }
  else if (t.id === 'coPrice') { const z = now().z; if (t.value === '') delete prices[z.name]; else prices[z.name] = num(t.value); sums(); }
  else if (t.id === 'coPlan') { plans[now().z.name] = +t.value; sums(); }
});
document.addEventListener('toggle', e => { const g = e.target.dataset && e.target.dataset.cogroup; if (g) open[g] = e.target.open; }, true);
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || !$('coPrice')) return;
  if (b.dataset.cosheet) { sel = b.dataset.cosheet; const y = scrollY; app().render(); scrollTo(0, y); [...document.querySelectorAll('[data-cosheet]')].find(x => x.dataset.cosheet === sel).focus({ preventScroll: true }); }
  else if (b.dataset.cosize != null) { job.sheet = b.dataset.cosize; job.price = null; const y = scrollY; app().render(); scrollTo(0, y); [...document.querySelectorAll('[data-cosize]')].find(x => x.dataset.cosize === job.sheet).focus({ preventScroll: true }); }
  else if (b.dataset.coway) { stick.way = b.dataset.coway; stickShow(); document.querySelector(`[data-coway=${stick.way}]`).focus({ preventScroll: true }); }
  else if (b.dataset.costicker != null || b.dataset.copaper || b.dataset.codark != null) {
    const k = ['copaper', 'codark', 'costicker'].find(x => b.dataset[x] != null), v = b.dataset[k];
    if (k === 'copaper') { stick.on = v; stick.id = null; } else if (k === 'codark') { stick.dark = !!v; stick.way = null; } else stick.id = v;
    if (k !== 'codark') stick.price = null; const y = scrollY; app().render(); scrollTo(0, y); [...document.querySelectorAll(`[data-${k}]`)].find(x => x.dataset[k] === v).focus({ preventScroll: true });
  }
  else if ('coreset' in b.dataset) {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to replace your figures'; return; }
    clearTimeout(timer); waiting = false;
    try { app().busy('Saving…'); app().D.costing = (await app().api({ action: 'admin_costing', reset: true })).costing; app().render(); app().toast('Back to the starting figures'); }
    catch (x) {} finally { app().busy(''); }
  }
});
addEventListener('resize', () => { if ($('coPrice')) sums(); });
return { view, after: () => { if ($('coPrice')) sums(); }, busy: () => waiting || sending > 0, orderCost, monthSums, A4, perPage, paperCost: pages => data() && num(S().paper_p) ? pages * pageCost(S()) : null, labelCost, filmFor, costs, filmLength, need };
})();

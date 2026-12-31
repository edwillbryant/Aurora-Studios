/* School quotes screen of the shop app: requests from /back-to-school/, the gang sheets they need,
   the price and the WhatsApp message. app.js draws it (SchoolScreen.view()) and shares its helpers
   through window.AuroraShop. Labels are drawn by /back-to-school/core.js, sheets are filled by quote-engine.js.
   A quote keeps the sizes and prices of the day it was sent (q.cfg); what Michelle changes is q.edit,
   saved to the "School quotes" tab a moment after she stops typing. */
window.SchoolScreen = (() => {
'use strict';
const { esc, TAGS, ACRYLIC, FONTS, labelSvg, label, subTags, subjects, ownLabel, itemsOf, labelOf, tagsOf, nameFor, withSizes, forgetWidths } = window.AuroraSchool;
const app = () => window.AuroraShop, data = () => app().D && app().D.school;
const $ = id => document.getElementById(id);
const PAGE = 'https://aurorastudiosvaal.co.za/back-to-school/';
const STATUSES = ['New', 'Quoted', 'Accepted', 'Printed', 'Declined'];
const rand = n => 'R' + Number(n || 0).toLocaleString('en-ZA', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const isTest = q => /^TEST-/.test(q.no);
let sel = '', filter = 'All', settingsOpen = false;
/* A quote that was moved is in the Orders tab under its own number; from then on its status is the order's. */
const MOVED = 'In Web orders', orderOf = q => app().D.orders.find(o => o.no === q.no), EXPIRED = 'Expired', place = q => orderOf(q) ? MOVED : expired(q) ? EXPIRED : q.status;
/* A quote is valid for 7 days from the day it was sent (q.edit.sent; older quotes: the day of the request), up to the end of the last day. */
const VALID = 7, until = q => { const d = new Date(q.edit.sent || q.date); d.setDate(d.getDate() + VALID); return d.setHours(23, 59, 59, 999); };
const expired = q => q.status === 'Quoted' && Date.now() > until(q), dayName = t => new Date(t).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' });
const sentNow = q => { q.edit.sent = Date.now(); };
const Q = () => data().quotes.find(q => q.no === sel);

/* ---------- Order -> labels -> sheets -> price ---------- */
const plans = new WeakMap();   // the sheets of a quote never change, so work them out once
function calc(q) {
  let c = plans.get(q);
  if (!c) {
    const cfg = { ...q.cfg, labels: withSizes(q.cfg.labels) }, o = q.order, items = itemsOf(o, cfg);
    // Book labels go on A4 sticker paper (inkjet), the rest on UV DTF gang sheets. Quotes from before that (no cfg.paper) keep their sums.
    const A4 = window.CostingScreen.A4, onPaper = it => cfg.paper !== undefined && !!labelOf(o, cfg, it).paper;
    const uv = QuoteEngine.plan(items.filter(it => !onPaper(it)), cfg.sizes, cfg.gap, cfg.margin), pp = QuoteEngine.plan(items.filter(onPaper), [{ ...A4, price: 1 }], A4.gap, A4.margin);
    c = { cfg, items, onPaper, price: uv.price, gang: uv.sheets, pages: pp.sheets, sheets: [...uv.sheets, ...pp.sheets], tooBig: [...uv.tooBig, ...pp.tooBig], tags: tagsOf(o), delivery: +cfg.delivery || 0,
      fee: cfg.fee * o.kids.filter((k, i) => items.some(it => it.ki === i)).length };
    plans.set(q, c);
  }
  return c;
}
/* Every kind of label in a quote, for charging by item. Price each: what Michelle typed for this quote,
   else her usual price, else this label's share of the price of its sheets (by the space it takes), rounded up to 10c.
   No price for a page of sticker paper yet: null, so it is still to price. */
function itemLines(q, r) {
  const m = {}, g = p => p ? window.CostingScreen.A4.gap : r.cfg.gap, sp = (l, p) => (l.w + g(p)) * (l.h + g(p)), all = p => r.items.reduce((t, it) => t + (r.onPaper(it) === p ? sp(it, p) : 0), 0), page = pagePrice(q);
  r.items.forEach(it => { const key = it.id === 'own' ? 'own' + it.ki : it.id; (m[key] ||= { key, l: labelOf(q.order, r.cfg, it), paper: r.onPaper(it), n: 0 }).n++; });
  return Object.values(m).map(x => { const each = q.edit.itemPrice?.[x.key] ?? x.l.price ?? (x.paper && page == null ? null : Math.ceil((x.paper ? page * r.pages.length : r.price) * sp(x.l, x.paper) / all(x.paper) * 10 - 1e-6) / 10); return { ...x, each, sub: Math.round((each || 0) * x.n * 100) / 100 }; });
}
/* What a label costs Michelle, printer wear included, from the Costing screen: null when its figures aren't filled in. Book labels in a quote pay for their whole pages. Only she sees these. */
const cents = n => Math.round(n * 100) / 100, uvCost = (l, gap) => window.CostingScreen.labelCost(l, gap, false);
function costOf(r, x) {
  if (x.paper) { const c = window.CostingScreen.paperCost(r.pages.length); return c && c / r.items.filter(r.onPaper).length; }
  return uvCost(x.l, r.cfg.gap);
}
const costText = c => c == null ? '' : `Costs you ${rand(cents(c))} each`, below = (c, each) => c != null && each != null && cents(each) < cents(c);
/* What she charges for one A4 page of sticker paper; null = not decided yet. */
const pagePrice = q => q.edit.paperPrice !== undefined ? q.edit.paperPrice : q.cfg.paper ?? null;
const byItem = q => q.edit.byItem ?? q.cfg.labels.some(l => l.price != null);
/* How the labels are charged: 'bundle' (one price Michelle types), 'item' (each piece) or 'sheet'. '' = only tags, no labels. */
const SOLD = { bundle: 'Bundle', item: 'Each piece', sheet: 'Per sheet' };
const hasLabels = q => q.order.kids.some(k => k.own?.n || Object.values(k.q).some(Boolean));
const soldAs = q => !hasLabels(q) ? '' : q.edit.bundle ? 'bundle' : byItem(q) ? 'item' : 'sheet';
const soldChip = q => soldAs(q) ? `<span class="chip sq-sold sq-${soldAs(q)}">${SOLD[soldAs(q)]}</span>` : '';
function sums(q) {
  const r = calc(q), e = q.edit, fee = e.fee ?? r.fee;
  const tags = r.tags.map(t => ({ ...t, each: e.tagPrice && t.id in e.tagPrice ? e.tagPrice[t.id] : q.cfg.tags?.[t.id] })), miss = tags.filter(t => t.each == null || t.each === '');
  const lines = itemLines(q, r), page = pagePrice(q), bySheet = r.price + r.pages.length * (page || 0), how = soldAs(q), labels = how === 'bundle' ? +e.bundlePrice || 0 : how === 'item' ? lines.reduce((t, x) => t + x.sub, 0) : bySheet;
  const noPage = how === 'bundle' ? e.bundlePrice == null : how === 'item' ? lines.some(x => x.each == null) : r.pages.length > 0 && page == null;
  return { ...r, fee, tags, miss, lines, how, page, noPage, bySheet, labels, total: labels + fee + tags.reduce((s, t) => s + t.n * (+t.each || 0), 0) + (+e.extra || 0) - (+e.discount || 0) + r.delivery };
}
function sheetSvgs(q, sheets, scale, uid, first = 0) {
  const o = q.order, cfg = calc(q).cfg;
  return `<div class="sq-sheets">` + sheets.map((b, i) => {
    const defs = {}, uses = b.placed.map(r => {
      const it = r.item, key = `${uid}-${i}-${it.ki}-${it.id}-${it.sub.replace(/\W/g, '')}`;
      defs[key] ||= `<g id="${key}">${label(o.kids[it.ki], labelOf(o, cfg, it), it.sub)}</g>`;
      return `<use href="#${key}" transform="translate(${r.x.toFixed(2)} ${r.y.toFixed(2)})${r.turn ? ` translate(${r.w} 0) rotate(90)` : ''}"/>`;
    });
    return `<figure><button type="button" data-sq-sheet="${first + i}" aria-label="Open the full ${esc(b.size.name)} sheet"><svg viewBox="0 0 ${b.size.w} ${b.size.h}" width="${b.size.w * scale}" role="img" aria-label="${esc(b.size.name)} sheet with ${b.placed.length} labels"><defs>${Object.values(defs).join('')}</defs>${uses.join('')}</svg></button><figcaption>${b.placed.length} label${b.placed.length === 1 ? '' : 's'}. ${esc(b.size.name)}. Tap to open</figcaption></figure>`;
  }).join('') + `</div>`;
}
const sheetNames = sheets => { const n = {}; sheets.forEach(b => n[b.size.name] = (n[b.size.name] || 0) + 1); return Object.entries(n).map(([k, v]) => `${v} × ${k}`).join(' + '); };

/* ---------- Words ---------- */
function kidRows(cfg, k) {
  const ls = cfg.labels.filter(l => k.q[l.id]).map(l => [l, k.q[l.id]]), w = ownLabel(k); if (k.own.n && w.w && w.h) ls.push([w, k.own.n]); return ls;
}
const hasTime = k => TAGS.some(t => /^time/.test(t.id) && k.tags[t.id]);
const otherNames = k => [['Stationery', k.nameStat], ['Lunch boxes and bottles', k.nameLunch], ['3D tag', k.nameTag]].filter(([, n]) => n.trim() && n.trim() !== k.name.trim());
const showSubjects = k => k.subjects && (k.q.book || (k.tags.subject && !subTags(k).length));
const subLines = k => subTags(k).map(s => `${s.name.trim()}: ${s.bg.trim().toLowerCase() || 'colour not given'} background, ${s.col.trim().toLowerCase() || 'colour not given'} subject`);
/* What to print on a tag: "A with Annie across it, letter pink, name white" */
function tagText(k, t) {
  if (t.id === 'timeC') return ACRYLIC.filter(([c]) => k.acr?.[c]).map(([c]) => `${k.acr[c]} ${c.toLowerCase()}`).join(', ');
  if (!t.c || (t.id === 'subject' && subTags(k).length)) return ''; const n = nameFor(k, 'tag'), c = k.tagCol[t.id] || [];
  return (t.id === 'bagL' ? `${[...n][0]?.toUpperCase()} with ${n} across it, ` : t.id === 'bagN' ? n + ', ' : '') + t.c.map((x, i) => `${x} ${(c[i] || '').trim().toLowerCase() || 'colour not given'}`).join(', ');
}
const low = s => s[0] === '3' ? s : s.toLowerCase();
function message(q, r) {
  const o = q.order, e = q.edit, L = [`Hi ${o.c.name.trim().split(' ')[0]}, thank you for your back to school request ${q.no}.`, ''];
  o.kids.forEach((k, ki) => {
    L.push(`*${k.name}*${k.grade ? ' (' + k.grade + ')' : ''}: ${[k.nameOnly ? 'only the name, no image' : k.theme && 'theme ' + k.theme, k.colours && 'colours ' + k.colours].filter(Boolean).join(', ') || 'theme and colours to follow'}`);
    otherNames(k).forEach(([w, n]) => L.push(`${w}: ${n.trim()}`));
    if (showSubjects(k)) L.push(`Subjects: ${k.subjects}`);
    kidRows(r.cfg, k).forEach(([l, n]) => L.push(`• ${n} × ${n === 1 ? l.one : l.many} (${l.w} × ${l.h} mm)`));
    TAGS.forEach(t => { const n = k.tags[t.id], x = n && tagText(k, t); if (n) L.push(`• ${n} × ${low(n > 1 ? t.many : t.name)}${x ? ` (${x})` : ''}`); if (n && t.id === 'subject') subLines(k).forEach(s => L.push('   - ' + s)); });
    if (hasTime(k) && !q.pics[ki]) L.push('Timetable: please send us a clear picture of it when you have the information.');
    L.push('');
  });
  if (r.how === 'bundle') L.push(`Label bundle: ${r.noPage ? 'price to follow' : rand(r.labels)}`);
  else if (r.how === 'item') r.lines.forEach(x => L.push(`${x.n} × ${x.n === 1 ? x.l.one : x.l.many}${x.each == null ? ': price to follow' : ` at ${rand(x.each)}: ${rand(x.sub)}`}`));
  else if (r.sheets.length) L.push(`Printing: ${r.noPage ? (r.price ? rand(r.price) + ', book labels to follow' : 'price to follow') : rand(r.bySheet)}`);
  if (r.fee) L.push(`Artwork and set-up: ${rand(r.fee)}`);
  r.tags.forEach(t => L.push(`${t.n > 1 ? t.many : t.name}: ${r.miss.includes(t) ? 'price to follow' : rand(t.n * +t.each)}`));
  if (+e.extra) L.push(`Extra: ${rand(+e.extra)}`);
  if (+e.discount) L.push(`Discount: -${rand(+e.discount)}`);
  L.push(`${o.c.delivery.split(' (')[0]}: ${r.delivery ? rand(r.delivery) : 'free'}`, `*Total${r.miss.length || r.noPage ? ' so far' : ''}: ${rand(r.total)}*`, '', `This quote is valid for ${VALID} days.`, 'Please check the spelling of each name. Reply YES to go ahead and we will send the payment details. We print once the full amount is paid.');
  return L.join('\n');
}
const infoText = `Hi! Thank you for asking about our back to school labels, tags and timetables. Tell us what you need here and I'll send you a quote: ${PAGE}`;
const waNumber = p => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 && d[0] === '0' ? '27' + d.slice(1) : d.replace(/^00/, ''); };
const waUrl = (text, phone) => `https://wa.me/${phone ? waNumber(phone) : ''}?text=${encodeURIComponent(text)}`;

/* ---------- Saving ---------- */
let timer = 0, waiting = null, sending = 0;
function later(q) { if (waiting && waiting !== q) flush(); waiting = q; clearTimeout(timer); timer = setTimeout(flush, 900); say('Saving…'); }
function say(t) { const s = $('sqSaved'); if (s) s.textContent = t; }
async function flush() {
  clearTimeout(timer); const q = waiting; waiting = null; if (!q) return true;
  q.total = Math.round(sums(q).total * 100) / 100; sending++;
  try { await app().api({ action: 'admin_school_save', no: q.no, status: q.status, edit: q.edit, total: q.total }); if (!waiting) say('Saved'); return true; }
  catch (e) { waiting ||= q; say('Not saved. Check your connection, then change something to try again.'); }
  finally { sending--; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

/* ---------- Screens ---------- */
function view() {
  const d = data();
  if (sel && Q()) return detailView(Q());
  sel = '';
  const n = s => d.quotes.filter(q => s === 'All' || place(q) === s).length, list = d.quotes.filter(q => filter === 'All' || place(q) === filter), s = d.settings;
  return `<div class="top"><div><h1>School quotes</h1><p>Requests from the back to school page.</p></div><button class="refresh" data-reload>Refresh</button></div>
  <div class="card tick" style="padding:16px"><div><b>The back to school page is ${s.open ? 'open' : 'closed'}</b><br><span class="note">${s.open ? 'Customers can send requests, and the main page shows a Back to school section.' : 'Customers see a “not open yet” note with your WhatsApp button. The test link still works.'} <a href="/back-to-school/${s.open ? '' : '?test=1'}" target="_blank" rel="noopener" style="color:var(--wine)">${s.open ? 'See the page' : 'Open the test page'}</a></span></div><button type="button" class="toggle" data-sq-open aria-pressed="${s.open}" aria-label="Back to school page open"></button></div>
  <div class="filters" style="margin-top:16px">${['All', 'New', 'Quoted', EXPIRED, 'Accepted', 'Printed', 'Declined', MOVED].map(f => `<button type="button" data-sq-filter="${f}" class="${f === filter ? 'on' : ''}">${f}${n(f) ? ` (${n(f)})` : ''}</button>`).join('')}</div>
  <div class="list">${list.map(q => { const kids = q.order.kids; return `<button type="button" class="row" data-sq-quote="${esc(q.no)}" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="t">${esc(q.order.c.name)}</div><div class="m">${esc(q.no)} · ${kids.map(k => esc(k.name)).join(', ')}</div></div><div class="r"><b>${q.total == null ? 'To price' : rand(q.total)}</b><span class="chip c-${esc(place(q).split(' ')[0])}">${isTest(q) ? 'TEST ' : ''}${place(q)}</span>${soldChip(q)}</div></button>`; }).join('') || `<p class="empty">${filter === 'All' ? 'No requests yet.' : 'No quotes with this status.'}</p>`}</div>
  <div class="sq-stack" style="margin-top:24px">${infoView()}${settingsView(s)}</div>`;
}
function infoView() {
  return `<div class="card"><h2>Card for new customers</h2><p class="note" style="margin:0">Send this to anyone who asks about back to school. On WhatsApp the link shows as a picture that opens the page.${data().settings.open ? '' : ' <b class="sq-warn">The page is closed, so open it first.</b>'}</p>
  <img class="sq-card" src="/back-to-school/img/card.jpg" width="1080" height="1350" loading="lazy" alt="Back to school card with the page address">
  <textarea class="sq-info" id="sqInfo" aria-label="Message for new customers">${infoText}</textarea>
  <div class="acts"><a class="btn wa" id="sqInfoWa" href="${waUrl(infoText)}" target="_blank" rel="noopener">Send on WhatsApp</a><button type="button" class="btn" data-sq-copy="sqInfo">Copy message</button><a class="btn" href="/back-to-school/img/card.jpg" download="aurora-back-to-school.jpg">Save the picture</a></div></div>`;
}
function settingsView(s) {
  const num = (id, v, ph, more) => `<input type="number" id="${id}" min="0" step="any" inputmode="decimal" value="${v ?? ''}" placeholder="${ph || ''}" ${more || ''}>`;
  return `<details class="card" id="sqSet" ${settingsOpen ? 'open' : ''}><summary><b>Prices and sizes</b></summary>
  <p class="note">Only you see prices. Changes count for new requests; quotes you already have keep their prices. Gang sheet and delivery prices are under More.</p>
  <div class="sq-two"><label>Artwork and set-up per child (R)${num('sqs-fee', s.fee)}</label><label>Space between labels (mm)${num('sqs-gap', s.gap)}</label></div>
  <h3 style="margin-top:16px">Sticker paper</h3><p class="note" style="margin:0">Book labels are printed on A4 photo sticker paper with the inkjet printer, not on a gang sheet.</p><div class="sq-two"><label>You charge for one A4 page (R)${num('sqs-paper', s.paper, 'Ask me each time')}</label></div>
  <h3 style="margin-top:16px">Usual price each</h3><div class="sq-two">${TAGS.map(t => `<label>${esc(t.name)} (R)${num('sqs-t-' + t.id, s.tags[t.id], 'Ask me each time')}</label>`).join('')}</div>
  <h3 style="margin-top:16px">Labels</h3><p class="note" style="margin:0">Leave the price empty to work it out from the gang sheet, or for book labels from the A4 page. What a label costs you includes printer wear and comes from your figures under Costing.</p>
  <div class="sq-lab sq-labh"><span></span><span>Wide (mm)</span><span>High (mm)</span><span>Each (R)</span></div>
  ${withSizes(s.labels).map(l => `<div class="sq-lab"><span>${esc(l.name)}<small id="sqs-c-${l.id}"></small></span>${num('sqs-w-' + l.id, l.w, '', `aria-label="${esc(l.name)} width"`)}${num('sqs-h-' + l.id, l.h, '', `aria-label="${esc(l.name)} height"`)}${num('sqs-p-' + l.id, l.price, '-', `aria-label="${esc(l.name)} price each"`)}</div>`).join('')}
  <div class="acts"><button type="button" class="btn main" data-sq-saveset>Save prices and sizes</button></div></details>`;
}
/* Under each price: what the label costs her, in amber when she charges less than that. */
function showCost(id, c, each) { const e = $(id), low = below(c, each); e.textContent = costText(c) + (low ? ', more than your price' : ''); e.classList.toggle('sq-warn', low); }
function showCosts(r) {
  const cs = r.lines.map(x => costOf(r, x)), all = cs.reduce((t, c, i) => t + c * r.lines[i].n, 0), e = $('sqCost'); if (!e) return;
  if (r.how === 'item') r.lines.forEach((x, i) => showCost('sqc-' + x.key, cs[i], x.each));
  e.hidden = !cs.length || cs.includes(null); const d = cents(r.labels - all);
  e.className = 'note' + (!r.noPage && d < 0 ? ' sq-warn' : '');
  e.textContent = `These labels cost you about ${rand(cents(all))} to print, printer wear included` + (r.noPage ? '.' : d < 0 ? `, so you lose ${rand(-d)}.` : `, so you keep ${rand(d)} of the ${rand(r.labels)}.`) + ' Your time is not counted. Only you see this.';
}
function setCosts() {
  const v = id => +$('sqs-' + id).value; if (!$('sqSet')) return;
  withSizes(data().settings.labels).forEach(l => showCost('sqs-c-' + l.id, window.CostingScreen.labelCost({ w: v('w-' + l.id), h: v('h-' + l.id) }, v('gap'), !!l.paper), $('sqs-p-' + l.id).value === '' ? null : v('p-' + l.id)));
}
function detailView(q) {
  const o = q.order, r = sums(q), need = o.c.need ? new Date(o.c.need + 'T00:00').toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'long' }) : 'Not given';
  const fact = (a, b) => b ? `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>` : '';
  const num = (id, v, ph) => `<input id="${id}" type="number" min="0" step="any" inputmode="decimal" value="${v ?? ''}" placeholder="${ph || '0'}">`;
  return `<button type="button" class="btn sq-back" data-sq-back>← All quotes</button><div class="sq-stack">
  <div class="card"><div class="sq-head"><div><h1>${esc(o.c.name)}</h1><span class="note">${esc(q.no)}, ${new Date(q.date).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}</span>${soldChip(q)}</div>${orderOf(q) ? '' : `<label>Status<select id="sqStatus">${STATUSES.map(s => `<option ${s === q.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`}</div>
    <dl class="sq-facts">${fact('Needed by', need)}${fact('WhatsApp', o.c.phone)}${fact('Email', o.c.email)}${fact('Delivery', o.c.delivery + (o.c.address ? ': ' + o.c.address : ''))}${fact('Note', o.c.notes)}</dl><div id="sqValid"></div><div id="sqMove"></div></div>
  ${o.kids.map((k, ki) => { const rows = kidRows(r.cfg, k), big = rows.length ? rows.reduce((a, b) => b[0].w * b[0].h > a[0].w * a[0].h ? b : a)[0] : r.cfg.labels[0]; return `<div class="card sq-kid"><div class="show">${labelSvg(k, big, subjects(k)[0])}</div><div><h3>${esc(k.name)}</h3>
    <dl class="sq-facts">${otherNames(k).map(([w, n]) => fact('Name on: ' + w, n)).join('')}${fact('Theme', k.nameOnly ? 'Only the name, no image' : k.theme || 'Not given, please ask')}${fact('Colour theme', k.colours || 'Not given, please ask')}${fact('Lettering', `${FONTS[k.font][0]} (${FONTS[k.font][1]})`)}${fact('Grade and extra info', k.grade)}${showSubjects(k) ? fact('Subjects', k.subjects) : ''}</dl>
    <table><tr><th>Label</th><th>Size (mm)</th><th>How many</th></tr>${rows.map(([l, n]) => `<tr><td>${esc(l.name)}</td><td>${l.w} × ${l.h}</td><td>${n}</td></tr>`).join('')}${TAGS.filter(t => k.tags[t.id]).map(t => `<tr><td>${esc(t.name)}${(t.id === 'subject' && subTags(k).length ? subLines(k) : [tagText(k, t)]).filter(Boolean).map(x => `<br><small>${esc(x)}</small>`).join('')}</td><td>${/^time/.test(t.id) ? 'Timetable' : 'Tag'}</td><td>${k.tags[t.id]}</td></tr>`).join('')}</table>
    ${q.pics[ki] ? `<div class="sq-time" data-sq-pic="${ki}"><p class="note">Loading the timetable picture…</p></div>` : hasTime(k) ? '<p class="sq-warn">No timetable picture yet. The message asks the customer for it.</p>' : ''}</div></div>`; }).join('')}
  ${r.gang.length ? `<div class="card"><h2>Print on ${esc(sheetNames(r.gang))}</h2><p class="note" style="margin:0">UV DTF. The cheapest mix of sheets that fits all ${r.gang.reduce((t, b) => t + b.placed.length, 0)} labels, with ${r.cfg.gap} mm between labels and a ${r.cfg.margin} mm border.</p>${sheetSvgs(q, r.gang, Math.min(1, 460 / Math.max(...r.gang.map(b => b.size.h))), 'm')}</div>` : ''}
  ${r.pages.length ? `<div class="card"><h2>Print on ${esc(sheetNames(r.pages))}</h2><p class="note" style="margin:0">With the inkjet printer: ${r.pages.reduce((t, b) => t + b.placed.length, 0)} book labels.</p>${sheetSvgs(q, r.pages, 1, 'p', r.gang.length)}</div>` : ''}
  ${r.tooBig.length ? `<p class="sq-warn">${r.tooBig.length} label${r.tooBig.length === 1 ? ' is' : 's are'} too big for any gang sheet and not in the price.</p>` : ''}
  <div class="card"><h2>The price</h2>
    ${r.sheets.length ? `<div class="sq-seg" role="group" aria-label="How the labels are charged">${['item', 'bundle', 'sheet'].map(h => `<button type="button" class="btn" data-sq-by="${h}" aria-pressed="${r.how === h}">${SOLD[h]}</button>`).join('')}</div>` + (r.how === 'bundle'
      ? `<div class="sq-line"><label for="sqBundle">Bundle price, all ${r.items.length} labels</label>${num('sqBundle', q.edit.bundlePrice, 'Price')}</div>`
      : r.how === 'item'
      ? r.lines.map(x => `<div class="sq-line"><label for="sqi-${x.key}">${x.n} × ${esc(x.l.name)}, price each<small id="sqc-${x.key}"></small></label><span class="each">${num('sqi-' + x.key, x.each)}<b id="sqsub-${x.key}"></b></span></div>`).join('') + '<p class="note" id="sqCompare"></p>'
      : (r.gang.length ? `<div class="sq-line"><span>Gang sheets: ${esc(sheetNames(r.gang))}</span><span>${rand(r.price)}</span></div>` : '') + (r.pages.length ? `<div class="sq-line"><label for="sqPaper">${esc(sheetNames(r.pages))}, price per page</label>${num('sqPaper', r.page, 'Price')}</div>` : '')) + '<p class="note" id="sqCost"></p>' : ''}
    <div class="sq-line"><label for="sqFee">Artwork and set-up</label>${num('sqFee', r.fee)}</div>
    ${r.tags.map(t => `<div class="sq-line"><label for="sqt-${t.id}">${t.n} × ${esc(t.name)}, price each</label>${num('sqt-' + t.id, t.each, 'Price')}</div>`).join('')}
    <div class="sq-line"><label for="sqExtra">Extra (rush, difficult artwork)</label>${num('sqExtra', q.edit.extra || '')}</div>
    <div class="sq-line"><label for="sqDisc">Discount</label>${num('sqDisc', q.edit.discount || '')}</div>
    <div class="sq-line"><span>Delivery</span><span>${r.delivery ? rand(r.delivery) : 'Free'}</span></div>
    <div class="sq-total"><span>Total</span><span id="sqTotal"></span></div><p class="sq-warn" id="sqMiss" style="margin:4px 0 0"></p></div>
  <div class="card"><h2>Message to the customer</h2><textarea class="sq-msg" id="sqMsg" aria-label="Message to the customer"></textarea>
    <div class="acts"><a class="btn wa" id="sqWa" target="_blank" rel="noopener">Open in WhatsApp</a><button type="button" class="btn" data-sq-copy="sqMsg">Copy message</button></div><p class="note">You can change the words first. Changing a price writes the message again. <span id="sqSaved"></span></p></div>
  </div>`;
}
/* What is still without a price, in words. */
const todoOf = r => [...(r.noPage ? [r.how === 'bundle' ? 'the bundle' : 'book labels'] : []), ...r.miss.map(t => low(t.name))];
/* Quoted: until when, or that it is too old. */
function validBox(q) {
  const b = $('sqValid'), on = q.status === 'Quoted' && !orderOf(q), old = on && expired(q); b.className = on ? 'sq-move' : '';
  b.innerHTML = !on ? '' : old ? `<p><span class="chip c-Expired">Expired</span> <span class="sq-warn">This quote was valid until ${dayName(until(q))}.</span></p><div class="acts"><button type="button" class="btn" data-sq-renew>Make it valid for ${VALID} more days</button></div><p class="note">Check the prices first, then send the message again. If the customer said yes in time, just change the status to Accepted.</p>`
    : `<p class="note">Valid until ${dayName(until(q))}.</p>`;
}
/* Accepted: the button that moves it to Web orders. Moved: where it is now. */
function moveBox(q, r) {
  const o = orderOf(q), todo = todoOf(r), total = Math.round(r.total * 100) / 100, no = esc(q.no);
  $('sqMove').className = o || /^(Accepted|Printed)$/.test(q.status) ? 'sq-move' : ''; if (!$('sqMove').className) { $('sqMove').innerHTML = ''; return; }
  $('sqMove').innerHTML = o
    ? `<p><b>In Web orders</b> <span class="chip c-${esc(app().st(o).split(' ')[0])}">${esc(app().st(o))}</span></p>` + (Math.abs(o.total - total) < .01 ? '<p class="note">Change the status, paid and printed there.</p>' : o.paid > 0 ? `<p class="note">The order was paid at ${rand(o.total)}, so it keeps that amount.</p>` : `<p class="sq-warn">The order still says ${rand(o.total)}. This quote is now ${rand(total)}.</p>`) +
      `<div class="acts">${Math.abs(o.total - total) < .01 || o.paid > 0 ? '' : `<button type="button" class="btn main" data-sq-move ${todo.length ? 'disabled' : ''}>Change the order to ${rand(total)}</button>`}<button type="button" class="btn" data-order="${no}">Open the order</button></div>`
    : `<div class="acts"><button type="button" class="btn main" data-sq-move ${todo.length || !(total > 0) ? 'disabled' : ''}>Move to Web orders</button></div><p class="note">${todo.length ? `First fill in a price for: ${esc(todo.join(', '))}.` : total > 0 ? `It goes there as Waiting for EFT, ${rand(total)}. You can still open this quote to see the sheets.` : 'First fill in the price.'}</p>`;
}
async function move(q) {
  const first = !orderOf(q);
  try {
    app().busy(first ? 'Moving…' : 'Saving…');
    later(q); if (!await flush()) { app().toast('Not saved. Check your connection and try again.'); return; }
    const o = (await app().api({ action: 'admin_school_order', no: q.no })).order, L = app().D.orders, i = L.findIndex(x => x.no === o.no);
    if (i < 0) L.unshift(o); else L[i] = o;
    app().render(); app().toast(first ? 'Moved to Web orders' : 'The order is changed');
  } catch (e) {} finally { app().busy(''); }   // api() shows what went wrong
}
/* Fill in the sums and the message without redrawing the boxes being typed in. */
function totals(q) {
  const r = sums(q); $('sqTotal').textContent = rand(r.total); showCosts(r);
  if ($('sqCompare')) {
    r.lines.forEach(x => $('sqsub-' + x.key).textContent = rand(x.sub));
    const d = Math.round((r.labels - r.bySheet) * 100) / 100;
    $('sqCompare').className = 'note' + (d <= -1 ? ' sq-warn' : '');
    $('sqCompare').hidden = r.noPage || r.page == null && r.pages.length > 0;
    $('sqCompare').textContent = `Labels come to ${rand(r.labels)}. By sheet (${sheetNames(r.sheets)}) it would be ${rand(r.bySheet)}` + (Math.abs(d) < 1 ? ', about the same.' : `, so this is ${rand(Math.abs(d))} ${d > 0 ? 'more' : 'less'}.`);
  }
  const todo = todoOf(r); moveBox(q, r); validBox(q);
  $('sqMiss').textContent = todo.length ? `Still to price: ${todo.join(', ')}` : '';
  $('sqMsg').value = q.edit.msg || message(q, r); link(q);
}
const link = q => { $('sqWa').href = waUrl($('sqMsg').value, q.order.c.phone); };
const pics = {};
async function loadPics(q) {
  for (const box of document.querySelectorAll('[data-sq-pic]')) {
    const ki = box.dataset.sqPic, key = q.no + '/' + ki;
    try { pics[key] ||= (await app().api({ action: 'admin_school_pic', no: q.no, kid: ki }, true)).pic; }
    catch (e) { box.innerHTML = '<p class="sq-warn">The timetable picture could not load. Refresh to try again.</p>'; continue; }
    const name = `timetable-${q.order.kids[ki].name}.jpg`;
    box.innerHTML = `<h3 style="margin-top:14px">Timetable picture</h3><img src="${pics[key]}" alt="The customer's timetable"><a class="btn" href="${pics[key]}" download="${esc(name)}">Save the picture</a>`;
  }
}
/* After app.js has put view() on the screen. */
function after() { const q = sel && Q(); if (q) { totals(q); loadPics(q); } else setCosts(); }
function show(no) { flush(); sel = no; app().render(); scrollTo(0, 0); }

document.addEventListener('click', async e => {
  const b = e.target.closest('button,a'); if (!b || !data()) return; const ds = b.dataset, q = sel && Q();
  if (ds.sqQuote) show(ds.sqQuote);
  else if ('sqBack' in ds) show('');
  else if ('sqMove' in ds) move(q);
  else if (ds.sqFilter) { filter = ds.sqFilter; app().render(); }
  else if (ds.sqSheet) openSheet(+ds.sqSheet);
  else if (ds.sqBy) { q.edit.bundle = ds.sqBy === 'bundle'; if (!q.edit.bundle) q.edit.byItem = ds.sqBy === 'item'; q.edit.msg = ''; later(q); const y = scrollY; app().render(); scrollTo(0, y); document.querySelector(`[data-sq-by="${ds.sqBy}"]`).focus({ preventScroll: true }); }
  else if (b.id === 'sqWa' && /^(New|Quoted)$/.test(q.status) && !orderOf(q)) { q.status = $('sqStatus').value = 'Quoted'; sentNow(q); validBox(q); later(q); }   // sent (again): 7 days from now
  else if ('sqRenew' in ds) { sentNow(q); validBox(q); later(q); app().toast('Valid until ' + dayName(until(q))); }
  else if (ds.sqCopy) { const box = $(ds.sqCopy); try { await navigator.clipboard.writeText(box.value); app().toast('Copied'); } catch (x) { box.select(); app().toast('Selected, now copy'); } }
  else if ('sqOpen' in ds) saveSettings({ ...data().settings, open: !data().settings.open }, s => s.open ? 'The page is open. The main page section shows within a few minutes.' : 'The page is closed.');
  else if ('sqSaveset' in ds) {
    const s = data().settings, v = id => $('sqs-' + id).value === '' ? null : +$('sqs-' + id).value;
    settingsOpen = true;
    saveSettings({ open: s.open, fee: v('fee'), gap: v('gap'), paper: v('paper'), tags: Object.fromEntries(TAGS.map(t => [t.id, v('t-' + t.id)])), labels: s.labels.map(l => ({ id: l.id, w: v('w-' + l.id), h: v('h-' + l.id), price: v('p-' + l.id) })) }, () => 'Saved');
  }
});
async function saveSettings(s, done) {
  try { app().busy('Saving…'); const j = await app().api({ action: 'admin_school_settings', settings: s }); data().settings = j.settings; app().render(); app().toast(done(j.settings)); }
  catch (e) {} finally { app().busy(''); }
}
document.addEventListener('toggle', e => { if (e.target.id === 'sqSet') settingsOpen = e.target.open; }, true);
document.addEventListener('input', e => {
  const t = e.target, q = data() && sel && Q(); if (t.id === 'sqInfo') { $('sqInfoWa').href = waUrl(t.value); return; }
  if (/^sqs-/.test(t.id)) { setCosts(); return; }
  if (!q || !/^sq/.test(t.id)) return;
  const v = t.value === '' ? null : Math.max(0, +t.value || 0), x = q.edit;
  if (t.id === 'sqStatus') { if (t.value === 'Quoted' && q.status !== 'Quoted') sentNow(q); q.status = t.value; moveBox(q, sums(q)); validBox(q); }
  else if (t.id === 'sqMsg') { x.msg = t.value; link(q); }
  else {
    if (t.id === 'sqFee') x.fee = v ?? 0;
    else if (t.id === 'sqPaper') x.paperPrice = v;
    else if (t.id === 'sqBundle') x.bundlePrice = v;
    else if (t.id === 'sqExtra') x.extra = v || 0;
    else if (t.id === 'sqDisc') x.discount = v || 0;
    else if (t.id.startsWith('sqi-')) (x.itemPrice ||= {})[t.id.slice(4)] = v ?? 0;
    else if (t.id.startsWith('sqt-')) (x.tagPrice ||= {})[t.id.slice(4)] = v;
    x.msg = ''; totals(q);
  }
  later(q);
});

/* ---------- The full gang sheet, big enough to check every label ---------- */
const Z = { q: null, sheets: [], i: 0, scale: 1, fit: 1 };
document.body.insertAdjacentHTML('beforeend', `<dialog id="sqz" aria-labelledby="sqzTitle"><div class="sqz-head"><h2 id="sqzTitle"></h2><div class="sqz-bar"><button type="button" class="btn" id="sqzOut" aria-label="Smaller">−</button><button type="button" class="btn" id="sqzIn" aria-label="Bigger">+</button><button type="button" class="btn" id="sqzFit">Whole sheet</button><button type="button" class="btn main" id="sqzClose">Close</button></div></div><div class="sqz-bar" id="sqzTabs"></div><div class="sqz-view" id="sqzView" tabindex="0" aria-label="The gang sheet"></div><p class="sqz-list" id="sqzList" style="margin:0"></p></dialog>`);
function openSheet(i) { Object.assign(Z, { q: Q(), sheets: calc(Q()).sheets }); $('sqz').showModal(); showSheet(i); $('sqzView').focus({ preventScroll: true }); }
function showSheet(i) {
  Z.i = i; const b = Z.sheets[i], many = Z.sheets.length > 1, counts = {}, o = Z.q.order, cfg = calc(Z.q).cfg;
  $('sqzTitle').textContent = (many ? `Sheet ${i + 1} of ${Z.sheets.length}` : 'Full sheet') + `: ${b.size.name}, ${b.size.w} × ${b.size.h} mm`;
  $('sqzTabs').innerHTML = many ? Z.sheets.map((s, n) => `<button type="button" class="btn" data-sqz="${n}" aria-pressed="${n === i}">Sheet ${n + 1}</button>`).join('') : '';
  $('sqzView').innerHTML = sheetSvgs(Z.q, [b], 1, 'z' + i).match(/<svg[\s\S]*<\/svg>/)[0];
  b.placed.forEach(r => { const l = labelOf(o, cfg, r.item), k = o.kids[r.item.ki].name; ((counts[k] ||= {})[l.id] ||= { l, n: 0 }).n++; });
  $('sqzList').textContent = 'On this sheet: ' + Object.entries(counts).map(([k, c]) => `${k}: ${Object.values(c).map(x => `${x.n} ${x.n === 1 ? x.l.one : x.l.many}`).join(', ')}`).join('. ') + '.';
  const v = $('sqzView'); Z.fit = Math.min((v.clientWidth - 20) / b.size.w, (v.clientHeight - 20) / b.size.h); zoom(Z.fit);
}
/* Zoom around a point of the view (its middle, unless the sheet itself was clicked). */
function zoom(s, px, py) {
  const v = $('sqzView'), svg = v.querySelector('svg'), b = Z.sheets[Z.i]; px ??= v.clientWidth / 2; py ??= v.clientHeight / 2;
  const a = svg.getBoundingClientRect(), r = v.getBoundingClientRect(), mx = (r.left + px - a.left) / Z.scale, my = (r.top + py - a.top) / Z.scale;
  Z.scale = Math.max(Z.fit, Math.min(12, s)); svg.setAttribute('width', b.size.w * Z.scale); svg.setAttribute('height', b.size.h * Z.scale);
  const c = svg.getBoundingClientRect(); v.scrollLeft += c.left + mx * Z.scale - (r.left + px); v.scrollTop += c.top + my * Z.scale - (r.top + py);
  $('sqzOut').disabled = Z.scale <= Z.fit + 1e-6; $('sqzIn').disabled = Z.scale >= 12; v.classList.toggle('in', Z.scale > Z.fit + 1e-6);
}
$('sqzIn').onclick = () => zoom(Z.scale * 1.6); $('sqzOut').onclick = () => zoom(Z.scale / 1.6); $('sqzFit').onclick = () => zoom(Z.fit); $('sqzClose').onclick = () => $('sqz').close();
$('sqz').addEventListener('click', e => { if (e.target === $('sqz')) $('sqz').close(); });
$('sqzTabs').addEventListener('click', e => { const b = e.target.closest('[data-sqz]'); if (b) showSheet(+b.dataset.sqz); });
$('sqzView').addEventListener('click', e => { if (!e.target.closest('svg')) return; const r = $('sqzView').getBoundingClientRect(); zoom(Z.scale > Z.fit + 1e-6 ? Z.fit : Math.max(Z.fit * 2.5, 3.5), e.clientX - r.left, e.clientY - r.top); });
addEventListener('resize', () => { if ($('sqz').open) showSheet(Z.i); });

/* The lettering is only needed here, so it loads the first time the screen opens. */
let fonts = false;
function loadFonts() {
  if (fonts || !document.fonts) return; fonts = true;
  Promise.all(FONTS.map(f => document.fonts.load(`600 20px "${f[1]}"`))).then(() => { forgetWidths(); if (sel && !waiting && !$('sqz').open && !/^sq/.test(document.activeElement?.id || '')) app().render(); }).catch(() => {});
}
return {
  view: () => { loadFonts(); return view(); }, after,
  busy: () => !!waiting || sending > 0,                 // app.js waits with a refresh while something is being saved
  /* For the order in Web orders: is there a quote behind it, open it, and what it is printed on (for the costing). */
  has: no => !!data() && data().quotes.some(q => q.no === no), open: show,
  prints: no => { const q = data() && data().quotes.find(x => x.no === no); if (!q) return null; const r = calc(q); return { sheets: r.gang.map(b => b.size.name), pages: r.pages.length, tags: r.tags.length > 0 }; },
  newCount: () => data() ? data().quotes.filter(q => q.status === 'New' && !isTest(q)).length : 0
};
})();

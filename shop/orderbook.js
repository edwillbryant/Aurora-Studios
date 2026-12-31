/* Aurora Order Book and Dashboard screens of the shop app.
   Order Book: a spreadsheet for orders that come in by WhatsApp or email. It is separate from the website's
   gang sheet orders: its orders are D.book.orders (from admin_load), saved one at a time with admin_book_save
   and admin_book_delete. While the script does not send `book`, both screens stay hidden.
   Dashboard: shows the Order Book and the website orders next to each other, never mixed.
   app.js draws them (OrderBook.view() and OrderBook.dash()) and shares its helpers through window.AuroraShop. */
window.OrderBook = (() => {
'use strict';
const app = () => window.AuroraShop, $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cents = n => Math.round(n * 100) / 100;
const rand = n => (n < 0 ? '-R' : 'R') + Math.abs(n).toLocaleString('en-ZA', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const showDate = s => s ? day(s).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: '2-digit' }) : '';

const STATUS = ['New', 'Waiting for EFT', 'Paid', 'Ready', 'Collected', 'Sent', 'Cancelled'];   // the same list as the website orders
const DONE = /^(Collected|Sent|Cancelled)$/;
const TYPES = ['Sublimation', 'Laser', 'Vinyl', '3D printing', 'UV DTF', 'Back to school', 'Other'];
/* key, heading, kind, width in px, group, choices */
const COLS = [
  ['no', 'Order', 'open', 84, 'Order'], ['name', 'Name', 'text', 166, 'Order'], ['status', 'Status', 'status', 160, 'Order', STATUS],
  ['date', 'Date', 'date', 106, 'Order'], ['via', 'Came in by', 'pick', 110, 'Order', ['WhatsApp', 'Email', 'Phone', 'In person', 'Facebook', 'Instagram']],
  ['phone', 'WhatsApp', 'tel', 124, 'Customer'], ['email', 'Email', 'text', 200, 'Customer'],
  ['type', 'Type', 'pick', 136, 'What they want', TYPES], ['item', 'What they ordered', 'text', 250, 'What they want'], ['designs', 'Designs', 'int', 78, 'What they want'],
  ['qty', 'How many', 'int', 96, 'What they want'],
  ['price', 'Price each', 'rand', 116, 'Money'], ['ship', 'Delivery cost', 'rand', 116, 'Money'], ['total', 'Total', 'sum', 116, 'Money'],
  ['code', 'Discount code', 'text', 116, 'Money'], ['disc', 'Discount', 'rand', 112, 'Money'], ['due', 'To pay', 'sum', 116, 'Money'],
  ['method', 'Payment method', 'pick', 142, 'Money', ['EFT', 'Card', 'Cash', 'Payfast']], ['paid', 'Paid', 'rand', 112, 'Money'], ['paidAt', 'Paid on', 'date', 106, 'Money'],
  ['ref', 'Payment reference', 'text', 162, 'Money'],
  ['printed', 'Printed or made', 'tick', 146, 'Making and delivery'], ['where', 'Delivery', 'text', 240, 'Making and delivery'], ['notes', 'Notes', 'text', 260, 'Making and delivery'],
  ['files', 'Files (link)', 'link', 170, 'Making and delivery']
].map(([k, name, kind, w, group, list]) => ({ k, name, kind, w, group, list }));
const COL = Object.fromEntries(COLS.map(c => [c.k, c]));
const PLACES = ['Collect in SW5', 'Pretoria collection, Garsfontein (monthly)', 'PUDO locker: ', 'PUDO to the door: ', 'Drop-off in Vanderbijlpark: '];
/* Column widths: dragged at the edge of a heading, remembered on this device. A double click puts a column back. */
const WKEY = 'aurora_book_widths'; let widths = {};
try { widths = JSON.parse(localStorage.getItem(WKEY)) || {}; } catch (e) {}
const width = c => Math.max(48, Math.min(800, +widths[c.k] || c.w));
function setWidths() {
  const g = $('obg'); if (!g) return;
  g.style.setProperty('--w0', width(COL.no) + 'px'); g.style.setProperty('--w1', width(COL.name) + 'px');
  g.querySelector('table').style.width = COLS.reduce((a, c) => a + width(c), 0) + 'px';
  g.querySelectorAll('col').forEach((e, i) => { e.style.width = width(COLS[i]) + 'px'; });
}
const keepWidths = () => { try { localStorage.setItem(WKEY, JSON.stringify(widths)); } catch (e) {} };
const isNum = c => /^(rand|int|sum)$/.test(c.kind);

/* ---------- The orders ---------- */
let seen = null, dirty = new Map(), sending = 0, failed = false, timer = 0, undo = [];
function orders() {
  const D = app().D;
  if (D !== seen) {   // fresh from the server: put changes that are still on their way back on top
    seen = D;
    dirty.forEach((o, id) => { const L = D.book.orders, i = L.findIndex(x => x.no === id); if (!o.gone) i < 0 ? L.push(o) : L[i] = o; else if (i >= 0) L.splice(i, 1); });
  }
  return D.book.orders;
}
const find = no => orders().find(o => o.no === no);
const total = o => cents((o.price || 0) * (o.qty || 0) + (o.ship || 0));
const due = o => Math.max(0, cents(total(o) - (o.disc || 0)));
const val = (o, k) => k === 'total' ? total(o) : k === 'due' ? due(o) : o[k];
const owed = o => o.status === 'Cancelled' ? 0 : Math.max(0, cents(due(o) - (o.paid || 0)));
const nextNo = () => 'AB-' + String(orders().reduce((m, o) => Math.max(m, +(String(o.no).match(/\d+$/) || [0])[0]), 0) + 1).padStart(3, '0');
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const blank = () => ({ id: newId(), no: nextNo(), date: ymd(new Date()), status: 'New', via: 'WhatsApp', name: '', phone: '', email: '', type: '', item: '', designs: null, qty: 1, price: null, ship: null, code: '', disc: null, method: '', paid: null, paidAt: '', ref: '', printed: false, where: '', notes: '', files: '' });

function saveText() {
  const e = $('obSave'); if (!e) return;
  e.innerHTML = failed ? 'Not saved. <button type="button" class="co-link" data-ob="retry">Try again</button>' : dirty.size || sending ? 'Saving…' : 'All changes saved';
  e.className = 'note' + (failed ? ' bad' : '');
}
function queue(no, id) { dirty.set(no, find(no) || { gone: true, no, id }); clearTimeout(timer); timer = setTimeout(flush, 700); saveText(); }
async function flush() {
  clearTimeout(timer); if (sending) return;   // one at a time, so an older change never lands on a newer one
  sending = 1; failed = false; saveText();
  try {
    while (dirty.size) {
      const [no, o] = dirty.entries().next().value, sent = JSON.stringify(o);
      const j = await app().api(o.gone ? { action: 'admin_book_delete', no, id: o.id } : { action: 'admin_book_save', order: JSON.parse(sent) }, true);
      if (!o.gone && j.no && j.no !== no) { renumber(no, j.no, o, sent); continue; }
      if (dirty.get(no) === o && JSON.stringify(o) === sent) dirty.delete(no);
    }
  } catch (e) { failed = true; }
  sending = 0; saveText();
}
/* Another phone or computer used this number first, so the script gave the order the next free one. */
function renumber(from, to, o, sent) {
  const same = JSON.stringify(o) === sent, taken = find(to); dirty.delete(from);
  if (taken && taken !== o) { const n = nextNo(); taken.no = n; undo.forEach(b => b.forEach(x => { if (x[0] === to) { x[0] = n; if (x[1]) x[1].no = n; } })); dirty.delete(to); dirty.set(n, taken); }
  o.no = to; undo.forEach(b => b.forEach(x => { if (x[0] === from) { x[0] = to; if (x[1]) x[1].no = to; } }));
  if (!same) dirty.set(to, o);
  if (sel && sel.no === from) sel.no = to;
  if (edit && edit.no === from) edit.no = to;
  if (form && form.no === from) form.no = to;
  const r = rowOf(from); if (r) { r.dataset.no = to; const b = r.querySelector('[data-obopen]'); if (b) { b.dataset.obopen = to; b.textContent = to; } }
  app().toast(`${from} was already used, so this order is now ${to}`);
}
/* Every change goes through here, so that Undo can take it back. fn changes the orders with the numbers in nos. */
function change(nos, fn) {
  const before = nos.map(no => [no, find(no) ? { ...find(no) } : null]);
  fn();
  undo.push(before); if (undo.length > 50) undo.shift();
  nos.forEach((no, i) => queue(no, (before[i][1] || {}).id)); const b = $('obUndo'); if (b) b.disabled = false;
}
function undoLast() {
  const b = undo.pop(); if (!b) return;
  b.forEach(([no, old]) => { const L = orders(), i = L.findIndex(o => o.no === no), id = i < 0 ? '' : L[i].id; if (old) i < 0 ? L.push(old) : L[i] = old; else if (i >= 0) L.splice(i, 1); queue(no, id); });
  app().render(); app().toast('Last change undone');
}
/* Puts a value in an order, with the things that follow from it. */
function put(o, k, v) {
  o[k] = v;
  if (k === 'status') {
    if (v === 'Paid') {   // as in the website's sheet: paid in full, today
      if (!o.paid) { o.paid = due(o) || null; o.auto = true; }   // auto: Paid follows the price if that is typed later
      if (!o.paidAt) o.paidAt = ymd(new Date());
    } else if (/^(New|Waiting for EFT)$/.test(v) && o.auto) { o.paid = null; o.paidAt = ''; o.auto = false; }
  } else if (k === 'paid') {
    o.auto = false; if (v && !o.paidAt) o.paidAt = ymd(new Date());
    if (v && v >= due(o) && /^(New|Waiting for EFT)$/.test(o.status)) o.status = 'Paid';
  } else if (/^(price|qty|ship|disc)$/.test(k) && o.auto) o.paid = due(o) || null;
  else if (k === 'name' && v) {   // somebody who ordered before
    const p = orders().filter(x => x !== o && x.name.trim().toLowerCase() === v.trim().toLowerCase()).pop();
    if (p) ['phone', 'email'].forEach(f => { if (!o[f]) o[f] = p[f]; });
  }
}
/* Typed or pasted text to a value. undefined = not usable. */
function parse(c, t) {
  t = String(t ?? '').replace(/\u00a0/g, ' ').trim();
  if (c.kind === 'tick') return /^(true|yes|ja|y|x|1|✓)$/i.test(t);
  if (c.list) return t ? c.list.find(x => x.toLowerCase() === t.toLowerCase()) : c.k === 'status' ? undefined : '';
  if (isNum(c)) {
    if (!t) return null;
    let s = t.replace(/^R/i, '').replace(/\s/g, '');
    s = s.includes(',') && (s.includes('.') || !/,\d{1,2}$/.test(s)) ? s.replace(/,/g, '') : s.replace(',', '.');
    return /^\d+(\.\d+)?$|^\.\d+$/.test(s) ? (c.kind === 'int' ? Math.round(+s) : cents(+s)) : undefined;
  }
  if (c.kind === 'date') {
    if (!t) return '';
    let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/), y, mo, d;
    if (m) [, y, mo, d] = m; else if ((m = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/))) { [, d, mo, y] = m; if (y.length === 2) y = '20' + y; } else return undefined;
    const x = new Date(+y, mo - 1, +d); return x.getMonth() === mo - 1 && x.getDate() === +d ? ymd(x) : undefined;
  }
  if (c.kind === 'tel' && /^[1-9]\d{8}$/.test(t)) return '0' + t;   // Excel drops the first 0
  return t.slice(0, 1000);
}
const asText = (o, c) => { const v = val(o, c.k); return c.kind === 'date' ? showDate(v) : c.kind === 'tick' ? (v ? 'yes' : '') : v == null ? '' : String(v); };

/* ---------- The sheet ---------- */
let filter = 'All', search = '', sort = 'no', down = true, shown = [], limit = 200, sel = null, edit = null;
const F = {
  All: ['All', () => true], Open: ['Open', o => !DONE.test(o.status)], New: ['New', o => o.status === 'New'], Waiting: ['Waiting for EFT', o => o.status === 'Waiting for EFT'],
  Print: ['Paid, to make', o => o.status === 'Paid' && !o.printed], Ready: ['Ready', o => o.status === 'Ready'], Done: ['Done', o => /^(Collected|Sent)$/.test(o.status)], Cancelled: ['Cancelled', o => o.status === 'Cancelled']
};
const NEW = '+';   // the empty line at the top
const chipClass = s => 'c-' + (s || 'New').split(' ')[0];
function cell(o, c) {
  const id = o ? o.no : NEW, v = o ? val(o, c.k) : '', at = `data-k="${c.k}" tabindex="-1" class="k-${c.kind}${isNum(c) ? ' num' : ''}"`;
  if (c.kind === 'open') return `<th scope="row" ${at}>${o ? `<button type="button" data-obopen="${esc(id)}" aria-label="Open order ${esc(id)}">${esc(id)}</button>` : '<span>New</span>'}</th>`;
  if (!o) return `<td ${at}>${c.k === 'name' ? '<span class="hint">Type here…</span>' : ''}</td>`;
  if (c.kind === 'status') return `<td ${at}><select data-obst class="${chipClass(v)}" aria-label="Status of ${esc(id)}">${STATUS.map(s => `<option ${s === v ? 'selected' : ''}>${s}</option>`).join('')}</select></td>`;
  if (c.kind === 'tick') return `<td ${at}><input type="checkbox" data-obtick ${v ? 'checked' : ''} aria-label="${esc(c.name)}, ${esc(id)}"></td>`;
  if (c.kind === 'link' && /^https?:\/\//.test(v)) return `<td ${at}><a href="${esc(v)}" target="_blank" rel="noopener">Open files</a></td>`;
  return `<td ${at} title="${esc(c.kind === 'text' ? v : '')}">${c.kind === 'date' ? showDate(v) : c.kind === 'rand' || c.kind === 'sum' ? (v == null ? '' : rand(v)) : esc(v)}</td>`;
}
const line = o => `<tr data-no="${esc(o ? o.no : NEW)}"${o ? (o.status === 'Cancelled' ? ' class="off"' : '') : ' class="new"'}>${COLS.map(c => cell(o, c)).join('')}</tr>`;
function list() {
  const s = search.trim().toLowerCase(), c = COL[sort];
  const key = o => { const v = val(o, sort); return isNum(c) ? v || 0 : sort === 'status' ? STATUS.indexOf(v) : sort === 'no' ? +(String(v).match(/\d+$/) || [0])[0] : c.kind === 'tick' ? +!!v : String(v || '').toLowerCase(); };
  return orders().filter(F[filter][1]).filter(o => !s || [o.no, o.name, o.phone, o.email, o.item, o.notes, o.where, o.ref].join(' ').toLowerCase().includes(s))
    .sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * (down ? -1 : 1); });
}
function body() { shown = list(); return (filter === 'All' && !search ? line(null) : '') + (shown.slice(0, limit).map(line).join('') || `<tr class="none"><td colspan="${COLS.length}">No orders here.</td></tr>`); }
function sums() {
  const t = f => shown.reduce((a, o) => a + f(o), 0);
  return `<b>${shown.length}</b> order${shown.length === 1 ? '' : 's'} · to pay <b>${rand(t(o => o.status === 'Cancelled' ? 0 : due(o)))}</b> · paid <b>${rand(t(o => o.paid || 0))}</b> · still owed <b>${rand(t(owed))}</b>`;
}
function groupsHead() {
  const g = []; COLS.slice(1).forEach(c => { const l = g[g.length - 1]; l && l.n === c.group ? l.s++ : g.push({ n: c.group, s: 1 }); });
  return `<tr class="grp"><td class="k-open"></td>${g.map((x, i) => `<td colspan="${x.s}" class="g${i}"><span>${x.n}</span></td>`).join('')}</tr>`;
}
const chips = () => Object.keys(F).map(k => `<button type="button" data-obf="${k}" class="${filter === k ? 'on' : ''}">${F[k][0]} (${orders().filter(F[k][1]).length})</button>`).join('');
function view() {
  return `<div class="top"><div><h1>Aurora Order Book</h1><p>Orders you get on WhatsApp and email. Website orders are not in here.</p></div><div class="acts"><button type="button" class="btn" data-tab="dash">Dashboard</button><button type="button" class="btn main" data-ob="new">+ New order</button></div></div>
  <input type="search" id="obq" placeholder="Search name, number, phone, item or note" aria-label="Search the Order Book" value="${esc(search)}">
  <div class="filters ob-f" id="obf">${chips()}</div>
  <div class="ob-bar"><span id="obSum"></span><span class="ob-r"><span id="obSave" class="note" role="status"></span><button type="button" class="btn" id="obUndo" data-ob="undo" ${undo.length ? '' : 'disabled'}>Undo</button></span></div>
  <div class="ob-grid" id="obg"><table><colgroup>${'<col>'.repeat(COLS.length)}</colgroup>
   <thead>${groupsHead()}<tr>${COLS.map(c => `<th scope="col" class="k-${c.kind}${isNum(c) ? ' num' : ''}" data-h="${c.k}"${sort === c.k ? ` aria-sort="${down ? 'descending' : 'ascending'}"` : ''}><button type="button" data-obsort="${c.k}">${c.name}${sort === c.k ? (down ? ' ↓' : ' ↑') : ''}</button><i class="grip" data-grip="${c.k}" title="Drag to change the width"></i></th>`).join('')}</tr></thead>
   <tbody id="obb">${body()}</tbody></table></div>
  <div class="acts" id="obMore">${moreBtn()}</div>${app().D.book.url ? `
  <div class="acts"><a class="btn" href="${esc(app().D.book.url)}" target="_blank" rel="noopener">Open in Google Sheets</a></div>` : ''}
  <p class="note ob-tip">Tap a cell and type. Tap the order number to see one order as a form. On a computer you can also use the arrow keys, Tab and Enter, and paste rows from Excel. Drag the line at the right of a heading to make a column wider or narrower. Total and To pay work themselves out.</p>`;
}
const moreBtn = () => shown.length > limit ? `<button type="button" class="btn" data-ob="more">Show more (${shown.length - limit})</button>` : '';
function after() { const s = $('obSum'); if (!s) return; s.innerHTML = sums(); saveText(); setWidths(); }
/* Draws the rows again, and keeps the place in the sheet. */
function redraw() { if (!$('obb')) return; $('obb').innerHTML = body(); $('obf').innerHTML = chips(); $('obMore').innerHTML = moreBtn(); after(); }
function redrawRow(no) {
  const tr = rowOf(no), o = find(no);
  if (tr && o) { const t = document.createElement('tbody'); t.innerHTML = line(o); tr.replaceWith(t.firstElementChild); }
  const f = $('obf'); if (f) f.innerHTML = chips(); after();
}
const rowOf = no => [...document.querySelectorAll('#obb tr')].find(r => r.dataset.no === no);
const cellOf = (no, k) => { const r = rowOf(no); return r && r.querySelector(`[data-k="${k}"]`); };
function select(no, k) { const td = cellOf(no, k); if (!td) return; sel = { no, k }; td.focus({ preventScroll: true }); td.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
function move(dx, dy) {
  const rows = [...document.querySelectorAll('#obb tr[data-no]')], r = rows.findIndex(x => x.dataset.no === sel.no), i = COLS.findIndex(c => c.k === sel.k);
  let x = i + dx, y = r + dy; if (x >= COLS.length) { x = 1; y++; } else if (x < 0) x = 0;
  const row = rows[Math.max(0, Math.min(rows.length - 1, y))]; if (row) select(row.dataset.no, COLS[x].k);
}
/* The order a typed value belongs to: the empty line becomes a real order first. */
function setCell(no, k, v) {
  if (no !== NEW) { change([no], () => put(find(no), k, v)); redrawRow(no); return no; }
  const o = blank(); change([o.no], () => { orders().push(o); put(o, k, v); });
  shown.unshift(o); rowOf(NEW).outerHTML = line(null) + line(o); redrawRow(o.no); return o.no;   // and a clean empty line above it
}
function startEdit(td, first) {
  const no = td.parentNode.dataset.no, c = COL[td.dataset.k], o = no === NEW ? null : find(no);
  if (edit || /^(open|sum|tick)$/.test(c.kind) || (c.kind === 'status' && o)) return;
  const v = o ? o[c.k] ?? '' : '', w = `id="obe" aria-label="${esc(c.name)}"`;
  td.innerHTML = c.list ? `<select ${w}>${c.kind === 'pick' ? '<option></option>' : ''}${c.list.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}</select>`
    : c.kind === 'date' ? `<input ${w} type="date" value="${esc(v)}">`
    : `<input ${w} type="text" ${isNum(c) ? 'inputmode="decimal"' : c.kind === 'tel' ? 'inputmode="tel"' : ''} ${lists(c.k)} autocomplete="off" value="${esc(first ?? v)}">`;
  const e = $('obe'); edit = { no, k: c.k, td, old: String(v) };
  sel = { no, k: c.k }; e.focus(); if (first != null) e.setSelectionRange(9, 9); else if (e.select) e.select();
  if (c.list) e.onchange = () => endEdit(true, 0, 0);
  e.onblur = () => endEdit(true);
}
const lists = k => k === 'name' || k === 'where' ? `list="ob-${k}"` : '';
function lookups() {   // names of earlier customers and the ways to deliver, for the browser's own suggestions
  let d = $('obLists'); if (!d) { d = document.createElement('div'); d.id = 'obLists'; document.body.append(d); }
  d.innerHTML = `<datalist id="ob-name">${[...new Set(orders().map(o => o.name).filter(Boolean))].map(n => `<option value="${esc(n)}">`).join('')}</datalist><datalist id="ob-where">${PLACES.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
}
function endEdit(keep, dx, dy) {
  if (!edit) return;
  const { no, k, td, old } = edit, e = $('obe'), raw = e ? e.value : old; edit = null;
  const v = parse(COL[k], raw); let id = no;
  if (keep && raw !== old && v === undefined) app().toast(COL[k].kind === 'date' ? 'That is not a date' : `"${raw}" is not an amount`);
  if (keep && raw !== old && v !== undefined) id = setCell(no, k, v);
  else { const t = document.createElement('tr'); t.innerHTML = cell(no === NEW ? null : find(no), COL[k]); td.replaceWith(t.firstElementChild); }
  if (dx != null) { select(id, k); if (dx || dy) move(dx, dy); }
}
/* Rows copied from Excel or Google Sheets, from the chosen cell to the right and down. */
function paste(text) {
  const rows = []; let r = [''], q = false; text = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { r[r.length - 1] += '"'; i++; } else q = false; } else r[r.length - 1] += ch; }
    else if (ch === '"' && r[r.length - 1] === '') q = true; else if (ch === '\t') r.push(''); else if (ch === '\n') { rows.push(r); r = ['']; } else r[r.length - 1] += ch;
  }
  rows.push(r);
  const at = COLS.findIndex(c => c.k === sel.k), from = shown.findIndex(o => o.no === sel.no), fresh = []; let skipped = 0, n = orders().length;
  const target = rows.map((_, i) => { const o = sel.no === NEW ? null : shown[from + i]; if (o) return o; const b = blank(); b.no = 'AB-' + String(+nextNo().slice(3) + fresh.length).padStart(3, '0'); fresh.push(b); return b; });
  change(target.map(o => o.no), () => {
    orders().push(...fresh);
    rows.forEach((cells, i) => cells.forEach((t, j) => {
      const c = COLS[at + j]; if (!c || /^(open|sum)$/.test(c.kind)) return;
      if (!t.trim() && fresh.includes(target[i])) return;
      const v = parse(c, t); if (v === undefined) { skipped++; return; } put(target[i], c.k, v);
    }));
  });
  const first = target[0].no, k = sel.k; app().render(); select(first, k);
  app().toast((orders().length > n ? `${orders().length - n} new order${orders().length - n === 1 ? '' : 's'} added` : 'Pasted') + (skipped ? `, ${skipped} cell${skipped === 1 ? '' : 's'} could not be read` : ''));
}

/* ---------- One order as a form ---------- */
function field(o, k) {
  const c = COL[k], id = 'ob_' + k, v = o[k] ?? '';
  const i = c.list ? `<select id="${id}">${c.kind === 'pick' ? '<option></option>' : ''}${c.list.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}</select>`
    : k === 'notes' || k === 'item' ? `<textarea id="${id}" rows="2" maxlength="1000">${esc(v)}</textarea>`
    : `<input id="${id}" type="${c.kind === 'date' ? 'date' : 'text'}" ${isNum(c) ? 'inputmode="decimal"' : c.kind === 'tel' ? 'inputmode="tel"' : ''} ${lists(k)} autocomplete="off" value="${esc(v)}">`;
  return `<div class="f-${k}"><label for="${id}">${c.name}${c.kind === 'rand' ? ' (R)' : ''}</label>${i}</div>`;
}
const FORM = [['Customer', ['name', 'phone', 'email', 'via', 'date']], ['The order', ['type', 'item', 'qty', 'designs', 'notes', 'files']], ['Money', ['price', 'ship', 'disc', 'code', 'method', 'paid', 'paidAt', 'ref']], ['Delivery', ['where']]];
let form = null;   // { no, was } while the form is open
function openForm(no) {
  const o = no ? find(no) : blank(); if (!o) return; form = { no, fresh: o };
  lookups();
  const d = String(o.phone).replace(/\D/g, ''), first = o.name.trim().split(/\s+/)[0];
  const wa = d.length > 8 ? 'https://wa.me/' + (d.startsWith('0') ? '27' + d.slice(1) : d) + '?text=' + encodeURIComponent(`Hi ${first}, this is Aurora Studios about your order ${o.no}. `) : '';
  app().panel(`<form id="obform"><div class="hd"><div><h2 style="margin:0">${no ? esc(o.name || 'No name yet') : 'New order'}</h2><div style="color:var(--soft)">${esc(o.no)} · Aurora Order Book</div></div><button type="button" class="x" data-close aria-label="Close">×</button></div>
  ${wa ? `<div class="acts" style="margin-top:0"><a class="btn wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp ${esc(first)}</a></div>` : ''}
  <label for="ob_status">Status</label><select id="ob_status">${STATUS.map(s => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
  <label class="chk"><input type="checkbox" id="ob_printed" ${o.printed ? 'checked' : ''}>Printed or made</label>
  ${FORM.map(([h, ks]) => `<h3>${h}</h3><div class="ob-form">${ks.map(k => field(o, k)).join('')}</div>${h === 'Money' ? '<p class="ob-tot" id="obTot"></p>' : ''}`).join('')}
  <div class="acts ob-end"><button class="btn main">${no ? 'Save order' : 'Add to the Order Book'}</button>${no ? '<button type="button" class="btn" data-ob="delete">Delete order</button>' : ''}</div></form>`);
  formTotal(); if (!no) $('ob_name').focus();
}
const readNum = k => { const v = parse(COL[k], $('ob_' + k).value); return v || 0; };
function formTotal() { if (!$('obTot')) return; const t = { price: readNum('price'), qty: readNum('qty'), ship: readNum('ship'), disc: readNum('disc') }; $('obTot').innerHTML = `Total <b>${rand(total(t))}</b> To pay <b>${rand(due(t))}</b>`; }
function saveForm() {
  const o = form.no ? find(form.no) : form.fresh, vals = [];
  for (const c of COLS) {
    const e = $('ob_' + c.k); if (!e) continue;
    const v = c.kind === 'tick' ? e.checked : parse(c, e.value);
    if (v === undefined) { app().toast(`Please check "${c.name}"`); e.focus(); return; }
    if ((v ?? '') !== (o[c.k] ?? '')) vals.push([c.k, v]);
  }
  if (!form.no && !vals.length) { app().toast('Fill in the order first'); return; }
  const by = x => x[0] === 'paid' ? 1 : x[0] === 'status' ? 2 : 0;   // money first, then what the status fills in
  vals.sort((a, b) => by(a) - by(b));
  if (vals.length) change([o.no], () => { if (!form.no) orders().push(o); vals.forEach(([k, v]) => put(o, k, v)); });
  const isNew = !form.no; app().close(); form = null; app().render(); app().toast(isNew ? `${o.no} added` : 'Order saved');
}

/* ---------- Dashboard ---------- */
let period = '30';
const PERIODS = { 30: 'Last 30 days', month: 'This month', last: 'Last month', year: 'This year' };
function range() {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), end = new Date(y, m, n.getDate() + 1);
  return period === 'month' ? [new Date(y, m, 1), end] : period === 'last' ? [new Date(y, m - 1, 1), new Date(y, m, 1)] : period === 'year' ? [new Date(y, 0, 1), end] : [new Date(y, m, n.getDate() - 29), end];
}
/* Both kinds of order in one shape, for the sums only. They are never added to one list. */
const bookRows = () => orders().map(o => ({ no: o.no, name: o.name, what: o.item, kind: o.type || 'Not filled in', status: o.status, printed: o.printed, date: o.date ? +day(o.date) : 0, due: due(o), paid: o.paid || 0, paidAt: o.paidAt ? +day(o.paidAt) : 0 }));
const webRows = () => { const a = app(); return a.D.orders.filter(o => !a.isTest(o)).map(o => ({ no: o.no, name: o.name, what: o.sheet + (o.qty > 1 ? ' × ' + o.qty : ''), kind: o.sheet, status: a.st(o), printed: o.printed, date: o.date || 0, due: o.due, paid: o.paid, paidAt: o.paid ? o.paidAt || 0 : 0 })); };
const SRC = { book: { name: 'Aurora Order Book', sub: 'WhatsApp and email orders you type in', kinds: 'What people order', f: 'data-obgo', open: 'data-obopen', tab: 'book', make: 'Paid, to make' }, web: { name: 'Website orders', sub: 'Gang sheets and accepted school quotes', kinds: 'What people ordered', f: 'data-f', open: 'data-order', tab: 'orders', make: 'Paid, to print' } };
const NEED = { New: o => o.status === 'New', Waiting: o => o.status === 'Waiting for EFT', Print: o => o.status === 'Paid' && !o.printed, Ready: o => o.status === 'Ready' };
const inside = (t, [a, b]) => t >= +a && t < +b;
function side(id, L) {
  const s = SRC[id], r = range(), came = L.filter(o => inside(o.date, r) && o.status !== 'Cancelled'), paid = L.filter(o => o.paid && inside(o.paidAt, r));
  const owe = L.filter(o => o.status !== 'Cancelled').reduce((a, o) => a + Math.max(0, o.due - o.paid), 0), k = {};
  came.forEach(o => { k[o.kind] = (k[o.kind] || 0) + 1; });
  const kinds = Object.entries(k).sort((a, b) => b[1] - a[1]), big = Math.max(1, ...kinds.map(x => x[1])), todo = L.filter(o => Object.values(NEED).some(f => f(o))).sort((a, b) => a.date - b.date);
  return `<section class="db-side ${id}" aria-label="${s.name}"><header><div><h2>${s.name}</h2><p>${s.sub}</p></div><button type="button" class="btn" data-tab="${s.tab}">Open</button></header>
   <div class="db-in"><div class="db-nums"><div class="hero"><b>${rand(paid.reduce((a, o) => a + o.paid, 0))}</b><span>Paid, ${PERIODS[period].toLowerCase()}</span></div><div><b>${came.length}</b><span>Orders received</span></div><div><b>${rand(owe)}</b><span>Still owed now</span></div></div>
   <h3>Right now</h3><div class="db-stat">${[['New', 'New'], ['Waiting', 'Waiting for EFT'], ['Print', s.make], ['Ready', 'Ready to go']].map(([f, t]) => `<button type="button" ${s.f}="${f}"><b>${L.filter(NEED[f]).length}</b><span><i class="chip ${{ New: 'c-New', Waiting: 'c-Waiting', Print: 'c-Paid', Ready: 'c-Ready' }[f]}"></i>${t}</span></button>`).join('')}</div>
   <h3>${s.kinds}</h3>${kinds.length ? `<ul class="db-bars">${kinds.slice(0, 6).map(([n, v]) => `<li><span>${esc(n)}</span><span class="t"><i style="width:${v / big * 100}%"></i></span><b>${v}</b></li>`).join('')}</ul>` : '<p class="note">No orders in this time.</p>'}
   <h3>Oldest waiting for you</h3><div class="db-list">${todo.slice(0, 4).map(o => `<button type="button" ${s.open}="${esc(o.no)}"><span><b>${esc(o.name || 'No name yet')}</b><small>${esc(o.what || o.no)}</small></span><span class="chip ${chipClass(o.status)}">${esc(o.status)}</span></button>`).join('') || '<p class="note">Nothing waiting.</p>'}</div></div></section>`;
}
function months() {
  const n = new Date(), B = bookRows(), W = webRows();
  return Array.from({ length: 6 }, (_, i) => {
    const a = new Date(n.getFullYear(), n.getMonth() - 5 + i, 1), r = [a, new Date(a.getFullYear(), a.getMonth() + 1, 1)], s = L => cents(L.filter(o => o.paid && inside(o.paidAt, r)).reduce((t, o) => t + o.paid, 0));
    return { short: a.toLocaleDateString('en-ZA', { month: 'short' }), name: a.toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' }), book: s(B), web: s(W) };
  });
}
function dash() {
  const M = months();
  return `<div class="top"><div><h1>Dashboard</h1><p>Your Order Book and the website, next to each other.</p></div></div>
  <div class="filters">${Object.entries(PERIODS).sort((a, b) => (a[0] === '30' ? -1 : b[0] === '30' ? 1 : 0)).map(([k, t]) => `<button type="button" data-dbp="${k}" class="${period === k ? 'on' : ''}">${t}</button>`).join('')}</div>
  <div class="db-two">${side('book', bookRows())}${side('web', webRows())}</div>
  <section class="card db-chart"><h2>Paid each month</h2><p class="db-key"><span><i class="book"></i>Aurora Order Book</span><span><i class="web"></i>Website orders</span></p>
   <div class="db-plot"><svg id="dbc" role="img" aria-label="Money paid each month, Order Book and website orders. The numbers are in the table below."></svg><div id="dbt" hidden></div></div>
   <details><summary>Show the numbers</summary><table><tr><th>Month</th><th>Order Book</th><th>Website</th></tr>${M.map(m => `<tr><td>${m.name}</td><td>${rand(m.book)}</td><td>${rand(m.web)}</td></tr>`).join('')}</table></details></section>`;
}
function chart() {
  const s = $('dbc'); if (!s) return;
  const M = months(), W = s.clientWidth, H = 220, L = 52, B = 26, T = 14, max = Math.max(100, ...M.flatMap(m => [m.book, m.web])), p = 10 ** Math.floor(Math.log10(max / 3)), step = [1, 2, 5, 10].map(x => x * p).find(x => x * 4 >= max), top = Math.ceil(max / step) * step;
  const y = v => T + (H - T - B) * (1 - v / top), slot = (W - L) / 6, w = Math.min(24, slot * .34);
  const bar = (x, v, c) => { if (!v) return ''; const t = y(v), h = H - B - t, r = Math.min(4, h); return `<path class="${c}" d="M${x} ${H - B}V${t + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${H - B}z"/>`; };
  let g = ''; for (let v = 0; v <= top; v += step) g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${rand(v)}</text>`;
  s.setAttribute('viewBox', `0 0 ${W} ${H}`);
  s.innerHTML = g + M.map((m, i) => { const x = L + slot * (i + .5); return bar(x - w - 1, m.book, 'book') + bar(x + 1, m.web, 'web') + `<text x="${x}" y="${H - 7}" text-anchor="middle">${m.short}</text><rect class="hit" data-m="${i}" x="${L + slot * i}" y="0" width="${slot}" height="${H}"/>`; }).join('');
  const t = $('dbt'), show = e => {
    const i = e.target.dataset && e.target.dataset.m; if (i == null) { t.hidden = true; return; }
    const m = M[i]; t.innerHTML = `<b>${m.name}</b><br>Order Book ${rand(m.book)}<br>Website ${rand(m.web)}`; t.hidden = false;
    t.style.left = Math.max(0, Math.min(W - t.offsetWidth, L + slot * (+i + .5) - t.offsetWidth / 2)) + 'px';
  };
  s.onpointermove = s.onpointerdown = show; s.onpointerleave = () => { t.hidden = true; };
}

/* ---------- Clicks and keys ---------- */
let drag = null;
document.addEventListener('pointerdown', e => {
  const k = e.target.dataset && e.target.dataset.grip; if (!k) return;
  e.preventDefault(); e.target.setPointerCapture(e.pointerId); drag = { k, x: e.clientX, w: width(COL[k]), el: e.target }; e.target.classList.add('on');
});
document.addEventListener('pointermove', e => { if (drag) { widths[drag.k] = Math.round(Math.max(48, Math.min(800, drag.w + e.clientX - drag.x))); setWidths(); } });
['pointerup', 'pointercancel'].forEach(n => document.addEventListener(n, () => { if (drag) { drag.el.classList.remove('on'); drag = null; keepWidths(); } }));
document.addEventListener('dblclick', e => { const k = e.target.dataset && e.target.dataset.grip; if (k) { delete widths[k]; setWidths(); keepWidths(); } });
const inGrid = e => e.target.closest && e.target.closest('#obb');
document.addEventListener('click', e => {
  const t = e.target.closest('button,td,a'); if (!t || !app() || !app().D || !app().D.book) return;
  const d = t.dataset;
  if (d.obopen) { e.stopPropagation(); openForm(d.obopen); }
  else if (d.obf) { filter = d.obf; limit = 200; redraw(); }
  else if (d.obgo) { filter = d.obgo; search = ''; app().go('book'); }
  else if (d.obsort) { if (sort === d.obsort) down = !down; else { sort = d.obsort; down = false; } const g = $('obg'), x = g.scrollLeft; app().render(); $('obg').scrollLeft = x; }
  else if (d.dbp) { period = d.dbp; app().render(); }
  else if (d.ob === 'new') openForm();
  else if (d.ob === 'undo') undoLast();
  else if (d.ob === 'retry') flush();
  else if (d.ob === 'more') { limit += 200; redraw(); }
  else if (d.ob === 'delete') { if (!app().sure(t)) return; const no = form.no; change([no], () => orders().splice(orders().findIndex(o => o.no === no), 1)); app().close(); app().render(); app().toast(no + ' deleted. Undo brings it back.'); }
  else if (t.tagName === 'TD' && inGrid(e) && d.k && !e.target.closest('input,select,a')) {
    const again = sel && sel.k === d.k && sel.no === t.parentNode.dataset.no; sel = { no: t.parentNode.dataset.no, k: d.k };
    if (again || matchMedia('(pointer:coarse)').matches || sel.no === NEW) { lookups(); startEdit(t); } else t.focus({ preventScroll: true });
  }
});
document.addEventListener('dblclick', e => { const t = inGrid(e) && e.target.closest('td[data-k]'); if (t && !edit) startEdit(t); });
document.addEventListener('change', e => {
  const tr = inGrid(e) && e.target.closest('tr'); if (!tr) return;
  if (e.target.matches('[data-obst]')) { setCell(tr.dataset.no, 'status', e.target.value); select(tr.dataset.no, 'status'); }
  if (e.target.matches('[data-obtick]')) { setCell(tr.dataset.no, 'printed', e.target.checked); select(tr.dataset.no, 'printed'); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'obq') { search = e.target.value; limit = 200; redraw(); }
  if (e.target.closest && e.target.closest('#obform')) formTotal();
});
document.addEventListener('submit', e => { if (e.target.id === 'obform') { e.preventDefault(); saveForm(); } });
document.addEventListener('keydown', e => {
  if (!inGrid(e)) return;
  const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], Enter: [0, 1], Tab: [e.shiftKey ? -1 : 1, 0] }[e.key];
  if (edit) {
    if (e.key === 'Escape') { e.stopPropagation(); endEdit(false, 0, 0); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); endEdit(true, ...step); }
    return;
  }
  const td = e.target.closest('[data-k]'); if (!td) return;
  if (e.target !== td && !/^(Tab|Escape)$/.test(e.key)) return;   // the status list and the tick box have their own keys
  sel = { no: td.parentNode.dataset.no, k: td.dataset.k };
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoLast(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (step && e.key !== 'Enter') { e.preventDefault(); move(...step); }
  else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); const own = td.querySelector('button,select,input'); if (own) { own.focus(); if (own.tagName === 'BUTTON') own.click(); } else { lookups(); startEdit(td); } }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.no !== NEW && !/^(open|sum|status|tick)$/.test(COL[sel.k].kind)) { e.preventDefault(); const { no, k } = sel; setCell(no, k, isNum(COL[k]) ? null : ''); select(no, k); }
  else if (e.key.length === 1 && e.key !== ' ') { e.preventDefault(); lookups(); startEdit(td, COL[sel.k].list || COL[sel.k].kind === 'date' ? undefined : e.key); }
}, true);
const onCell = () => !edit && sel && document.activeElement && document.activeElement.matches('#obb [data-k]');
document.addEventListener('paste', e => { if (onCell()) { e.preventDefault(); paste(e.clipboardData.getData('text/plain')); } });
document.addEventListener('copy', e => { if (onCell() && !String(getSelection())) { const o = find(sel.no); if (o) { e.preventDefault(); e.clipboardData.setData('text/plain', asText(o, COL[sel.k])); } } });
document.addEventListener('visibilitychange', () => { if (document.hidden && dirty.size) flush(); });
addEventListener('beforeunload', e => { if (dirty.size) { flush(); e.preventDefault(); } });
addEventListener('resize', chart);

return { view, after, dash, dashAfter: chart, busy: () => !!edit || dirty.size > 0 || sending > 0, openCount: () => orders().filter(F.Open[1]).length };
})();

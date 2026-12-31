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
  ['no', 'Order', 'open', 122, 'Order'], ['name', 'Name', 'text', 166, 'Order'], ['status', 'Status', 'status', 160, 'Order', STATUS],
  ['date', 'Date', 'date', 106, 'Order'], ['via', 'Came in by', 'pick', 110, 'Order', ['WhatsApp', 'Email', 'Phone', 'In person', 'Facebook', 'Instagram']],
  ['phone', 'WhatsApp', 'tel', 124, 'Customer'], ['email', 'Email', 'text', 200, 'Customer'],
  ['type', 'Type', 'pick', 136, 'What they want', TYPES], ['item', 'What they ordered', 'text', 250, 'What they want'], ['designs', 'Designs', 'int', 78, 'What they want'],
  ['qty', 'How many', 'int', 96, 'What they want'],
  ['price', 'Price each', 'rand', 116, 'Money'], ['ship', 'Delivery cost', 'rand', 116, 'Money'], ['total', 'Total', 'sum', 116, 'Money'],
  ['code', 'Discount code', 'text', 116, 'Money'], ['disc', 'Discount', 'rand', 112, 'Money'], ['due', 'To pay', 'sum', 116, 'Money'], ['odue', 'Whole order to pay', 'sum', 164, 'Money'],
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
const width = c => Math.max(c.k === 'no' ? 110 : 48, Math.min(800, +widths[c.k] || c.w));
function setWidths() {
  const g = $('obg'); if (!g) return;
  g.style.setProperty('--w0', width(COL.no) + 'px'); g.style.setProperty('--w1', width(COL.name) + 'px');
  g.querySelector('table').style.width = COLS.reduce((a, c) => a + width(c), 0) + 'px';
  g.querySelectorAll('col').forEach((e, i) => { e.style.width = width(COLS[i]) + 'px'; });
}
const keepWidths = () => { try { localStorage.setItem(WKEY, JSON.stringify(widths)); } catch (e) {} };
const isNum = c => /^(rand|int|sum)$/.test(c.kind);

/* ---------- The orders ----------
   Every item is a line of its own with a hidden id. Lines with the same order number (no) are one order:
   what is about the customer, the delivery and the payment (SHARED) is the same on all of them. */
const SHARED = ['name', 'phone', 'email', 'via', 'date', 'where', 'method', 'ref', 'paidAt', 'status'];
let seen = null, dirty = new Map(), unsaved = new Set(), sending = 0, failed = false, timer = 0, undo = [], stale = false;
function orders() {
  const D = app().D;
  if (D !== seen) {   // fresh from the server: put changes that are still on their way back on top
    const known = new Set(seen && seen.book ? seen.book.orders.map(o => o.id) : []), L = D.book.orders, moved = {}; seen = D;
    dirty.forEach((o, id) => {
      const i = L.findIndex(x => x.id === id);
      if (o.gone) { if (i >= 0) L.splice(i, 1); return; }
      const same = L.filter(x => x.no === o.no);   // a new order here, but another device used the number: these are two customers
      if (moved[o.no]) o.no = moved[o.no]; else if (unsaved.has(id) && same.length && !same.some(x => known.has(x.id) || dirty.has(x.id))) { const n = nextNo(); moved[o.no] = n; o.no = n; }
      if (i < 0) L.push(o); else L[i] = o;
    });
  }
  return D.book.orders;
}
const find = id => orders().find(o => o.id === id);
const linesOf = no => orders().filter(o => o.no === no);
const total = o => cents((o.price || 0) * (o.qty || 0) + (o.ship || 0));
const due = o => Math.max(0, cents(total(o) - (o.disc || 0)));
const sumOf = (L, f) => cents(L.reduce((a, o) => a + (f(o) || 0), 0));
const val = (o, k) => k === 'total' ? total(o) : k === 'due' ? due(o) : k === 'odue' ? sumOf(linesOf(o.no), due) : o[k];
const nextNo = () => 'AB-' + String(orders().reduce((m, o) => Math.max(m, +(String(o.no).match(/\d+$/) || [0])[0]), 0) + 1).padStart(3, '0');
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const blank = () => ({ id: newId(), no: nextNo(), date: ymd(new Date()), status: 'New', via: 'WhatsApp', name: '', phone: '', email: '', type: '', item: '', designs: null, qty: 1, price: null, ship: null, code: '', disc: null, method: '', paid: null, paidAt: '', ref: '', printed: false, where: '', notes: '', files: '' });
/* One more item for the order that o is in. */
const another = o => { const n = blank(); n.no = o.no; SHARED.forEach(k => { n[k] = o[k]; }); return n; };
/* All lines, order by order. */
function byOrder(L) { const m = new Map(); L.forEach(o => m.has(o.no) ? m.get(o.no).push(o) : m.set(o.no, [o])); return [...m.values()]; }

function saveText() {
  const e = $('obSave'); if (!e) return;
  e.innerHTML = failed ? 'Not saved. <button type="button" class="co-link" data-ob="retry">Try again</button>' : dirty.size || sending ? 'Saving…' : 'All changes saved';
  e.className = 'note' + (failed ? ' bad' : '');
}
function queue(id, no) { dirty.set(id, find(id) || { gone: true, id, no }); clearTimeout(timer); timer = setTimeout(flush, 700); saveText(); }
async function flush() {
  clearTimeout(timer); if (sending) return;   // one at a time, so an older change never lands on a newer one
  sending = 1; failed = false; saveText();
  try {
    while (dirty.size) {
      const [id, o] = dirty.entries().next().value, sent = JSON.stringify(o);
      // `with`: a saved line of the same order, so the script knows that this number is shared on purpose
      const mate = o.gone ? null : linesOf(o.no).find(x => x.id !== id && !unsaved.has(x.id));
      const j = await app().api(o.gone ? { action: 'admin_book_delete', no: o.no, id } : { action: 'admin_book_save', order: { ...JSON.parse(sent), with: mate ? mate.id : '' } }, true);
      if (o.gone) unsaved.add(id); else unsaved.delete(id);
      if (dirty.get(id) === o && JSON.stringify(o) === sent) dirty.delete(id);
      const was = JSON.parse(sent).no; if (!o.gone && j.no && j.no !== was && o.no === was) renumber(was, j.no, id);
    }
  } catch (e) { failed = true; }
  sending = 0; saveText();
}
/* Another phone or computer used this number first, so the script gave the order the next free one. */
function renumber(from, to, id) {
  const mine = linesOf(from).filter(o => o.id === id || unsaved.has(o.id)), other = linesOf(to).filter(o => unsaved.has(o.id));
  const give = (L, no) => { const ids = L.map(o => o.id); L.forEach(o => { o.no = no; }); undo.forEach(b => b.forEach(x => { if (x[1] && ids.includes(x[0])) x[1].no = no; })); };
  if (other.length) give(other, 'AB-' + String(Math.max(+nextNo().slice(3), +to.slice(3) + 1)).padStart(3, '0'));   // a newer order here had that number: it moves up
  give(mine, to);
  if (form && form.no === from) form.no = to;
  if (edit) stale = true; else redraw();
  app().toast(`${from} was already used, so this order is now ${to}`);
}
/* Every change goes through here, so that Undo can take it back. fn changes the lines with these ids. */
function change(ids, fn) {
  ids = [...new Set(ids)];
  const before = ids.map(id => [id, find(id) ? { ...find(id) } : null]);
  before.forEach(([id, o]) => { if (!o) unsaved.add(id); });
  fn();
  undo.push(before); if (undo.length > 50) undo.shift();
  before.forEach(([id, o]) => queue(id, o && o.no)); const b = $('obUndo'); if (b) b.disabled = false;
}
function undoLast() {
  const b = undo.pop(); if (!b) return;
  b.forEach(([id, old]) => { const L = orders(), i = L.findIndex(o => o.id === id), no = i < 0 ? '' : L[i].no; if (old) i < 0 ? L.push(old) : L[i] = old; else if (i >= 0) L.splice(i, 1); queue(id, no); });
  app().render(); app().toast('Last change undone');
}
const fullPaid = o => { if (!o.paid) { o.paid = due(o) || null; o.auto = true; } };   // auto: Paid follows the price if that is typed later
/* Puts a value in one line, with the things that follow from it. */
function put(o, k, v) {
  o[k] = v;
  if (k === 'status') {
    if (v === 'Paid') { fullPaid(o); if (!o.paidAt) o.paidAt = ymd(new Date()); }   // as in the website's sheet: paid in full, today
    else if (/^(New|Waiting for EFT)$/.test(v) && o.auto) { o.paid = null; o.paidAt = ''; o.auto = false; }
  } else if (/^(price|qty|ship|disc)$/.test(k) && o.auto) o.paid = due(o) || null;
  else if (k === 'name' && v) {   // somebody who ordered before
    const p = orders().filter(x => x.no !== o.no && x.name.trim().toLowerCase() === v.trim().toLowerCase()).pop();
    if (p) ['phone', 'email'].forEach(f => { if (!o[f]) o[f] = p[f]; });
  }
}
/* An amount for the whole order, shared over its lines: each gets at most cap(line), the rest goes to the first. */
function spread(L, k, v, cap) {
  let rest = v || 0;
  L.forEach(o => { const x = Math.min(rest, cap(o)); o[k] = x || null; rest = cents(rest - x); });
  if (rest) L[0][k] = cents((L[0][k] || 0) + rest);
}
function payOrder(L, v) {
  spread(L, 'paid', v, due); L.forEach(o => { o.auto = false; });
  settled(L);
}
/* After an amount paid was typed: today's date, and Paid once the whole order is covered. */
function settled(L) {
  const p = sumOf(L, o => o.paid), at = L.map(o => o.paidAt).find(Boolean) || (p ? ymd(new Date()) : '');
  L.forEach(o => { o.paidAt = at; if (p && p >= sumOf(L, due) && /^(New|Waiting for EFT)$/.test(o.status)) o.status = 'Paid'; });
}
/* The same, for what is typed in the sheet: it also goes to the other lines of the order where it belongs. */
function putAll(o, k, v) {
  const L = linesOf(o.no);
  if (k === 'paid') {
    if (L.length > 1 && v > due(o)) { payOrder(L, v); app().toast(`${rand(v)} shared over the ${L.length} items of ${o.no}`); }
    else { o.paid = v; o.auto = false; settled(L); }
  } else if (SHARED.includes(k)) L.forEach(x => put(x, k, v));
  else { put(o, k, v); if (k === 'disc' && v > total(o)) app().toast(L.length > 1 ? 'This discount is more than the item. Tap the order number to give a discount on the whole order.' : 'This discount is more than the order'); }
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
  const L = o ? linesOf(o.no) : [], n = L.indexOf(o), id = o ? o.no : NEW, v = o ? val(o, c.k) : '', at = `data-k="${c.k}" tabindex="-1" class="k-${c.kind}${isNum(c) ? ' num' : ''}"`;
  if (c.kind === 'open') return `<th scope="row" ${at}>${!o ? '<span>New</span>' : n ? `<button type="button" class="sub" data-obopen="${esc(id)}" aria-label="Open order ${esc(id)}, item ${n + 1}">↳ item ${n + 1}</button>` : `<button type="button" data-obopen="${esc(id)}" aria-label="Open order ${esc(id)}">${esc(id)}</button><button type="button" class="add" data-obadd="${esc(o.id)}" title="Add an item to this order" aria-label="Add an item to ${esc(id)}">+</button>`}</th>`;
  if (o && n && c.k === 'odue') return `<td ${at}></td>`;   // once per order
  if (!o) return `<td ${at}>${c.k === 'name' ? '<span class="hint">Type here…</span>' : ''}</td>`;
  if (c.kind === 'status') return `<td ${at}><select data-obst class="${chipClass(v)}" aria-label="Status of ${esc(id)}">${STATUS.map(s => `<option ${s === v ? 'selected' : ''}>${s}</option>`).join('')}</select></td>`;
  if (c.kind === 'tick') return `<td ${at}><input type="checkbox" data-obtick ${v ? 'checked' : ''} aria-label="${esc(c.name)}, ${esc(id)}"></td>`;
  if (c.kind === 'link' && /^https?:\/\//.test(v)) return `<td ${at}><a href="${esc(v)}" target="_blank" rel="noopener">Open files</a></td>`;
  return `<td ${at} title="${esc(c.kind === 'text' ? v : '')}">${c.kind === 'date' ? showDate(v) : c.kind === 'rand' || c.kind === 'sum' ? (v == null ? '' : rand(v)) : esc(v)}</td>`;
}
const line = o => `<tr data-id="${esc(o ? o.id : NEW)}" data-no="${esc(o ? o.no : NEW)}" class="${o ? (o.status === 'Cancelled' ? 'off ' : '') + (linesOf(o.no).length > 1 ? 'multi' : '') : 'new'}">${COLS.map(c => cell(o, c)).join('')}</tr>`;
function list() {
  const s = search.trim().toLowerCase(), c = COL[sort];
  const key = o => { const v = val(o, sort); return isNum(c) ? v || 0 : sort === 'status' ? STATUS.indexOf(v) : sort === 'no' ? +(String(v).match(/\d+$/) || [0])[0] : c.kind === 'tick' ? +!!v : String(v || '').toLowerCase(); };
  const hit = o => [o.no, o.name, o.phone, o.email, o.item, o.notes, o.where, o.ref].join(' ').toLowerCase().includes(s);
  return byOrder(orders()).filter(L => !s || L.some(hit)).map(L => L.filter(F[filter][1])).filter(L => L.length)   // the items of an order always stay together
    .sort((a, b) => { const x = key(a[0]), y = key(b[0]); return (x < y ? -1 : x > y ? 1 : 0) * (down ? -1 : 1); }).flat();
}
function body() { shown = list(); return (filter === 'All' && !search ? line(null) : '') + (shown.slice(0, limit).map(line).join('') || `<tr class="none"><td colspan="${COLS.length}">No orders here.</td></tr>`); }
const countOrders = L => new Set(L.map(o => o.no)).size;
const owedBy = L => L[0].status === 'Cancelled' ? 0 : Math.max(0, cents(sumOf(L, due) - sumOf(L, o => o.paid)));
function sums() {
  const n = countOrders(shown), G = byOrder(shown);
  return `<b>${n}</b> order${n === 1 ? '' : 's'}${shown.length > n ? `, ${shown.length} items` : ''} · to pay <b>${rand(sumOf(shown, o => o.status === 'Cancelled' ? 0 : due(o)))}</b> · paid <b>${rand(sumOf(shown, o => o.paid))}</b> · still owed <b>${rand(sumOf(G, owedBy))}</b>`;
}
function groupsHead() {
  const g = []; COLS.slice(1).forEach(c => { const l = g[g.length - 1]; l && l.n === c.group ? l.s++ : g.push({ n: c.group, s: 1 }); });
  return `<tr class="grp"><td class="k-open"></td>${g.map((x, i) => `<td colspan="${x.s}" class="g${i}"><span>${x.n}</span></td>`).join('')}</tr>`;
}
const chips = () => Object.keys(F).map(k => `<button type="button" data-obf="${k}" class="${filter === k ? 'on' : ''}">${F[k][0]} (${countOrders(orders().filter(F[k][1]))})</button>`).join('');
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
  <p class="note ob-tip">Tap a cell and type. Tap the order number to see one order as a form. The + next to it adds another item to the same order. On a computer you can also use the arrow keys, Tab and Enter, and paste rows from Excel. Drag the line at the right of a heading to make a column wider or narrower. Total and To pay work themselves out.</p>`;
}
const moreBtn = () => shown.length > limit ? `<button type="button" class="btn" data-ob="more">Show more (${shown.length - limit})</button>` : '';
function after() { const s = $('obSum'); if (!s) return; s.innerHTML = sums(); saveText(); setWidths(); }
/* Draws the rows again, and keeps the place in the sheet. */
function redraw() { if (!$('obb')) return; $('obb').innerHTML = body(); $('obf').innerHTML = chips(); $('obMore').innerHTML = moreBtn(); after(); }
/* Draws the lines of one order again. */
function redrawOrder(no) {
  linesOf(no).forEach(o => { const tr = rowOf(o.id); if (tr) tr.outerHTML = line(o); });
  const f = $('obf'); if (f) f.innerHTML = chips(); after();
}
const rowOf = id => [...document.querySelectorAll('#obb tr')].find(r => r.dataset.id === id);
const cellOf = (id, k) => { const r = rowOf(id); return r && r.querySelector(`[data-k="${k}"]`); };
function select(id, k) { const td = cellOf(id, k); if (!td) return; sel = { id, k }; td.focus({ preventScroll: true }); td.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
function move(dx, dy) {
  const rows = [...document.querySelectorAll('#obb tr[data-id]')], r = rows.findIndex(x => x.dataset.id === sel.id), i = COLS.findIndex(c => c.k === sel.k);
  let x = i + dx, y = r + dy; if (x >= COLS.length) { x = 1; y++; } else if (x < 0) x = 0;
  const row = rows[Math.max(0, Math.min(rows.length - 1, y))]; if (row) select(row.dataset.id, COLS[x].k);
}
/* The order a typed value belongs to: the empty line becomes a real order first. */
function setCell(id, k, v) {
  if (id !== NEW) { const o = find(id); change(linesOf(o.no).map(x => x.id), () => putAll(o, k, v)); redrawOrder(o.no); return id; }
  const o = blank(); change([o.id], () => { orders().push(o); putAll(o, k, v); });
  shown.unshift(o); rowOf(NEW).outerHTML = line(null) + line(o); redrawOrder(o.no); return o.id;   // and a clean empty line above it
}
/* The + next to an order number: one more line under the order, ready to type what the item is. */
function addLine(id) {
  const o = find(id), L = linesOf(o.no), n = another(o), last = L.filter(x => rowOf(x.id)).pop();
  change([n.id], () => orders().push(n));
  shown.splice(shown.indexOf(last) + 1, 0, n); rowOf(last.id).insertAdjacentHTML('afterend', line(n)); redrawOrder(o.no);
  lookups(); select(n.id, 'item'); startEdit(cellOf(n.id, 'item'));
}
function startEdit(td, first) {
  const id = td.parentNode.dataset.id, c = COL[td.dataset.k], o = id === NEW ? null : find(id);
  if (edit || /^(open|sum|tick)$/.test(c.kind) || (c.kind === 'status' && o)) return;
  const v = o ? o[c.k] ?? '' : '', w = `id="obe" aria-label="${esc(c.name)}"`;
  td.innerHTML = c.list ? `<select ${w}>${c.kind === 'pick' ? '<option></option>' : ''}${c.list.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}</select>`
    : c.kind === 'date' ? `<input ${w} type="date" value="${esc(v)}">`
    : `<input ${w} type="text" ${isNum(c) ? 'inputmode="decimal"' : c.kind === 'tel' ? 'inputmode="tel"' : ''} ${lists(c.k)} autocomplete="off" value="${esc(first ?? v)}">`;
  const e = $('obe'); edit = { id, k: c.k, td, old: String(v) };
  sel = { id, k: c.k }; e.focus(); if (first != null) e.setSelectionRange(9, 9); else if (e.select) e.select();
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
  const { id: at, k, td, old } = edit, e = $('obe'), raw = e ? e.value : old; edit = null;
  const v = parse(COL[k], raw); let id = at;
  if (keep && raw !== old && v === undefined) app().toast(COL[k].kind === 'date' ? 'That is not a date' : `"${raw}" is not an amount`);
  if (keep && raw !== old && v !== undefined) id = setCell(at, k, v);
  else { const t = document.createElement('tr'); t.innerHTML = cell(at === NEW ? null : find(at), COL[k]); td.replaceWith(t.firstElementChild); }
  if (stale) { stale = false; redraw(); }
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
  const at = COLS.findIndex(c => c.k === sel.k), from = shown.findIndex(o => o.id === sel.id), fresh = []; let skipped = 0, n = orders().length;
  const target = rows.map((_, i) => { const o = sel.id === NEW ? null : shown[from + i]; if (o) return o; const b = blank(); b.no = 'AB-' + String(+nextNo().slice(3) + fresh.length).padStart(3, '0'); fresh.push(b); return b; });
  change(target.flatMap(o => [o.id, ...linesOf(o.no).map(x => x.id)]), () => {
    orders().push(...fresh);
    rows.forEach((cells, i) => cells.forEach((t, j) => {
      const c = COLS[at + j]; if (!c || /^(open|sum)$/.test(c.kind)) return;
      if (!t.trim() && fresh.includes(target[i])) return;
      const v = parse(c, t); if (v === undefined) { skipped++; return; } putAll(target[i], c.k, v);
    }));
  });
  const first = target[0].id, k = sel.k; app().render(); select(first, k);
  app().toast((orders().length > n ? `${orders().length - n} new order${orders().length - n === 1 ? '' : 's'} added` : 'Pasted') + (skipped ? `, ${skipped} cell${skipped === 1 ? '' : 's'} could not be read` : ''));
}

/* ---------- One order as a form: the customer once, and every item under it ---------- */
const HEAD = ['name', 'phone', 'email', 'via', 'date'], PAY = ['ship', 'disc', 'code', 'method', 'paid', 'paidAt', 'ref'], ITEM = ['type', 'item', 'qty', 'price', 'designs', 'printed', 'notes', 'files'];
function field(k, v, id = 'ob_' + k) {
  const c = COL[k]; v = v ?? '';
  if (c.kind === 'tick') return `<label class="chk f-item"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}>${c.name}</label>`;
  const i = c.list ? `<select id="${id}">${c.kind === 'pick' ? '<option></option>' : ''}${c.list.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}</select>`
    : k === 'notes' || k === 'item' ? `<textarea id="${id}" rows="2" maxlength="1000">${esc(v)}</textarea>`
    : `<input id="${id}" type="${c.kind === 'date' ? 'date' : 'text'}" ${isNum(c) ? 'inputmode="decimal"' : c.kind === 'tel' ? 'inputmode="tel"' : ''} ${lists(k)} autocomplete="off" value="${esc(v)}">`;
  return `<div class="f-${k}"><label for="${id}">${c.name}${c.kind === 'rand' ? ' (R)' : ''}</label>${i}</div>`;
}
const headOf = L => ({ ...Object.fromEntries(SHARED.map(k => [k, L[0][k]])), ship: sumOf(L, o => o.ship) || null, disc: sumOf(L, o => o.disc) || null, paid: sumOf(L, o => o.paid) || null, code: L.map(o => o.code).find(Boolean) || '' });
let form = null;   // while it is open: { no, isNew, head, items, join, was: the head as it was }
function openForm(no, addItem) {
  const L = no ? linesOf(no) : [blank()]; if (!L.length) return;
  form = { no: L[0].no, isNew: !no, head: headOf(L), was: headOf(L), items: L.map(o => ({ ...o })), join: '' };
  if (addItem) form.items.push(another(L[0]));
  lookups(); drawForm();
  if (addItem) { const e = $(`ob_${form.items.length - 1}_item`); e.focus(); e.closest('fieldset').scrollIntoView({ block: 'start' }); } else if (!no) $('ob_name').focus();
}
function drawForm() {
  const { no, isNew, head: h, items } = form, many = items.length > 1, d = String(h.phone).replace(/\D/g, ''), first = h.name.trim().split(/\s+/)[0];
  const wa = !isNew && d.length > 8 ? 'https://wa.me/' + (d.startsWith('0') ? '27' + d.slice(1) : d) + '?text=' + encodeURIComponent(`Hi ${first}, this is Aurora Studios about your order ${no}. `) : '';
  const mates = isNew || !h.name.trim() ? [] : byOrder(orders()).filter(L => L[0].no !== no && !DONE.test(L[0].status) && L[0].name.trim().toLowerCase() === h.name.trim().toLowerCase());
  app().panel(`<form id="obform"><div class="hd"><div><h2 style="margin:0">${isNew ? 'New order' : esc(h.name || 'No name yet')}</h2><div style="color:var(--soft)">${esc(no)} · ${items.length} item${many ? 's' : ''} · Aurora Order Book</div></div><button type="button" class="x" data-close aria-label="Close">×</button></div>
  ${wa ? `<div class="acts" style="margin-top:0"><a class="btn wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp ${esc(first)}</a></div>` : ''}
  <label for="ob_status">Status${many ? ' of the whole order' : ''}</label><select id="ob_status">${STATUS.map(s => `<option ${s === h.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
  <h3>Customer</h3><div class="ob-form">${HEAD.map(k => field(k, h[k])).join('')}</div>
  <h3>What they ordered</h3>${items.map((o, i) => `<fieldset class="ob-item"><legend>Item ${i + 1}</legend><div class="ob-form">${ITEM.map(k => field(k, o[k], `ob_${i}_${k}`)).join('')}</div>${many ? `<div class="acts"><button type="button" class="btn" data-obrm="${i}">Remove item</button>${isNew || !find(o.id) ? '' : `<button type="button" class="btn" data-obsplit="${i}">Make it its own order</button>`}</div>` : ''}</fieldset>`).join('')}
  <div class="acts"><button type="button" class="btn" data-ob="item">+ Add another item</button></div>
  <h3>Money${many ? ' for the whole order' : ''}</h3><div class="ob-form">${PAY.map(k => field(k, h[k])).join('')}</div><p class="ob-tot" id="obTot"></p>
  <h3>Delivery</h3><div class="ob-form">${field('where', h.where)}</div>
  ${mates.length ? `<label for="ob_join">Put together with another order of ${esc(first)}</label><select id="ob_join"><option value="">No, keep it as ${esc(no)}</option>${mates.map(L => `<option value="${esc(L[0].no)}" ${form.join === L[0].no ? 'selected' : ''}>${esc(L[0].no)}: ${esc(L.map(o => o.item).filter(Boolean).join(', ').slice(0, 60) || 'no item yet')}</option>`).join('')}</select>` : ''}
  <div class="acts ob-end"><button class="btn main">${isNew ? 'Add to the Order Book' : 'Save order'}</button>${isNew ? '' : '<button type="button" class="btn" data-ob="delete">Delete order</button>'}</div></form>`);
  formTotal();
}
const redrawForm = () => { const b = $('box'), y = b.scrollTop; drawForm(); b.scrollTop = y; };
/* What is typed in the form, into form.head and form.items. Returns the first field that cannot be used. */
function readForm() {
  let bad = null;
  const get = (to, k, id) => { const e = $(id), c = COL[k]; if (!e) return; const v = c.kind === 'tick' ? e.checked : parse(c, e.value); if (v === undefined) bad = bad || e; else to[k] = v; };
  ['status', ...HEAD, ...PAY, 'where'].forEach(k => get(form.head, k, 'ob_' + k));
  form.items.forEach((o, i) => ITEM.forEach(k => get(o, k, `ob_${i}_${k}`)));
  if ($('ob_join')) form.join = $('ob_join').value;
  return bad;
}
function badField(e) { if (!e) return false; app().toast(`Please check "${e.labels[0].textContent}"`); e.focus(); return true; }
function formTotal() {
  if (!$('obTot') || !form) return; readForm();
  const t = sumOf(form.items, o => (o.price || 0) * (o.qty || 0)) + (form.head.ship || 0), d = Math.max(0, cents(t - (form.head.disc || 0)));
  $('obTot').innerHTML = `Total <b>${rand(cents(t))}</b> To pay <b>${rand(d)}</b>`;
}
function saveForm(split) {
  if (badField(readForm())) return;
  const { no, isNew, head: h, was, items, join } = form, old = isNew ? [] : linesOf(no), diff = k => (h[k] ?? '') !== (was[k] ?? '');
  if (isNew && !h.name && !items.some(o => o.item || o.price)) { app().toast('Fill in the order first'); return; }
  const to = join ? linesOf(join) : [], keep = items.map(o => o.id);
  change([...old, ...items, ...to].map(o => o.id), () => {
    const all = orders();
    old.filter(o => !keep.includes(o.id)).forEach(o => all.splice(all.indexOf(o), 1));
    const L = items.map(x => {
      let o = find(x.id); if (!o) { o = another(old[0] || { ...x, no }); all.push(o); o.id = x.id; }
      ITEM.forEach(k => { if ((x[k] ?? '') !== (o[k] ?? '')) put(o, k, x[k]); }); return o;
    });
    if (diff('name')) L.forEach(o => put(o, 'name', h.name));
    SHARED.filter(k => k !== 'name' && k !== 'status' && diff(k)).forEach(k => L.forEach(o => { o[k] = h[k]; }));
    if (diff('ship')) L.forEach((o, i) => { o.ship = i ? null : h.ship; });
    if (diff('code')) L.forEach((o, i) => { o.code = i ? '' : h.code; });
    if (diff('disc') || (h.disc && L.length !== old.length)) spread(L, 'disc', h.disc, total);
    L.forEach(o => { if (o.auto) o.paid = due(o) || null; });
    if (diff('paid')) payOrder(L, h.paid);
    if (diff('status')) L.forEach(o => put(o, 'status', h.status));
    if (split != null) { const n = nextNo(); L[split].no = n; }
    if (to.length) L.forEach(o => { o.no = join; SHARED.forEach(k => { o[k] = to[0][k]; }); });
  });
  app().close(); form = null; app().render();
  app().toast(split != null ? 'The item now has its own order number' : join ? `Now part of ${join}` : isNew ? `${no} added` : 'Order saved');
}
function deleteOrder() {
  const L = linesOf(form.no), no = form.no;
  change(L.map(o => o.id), () => { const all = orders(); L.forEach(o => all.splice(all.indexOf(o), 1)); });
  app().close(); form = null; app().render(); app().toast(no + ' deleted. Undo brings it back.');
}

/* ---------- Dashboard ---------- */
let period = '30';
const PERIODS = { 30: 'Last 30 days', month: 'This month', last: 'Last month', year: 'This year' };
function range() {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), end = new Date(y, m, n.getDate() + 1);
  return period === 'month' ? [new Date(y, m, 1), end] : period === 'last' ? [new Date(y, m - 1, 1), new Date(y, m, 1)] : period === 'year' ? [new Date(y, 0, 1), end] : [new Date(y, m, n.getDate() - 29), end];
}
/* Both kinds of order in one shape, for the sums only. They are never added to one list. */
const bookRows = () => byOrder(orders()).map(L => ({ no: L[0].no, name: L[0].name, what: L.map(o => o.item).filter(Boolean).join(', '), kinds: L.map(o => o.type || 'Not filled in'), status: L[0].status, printed: L.every(o => o.printed), date: L[0].date ? +day(L[0].date) : 0, due: sumOf(L, due), paid: sumOf(L, o => o.paid), paidAt: L[0].paidAt ? +day(L[0].paidAt) : 0 }));
const webRows = () => { const a = app(); return a.D.orders.filter(o => !a.isTest(o)).map(o => ({ no: o.no, name: o.name, what: o.sheet + (o.qty > 1 ? ' × ' + o.qty : ''), kinds: [o.sheet], status: a.st(o), printed: o.printed, date: o.date || 0, due: o.due, paid: o.paid, paidAt: o.paid ? o.paidAt || 0 : 0 })); };
const SRC = { book: { name: 'Aurora Order Book', sub: 'WhatsApp and email orders you type in', kinds: 'What people order', f: 'data-obgo', open: 'data-obopen', tab: 'book', make: 'Paid, to make' }, web: { name: 'Website orders', sub: 'Gang sheets and accepted school quotes', kinds: 'What people ordered', f: 'data-f', open: 'data-order', tab: 'orders', make: 'Paid, to print' } };
const NEED = { New: o => o.status === 'New', Waiting: o => o.status === 'Waiting for EFT', Print: o => o.status === 'Paid' && !o.printed, Ready: o => o.status === 'Ready' };
const inside = (t, [a, b]) => t >= +a && t < +b;
function side(id, L) {
  const s = SRC[id], r = range(), came = L.filter(o => inside(o.date, r) && o.status !== 'Cancelled'), paid = L.filter(o => o.paid && inside(o.paidAt, r));
  const owe = L.filter(o => o.status !== 'Cancelled').reduce((a, o) => a + Math.max(0, o.due - o.paid), 0), k = {};
  came.forEach(o => { o.kinds.forEach(x => { k[x] = (k[x] || 0) + 1; }); });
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
document.addEventListener('pointermove', e => { if (drag) { widths[drag.k] = Math.round(Math.max(drag.k === 'no' ? 110 : 48, Math.min(800, drag.w + e.clientX - drag.x))); setWidths(); } });
['pointerup', 'pointercancel'].forEach(n => document.addEventListener(n, () => { if (drag) { drag.el.classList.remove('on'); drag = null; keepWidths(); } }));
document.addEventListener('dblclick', e => { const k = e.target.dataset && e.target.dataset.grip; if (k) { delete widths[k]; setWidths(); keepWidths(); } });
const inGrid = e => e.target.closest && e.target.closest('#obb');
document.addEventListener('click', e => {
  const t = e.target.closest('button,td,a'); if (!t || !app() || !app().D || !app().D.book) return;
  const d = t.dataset;
  if (d.obopen) { e.stopPropagation(); openForm(d.obopen); }
  else if (d.obadd) { e.stopPropagation(); addLine(d.obadd); }
  else if (d.obrm) { readForm(); form.items.splice(+d.obrm, 1); redrawForm(); }
  else if (d.obsplit) saveForm(+d.obsplit);
  else if (d.ob === 'item') { readForm(); const h = form.head, n = blank(); n.no = form.no; SHARED.forEach(k => { n[k] = h[k]; }); form.items.push(n); redrawForm(); $(`ob_${form.items.length - 1}_item`).focus(); }
  else if (d.obf) { filter = d.obf; limit = 200; redraw(); }
  else if (d.obgo) { filter = d.obgo; search = ''; app().go('book'); }
  else if (d.obsort) { if (sort === d.obsort) down = !down; else { sort = d.obsort; down = false; } const g = $('obg'), x = g.scrollLeft; app().render(); $('obg').scrollLeft = x; }
  else if (d.dbp) { period = d.dbp; app().render(); }
  else if (d.ob === 'new') openForm();
  else if (d.ob === 'undo') undoLast();
  else if (d.ob === 'retry') flush();
  else if (d.ob === 'more') { limit += 200; redraw(); }
  else if (d.ob === 'delete') { if (app().sure(t)) deleteOrder(); }
  else if (t.tagName === 'TD' && inGrid(e) && d.k && !e.target.closest('input,select,a')) {
    const again = sel && sel.k === d.k && sel.id === t.parentNode.dataset.id; sel = { id: t.parentNode.dataset.id, k: d.k };
    if (again || matchMedia('(pointer:coarse)').matches || sel.id === NEW) { lookups(); startEdit(t); } else t.focus({ preventScroll: true });
  }
});
document.addEventListener('dblclick', e => { const t = inGrid(e) && e.target.closest('td[data-k]'); if (t && !edit) startEdit(t); });
document.addEventListener('change', e => {
  const tr = inGrid(e) && e.target.closest('tr'); if (!tr) return;
  if (e.target.matches('[data-obst]')) { setCell(tr.dataset.id, 'status', e.target.value); select(tr.dataset.id, 'status'); }
  if (e.target.matches('[data-obtick]')) { setCell(tr.dataset.id, 'printed', e.target.checked); select(tr.dataset.id, 'printed'); }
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
  sel = { id: td.parentNode.dataset.id, k: td.dataset.k };
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoLast(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (step && e.key !== 'Enter') { e.preventDefault(); move(...step); }
  else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); const own = td.querySelector('button,select,input'); if (own) { own.focus(); if (own.tagName === 'BUTTON') own.click(); } else { lookups(); startEdit(td); } }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.id !== NEW && !/^(open|sum|status|tick)$/.test(COL[sel.k].kind)) { e.preventDefault(); const { id, k } = sel; setCell(id, k, isNum(COL[k]) ? null : ''); select(id, k); }
  else if (e.key.length === 1 && e.key !== ' ') { e.preventDefault(); lookups(); startEdit(td, COL[sel.k].list || COL[sel.k].kind === 'date' ? undefined : e.key); }
}, true);
const onCell = () => !edit && sel && document.activeElement && document.activeElement.matches('#obb [data-k]');
document.addEventListener('paste', e => { if (onCell()) { e.preventDefault(); paste(e.clipboardData.getData('text/plain')); } });
document.addEventListener('copy', e => { if (onCell() && !String(getSelection())) { const o = find(sel.id); if (o) { e.preventDefault(); e.clipboardData.setData('text/plain', asText(o, COL[sel.k])); } } });
document.addEventListener('visibilitychange', () => { if (document.hidden && dirty.size) flush(); });
addEventListener('beforeunload', e => { if (dirty.size) { flush(); e.preventDefault(); } });
addEventListener('resize', chart);

return { view, after, dash, dashAfter: chart, busy: () => !!edit || dirty.size > 0 || sending > 0, openCount: () => countOrders(orders().filter(F.Open[1])) };
})();

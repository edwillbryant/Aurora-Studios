/* Aurora Studios shop app (aurorastudiosvaal.co.za/shop/).
   Michelle's dashboard: orders, website items, discount codes, prices and the notice board.
   Everything is read from and saved to the Google Sheet through the same Apps Script as the
   gang sheet builder (admin_* actions, see tools/gang-sheet/apps-script.gs). Only the shop
   email (and Script Property ADMIN_EMAILS) can use it. */
(function () {
'use strict';
const API = (window.AURORA_GANG && AURORA_GANG.ORDER_API) || '';
const KEY = 'aurora_shop_token';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const R = n => 'R' + Number(n || 0).toLocaleString('en-ZA', { maximumFractionDigits: 2 });
const fd = t => t ? new Date(t).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }) : '';
const fdl = t => t ? new Date(t).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2600); }
function busy(t) { $('#busy').hidden = !t; if (t) $('#busyt').textContent = t; }

let token = ''; try { token = localStorage.getItem(KEY) || ''; } catch (e) {}
let D = null;                 // everything from admin_load
let tab = 'home', filter = 'Open', search = '', icat = 'all', igrp = '', garea = 'sublimation', gdraft = null, showTest = false, installed = false, dev = '';
const School = window.SchoolScreen;   // school.js: back to school quotes
const Costing = window.CostingScreen; // costing.js: what a sheet costs and paying off the printer
const Book = window.OrderBook;        // orderbook.js: WhatsApp and email orders, and the dashboard
let deferredInstall = null;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
dev = isIOS ? 'ios' : 'other';
try { installed = standalone() || localStorage.getItem('aurora_shop_banner') === 'hidden'; } catch (e) { installed = standalone(); }

async function api(o, quiet) {
  if (!API) throw new Error('The shop link is not set up (config.js).');
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ token }, o)) });
  const j = await r.json();
  if (j.signedOut || j.notAdmin) { signOut(j.notAdmin ? j.error : 'Please sign in again.'); throw new Error(j.error || 'Signed out'); }
  if (!j.ok) { if (!quiet) toast(j.error || 'Something went wrong.'); throw new Error(j.error || 'Failed'); }
  return j;
}

/* ---------------- sign in ---------------- */
let codeMode = false;
function showLogin(msg) {
  $('#app').hidden = true; $('#login').hidden = false;
  const e = $('#lerr'); e.hidden = !msg; e.textContent = msg || '';
}
function setCodeMode(on) {
  codeMode = on; $('#codebox').hidden = !on; $('#pwbox').hidden = on;
  $('#lgo').textContent = 'Sign in'; $('#lcode').textContent = on ? 'Use my password instead' : 'Email me a code instead';
}
$('#lcode').addEventListener('click', async () => {
  if (codeMode) { setCodeMode(false); return; }
  const email = $('#le').value.trim();
  $('#lerr').hidden = true;
  try { busy('Sending a code…'); await loginCall({ action: 'login_start', email }); setCodeMode(true); toast('Code sent. Check the Aurora email.'); $('#lc').focus(); }
  catch (e) { showLogin(e.message); } finally { busy(''); }
});
async function loginCall(o) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(o) });
  const j = await r.json(); if (!j.ok) throw new Error(j.error || 'Could not sign in.'); return j;
}
$('#lf').addEventListener('submit', async e => {
  e.preventDefault(); $('#lerr').hidden = true;
  const email = $('#le').value.trim();
  try {
    busy('Signing in…');
    const j = codeMode ? await loginCall({ action: 'login_verify', email, code: $('#lc').value.trim() })
      : await loginCall({ action: 'login_password', email, password: $('#lp').value });
    token = j.token; try { localStorage.setItem(KEY, token); } catch (e2) {}
    await load(true);
    if (codeMode && D && !(j.account && j.account.hasPassword)) panel(pwPanel(true));
  } catch (err) { showLogin(err.message); } finally { busy(''); }
});
function signOut(msg) {
  if (token) fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'logout', token }) }).catch(() => {});
  token = ''; D = null; try { localStorage.removeItem(KEY); } catch (e) {}
  setCodeMode(false); showLogin(msg);
}

/* ---------------- data ---------------- */
async function load(first) {
  if (!token) { showLogin(); return; }
  try {
    if (first) { $('#login').hidden = true; $('#app').hidden = false; }
    D = await api({ action: 'admin_load' }); gdraft = null;
    $('#login').hidden = true; $('#app').hidden = false;
    render();
  } catch (e) {
    if (token && !D) $('#main').innerHTML = `<div class="err">Could not load: ${esc(e.message)}</div><button class="btn" data-reload>Try again</button>`;
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && D && token && !$('#sheet').classList.contains('open') && !$('#sqz').open && !School.busy() && !Costing.busy() && !Book.busy()) load(); });

const isTest = o => /^TEST-/.test(o.no) || /^TEST/.test(o.status);
const plain = s => String(s || '').replace(/^TEST\s*/, '').replace(/^\(ignore\)$/, 'New');
const st = o => plain(o.status) || 'New';
const DONE = /^(Collected|Sent|Cancelled)$/;
const realOrders = () => D.orders.filter(o => showTest || !isTest(o));
const needs = {
  New: o => st(o) === 'New',
  Waiting: o => st(o) === 'Waiting for EFT',
  Print: o => st(o) === 'Paid' && !o.printed,
  Ready: o => st(o) === 'Ready'
};
const STATUSES = ['New', 'Waiting for EFT', 'Paid', 'Ready', 'Collected', 'Sent', 'Cancelled'];
const AREAS = { main: 'Main page', sublimation: 'Sublimation', laser: 'Laser', vinyl: 'Vinyl', '3d-printing': '3D printing', 'uv-dtf': 'UV DTF', school: 'Back to school' };
const GAREAS = ['sublimation', 'laser', 'vinyl', '3d-printing', 'uv-dtf'];
const groupsFor = a => (D.groups && D.groups[a]) || [];
const media = u => u;   // site photos (/img/...) or Drive links

/* ---------------- screens ---------------- */
const ICONS = { home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>', orders: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>', school: '<path d="M12 4L2 9l10 5 10-5z"/><path d="M6 11.5V17c3.5 2.6 8.5 2.6 12 0v-5.5M22 9v6"/>', items: '<rect x="3" y="9" width="18" height="12" rx="1"/><path d="M12 9v12M3 13h18M12 9c-2-4-6-4-6-1s6 1 6 1 6 2 6-1-4-3-6 1"/>', disc: '<path d="M20 12l-8 8-9-9V4h7z"/><circle cx="7.5" cy="7.5" r="1.5"/>', cost: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>', book: '<path d="M5 3h13a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5z"/><path d="M5 3v18M9 8h6M9 12h6"/>', dash: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>' };
const TABS = [['home', 'Today'], ['dash', 'Dashboard'], ['book', 'Order Book'], ['orders', 'Web orders'], ['school', 'School'], ['items', 'Items'], ['disc', 'Discounts'], ['cost', 'Costing'], ['more', 'More']];
function nav() {
  const open = D ? D.orders.filter(o => !isTest(o) && !DONE.test(st(o))).length : 0, hasBook = !!(D && D.book), count = { orders: open, book: hasBook ? Book.openCount() : 0, school: School.newCount() };
  $('#nav').innerHTML = `<div class="brand"><img src="/shop/icon-192.png" alt=""><b>Aurora</b></div>` + TABS.filter(([k]) => (k !== 'school' || (D && D.school)) && (k !== 'cost' || (D && D.costing)) && (!/^(book|dash)$/.test(k) || hasBook)).map(([k, t]) =>
    `<button data-tab="${k}" class="${tab === k ? 'on' : ''}" aria-current="${tab === k}"><svg viewBox="0 0 24 24">${ICONS[k]}</svg>${t}${count[k] ? `<span class="n">${count[k]}</span>` : ''}</button>`).join('') +
    `<div class="who">Signed in as<br>${esc(D ? D.me.email : '')}</div>`;
}
function row(o) {
  const s = st(o);
  return `<button class="row" data-order="${esc(o.no)}"><img src="/shop/icon-192.png" alt=""><div><div class="t">${esc(o.name)} · ${esc(o.sheet)}${o.qty > 1 ? ' × ' + o.qty : ''}</div><div class="m">${esc(o.no)} · ${fd(o.date)} · ${esc(String(o.where).split(/[,:]/)[0])}</div></div><div class="r"><b>${R(o.due)}</b><span class="chip c-${esc(s.split(' ')[0])}">${esc(isTest(o) ? 'TEST ' + s : s)}</span>${s === 'Paid' && !o.printed ? '<div class="m">not printed</div>' : ''}</div></button>`;
}
function home() {
  const real = D.orders.filter(o => !isTest(o)), now = new Date(), hour = now.getHours();
  const thisMonth = real.filter(o => o.paid > 0 && o.paidAt && new Date(o.paidAt).getMonth() === now.getMonth() && new Date(o.paidAt).getFullYear() === now.getFullYear());
  const n = k => real.filter(needs[k]).length;
  const todo = real.filter(o => needs.New(o) || needs.Waiting(o) || needs.Print(o) || needs.Ready(o));
  const first = (D.me.name || 'Michelle').split(' ')[0], m = Costing.monthSums(thisMonth), mon = now.toLocaleDateString('en-ZA', { month: 'long' });
  const c0 = v => R(Math.round(v)).replace('R-', '-R');
  return `<div class="top"><div><h1>Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${esc(first)}</h1><p>${now.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div><div class="acts">${D.book ? '<button type="button" class="btn ob-phone" data-tab="dash">Dashboard</button>' : ''}<button class="refresh" data-reload>Refresh</button><button class="btn main" data-additem>+ Add an item</button></div></div>
  ${installed ? '' : `<div class="card banner"><img src="/shop/icon-192.png" alt=""><div><b>Put Aurora on your home screen</b><br><span>Open it like any other app.</span></div><button class="btn main" data-install>Install</button><button class="x" data-hidebanner aria-label="Hide">×</button></div>`}
  <div class="grid4">
   <button class="stat s-new" data-f="New"><b>${n('New')}</b><span>New orders</span></button>
   <button class="stat s-eft" data-f="Waiting"><b>${n('Waiting')}</b><span>Waiting for EFT</span></button>
   <button class="stat s-print" data-f="Print"><b>${n('Print')}</b><span>Paid, to print</span></button>
   <button class="stat s-ready" data-f="Ready"><b>${n('Ready')}</b><span>Ready to collect or send</span></button>
  </div>
  ${m ? `<div class="card" style="margin-top:16px"><div class="money" style="margin:0"><div><b>${c0(m.gross)}</b><span>Gross in ${mon} (paid by customers)</span></div><div><b${m.net < 0 ? '' : ' style="color:var(--holly)"'}>${c0(m.net)}</b><span>Net in ${mon} (after costs)</span></div></div>
   <p class="note" style="margin:12px 0 0">Net is gross less ${m.ship ? c0(m.ship) + ' delivery, ' : ''}${c0(m.print)} printing and ${c0(m.run)} running costs for the whole month.${m.unknown ? ` The print cost of ${m.unknown} order${m.unknown === 1 ? ' is' : 's are'} not known.` : ''} Only web orders are counted. <button type="button" class="co-link" data-tab="cost">See the costs</button></p></div>` : ''}
  <div class="card money">${m ? '' : `<div><b>${R(thisMonth.reduce((a, o) => a + o.paid, 0))}</b><span>Paid in ${mon}</span></div>`}<div><b>${thisMonth.length}</b><span>Paid orders this month</span></div><div><b>${R(real.filter(needs.Waiting).reduce((a, o) => a + o.due, 0))}</b><span>Waiting for EFT</span></div><div><b>${D.items.filter(i => i.show).length}</b><span>Items on the website</span></div></div>
  ${School.newCount() ? `<p><button type="button" class="btn main" data-tab="school">${School.newCount()} new school quote${School.newCount() === 1 ? '' : 's'} to price</button></p>` : ''}
  <h2>Needs you</h2><div class="list">${todo.map(row).join('') || '<p class="empty">Nothing waiting. Well done!</p>'}</div>`;
}
function ordersView() {
  const F = { Open: o => !DONE.test(st(o)), ...needs, Done: o => /^(Collected|Sent)$/.test(st(o)), All: () => true };
  const lab = { Open: 'Open', New: 'New', Waiting: 'Waiting for EFT', Print: 'To print', Ready: 'Ready', Done: 'Done', All: 'All' };
  const all = realOrders(), s = search.toLowerCase();
  const list = all.filter(F[filter]).filter(o => !s || (o.name + ' ' + o.no + ' ' + o.phone + ' ' + o.email).toLowerCase().includes(s));
  return `<div class="top"><div><h1>Web orders</h1><p>Gang sheets ordered online, and school quotes you moved here. Tap an order to open it.</p></div><button class="refresh" data-reload>Refresh</button></div>
  <input type="search" id="q" placeholder="Search name, order number, phone or email" value="${esc(search)}" style="margin-bottom:10px">
  <div class="filters">${Object.keys(lab).map(k => `<button data-filter="${k}" class="${filter === k ? 'on' : ''}">${lab[k]} (${all.filter(F[k]).length})</button>`).join('')}</div>
  <div class="list">${list.slice(0, 200).map(row).join('') || '<p class="empty">No orders here.</p>'}</div>
  <label class="chk"><input type="checkbox" id="showtest" ${showTest ? 'checked' : ''}>Show test orders</label>`;
}
function orderPanel(no) {
  const o = D.orders.find(x => x.no === no); if (!o) return '';
  const s = st(o), first = String(o.name).trim().split(/\s+/)[0], cost = Costing.orderCost(o), school = School.has(o.no);
  const d = String(o.phone).replace(/\D/g, ''), wa = 'https://wa.me/' + (d.startsWith('0') ? '27' + d.slice(1) : d) + '?text=' + encodeURIComponent(`Hi ${first}, this is Aurora Studios about your order ${o.no}. `);
  return `<div class="hd"><div><h2 style="margin:0">${esc(o.name)}</h2><div style="color:var(--soft)">${esc(o.no)} · ${fdl(o.date)}</div></div><button class="x" data-close aria-label="Close">×</button></div>
  ${isTest(o) ? '<p class="err">Test order: do not print.</p>' : ''}
  ${school ? '' : '<div class="prev real" id="opic"><div class="load" style="min-height:120px">Loading the sheet picture…</div></div>'}
  <div class="acts" id="olinks">${school ? `<button type="button" class="btn main" data-schoolq="${esc(o.no)}">Open the school quote</button>` : ''}${o.folder ? `<a class="btn" href="${esc(o.folder)}" target="_blank" rel="noopener">Order folder</a>` : ''}<a class="btn wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp ${esc(first)}</a></div>
  <dl class="kv">${school ? '<dt>Order</dt><dd>Back to school</dd>' : `<dt>Sheet</dt><dd>${esc(o.sheet)} × ${o.qty}${o.designs ? ` (${o.designs} designs)` : ''}</dd>`}<dt>Delivery</dt><dd>${esc(o.where)}</dd><dt>WhatsApp</dt><dd>${esc(o.phone)}</dd><dt>Email</dt><dd>${esc(o.email)}</dd>
  ${o.notes ? `<dt>Notes</dt><dd>${esc(o.notes)}</dd>` : ''}
  <dt>Total</dt><dd>${R(o.total)}${o.ship ? ` (incl. ${R(o.ship)} delivery)` : ''}</dd>${o.disc ? `<dt>Discount</dt><dd>−${R(o.disc)} (${esc(o.code)})</dd>` : ''}<dt>To pay</dt><dd><b>${R(o.due)}</b>${o.method ? ' · ' + esc(o.method) : ''}</dd>
  ${o.paid ? `<dt>Paid</dt><dd class="done">${R(o.paid)}${o.paidAt ? ' on ' + fdl(o.paidAt) : ''}</dd>` : ''}</dl>
  ${cost ? `<dl class="kv"><dt>Your cost</dt><dd>${cost.text}<br><span class="note">Before other costs, your time and running costs. Delivery is not counted.</span></dd></dl>` : ''}
  <label for="st">Status</label><select id="st" data-no="${esc(o.no)}">${STATUSES.concat(STATUSES.includes(s) ? [] : [s]).map(x => `<option ${x === s ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
  <div class="tick"><span>Paid in full</span><button class="toggle" data-paid="${esc(o.no)}" aria-pressed="${o.paid > 0}" aria-label="Paid in full"></button></div>
  <div class="tick"><span>Printed</span><button class="toggle" data-printed="${esc(o.no)}" aria-pressed="${o.printed}" aria-label="Printed"></button></div>
  ${/(Collected|Sent)$/.test(s) ? `<div class="card" style="margin-top:14px"><h2 style="margin-top:0">Google review</h2>
   <p class="${o.reviewSent ? 'done' : 'note'}">${o.reviewSent ? 'Review request emailed on ' + fdl(Date.parse(o.reviewSent)) + '.' : o.email ? 'No review request emailed yet.' : 'No email address on this order.'}</p>
   <div class="acts"><a class="btn wa" href="${esc(d ? 'https://wa.me/' + (d.startsWith('0') ? '27' + d.slice(1) : d) + '?text=' + encodeURIComponent(reviewMsg(first)) : 'https://wa.me/?text=' + encodeURIComponent(reviewMsg(first)))}" target="_blank" rel="noopener">Ask on WhatsApp</a>${o.email ? `<button class="btn" data-review="${esc(o.no)}">${o.reviewSent ? 'Email it again' : 'Email review request'}</button>` : ''}</div></div>` : ''}
  <p class="note">Changes are saved straight into the Orders tab of the Sheet.</p>`;
}
async function loadFiles(no) {
  try {
    const j = await api({ action: 'admin_order_files', no }, true);
    const pic = $('#opic'); if (!pic) return;
    pic.innerHTML = j.pic ? `<img src="${j.pic}" alt="The sheet as the customer saw it">` : '<p class="empty">No sheet picture for this order.</p>';
    if (j.print) $('#olinks').insertAdjacentHTML('afterbegin', `<a class="btn main" href="${esc(j.print)}" target="_blank" rel="noopener">Print file</a>`);
  } catch (e) { const pic = $('#opic'); if (pic) pic.innerHTML = '<p class="empty">Could not load the sheet picture.</p>'; }
}

function mainIds() { return new Set(D.items.filter(i => i.show && i.areas.includes('main')).sort((a, b) => b.added - a.added).slice(0, 12).map(i => i.id)); }
function thumb(i) { return i.video ? `<video src="${esc(media(i.video))}" poster="${esc(media(i.photo))}" muted playsinline loop autoplay preload="metadata"></video><span class="vid">▶ Video</span>` : `<img src="${esc(media(i.photo))}" alt="" loading="lazy">`; }
function itemsView() {
  const top = mainIds(), inCat = D.items.filter(i => icat === 'all' || i.areas.includes(icat));
  const gs = GAREAS.includes(icat) ? groupsFor(icat) : [];
  if (igrp && igrp !== '-' && !gs.includes(igrp)) igrp = '';
  const unsorted = inCat.filter(i => !(i.groups || []).some(g => gs.includes(g)));
  const list = !gs.length || !igrp ? inCat : igrp === '-' ? unsorted : inCat.filter(i => (i.groups || []).includes(igrp));
  const ticked = D.items.filter(i => i.show && i.areas.includes('main')).length;
  return `<div class="top"><div><h1>Items on the website</h1><p>Choose where each item shows: the main page, one or more category pages, or both. Changes show on the website within a few minutes.</p></div><button class="btn main" data-additem>+ Add an item</button></div>
  <div class="filters"><button data-icat="all" class="${icat === 'all' ? 'on' : ''}">All (${D.items.length})</button>${Object.entries(AREAS).map(([k, v]) => `<button data-icat="${k}" class="${icat === k ? 'on' : ''}">${v} (${D.items.filter(i => i.areas.includes(k)).length})</button>`).join('')}</div>
  ${gs.length ? `<div class="filters sub"><button data-igrp="" class="${!igrp ? 'on' : ''}">All ${esc(AREAS[icat])} (${inCat.length})</button>${gs.map(g => `<button data-igrp="${esc(g)}" class="${igrp === g ? 'on' : ''}">${esc(g)} (${inCat.filter(i => (i.groups || []).includes(g)).length})</button>`).join('')}${unsorted.length ? `<button data-igrp="-" class="${igrp === '-' ? 'on' : ''}">Not in a group (${unsorted.length})</button>` : ''}</div>` : ''}
  ${ticked > 12 ? `<p class="card" style="padding:10px 14px">${ticked} items are ticked for the main page. Only the 12 newest show there; the rest still show on their category pages.</p>` : ''}
  <div class="gifts"><button class="addtile" data-additem><b>+</b>Add an item</button>${list.map(i => `<button class="gift ${i.show ? '' : 'off'}" data-item="${esc(i.id)}">${thumb(i)}<span class="tag">${!i.show ? 'Hidden' : top.has(i.id) ? 'Main page' : i.areas.includes('main') ? 'Main page (full)' : esc(AREAS[i.areas[0]] || '')}</span><div><div>${esc(i.name)}</div><div class="p">${esc(i.price)}</div><div class="m">${i.areas.filter(a => a !== 'main' && AREAS[a]).map(a => AREAS[a]).join(', ')}${(i.groups || []).length ? ' · ' + (i.groups || []).map(esc).join(', ') : ''}</div></div></button>`).join('')}</div>
  ${icat === 'school' ? '<p class="note">These are the adverts on the Back to school page, newest first. The page shows an Order button under each one, so leave phone numbers off the pictures.</p>' : ''}
  ${gs.length ? '' : GAREAS.includes(icat) ? `<p class="note">No groups for ${esc(AREAS[icat])} yet. Add them under More, then tap an item to put it in a group.</p>` : ''}`;
}
let pick = null;   // { kind: 'image'|'video', file, url }
function itemPanel(id) {
  const i = D.items.find(x => x.id === id) || { id: '', name: '', price: '', areas: icat === 'school' ? ['school'] : GAREAS.includes(icat) ? ['main', icat] : ['main'], groups: igrp && igrp !== '-' ? [igrp] : [], desc: '', show: true, badge: '' };
  pick = null;
  return `<form id="gf" data-id="${esc(i.id)}"><div class="hd"><h2 style="margin:0">${i.id ? 'Edit item' : 'Add an item'}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
  <label class="photo" for="gp" id="gpv">${i.video ? `<video src="${esc(media(i.video))}" poster="${esc(media(i.photo))}" muted playsinline loop autoplay></video>` : i.photo ? `<img src="${esc(media(i.photo))}" alt="">` : 'Tap to take or choose a photo or a short video'}</label><input type="file" id="gp" accept="image/*,video/*" hidden>
  <p class="note" style="margin:6px 0 0">${i.id ? 'Tap the picture to change it. ' : ''}A photo, or a short video of up to 30 seconds. Videos play on their own without sound, like a moving photo.</p>
  ${i.video ? '<label class="chk"><input type="checkbox" id="novid">Remove the video (keep its first picture)</label>' : ''}
  <label for="gn">Name</label><input id="gn" type="text" value="${esc(i.name)}" placeholder="e.g. Engraved cutting board" maxlength="80" required>
  <label for="gpr">Price</label><input id="gpr" type="text" value="${esc(i.price)}" placeholder="e.g. R180 or From R50" maxlength="60">
  <label>Where should it show? (tick one or more)</label><div class="areas">${Object.entries(AREAS).map(([k, v]) => `<label><input type="checkbox" name="area" value="${k}" ${i.areas.includes(k) ? 'checked' : ''}>${v}</label>`).join('')}</div>
  <div id="ggrp">${groupPick(i.areas, i.groups || [])}</div>
  <label for="gd">Short description (optional)</label><textarea id="gd" rows="3" maxlength="400" placeholder="What it is, sizes, colours">${esc(i.desc)}</textarea>
  <label for="gb">Label on the photo (optional)</label><input id="gb" type="text" value="${esc(i.badge)}" placeholder="e.g. Available immediately" maxlength="40">
  <div class="tick"><span>Show on the website</span><button type="button" class="toggle" id="gs" aria-pressed="${i.show}" aria-label="Show on the website"></button></div>
  <div class="acts"><button class="btn main">${i.id ? 'Save changes' : 'Add to website'}</button>${i.id ? '<button type="button" class="btn" data-delitem>Delete</button>' : ''}</div>
  <p class="note">The photo or video is saved in Drive (folder "Aurora website items") and the item in the Items tab of the Sheet.</p></form>`;
}
// Group tick boxes for each ticked service that has groups.
function groupPick(areas, chosen) {
  const parts = areas.filter(a => groupsFor(a).length).map(a => `<label>${esc(AREAS[a])} group (tick one or more)</label><div class="areas">${groupsFor(a).map(g =>
    `<label><input type="checkbox" name="grp" value="${esc(g)}" ${chosen.includes(g) ? 'checked' : ''}>${esc(g)}</label>`).join('')}</div>`);
  if (areas.includes('school')) parts.push(`<label>Back to school advert</label><div class="areas"><label><input type="checkbox" name="area" value="school-wa" ${areas.includes('school-wa') ? 'checked' : ''}>Not on the order form: the button opens WhatsApp</label></div>`);
  return parts.join('');
}
function discText(c) {
  return (c.type === '%' ? c.amount + '% off' : c.type === 'R' ? R(c.amount) + ' off' : 'Free delivery') + (c.once ? ' · once per customer' : '') + (c.min ? ' · min ' + R(c.min) : '') +
    (c.sizes ? ' · ' + esc(c.sizes) + ' only' : '') + (c.end ? ' · ends ' + fd(c.end) : '') + (c.note ? ' · ' + esc(c.note) : '');
}
function discView() {
  return `<div class="top"><div><h1>Discount codes</h1><p>Customers type these at checkout. Switch a code off to stop it at once, or tap it to change or delete it.</p></div><button class="btn main" data-adddisc>+ New code</button></div>
  <div class="list">${D.discounts.map((c, i) => `<div class="card disc"><button class="dl" data-de="${i}"><code>${esc(c.code)}</code><div style="color:var(--soft);font-size:14px">${discText(c)}</div><div style="font-size:14px">Used ${c.used}${c.max ? ' of ' + c.max : ''} · <u>Edit</u></div></button><button class="toggle" data-dt="${i}" aria-pressed="${c.active}" aria-label="${esc(c.code)} on or off"></button></div>`).join('') || '<p class="empty">No codes yet.</p>'}</div>`;
}
function discPanel(i) {
  const c = D.discounts[i] || { code: '', type: '%', amount: 10, min: '', end: '', max: '', once: true, note: '', active: true, used: 0, sizes: '' };
  const has = new Set(String(c.sizes).split(/[,;|]/).map(x => x.trim().toLowerCase()).filter(Boolean));
  return `<form id="df" data-i="${i == null ? '' : i}"><div class="hd"><h2 style="margin:0">${i != null ? 'Edit ' + esc(c.code) : 'New discount code'}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
  <label for="dc">Code</label><input id="dc" type="text" value="${esc(c.code)}" placeholder="e.g. MOTHERSDAY" required maxlength="30" style="text-transform:uppercase">
  <label for="dty">Type</label><select id="dty">${[['%', 'Percentage off'], ['R', 'Rand amount off'], ['delivery', 'Free delivery']].map(([v, t]) => `<option value="${v}" ${c.type === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
  <label for="da">Amount (% or R)</label><input id="da" type="number" value="${esc(c.amount)}" min="0" step="any">
  <label for="dmin">Smallest order, before delivery (optional)</label><input id="dmin" type="number" min="0" value="${esc(c.min || '')}">
  <label>Only for these sheet sizes (none ticked = all)</label><div class="areas">${D.sizes.map(z => `<label><input type="checkbox" name="dsz" value="${esc(z.name)}" ${has.has(z.name.toLowerCase()) ? 'checked' : ''}>${esc(z.name)}</label>`).join('')}</div>
  <label for="de">Ends (optional)</label><input id="de" type="date" value="${esc(c.end)}">
  <label for="dm">Most uses (optional)</label><input id="dm" type="number" min="0" value="${esc(c.max || '')}">
  <label for="dn">Note for yourself (optional)</label><input id="dn" type="text" value="${esc(c.note)}" maxlength="200">
  <div class="tick"><span>Once per customer</span><button type="button" class="toggle" id="do" aria-pressed="${c.once}" aria-label="Once per customer"></button></div>
  <div class="tick"><span>Switched on</span><button type="button" class="toggle" id="don" aria-pressed="${c.active}" aria-label="Switched on"></button></div>
  <div class="acts"><button class="btn main">${i != null ? 'Save changes' : 'Create code'}</button>${i != null ? '<button type="button" class="btn" data-deldisc>Delete code</button>' : ''}</div>
  ${i != null && c.used ? `<p class="note">Used ${c.used} times. Deleting it doesn't change orders that already used it.</p>` : ''}</form>`;
}
const REVIEW = 'https://g.page/r/Cel0gmwJ1sqhEBM/review';
const reviewMsg = first => `Hi${first ? ' ' + first : ''}, thank you for your order from Aurora Studios! We hope you love it. If you have a minute, would you please leave us a Google review? It really helps our small business: ${REVIEW}`;
function reviewCard() {
  return `<h2>Ask for Google reviews</h2>
  <p>Send this to happy customers after they collect or receive their order. Gang sheet customers get it by email automatically when you set an order to Collected or Sent.</p>
  <p class="note" style="background:#fff;border:1px solid var(--line,#ead9b8);border-radius:10px;padding:10px">${esc(reviewMsg(''))}</p>
  <div class="acts"><a class="btn wa" href="https://wa.me/?text=${encodeURIComponent(reviewMsg(''))}" target="_blank" rel="noopener">Send on WhatsApp</a><button class="btn" data-copy="${esc(reviewMsg(''))}">Copy message</button><button class="btn" data-copy="${esc(REVIEW)}">Copy link</button></div>
  <p style="margin-top:14px">Or let them scan this code (show it on your phone, or print it):</p>
  <img src="/img/review-qr.png" alt="QR code for the Google review page" width="180" height="180" style="display:block;border-radius:8px">`;
}
const SHARE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-5px"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v9h14v-9"/></svg>';
function installCard() {
  const link = location.origin + '/shop/';
  if (standalone()) return `<h2>The app is installed</h2><p class="done">You're using the installed Aurora app on this device.</p>
   <p>Installing on another device? Send the link to it:</p><div class="acts"><a class="btn wa" href="https://wa.me/?text=${encodeURIComponent('Aurora shop app: ' + link)}" target="_blank" rel="noopener">Send the link on WhatsApp</a><button class="btn" data-copy="${esc(link)}">Copy link</button></div>`;
  return `<h2>Put the app on your phone or computer</h2>
  <div class="filters"><button data-dev="other" class="${dev === 'other' ? 'on' : ''}">Android or computer</button><button data-dev="ios" class="${dev === 'ios' ? 'on' : ''}">iPhone or iPad</button></div>
  ${dev === 'ios' ? `<ol class="steps"><li>Open this page in <b>Safari</b>.</li><li>Tap the Share button ${SHARE} at the bottom of the screen.</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>`
    : `<p>Press the button, then <b>Install</b>. The Aurora icon appears on the home screen or desktop.</p><button class="btn main big" data-install>Install the Aurora app</button>
       <p class="note">No button prompt? In Chrome, open the menu ⋮ and choose <b>Add to Home screen</b> (phone) or <b>Install Aurora shop</b> (computer).</p>`}
  <p style="margin-top:16px">Installing on another device? Send the link to it:</p>
  <div class="acts"><a class="btn wa" href="https://wa.me/?text=${encodeURIComponent('Aurora shop app: ' + link)}" target="_blank" rel="noopener">Send the link on WhatsApp</a><button class="btn" data-copy="${esc(link)}">Copy link</button></div>`;
}
function moreView() {
  const n = D.notice;
  return `<div class="top"><div><h1>Prices and settings</h1><p>What customers see on the website and in the gang sheet builder. Prices save as soon as you change them.</p></div></div>
  <div class="card ob-phone" style="margin-bottom:14px"><h2>Discount codes</h2><button type="button" class="btn main" data-tab="disc">Open discount codes</button></div>
  ${D.costing ? '<div class="card" style="margin-bottom:14px"><h2>Costing calculator</h2><p style="margin-top:0">See what each gang sheet costs you, what you keep, and how many pay off the printer. Only you see this.</p><button type="button" class="btn main" data-tab="cost">Open the calculator</button></div>' : ''}
  <div class="card"><h2>UV DTF sheet prices</h2><table><tr><th>Sheet</th><th>Price (R)</th></tr>${D.sizes.map((s, i) => `<tr><td>${esc(s.name)}${s.show ? '' : ' <span class="note">(hidden)</span>'}</td><td><input type="number" min="0" data-size="${i}" value="${esc(s.price)}" aria-label="${esc(s.name)} price"></td></tr>`).join('')}</table></div>
  <div class="card" style="margin-top:14px"><h2>Delivery prices</h2><table><tr><th>Option</th><th>Price (R)</th></tr>${D.delivery.map((s, i) => `<tr><td>${esc(s.name)}</td><td><input type="number" min="0" data-del="${i}" value="${esc(s.price)}" aria-label="${esc(s.name)} price"></td></tr>`).join('')}</table><p class="note">0 = free. The UV DTF page says "PUDO from R…": tell Edwill if the cheapest PUDO price changes.</p></div>
  <div class="card" style="margin-top:14px">${reviewCard()}</div>
  <div class="card" style="margin-top:14px">${groupsCard()}</div>
  <div class="card" style="margin-top:14px"><h2>Notice board on the main page</h2>
   <div class="tick"><span>Show the notice</span><button type="button" class="toggle" id="non" aria-pressed="${n.on}" aria-label="Show the notice"></button></div>
   <label for="nti">Heading</label><input id="nti" type="text" value="${esc(n.title)}" placeholder="Empty = the festive closure notice" maxlength="120">
   <label for="nt">Text (a new line starts a new paragraph)</label><textarea id="nt" rows="5" maxlength="1500" placeholder="Empty = the festive closure notice">${esc(n.text)}</textarea>
   <div class="acts"><button class="btn main" data-savenotice>Save notice</button></div></div>
  <div class="card" style="margin-top:14px">${installCard()}</div>
  <div class="acts" style="margin-top:14px"><a class="btn" href="${esc(D.sheetUrl)}" target="_blank" rel="noopener">Open the Google Sheet</a><a class="btn" href="/" target="_blank" rel="noopener">Open the website</a><button class="btn" data-setpw>Set or change password</button><button class="btn" data-signout>Sign out</button></div>`;
}
// Groups editor (More): one service at a time; changes are kept in gdraft until Save.
function gdraftNow() { if (!gdraft) gdraft = groupsFor(garea).map(g => ({ name: g, orig: g })); return gdraft; }
function groupsCard() {
  const d = gdraftNow(), saved = groupsFor(garea);
  const changed = d.length !== saved.length || d.some((x, k) => x.name.trim() !== saved[k]);
  const count = g => D.items.filter(i => i.areas.includes(garea) && (i.groups || []).includes(g)).length;
  return `<h2>Groups on the service pages</h2>
  <p class="note" style="margin-top:0">The buttons above the photos on a service page, e.g. Tumblers or Key rings. A group shows on the website once it has an item. Put items in a group on the Items screen.</p>
  <div class="filters">${GAREAS.map(a => `<button data-garea="${a}" class="${garea === a ? 'on' : ''}">${esc(AREAS[a])} (${groupsFor(a).length})</button>`).join('')}</div>
  ${d.length ? `<ol class="glist">${d.map((x, k) => `<li><input type="text" data-gname="${k}" value="${esc(x.name)}" maxlength="40" aria-label="Group name" title="${x.orig ? count(x.orig) + (count(x.orig) === 1 ? ' item' : ' items') : 'New group'}">
    <button type="button" class="ic" data-gup="${k}" aria-label="Move up" ${k ? '' : 'disabled'}>↑</button><button type="button" class="ic" data-gdown="${k}" aria-label="Move down" ${k < d.length - 1 ? '' : 'disabled'}>↓</button><button type="button" class="ic" data-gdel="${k}" aria-label="Remove ${esc(x.name)}">×</button></li>`).join('')}</ol>` : `<p class="empty">No groups for ${esc(AREAS[garea])} yet.</p>`}
  <div class="gadd"><input id="gnew" type="text" maxlength="40" placeholder="New group, e.g. Coasters" aria-label="New group name"><button type="button" class="btn" data-gadd>Add</button></div>
  <p class="note">Typing a new name renames the group, and its items move with it. Removing a group keeps the items on the page, just not in that group.</p>
  <div class="acts"><button type="button" class="btn main" data-gsave ${changed ? '' : 'disabled'}>Save groups</button>${changed ? '<button type="button" class="btn" data-gundo>Undo changes</button>' : ''}</div>`;
}
function pwPanel(first) {
  return `<form id="pf"><div class="hd"><h2 style="margin:0">${first ? 'Set a password for next time?' : 'Set or change your password'}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
  <p>${first ? 'Then you can sign in with your email and password, without waiting for a code. ' : ''}You can still sign in with an emailed code at any time.</p>
  <input type="email" autocomplete="username" value="${esc(D ? D.me.email : '')}" hidden>
  <label for="pw1">New password (at least 6 characters)</label><input id="pw1" type="password" autocomplete="new-password" minlength="6" required>
  <label for="pw2">Type it again</label><input id="pw2" type="password" autocomplete="new-password" minlength="6" required>
  <div class="acts"><button class="btn main">Save password</button>${first ? '<button type="button" class="btn" data-close>Not now</button>' : ''}</div></form>`;
}
function render() {
  if (!D) return;
  if ((tab === 'school' && !D.school) || (tab === 'cost' && !D.costing) || (/^(book|dash)$/.test(tab) && !D.book)) tab = 'home';
  nav();
  $('#main').innerHTML = { home, orders: ordersView, school: School.view, items: itemsView, disc: discView, cost: Costing.view, book: Book.view, dash: Book.dash, more: moreView }[tab]();
  if (tab === 'school') School.after();
  if (tab === 'cost') Costing.after();
  if (tab === 'book') Book.after();
  if (tab === 'dash') Book.dashAfter();
  const q = $('#q');
  if (q) q.oninput = () => { search = q.value; const p = q.selectionStart; render(); const n = $('#q'); n.focus(); n.setSelectionRange(p, p); };
}
function panel(html) { $('#box').innerHTML = html; $('#sheet').classList.add('open'); $('#box').scrollTop = 0; }
function close() { $('#sheet').classList.remove('open'); if (pick && pick.url) URL.revokeObjectURL(pick.url); pick = null; }
function go(t) { tab = t; render(); window.scrollTo(0, 0); }
function sure(t) { if (t.dataset.sure) return true; t.dataset.sure = 1; t.textContent = 'Tap again to delete'; t.classList.add('danger'); return false; }

/* ---------------- photos and videos ---------------- */
function blobB64(b) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(b); }); }
function canvasJpeg(c, q) { return new Promise(ok => c.toBlob(ok, 'image/jpeg', q || 0.85)); }
async function shrinkPhoto(file) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That photo could not be opened. Please try a JPG or PNG.')); i.src = URL.createObjectURL(file); });
  const s = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return canvasJpeg(c, 0.85);
}
// Re-records the video smaller (max 720 px, about 2 Mbit/s, no sound) so it loads fast on the website.
// Plays it once in real time. Returns { video: Blob, poster: Blob }.
async function shrinkVideo(file, progress) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = URL.createObjectURL(file);
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('That video could not be opened on this device. Please try another one.')); });
  if (v.duration > 31) throw new Error('That video is ' + Math.round(v.duration) + ' seconds long. Please use one of 30 seconds or less.');
  const s = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * s / 2) * 2; c.height = Math.round(v.videoHeight * s / 2) * 2;
  const x = c.getContext('2d');
  v.currentTime = Math.min(0.5, v.duration / 3); await new Promise(ok => { v.onseeked = ok; });
  x.drawImage(v, 0, 0, c.width, c.height);
  const poster = await canvasJpeg(c, 0.85);
  const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const type = window.MediaRecorder && types.find(t => MediaRecorder.isTypeSupported(t));
  if (!type || !c.captureStream) {
    if (file.size > 30e6) throw new Error('This device cannot make the video smaller. Please use a shorter video (under 30 MB).');
    return { video: file, poster };
  }
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 2000000 });
  const parts = []; rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
  const stopped = new Promise(ok => { rec.onstop = ok; });
  v.currentTime = 0; await new Promise(ok => { v.onseeked = ok; });
  let raf = 0;
  const draw = () => { x.drawImage(v, 0, 0, c.width, c.height); progress(Math.min(v.currentTime, v.duration), v.duration); raf = (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(draw) : requestAnimationFrame(draw)); };
  rec.start(1000); await v.play(); draw();
  await new Promise(ok => { v.onended = ok; });
  rec.stop(); await stopped;
  URL.revokeObjectURL(v.src);
  const out = new Blob(parts, { type: type.split(';')[0] });
  if (!out.size) { if (file.size > 30e6) throw new Error('The video could not be made smaller. Please try a shorter one.'); return { video: file, poster }; }
  return { video: out.size < file.size ? out : file, poster };
}

/* ---------------- clicks ---------------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('button,a,[data-close]'); if (!t) return;
  const ds = t.dataset;
  try {
    if (ds.tab) go(ds.tab);
    else if ('reload' in ds) { busy('Loading…'); await load(); busy(''); toast('Up to date'); }
    else if (ds.f) { filter = ds.f; go('orders'); }
    else if (ds.filter) { filter = ds.filter; render(); }
    else if (ds.order) { panel(orderPanel(ds.order)); if (!School.has(ds.order)) loadFiles(ds.order); }
    else if (ds.schoolq) { close(); go('school'); School.open(ds.schoolq); }
    else if ('close' in ds) close();
    else if ('additem' in ds) { if (tab !== 'items') go('items'); panel(itemPanel('')); }
    else if (ds.item) panel(itemPanel(ds.item));
    else if (ds.icat) { icat = ds.icat; igrp = ''; render(); }
    else if (ds.igrp != null) { igrp = ds.igrp; render(); }
    else if (ds.garea) { garea = ds.garea; gdraft = null; render(); }
    else if (ds.gup != null || ds.gdown != null || ds.gdel != null) {
      const d = gdraftNow(), k = +(ds.gup ?? ds.gdown ?? ds.gdel);
      if (ds.gdel != null) d.splice(k, 1);
      else { const j = ds.gup != null ? k - 1 : k + 1; if (j >= 0 && j < d.length) [d[k], d[j]] = [d[j], d[k]]; }
      render();
    }
    else if ('gadd' in ds) {
      const d = gdraftNow(), v = $('#gnew').value.replace(/[|,]+/g, ' ').trim();
      if (!v) { toast('Type the name of the new group'); $('#gnew').focus(); return; }
      if (d.some(x => x.name.toLowerCase() === v.toLowerCase())) { toast('There is already a group ' + v); return; }
      d.push({ name: v, orig: '' }); render(); const n = $('#gnew'); if (n) n.focus();
    }
    else if ('gsave' in ds) {
      const d = gdraftNow(), renames = {};
      if (d.some(x => !x.name.trim())) { toast('A group has no name'); return; }
      d.forEach(x => { if (x.orig && x.orig !== x.name.trim()) renames[x.orig] = x.name.trim(); });
      busy('Saving…');
      const j = await api({ action: 'admin_groups', area: garea, groups: d.map(x => x.name.trim()), renames });
      D.groups = j.groups; D.items = j.items; gdraft = null; render(); toast('Groups saved. The website shows them within a few minutes.');
    }
    else if ('gundo' in ds) { gdraft = null; render(); }
    else if ('adddisc' in ds) panel(discPanel(null));
    else if (ds.de) panel(discPanel(+ds.de));
    else if (ds.dt) {
      const c = D.discounts[+ds.dt], on = !c.active;
      t.setAttribute('aria-pressed', on);
      const j = await api({ action: 'admin_disc_save', toggle: c.code, active: on }); D.discounts = j.discounts; render(); toast(c.code + (on ? ' is on' : ' is off'));
    }
    else if (ds.paid) {
      const on = t.getAttribute('aria-pressed') !== 'true'; busy('Saving…');
      const j = await api({ action: 'admin_order', no: ds.paid, paid: on }); upd(j.order); toast(on ? 'Marked paid: amount and date filled in' : 'Marked not paid');
    }
    else if (ds.review) {
      busy('Sending…');
      const j = await api({ action: 'admin_review', no: ds.review }); upd(j.order); toast('Review request emailed');
    }
    else if (ds.printed) {
      const on = t.getAttribute('aria-pressed') !== 'true'; busy('Saving…');
      const j = await api({ action: 'admin_order', no: ds.printed, printed: on }); upd(j.order); toast(on ? 'Marked printed' : 'Marked not printed');
    }
    else if (t.id === 'gs' || t.id === 'do' || t.id === 'don' || t.id === 'non') t.setAttribute('aria-pressed', t.getAttribute('aria-pressed') !== 'true');
    else if ('delitem' in ds) {
      if (!sure(t)) return; busy('Deleting…');
      const j = await api({ action: 'admin_item_delete', id: $('#gf').dataset.id }); D.items = j.items; close(); render(); toast('Item deleted');
    }
    else if ('deldisc' in ds) {
      if (!sure(t)) return; busy('Deleting…');
      const j = await api({ action: 'admin_disc_delete', code: D.discounts[+$('#df').dataset.i].code }); D.discounts = j.discounts; close(); render(); toast('Code deleted');
    }
    else if ('savenotice' in ds) {
      busy('Saving…');
      const j = await api({ action: 'admin_notice', on: $('#non').getAttribute('aria-pressed') === 'true', title: $('#nti').value.trim(), text: $('#nt').value.trim() });
      D.notice = j.notice; toast('Notice saved. The website shows it within a few minutes.');
    }
    else if ('signout' in ds) signOut();
    else if ('setpw' in ds) panel(pwPanel(false));
    else if (ds.dev) { dev = ds.dev; render(); }
    else if ('install' in ds) install();
    else if ('hidebanner' in ds) { installed = true; try { localStorage.setItem('aurora_shop_banner', 'hidden'); } catch (e2) {} render(); }
    else if (ds.copy) { try { await navigator.clipboard.writeText(ds.copy); toast('Link copied'); } catch (e2) { toast(ds.copy); } }
  } catch (err) { console.warn(err); } finally { if (!$('#busy').hidden && !pickBusy) busy(''); }
});
function upd(o) {
  if (!o) return;
  const i = D.orders.findIndex(x => x.no === o.no); if (i >= 0) D.orders[i] = o;
  render();
  if ($('#sheet').classList.contains('open') && $('#st') && $('#st').dataset.no === o.no) { const keep = ['#opic', '#olinks'].filter(x => $(x)).map(x => [x, $(x).innerHTML]); panel(orderPanel(o.no)); keep.forEach(([x, h]) => { $(x).innerHTML = h; }); }
}
async function install() {
  if (deferredInstall) {
    deferredInstall.prompt();
    const r = await deferredInstall.userChoice; deferredInstall = null;
    if (r.outcome === 'accepted') { installed = true; toast('Installed. Look for the Aurora icon.'); render(); }
    return;
  }
  if (isIOS) { dev = 'ios'; go('more'); toast('Follow the 3 steps under "Put the app on your phone"'); return; }
  go('more'); toast('Use the browser menu ⋮ then "Add to Home screen" or "Install"');
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
window.addEventListener('appinstalled', () => { installed = true; render(); });

// Group names: keep the draft up to date while typing, without redrawing the screen.
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset && t.dataset.gname != null) {
    gdraftNow()[+t.dataset.gname].name = t.value.replace(/[|,]+/g, ' ');
    const b = $('[data-gsave]'); if (b) b.disabled = false;
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'gnew') { e.preventDefault(); const b = $('[data-gadd]'); if (b) b.click(); } });
document.addEventListener('change', async e => {
  const t = e.target;
  try {
    if (t.id === 'st') { busy('Saving…'); const j = await api({ action: 'admin_order', no: t.dataset.no, status: t.value }); upd(j.order); toast('Status saved: ' + t.value); }
    else if (t.id === 'showtest') { showTest = t.checked; render(); }
    else if (t.name === 'area' && $('#ggrp')) {
      const f = $('#gf'), areas = [...f.querySelectorAll('[name=area]:checked')].map(x => x.value), chosen = [...f.querySelectorAll('[name=grp]:checked')].map(x => x.value);
      $('#ggrp').innerHTML = groupPick(areas, chosen);
    }

    else if (t.id === 'gp' && t.files[0]) {
      const f = t.files[0], v = /^video\//.test(f.type), pv = $('#gpv');
      if (pick && pick.url) URL.revokeObjectURL(pick.url);
      pick = { kind: v ? 'video' : 'image', file: f, url: URL.createObjectURL(f) };
      pv.innerHTML = v ? `<video src="${pick.url}" muted playsinline loop autoplay></video>` : `<img src="${pick.url}" alt="">`;
      if (v) { const vid = pv.querySelector('video'); vid.onloadedmetadata = () => { if (vid.duration > 31) { toast('That video is ' + Math.round(vid.duration) + ' seconds. Please use one of 30 seconds or less.'); pv.innerHTML = 'Tap to take or choose a photo or a short video'; pick = null; } }; }
    }
    else if (t.dataset.size != null || t.dataset.del != null) {
      const p = Number(t.value); if (!(p >= 0)) { toast('Please type a price'); return; }
      if (t.dataset.size != null) D.sizes[+t.dataset.size].price = p; else D.delivery[+t.dataset.del].price = p;
      busy('Saving…');
      const j = await api({ action: 'admin_prices', sizes: D.sizes, delivery: D.delivery }); D = j; toast('Price saved. The website uses it at once.');
    }
  } catch (err) { console.warn(err); } finally { busy(''); }
});

let pickBusy = false;
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'gf') {
    const id = f.dataset.id, areas = [...f.querySelectorAll('[name=area]:checked')].map(x => x.value);
    if (!$('#gn').value.trim()) { toast('Please give the item a name'); return; }
    if (!areas.length) { toast('Tick at least one place to show it'); return; }
    if (!id && !pick) { toast('Please add a photo or a short video'); return; }
    const o = { action: 'admin_item_save', item: { id, name: $('#gn').value.trim(), price: $('#gpr').value.trim(), desc: $('#gd').value.trim(), badge: $('#gb').value.trim(), areas,
      groups: [...new Set([...f.querySelectorAll('[name=grp]:checked')].map(x => x.value))], show: $('#gs').getAttribute('aria-pressed') === 'true' } };
    pickBusy = true;
    try {
      if (pick && pick.kind === 'image') { busy('Getting the photo ready…'); o.photo = { b64: await blobB64(await shrinkPhoto(pick.file)), type: 'image/jpeg' }; }
      if (pick && pick.kind === 'video') {
        busy('Getting the video ready… Keep this screen open.');
        const r = await shrinkVideo(pick.file, (a, b) => busy('Getting the video ready: ' + Math.round(a) + ' of ' + Math.round(b) + ' seconds. Keep this screen open.'));
        o.photo = { b64: await blobB64(r.poster), type: 'image/jpeg' };
        o.video = { b64: await blobB64(r.video), type: r.video.type || 'video/mp4' };
      }
      if ($('#novid') && $('#novid').checked && !(pick && pick.kind === 'video')) o.removeVideo = true;
      busy(o.video ? 'Uploading the video…' : 'Saving…');
      const j = await api(o);
      D.items = j.items; close(); icat = areas.includes('school') ? 'school' : 'all'; igrp = ''; go('items');
      toast(id ? 'Saved. The website shows it within a few minutes.' : areas.includes('main') ? 'Added. It is now first on the main page.' : 'Added to ' + areas.filter(a => AREAS[a]).map(a => AREAS[a]).join(', '));
    } catch (err) { toast(err.message); } finally { pickBusy = false; busy(''); }
  }
  if (f.id === 'pf') {
    if ($('#pw1').value !== $('#pw2').value) { toast('The two passwords are not the same'); return; }
    try { busy('Saving…'); await api({ action: 'set_password', password: $('#pw1').value }); close(); toast('Password saved. Next time, sign in with your email and password.'); }
    catch (err) {} finally { busy(''); }
    return;
  }
  if (f.id === 'df') {
    const i = f.dataset.i === '' ? null : +f.dataset.i;
    const d = { code: $('#dc').value.trim().toUpperCase(), type: $('#dty').value, amount: Number($('#da').value) || 0, min: Number($('#dmin').value) || 0, end: $('#de').value, max: Number($('#dm').value) || 0,
      once: $('#do').getAttribute('aria-pressed') === 'true', active: $('#don').getAttribute('aria-pressed') === 'true', note: $('#dn').value.trim(),
      sizes: [...f.querySelectorAll('[name=dsz]:checked')].map(x => x.value).join(', '), start: i != null ? D.discounts[i].start : '' };
    try {
      busy('Saving…');
      const j = await api({ action: 'admin_disc_save', orig: i != null ? D.discounts[i].code : '', d });
      D.discounts = j.discounts; close(); render(); toast(i != null ? 'Code saved' : 'Code created');
    } catch (err) {} finally { busy(''); }
  }
});
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet' && !pickBusy) close(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pickBusy) close(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/shop/sw.js', { scope: '/shop/' }).catch(() => {});
window.AuroraShop = { get D() { return D; }, api, toast, busy, render, go, panel, close, sure, isTest, st };   // for school.js, costing.js and orderbook.js
if (location.hash === '#school') tab = 'school';   // the link in the quote email
if (token) load(true); else showLogin();
})();

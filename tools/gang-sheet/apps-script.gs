/**
 * Aurora Studios: UV DTF gang sheet orders.
 *
 * Paste this into the Google Sheet's Extensions > Apps Script editor
 * (see SETUP.md). It does two jobs for the website's gang sheet page:
 *   GET  ?action=config  -> sends the sizes, prices and settings from the "Sizes" and "Settings" tabs
 *   POST (an order)      -> saves the print file, the customer's designs and the layout to Google Drive,
 *                           adds a row to the "Orders" tab and emails the shop.
 * Edit prices in the Sheet, never here: the website picks them up straight away.
 */

const SHOP_EMAIL = 'aurorastudios74@gmail.com';
const DRIVE_FOLDER = 'Aurora gang sheet orders';
// Leave empty when the script is opened from the Sheet (Extensions > Apps Script).
// For a separate script project, paste the Sheet's id (the long part of its link).
const SHEET_ID = '';
function ss_() { return SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet(); }

/* Run this once from the editor (select "setup" and press Run) to create the tabs. */
function setup() {
  const ss = ss_();
  tab_(ss, 'Sizes', [
    ['Size name', 'Width (cm)', 'Height (cm)', 'Price (R)', 'Show on website (yes/no)'],
    ['A4', 21, 29.7, 93, 'yes'],
    ['A3', 29.7, 42, 170, 'yes'],
    ['Half metre', 30, 50, 205, 'yes'],
    ['1 metre', 30, 100, 325, 'yes']
  ]);
  tab_(ss, 'Settings', [
    ['Setting', 'Value', 'What it does'],
    ['gap_mm', 1, 'Starting space (mm) between designs; customers can change it in the builder'],
    ['margin_mm', 5, 'Empty border (mm) around the edge of the sheet'],
    ['min_dpi', 300, 'Warn the customer when a design is below this DPI at its printed size'],
    ['print_dpi', 300, 'Resolution of the print file'],
    ['max_sheets', 20, 'Most copies of one sheet a customer can order'],
    ['delivery_options', 'Collect in SW5, Vanderbijlpark|Pretoria collection, Garsfontein (monthly)|PUDO locker to locker (anywhere in SA)=65|PUDO to your door (anywhere in SA)=79', 'Choices in the delivery list, separated by |. Put a price after = to add it to the total (e.g. PUDO locker to locker=59)'],
    ['note', '', 'Optional short note shown under the price (e.g. a special or a holiday cut-off)']
  ]);
  tab_(ss, 'Orders', [
    ['Order', 'Date', 'Name', 'WhatsApp', 'Email', 'Delivery', 'Sheet', 'Number of sheets', 'Total (R)', 'To pay (R)', 'Designs', 'Notes', 'Files', 'Status', 'Delivery cost (R)', 'Account']
  ]);
  accountTabs_(ss);
  discountTab_(ss);
  folder_();
}

function tab_(ss, name, rows) {
  let sh = ss.getSheetByName(name);
  if (sh) return sh;
  sh = ss.insertSheet(name);
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sh.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.autoResizeColumns(1, rows[0].length);
  return sh;
}

function folder_() {
  const it = DriveApp.getFoldersByName(DRIVE_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(DRIVE_FOLDER);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function config_() {
  const ss = ss_();
  const sizes = ss.getSheetByName('Sizes').getDataRange().getValues().slice(1)
    .filter(r => r[0] !== '' && String(r[4]).trim().toLowerCase() !== 'no')
    .map(r => ({ name: String(r[0]), width_cm: Number(r[1]), height_cm: Number(r[2]), price: Number(r[3]) }))
    .filter(s => s.width_cm > 0 && s.height_cm > 0 && s.price >= 0);
  const settings = {};
  ss.getSheetByName('Settings').getDataRange().getValues().slice(1).forEach(r => { if (r[0]) settings[String(r[0]).trim()] = r[1]; });
  settings.pay_mode = payMode_(false); // off | eft | live (from Script Properties; not a secret)
  return { sizes, settings };
}

function doGet(e) {
  const a = e && e.parameter && e.parameter.action;
  if (a === 'lockers') {
    try { return json_({ ok: true, lockers: lockers_(e.parameter.refresh === '1') }); }
    catch (err) { console.warn(err); return json_({ ok: false, error: 'Locker list not available right now.' }); }
  }
  return json_(config_());
}

/* ---------------- PUDO lockers ----------------
   The builder's locker search. The PUDO API key stays here (Script Properties > PUDO_API_KEY),
   never in the web page: it can also book shipments on the shop's account.
   The list is cached for 6 hours, with a copy in Drive in case PUDO is down. */
const PUDO_LOCKERS_URL = 'https://api.portal.thecourierguy.co.za/pickup-points?type=locker';
function lockers_(refresh) {
  const cache = CacheService.getScriptCache();
  if (!refresh) {
    const n = Number(cache.get('lk_n') || 0);
    if (n) {
      const parts = cache.getAll(Array.from({ length: n }, (_, i) => 'lk_' + i));
      const txt = Array.from({ length: n }, (_, i) => parts['lk_' + i] || '').join('');
      try { if (Object.keys(parts).length === n) return JSON.parse(txt); } catch (err) {}
    }
  }
  let list;
  try { list = fetchLockers_(); }
  catch (err) {
    console.warn('PUDO lockers: ' + err);
    const f = folder_().getFilesByName('pudo-lockers.json');
    if (!f.hasNext()) throw err;
    return JSON.parse(f.next().getBlob().getDataAsString());   // last good copy
  }
  const txt = JSON.stringify(list), size = 90000, pieces = {};
  for (let i = 0; i * size < txt.length; i++) pieces['lk_' + i] = txt.slice(i * size, (i + 1) * size);
  try { cache.putAll(pieces, 21600); cache.put('lk_n', String(Object.keys(pieces).length), 21600); } catch (err) { console.warn(err); }
  const dir = folder_(), old = dir.getFilesByName('pudo-lockers.json');
  if (old.hasNext()) old.next().setContent(txt); else dir.createFile('pudo-lockers.json', txt, 'application/json');
  return list;
}

function fetchLockers_() {
  const key = String(props_().getProperty('PUDO_API_KEY') || '').trim();
  if (!key) throw new Error('PUDO_API_KEY is not set in Script Properties');
  // PUDO is now run by The Courier Guy: lockers come from its portal API (ShipLogic), key as a Bearer token.
  const r = UrlFetchApp.fetch(PUDO_LOCKERS_URL, { headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('PUDO answered ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  const raw = JSON.parse(r.getContentText()).pickup_points || [];
  // Keep only what the search needs: code, name, address, town, where to find it, lat, lng.
  return raw.filter(p => !p.type || p.type === 'locker').map(p => {
    const ad = p.address || {};
    // street_address often repeats the suburb, town and code already: keep each part once.
    const seen = {}, street = [ad.street_address, ad.local_area, ad.city, ad.code].join(',').split(',')
      .map(x => x.trim().replace(/^0+\s+/, '')).filter(x => x && !/^south africa$/i.test(x))
      .filter(x => { const k = x.toLowerCase().replace(/[^a-z0-9]/g, ''); return seen[k] ? false : (seen[k] = true); }).join(', ');
    return {
      c: String(p.pickup_point_id || ''),
      n: String(p.name || '').trim(),
      a: street || String(ad.entered_address || '').replace(/,?\s*South Africa\s*$/i, ''),
      t: String(ad.city || '').trim(),
      k: '',
      d: String(p.description || '').trim().slice(0, 90),
      y: Math.round(Number(p.lat) * 1e5) / 1e5,
      x: Math.round(Number(p.lng) * 1e5) / 1e5
    };
  }).filter(l => l.c && l.n && isFinite(l.y) && isFinite(l.x) && l.y !== 0);
}

/* Run from the editor to check the PUDO key: logs how many lockers came back and the first one. */
function testPudoLockers() {
  const list = lockers_(true);
  console.log(list.length + ' lockers. First: ' + JSON.stringify(list[0]));
}

function doPost(e) {
  let o;
  try { o = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
  if (o.action === 'pay' || o.action === 'payfast_itn') {
    try {
      if (o.action === 'pay') return json_(pay_(o));
      const res = payfastItn_(o);
      console.log('Payfast notice ' + (String(o.body || '').match(/m_payment_id=([^&]*)/) || [])[1] + ': ' + JSON.stringify(res));
      return json_(res);
    }
    catch (err) { console.warn(err); return json_({ ok: false, error: o.action === 'pay' ? 'Sorry, something went wrong. Please try again or WhatsApp us.' : String(err.message || err) }); }
  }
  if (o.action && o.action !== 'order') {
    try { return json_(account_(o)); }
    catch (err) { return json_({ ok: false, error: err.message || 'Sorry, something went wrong. Please try again.' }); }
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const c = o.customer || {};
    const acct = o.token ? who_(o.token) : null;   // signed-in customer (optional)
    if (!c.name || !c.phone) return json_({ ok: false, error: 'Please add your name and WhatsApp number.' });

    // Never trust the price sent by the browser: look it up in the Sizes tab.
    const size = config_().sizes.find(s => s.name === (o.sheet && o.sheet.name));
    if (!size) return json_({ ok: false, error: 'That sheet size is no longer available. Please refresh the page.' });
    const max = Number(config_().settings.max_sheets) || 20;
    const qty = Math.min(max, Math.max(1, parseInt(o.qty, 10) || 1));
    const ship = deliveryFee_(config_().settings.delivery_options, c.delivery);
    const total = size.price * qty + ship, deposit = total;  // online orders are paid in full
    const where = (c.delivery || '') + (c.address ? ': ' + c.address : '');

    const ss = ss_();
    const orders = ss.getSheetByName('Orders');
    if (orders.getRange(1, 15).getValue() === '') orders.getRange(1, 15).setValue('Delivery cost (R)').setFontWeight('bold');
    if (orders.getRange(1, 16).getValue() === '') orders.getRange(1, 16).setValue('Account').setFontWeight('bold');
    const tz = Session.getScriptTimeZone();
    const no = (o.test ? 'TEST-' : '') + 'GS-' + Utilities.formatDate(new Date(), tz, 'yyMMdd') + '-' + String(orders.getLastRow()).padStart(3, '0');

    // Files: Drive / Aurora gang sheet orders / GS-.... Name
    const dir = folder_().createFolder(no + ' ' + String(c.name).slice(0, 40));
    const printName = no + ' PRINT ' + size.name + ' (' + Math.round(size.width_cm * 10) + 'x' + Math.round(size.height_cm * 10) + 'mm, ' + o.print.dpi + 'dpi).png';
    const printFile = dir.createFile(Utilities.newBlob(Utilities.base64Decode(o.print.b64), 'image/png', printName));
    const originals = dir.createFolder('Original designs');
    (o.designs || []).forEach((d, i) => {
      originals.createFile(Utilities.newBlob(Utilities.base64Decode(d.b64), d.type || 'image/png', (i + 1) + ' ' + d.name));
    });
    // A picture of the sheet as the customer saw it before sending (on grey = clear film).
    let preview = null;
    if (o.preview) {
      try {
        preview = Utilities.newBlob(Utilities.base64Decode(o.preview), 'image/jpeg', no + ' sheet preview (as the customer saw it).jpg');
        dir.createFile(preview);
      } catch (err) { console.warn('Preview: ' + err.message); preview = null; }
    }
    dir.createFile('layout.json', JSON.stringify({ order: no, sheet: size, qty: qty, designs: (o.designs || []).map(d => ({ id: d.id, name: d.name, px: d.px })), layout: o.layout }, null, 2), 'application/json');

    orders.appendRow([no, new Date(), c.name, "'" + c.phone, c.email || '', where, size.name, qty, total, deposit,
      (o.layout || []).length, c.notes || '', dir.getUrl(), o.test ? 'TEST (ignore)' : 'New', ship, acct ? acct.email : '']);

    // Every sent sheet is finished, so keep it in "My designs" to order again: under the signed-in
    // account, or else under the email typed on the order (the customer sees it when they sign in
    // with that email, which needs the emailed code).
    let savedId = '';
    const owner = acct ? acct.email : (validEmail_(normEmail_(c.email)) ? normEmail_(c.email) : '');
    if (owner) {
      try {
        touchAccount_(owner, { name: c.name, phone: c.phone, delivery: c.delivery, address: c.address || '', onlyIfNew: !acct });
        savedId = saveDesign_(owner, { title: o.title || (size.name + ' sheet, order ' + no), sheet: o.sheet, qty: qty, layout: o.layout,
          designs: (o.designs || []).filter(d => d.b64), thumb: o.thumb, order: no, designId: acct ? o.designId : '' });
      } catch (err) { console.warn('Could not save design for ' + owner + ': ' + err.message); }
    }

    const html =
      (o.test ? '<p style="color:#b45309"><b>TEST ORDER: sent from the test link. Do not print.</b></p>' : '') +
      '<p><b>New gang sheet order ' + no + '</b></p>' +
      '<p>' + esc_(c.name) + '<br>WhatsApp: ' + esc_(c.phone) + (c.email ? '<br>Email: ' + esc_(c.email) : '') +
      '<br>Delivery: ' + esc_(where) + (ship ? ' (R' + ship + ')' : '') + '</p>' +
      '<p>Sheet: ' + esc_(size.name) + ' (' + Math.round(size.width_cm * 10) + ' x ' + Math.round(size.height_cm * 10) + ' mm) x ' + qty +
      '<br>Total: R' + total + (ship ? ' (incl. R' + ship + ' delivery)' : '') + ' before any discount code &nbsp; Paid in full before printing' +
      '<br><small>A discount code is added at the checkout. You get a second email with the amount to pay when the customer chooses EFT.</small>' + '<br>Designs on sheet: ' + (o.layout || []).length + '</p>' +
      (c.notes ? '<p>Notes: ' + esc_(c.notes) + '</p>' : '') +
      (preview ? '<p><b>The sheet as the customer saw it</b> (grey = clear film):<br><img src="cid:sheet" alt="Sheet preview" style="max-width:360px;width:100%;border:1px solid #999;background:#cfcfcf"></p>' : '') +
      '<p>Customer confirmed: ' + ((c.confirmed || []).length >= 5 ? 'spelling, layout, quality, rights to use the designs, and no returns on custom prints' : esc_((c.confirmed || []).join(', ') || 'nothing')) + '</p>' +
      (o.originals_left_out ? '<p>Some original design files were too big to include; the print file is complete.</p>' : '') +
      '<p><a href="' + dir.getUrl() + '">Open the order folder</a> (print file, original designs and layout)<br>' +
      '<a href="' + printFile.getUrl() + '">Open the print file</a></p>' +
      '<p><a href="https://wa.me/' + waNumber_(c.phone) + '">WhatsApp the customer</a></p>' +
      (payMode_(o.test) !== 'off' ? '<p>Payment: the customer goes on to the checkout (' + (payMode_(o.test) === 'eft' ? 'direct EFT' : 'Payfast or direct EFT') +
        '). Payfast payments send you a "Paid" email; EFT customers email proof of payment with the order number as subject. ' +
        'Checkout link to send them if needed: ' + payLink_(no, SITE) + '</p>' : '');
    const mail = { to: SHOP_EMAIL, subject: String(c.name).trim() + ' - ' + no, htmlBody: html, replyTo: c.email || SHOP_EMAIL };
    if (preview) mail.inlineImages = { sheet: preview };
    MailApp.sendEmail(mail);

    // Checkout (Payfast or direct EFT), when switched on: the page goes on to the checkout link.
    let checkout = '';
    try { if (payMode_(o.test) !== 'off') checkout = payLink_(no, o.origin); } catch (err) { console.warn('Checkout: ' + err.message); }

    return json_({ ok: true, order: no, total: total, deposit: deposit, saved: savedId, savedFor: savedId ? owner : '', checkout });
  } catch (err) {
    return json_({ ok: false, error: 'Sorry, the order could not be saved (' + err.message + ').' });
  } finally {
    lock.releaseLock();
  }
}

// "PUDO locker to locker=59" -> 59 for that choice; choices without "=" are free.
function deliveryFee_(opts, chosen) {
  let fee = 0;
  String(opts || '').split('|').forEach(t => {
    const m = t.trim().match(/^(.*?)\s*=\s*R?\s*(\d+(?:[.,]\d+)?)\s*$/);
    if (m && m[1].trim() === String(chosen || '').trim()) fee = Math.round(parseFloat(m[2].replace(',', '.')));
  });
  return fee;
}

function esc_(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function waNumber_(p) { const d = String(p).replace(/\D/g, ''); return d.startsWith('0') ? '27' + d.slice(1) : d; }

/* ======================================================================
   CUSTOMER ACCOUNTS: sign in with an emailed code, keep designs to reuse.
   Tabs: "Accounts" (one row per customer), "Sessions" (who is signed in),
   "Designs" (saved gang sheets). Files: Drive / Aurora customer designs.
   Settings tab: keep_designs_months (default 6) = how long an unused design is kept.
   Run "setupCleanup" once from the editor to delete old designs every night.
   ====================================================================== */
const DESIGNS_FOLDER = 'Aurora customer designs';
const SESSION_DAYS = 90;          // how long a customer stays signed in on a device
const CODE_MINUTES = 15;          // how long an emailed code works
const MAX_DESIGNS = 30;           // most saved designs per customer

function accountTabs_(ss) {
  tab_(ss, 'Accounts', [['Email', 'Name', 'WhatsApp', 'Created', 'Last sign-in', 'Designs saved', 'Last delivery', 'Last address', 'Password (scrambled, do not edit)']]);
  const acc = ss.getSheetByName('Accounts');
  if (acc.getRange(1, 9).getValue() === '') acc.getRange(1, 9).setValue('Password (scrambled, do not edit)').setFontWeight('bold');
  tab_(ss, 'Sessions', [['Token (hashed)', 'Email', 'Expires']]);
  tab_(ss, 'Designs', [['Design', 'Email', 'Name', 'Saved', 'Last used', 'Sheet', 'Number of designs', 'Folder', 'Order', 'Preview (do not edit)', 'Sheet details (do not edit)']]);
  if (!ss.getSheetByName('Settings').getDataRange().getValues().some(r => r[0] === 'keep_designs_months'))
    ss.getSheetByName('Settings').appendRow(['keep_designs_months', 6, 'Months a saved customer design is kept after it was last used or ordered']);
}
function tabOf_(name) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) { accountTabs_(ss); sh = ss.getSheetByName(name); }
  return sh;
}
function sha_(t) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(t), Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function normEmail_(e) { return String(e || '').trim().toLowerCase(); }
function validEmail_(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); }
function rowOf_(sh, col, value) {
  const vals = sh.getRange(1, col, Math.max(1, sh.getLastRow()), 1).getValues();
  for (let i = 1; i < vals.length; i++) if (String(vals[i][0]) === String(value)) return i + 1;
  return 0;
}

/* Every account request comes here: { action, ... }. */
function account_(o) {
  switch (o.action) {
    case 'login_start': return loginStart_(o.email);
    case 'login_verify': return loginVerify_(o.email, o.code);
    case 'login_password': return loginPassword_(o.email, o.password);
  }
  const me = who_(o.token);
  if (!me) return { ok: false, signedOut: true, error: 'Please sign in again.' };
  switch (o.action) {
    case 'me': return { ok: true, account: me, designs: listDesigns_(me.email) };
    case 'logout': endSession_(o.token); return { ok: true };
    case 'profile': touchAccount_(me.email, { name: o.name, phone: o.phone }); return { ok: true };
    case 'set_password': return setPassword_(me.email, o.password);
    case 'save_design': {
      const lock = LockService.getScriptLock(); lock.waitLock(30000);
      try { return { ok: true, id: saveDesign_(me.email, o), designs: listDesigns_(me.email) }; } finally { lock.releaseLock(); }
    }
    case 'get_design': return getDesign_(me.email, o.id);
    case 'get_image': return getImage_(me.email, o.id, o.file);
    case 'delete_design': deleteDesign_(me.email, o.id); return { ok: true, designs: listDesigns_(me.email) };
    case 'rename_design': renameDesign_(me.email, o.id, o.title); return { ok: true, designs: listDesigns_(me.email) };
  }
  return { ok: false, error: 'Unknown request.' };
}

/* ---- sign in with a 6-digit code ---- */
function loginStart_(email) {
  email = normEmail_(email);
  if (!validEmail_(email)) return { ok: false, error: 'Please type a valid email address.' };
  const cache = CacheService.getScriptCache();
  const sent = Number(cache.get('sent:' + email) || 0);
  if (sent >= 5) return { ok: false, error: 'Too many codes sent to this email. Please try again in an hour.' };
  cache.put('sent:' + email, String(sent + 1), 3600);
  const code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put('code:' + email, JSON.stringify({ h: sha_(email + ':' + code), tries: 0 }), CODE_MINUTES * 60);
  MailApp.sendEmail({
    to: email, name: 'Aurora Studios',
    subject: code + ' is your Aurora Studios sign-in code',
    htmlBody: brandEmail_(
      '<p style="margin:0 0 6px">Hi,</p><p style="margin:0 0 14px">Here is your code to sign in to Aurora Studios:</p>' +
      '<div style="font:bold 34px/1 Georgia,serif;letter-spacing:8px;color:#7a1f2b;background:#f3e6cc;border-radius:10px;padding:16px 0;text-align:center">' + code + '</div>' +
      '<p style="margin:14px 0 0;font-size:14px;color:#6b4a36">It works for ' + CODE_MINUTES + ' minutes. If you didn\'t ask for it, you can ignore this email.</p>'),
    body: 'Your Aurora Studios sign-in code is ' + code + '. It works for ' + CODE_MINUTES + ' minutes.'
  });
  return { ok: true };
}
function loginVerify_(email, code) {
  email = normEmail_(email);
  const cache = CacheService.getScriptCache();
  const raw = cache.get('code:' + email);
  if (!raw) return { ok: false, error: 'That code has expired. Please ask for a new one.' };
  const rec = JSON.parse(raw);
  if (rec.h !== sha_(email + ':' + String(code || '').replace(/\D/g, ''))) {
    rec.tries++;
    if (rec.tries >= 5) { cache.remove('code:' + email); return { ok: false, error: 'Too many wrong tries. Please ask for a new code.' }; }
    cache.put('code:' + email, JSON.stringify(rec), CODE_MINUTES * 60);
    return { ok: false, error: 'That code is not right. Please check the email and try again.' };
  }
  cache.remove('code:' + email);
  return startSession_(email);
}
function startSession_(email) {
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    tabOf_('Sessions').appendRow([sha_(token), email, new Date(Date.now() + SESSION_DAYS * 864e5)]);
    touchAccount_(email, { login: true });
  } finally { lock.releaseLock(); }
  const me = who_(token);
  return { ok: true, token: token, account: me, designs: listDesigns_(email) };
}

/* ---- optional password (customers can still sign in with an emailed code) ---- */
function pwHash_(salt, pw) {
  let h = salt + ':' + pw;
  for (let i = 0; i < 300; i++) h = sha_(salt + h);   // slow it down a little
  return h;
}
function setPassword_(email, pw) {
  pw = String(pw || '');
  if (pw.length < 6) return { ok: false, error: 'Please use at least 6 characters.' };
  if (pw.length > 100) return { ok: false, error: 'That password is too long.' };
  const sh = tabOf_('Accounts'), r = rowOf_(sh, 1, email);
  if (!r) return { ok: false, error: 'Please sign in again.' };
  const salt = Utilities.getUuid().replace(/-/g, '');
  sh.getRange(r, 9).setValue(salt + '$' + pwHash_(salt, pw));
  return { ok: true };
}
function loginPassword_(email, pw) {
  email = normEmail_(email);
  if (!validEmail_(email)) return { ok: false, error: 'Please type a valid email address.' };
  const cache = CacheService.getScriptCache(), key = 'pwtries:' + email;
  const tries = Number(cache.get(key) || 0);
  if (tries >= 5) return { ok: false, error: 'Too many wrong passwords. Please wait 15 minutes, or sign in with an emailed code instead.' };
  const sh = tabOf_('Accounts'), r = rowOf_(sh, 1, email);
  const stored = r ? String(sh.getRange(r, 9).getValue() || '') : '';
  const [salt, hash] = stored.split('$');
  if (!salt || !hash || pwHash_(salt, String(pw || '')) !== hash) {
    cache.put(key, String(tries + 1), 900);
    return { ok: false, error: 'That email and password don\'t match. If you haven\'t set a password yet, or forgot it, tap "Email me a code" instead.' };
  }
  cache.remove(key);
  return startSession_(email);
}
/* token -> { email, name, phone } or null */
function who_(token) {
  if (!token) return null;
  const h = sha_(token);
  const cache = CacheService.getScriptCache();
  let email = cache.get('tok:' + h);
  if (!email) {
    const rows = tabOf_('Sessions').getDataRange().getValues();
    const r = rows.find((x, i) => i && x[0] === h && new Date(x[2]) > new Date());
    if (!r) return null;
    email = r[1];
    cache.put('tok:' + h, email, 21600);
  }
  const acc = tabOf_('Accounts').getDataRange().getValues().find((x, i) => i && x[0] === email);
  return { email: email, name: acc ? String(acc[1]) : '', phone: acc ? String(acc[2]).replace(/^'/, '') : '',
    delivery: acc ? String(acc[6] || '') : '', address: acc ? String(acc[7] || '') : '', hasPassword: !!(acc && acc[8]) };
}
function endSession_(token) {
  const h = sha_(token), sh = tabOf_('Sessions'), r = rowOf_(sh, 1, h);
  if (r) sh.deleteRow(r);
  CacheService.getScriptCache().remove('tok:' + h);
}
function touchAccount_(email, info) {
  const sh = tabOf_('Accounts'); let r = rowOf_(sh, 1, email);
  if (!r) { sh.appendRow([email, '', '', new Date(), '', 0]); r = sh.getLastRow(); }
  else if (info.onlyIfNew) return;   // a guest order can't change an existing customer's details
  if (info.name) sh.getRange(r, 2).setValue(String(info.name).slice(0, 80));
  if (info.phone) sh.getRange(r, 3).setValue("'" + String(info.phone).slice(0, 30));
  if (info.login) sh.getRange(r, 5).setValue(new Date());
  if (info.delivery) sh.getRange(r, 7, 1, 2).setValues([[String(info.delivery).slice(0, 120), String(info.address || '').slice(0, 200)]]);
}

/* ---- saved designs ---- */
function designsFolder_() {
  const it = DriveApp.getFoldersByName(DESIGNS_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(DESIGNS_FOLDER);
}
function customerFolder_(email) {
  const root = designsFolder_(), it = root.getFoldersByName(email);
  return it.hasNext() ? it.next() : root.createFolder(email);
}
function listDesigns_(email) {
  const keep = keepMonths_();
  return tabOf_('Designs').getDataRange().getValues().slice(1).filter(r => r[1] === email)
    .map(r => {
      const info = JSON.parse(r[10] || '{}');
      const last = new Date(r[4]);
      const until = new Date(last); until.setMonth(until.getMonth() + keep);
      return { id: r[0], title: String(r[2]), saved: new Date(r[3]).toISOString(), used: last.toISOString(), keepUntil: until.toISOString(),
        sheet: String(r[5]), count: Number(r[6]) || 0, order: String(r[8] || ''), thumb: String(r[9] || ''), qty: info.qty || 1 };
    })
    .sort((a, b) => b.used.localeCompare(a.used));
}
function keepMonths_() {
  const v = Number(config_().settings.keep_designs_months);
  return v > 0 ? v : 6;
}
/* d: { title, sheet:{name,...}, qty, layout:[...], designs:[{id,name,type,px,b64}], thumb, order, designId } */
function saveDesign_(email, d) {
  const sh = tabOf_('Designs');
  const layout = (d.layout || []).filter(l => l && l.design);
  if (!layout.length) throw new Error('This sheet is empty.');
  let id = d.designId && rowOf_(sh, 1, d.designId) && sh.getRange(rowOf_(sh, 1, d.designId), 2).getValue() === email ? d.designId : '';
  // A design re-saved from "My designs" replaces the old copy; otherwise it is new.
  if (!id) {
    const count = sh.getDataRange().getValues().filter((r, i) => i && r[1] === email).length;
    if (count >= MAX_DESIGNS) throw new Error('You have ' + MAX_DESIGNS + ' saved designs. Please delete one in My designs first.');
    id = 'D' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyMMddHHmmss') + Math.floor(Math.random() * 90 + 10);
  }
  const row = rowOf_(sh, 1, id);
  const used = new Set(layout.map(l => l.design));
  if ([...used].some(k => !(d.designs || []).some(x => x.id === k && (x.b64 || (x.file && row)))))
    throw new Error('Some images were missing. Please try again.');
  const dir = row ? DriveApp.getFolderById(sh.getRange(row, 8).getValue()) : customerFolder_(email).createFolder(id);
  const files = {};
  (d.designs || []).forEach(x => {
    if (!used.has(x.id) || files[x.id]) return;
    const meta = { name: String(x.name || 'design').slice(0, 80), type: x.type || 'image/png', px: x.px };
    if (x.b64) {
      const f = dir.createFile(Utilities.newBlob(Utilities.base64Decode(x.b64), meta.type, meta.name));
      files[x.id] = Object.assign(meta, { file: f.getId() });
    } else if (x.file && row) {
      // an image that was already saved in this design and hasn't changed
      const f = DriveApp.getFileById(x.file), p = f.getParents();
      if (p.hasNext() && p.next().getId() === dir.getId()) files[x.id] = Object.assign(meta, { file: x.file });
    }
  });
  if (Object.keys(files).length < used.size) throw new Error('Some images were missing. Please try again.');
  // tidy up: drop images this design no longer uses, and the old layout
  const keep = new Set(Object.keys(files).map(k => files[k].file));
  const it = dir.getFiles();
  while (it.hasNext()) { const f = it.next(); if (!keep.has(f.getId())) f.setTrashed(true); }
  const info = { sheet: d.sheet, qty: d.qty || 1, layout: layout, images: files };
  dir.createFile('layout.json', JSON.stringify(info), 'application/json');
  const thumb = String(d.thumb || '').length < 45000 ? String(d.thumb || '') : '';
  const title = String(d.title || 'My gang sheet').slice(0, 80);
  const sheetName = String((d.sheet && d.sheet.name) || '');
  const now = new Date();
  const small = JSON.stringify({ qty: info.qty });
  if (row) {
    sh.getRange(row, 3, 1, 9).setValues([[title, sh.getRange(row, 4).getValue(), now, sheetName, layout.length, dir.getId(), d.order || sh.getRange(row, 9).getValue(), thumb, small]]);
  } else {
    sh.appendRow([id, email, title, now, now, sheetName, layout.length, dir.getId(), d.order || '', thumb, small]);
    const acc = tabOf_('Accounts'), ar = rowOf_(acc, 1, email);
    if (ar) acc.getRange(ar, 6).setValue(Number(acc.getRange(ar, 6).getValue() || 0) + 1);
  }
  return id;
}
function designRow_(email, id) {
  const sh = tabOf_('Designs'), r = rowOf_(sh, 1, id);
  if (!r || sh.getRange(r, 2).getValue() !== email) throw new Error('That design was not found.');
  return { sh: sh, r: r };
}
function getDesign_(email, id) {
  const { sh, r } = designRow_(email, id);
  sh.getRange(r, 5).setValue(new Date());   // opening it counts as using it
  const dir = DriveApp.getFolderById(sh.getRange(r, 8).getValue());
  const f = dir.getFilesByName('layout.json');
  if (!f.hasNext()) throw new Error('That design could not be opened.');
  const info = JSON.parse(f.next().getBlob().getDataAsString());
  return { ok: true, id: id, title: String(sh.getRange(r, 3).getValue()), sheet: info.sheet, qty: info.qty, layout: info.layout, images: info.images };
}
function getImage_(email, id, fileId) {
  const { sh, r } = designRow_(email, id);
  const file = DriveApp.getFileById(fileId);
  const parents = file.getParents();
  if (!parents.hasNext() || parents.next().getId() !== sh.getRange(r, 8).getValue()) throw new Error('That image was not found.');
  const b = file.getBlob();
  return { ok: true, type: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()) };
}
function deleteDesign_(email, id) {
  const { sh, r } = designRow_(email, id);
  try { DriveApp.getFolderById(sh.getRange(r, 8).getValue()).setTrashed(true); } catch (e) {}
  sh.deleteRow(r);
}
function renameDesign_(email, id, title) {
  const { sh, r } = designRow_(email, id);
  sh.getRange(r, 3).setValue(String(title || 'My gang sheet').slice(0, 80));
}

/* Nightly clean-up: designs not used for keep_designs_months, and expired sign-ins. */
function cleanupOldDesigns() {
  const months = keepMonths_(), cut = new Date(); cut.setMonth(cut.getMonth() - months);
  const sh = tabOf_('Designs'), rows = sh.getDataRange().getValues();
  for (let i = rows.length - 1; i >= 1; i--) {
    if (new Date(rows[i][4]) < cut) {
      try { DriveApp.getFolderById(rows[i][7]).setTrashed(true); } catch (e) {}
      sh.deleteRow(i + 1);
    }
  }
  const ses = tabOf_('Sessions'), srows = ses.getDataRange().getValues();
  for (let i = srows.length - 1; i >= 1; i--) if (new Date(srows[i][2]) < new Date()) ses.deleteRow(i + 1);
}
/* Run once from the editor: runs cleanupOldDesigns every night at about 2 am. */
function setupCleanup() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'cleanupOldDesigns').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('cleanupOldDesigns').timeBased().everyDays(1).atHour(2).create();
  accountTabs_(ss_());
}

/* ---- branded customer email: logo, the message, UV DTF prices, what we do ---- */
const SITE = 'https://aurorastudiosvaal.co.za';
function brandEmail_(inner) {
  const cfg = config_();
  const ink = '#3b2418', wine = '#7a1f2b', soft = '#6b4a36';
  const fees = String(cfg.settings.delivery_options || '').split('|').map(t => (t.match(/=\s*R?\s*(\d+)/) || [])[1]).filter(Boolean).map(Number);
  const rows = cfg.sizes.map(z =>
    '<tr><td style="padding:6px 0;border-bottom:1px solid #ead9b8">' + esc_(z.name) + '</td>' +
    '<td style="padding:6px 8px;border-bottom:1px solid #ead9b8;color:' + soft + ';font-size:13px">' + Math.round(z.width_cm * 10) + ' &times; ' + Math.round(z.height_cm * 10) + ' mm</td>' +
    '<td style="padding:6px 0;border-bottom:1px solid #ead9b8;text-align:right;font-weight:bold;color:' + wine + '">R' + z.price + '</td></tr>').join('');
  const svc = [['uv-dtf', 'UV DTF', '/uv-dtf-printing/'], ['sublimation', 'Sublimation', '/sublimation-printing/'], ['laser', 'Laser engraving', '/laser-engraving/'],
    ['vinyl', 'Vinyl', '/vinyl-decals/'], ['3d-printing', '3D printing', '/3d-printing/']].map(x =>
    '<td align="center" valign="top" style="width:20%;padding:4px 2px"><a href="' + SITE + x[2] + '" style="color:' + ink + ';text-decoration:none">' +
    '<img src="' + SITE + '/img/email/' + x[0] + '.jpg" width="56" height="56" alt="" style="display:block;margin:0 auto 4px;border:0">' +
    '<span style="font-size:11px;line-height:1.2">' + x[1] + '</span></a></td>').join('');
  const btn = (href, text, bg) => '<a href="' + href + '" style="display:inline-block;background:' + bg + ';color:#fff8ec;text-decoration:none;font-weight:bold;padding:11px 20px;border-radius:999px;font-size:15px">' + text + '</a>';
  return '<div style="background:#5d3a22;padding:20px 10px;font-family:Georgia,\'Times New Roman\',serif;color:' + ink + '">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#fffaf1;border-radius:14px">' +
    '<tr><td align="center" style="padding:22px 24px 4px"><a href="' + SITE + '"><img src="' + SITE + '/img/email/logo.jpg" width="120" height="120" alt="Aurora Studios" style="display:block;border:0;border-radius:50%"></a>' +
    '<div style="font-size:13px;color:' + soft + ';margin-top:6px">Personalised gifts, made with love in Vanderbijlpark</div></td></tr>' +
    '<tr><td style="padding:18px 28px 8px;font-size:16px;line-height:1.5">' + inner + '</td></tr>' +
    '<tr><td style="padding:18px 28px 6px"><div style="border-top:2px solid #ead9b8;padding-top:18px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td valign="top" style="width:84px"><img src="' + SITE + '/img/email/uv-dtf.jpg" width="72" height="72" alt="" style="display:block;border:0"></td>' +
    '<td valign="top"><div style="font-size:19px;font-weight:bold;color:' + wine + '">UV DTF prints: build your own gang sheet</div>' +
    '<div style="font-size:14px;line-height:1.5;margin-top:4px">Bright, full-colour transfers for glasses, tumblers, mugs, bottles, wood, acrylic and more. No heat press needed: just peel, press and smooth down.</div></td></tr></table>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;font-size:15px">' + rows + '</table>' +
    '<ul style="margin:10px 0 0;padding-left:18px;font-size:13px;line-height:1.6;color:' + soft + '">' +
    '<li>Upload your designs and arrange them on the sheet yourself. You see the price as you go.</li>' +
    '<li>Best results: PNG at 300 DPI with a transparent background.</li>' +
    '<li>Collect free in SW5, Vanderbijlpark' + (fees.length ? ', or PUDO delivery anywhere in South Africa from R' + Math.min.apply(null, fees) : '') + '.</li>' +
    '<li>Care: hand wash only. Not dishwasher or microwave safe.</li></ul>' +
    '<div style="text-align:center;margin:16px 0 4px">' + btn(SITE + '/uv-dtf-printing/gang-sheet/', 'Build your gang sheet', wine) + '</div></div></td></tr>' +
    '<tr><td style="padding:14px 20px 6px"><div style="border-top:2px solid #ead9b8;padding-top:14px;text-align:center;font-size:17px;font-weight:bold;color:' + wine + '">What we do</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px"><tr>' + svc + '</tr></table>' +
    '<div style="text-align:center;font-size:13px;color:' + soft + ';margin-top:6px">Mugs, tumblers, ornaments, wooden gift boxes, decals, 3D prints and more. We can personalise almost anything.</div></td></tr>' +
    '<tr><td align="center" style="padding:16px 24px 22px">' + btn('https://wa.me/27849882977', 'WhatsApp us: 084 988 2977', '#1f8a4c') +
    '<div style="font-size:12px;color:' + soft + ';margin-top:12px;line-height:1.6">Michelle Bryant &middot; SW5, Vanderbijlpark<br>' +
    '<a href="' + SITE + '" style="color:' + soft + '">aurorastudiosvaal.co.za</a> &middot; <a href="mailto:' + SHOP_EMAIL + '" style="color:' + soft + '">' + SHOP_EMAIL + '</a></div></td></tr>' +
    '</table></div>';
}

/* ======================================================================
 * Checkout: pay online with Payfast, or by direct EFT (bank transfer)
 * Settings live in Project Settings > Script Properties (never in the Sheet,
 * because the Settings tab is sent to the website):
 *   PAY_MODE   off  = no checkout, orders work as before (WhatsApp for payment details)
 *              eft  = checkout page with direct EFT only
 *              live = checkout page with Payfast and direct EFT
 *   PF_MERCHANT_ID, PF_MERCHANT_KEY, PF_PASSPHRASE  (Payfast > Settings > Developer settings)
 * TEST orders (the ?test=1 link and preview copies) always get the checkout, paid in the
 * Payfast sandbox with its public test account (no real money).
 * Payfast reports a payment to the website's Netlify function /.netlify/functions/payfast-itn,
 * which passes it on here (action "payfast_itn"): we check the signature, ask Payfast to confirm,
 * check the amount and mark the order Paid.
 * ====================================================================== */
const BANK = { holder: 'M Bryant', bank: 'Capitec', account: '2010882004', branch: '470010' };
// Payfast's public sandbox account. Its passphrase isn't published, so sandbox payments go unsigned and their
// notices are trusted only after Payfast's own server check (step 2 below) and the amount check.
const PF_SANDBOX = { id: '10000100', key: '46f0cd694581a', pass: '', host: 'sandbox.payfast.co.za', unsigned: true };
const PAY_ORIGINS = /^https:\/\/((www\.)?aurorastudiosvaal\.co\.za|([a-z0-9-]+--)?aurorastudiosgifts\.netlify\.app)$/;
const OC = { no: 1, name: 3, phone: 4, email: 5, where: 6, sheet: 7, qty: 8, total: 9, toPay: 10, status: 14, ship: 15, method: 17, paid: 18, payId: 19, paidAt: 20, code: 21, disc: 22 };

function props_() { return PropertiesService.getScriptProperties(); }
function prop_(k) { return String(props_().getProperty(k) || '').trim(); }
function payMode_(test) {
  if (test) return 'test';
  const m = prop_('PAY_MODE').toLowerCase();
  return m === 'live' || m === 'eft' ? m : 'off';
}
function pfAccount_(test) {
  if (test) return PF_SANDBOX;
  if (payMode_(false) !== 'live') return null;
  const a = { id: prop_('PF_MERCHANT_ID'), key: prop_('PF_MERCHANT_KEY'), pass: prop_('PF_PASSPHRASE'), host: 'www.payfast.co.za' };
  return a.id && a.key ? a : null;
}
// PHP urlencode(), which is what Payfast's signature uses.
function pfEnc_(v) {
  return encodeURIComponent(String(v)).replace(/[!'()*~]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%20/g, '+');
}
function md5_(t) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, t, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function pfSign_(pairs, pass, skipEmpty) {
  let s = pairs.filter(p => !skipEmpty || String(p[1]).trim() !== '').map(p => p[0] + '=' + pfEnc_(String(p[1]).trim())).join('&');
  if (pass) s += '&passphrase=' + pfEnc_(pass);
  return md5_(s);
}
// Short key in the checkout link, so an order number alone can't be used to look up an order.
function payKey_(no) {
  let salt = prop_('PAY_SALT');
  if (!salt) { salt = Utilities.getUuid(); props_().setProperty('PAY_SALT', salt); }
  return sha_(salt + '|' + no).slice(0, 12);
}
function payLink_(no, origin) {
  return (PAY_ORIGINS.test(origin || '') ? origin : SITE) + '/uv-dtf-printing/pay/?order=' + encodeURIComponent(no) + '&k=' + payKey_(no);
}
function orderRow_(no) {
  const sh = ss_().getSheetByName('Orders');
  const r = rowOf_(sh, OC.no, no);
  if (!r) return null;
  const v = sh.getRange(r, 1, 1, Math.max(sh.getLastColumn(), OC.disc)).getValues()[0];
  const g = c => v[c - 1];
  return { sh, r, no: String(g(OC.no)), name: String(g(OC.name)), phone: String(g(OC.phone)), email: String(g(OC.email)), where: String(g(OC.where)),
    sheet: String(g(OC.sheet)), qty: Number(g(OC.qty)), total: Number(g(OC.total)), ship: Number(g(OC.ship)) || 0,
    status: String(g(OC.status)), method: String(g(OC.method) || ''), paid: Number(g(OC.paid)) || 0,
    code: String(g(OC.code) || ''), disc: Number(g(OC.disc)) || 0, get due() { return Math.round((this.total - this.disc) * 100) / 100; } };
}
function payHeaders_(sh) {
  [[OC.method, 'Payment method'], [OC.paid, 'Paid (R)'], [OC.payId, 'Payfast payment ID'], [OC.paidAt, 'Paid at'], [OC.code, 'Discount code'], [OC.disc, 'Discount (R)']].forEach(h => {
    if (sh.getRange(1, h[0]).getValue() === '') sh.getRange(1, h[0]).setValue(h[1]).setFontWeight('bold');
  });
}
// The fields for the form that sends the customer to Payfast. The amount always comes from the Orders tab.
function payForm_(row, origin) {
  const test = /^TEST-/.test(row.no), acc = pfAccount_(test);
  if (!acc || row.paid > 0) return null;
  const back = payLink_(row.no, origin), site = PAY_ORIGINS.test(origin || '') ? origin : SITE;
  const first = row.name.trim().split(/\s+/)[0] || '', last = row.name.trim().split(/\s+/).slice(1).join(' ');
  const pairs = [
    ['merchant_id', acc.id], ['merchant_key', acc.key],
    ['return_url', back + '&back=1'], ['cancel_url', back + '&cancelled=1'],
    ['notify_url', site + '/.netlify/functions/payfast-itn' + (test ? '?to=test' : '')],
    ['name_first', first.slice(0, 100)], ['name_last', last.slice(0, 100)],
    ['email_address', validEmail_(normEmail_(row.email)) ? normEmail_(row.email) : ''],
    ['m_payment_id', row.no], ['amount', row.due.toFixed(2)],
    ['item_name', ('Aurora Studios UV DTF gang sheet ' + row.no).slice(0, 100)],
    ['item_description', (row.qty + ' x ' + row.sheet).slice(0, 255)]
  ].filter(p => String(p[1]).trim() !== '');
  const fields = {};
  pairs.forEach(p => fields[p[0]] = String(p[1]).trim());
  if (!acc.unsigned) fields.signature = pfSign_(pairs, acc.pass, true);
  return { url: 'https://' + acc.host + '/eng/process', fields, sandbox: test };
}
// Checkout page:
//   { action: 'pay', order, k, origin }              -> the order, delivery, bank details and the Payfast form
//   { action: 'pay', order, k, method: 'eft' }       -> customer chose direct EFT: noted in Orders, email with bank details
function pay_(o) {
  const no = String(o.order || '').trim();
  if (!no || String(o.k || '') !== payKey_(no)) return { ok: false, error: 'That checkout link is not valid. Please check it or WhatsApp us.' };
  const row = orderRow_(no);
  if (!row) return { ok: false, error: 'We could not find that order. Please WhatsApp us.' };
  const test = /^TEST-/.test(no);
  let codeError = '';
  if ((o.code !== undefined || o.removeCode) && !(row.paid > 0)) {
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      const d = o.removeCode ? { code: '', amount: 0 } : checkCode_(o.code, row);
      if (d.error) codeError = d.error;
      else {
        const old = row.code;
        payHeaders_(row.sh);
        row.sh.getRange(row.r, OC.code, 1, 2).setValues([[d.code, d.amount || '']]);
        row.code = d.code; row.disc = d.amount;
        row.sh.getRange(row.r, OC.toPay).setValue(row.due);
        // The amount changed, so a bank-details email already sent is out of date: let them choose again.
        if (row.method) {
          row.sh.getRange(row.r, OC.method).setValue('');
          if (/Waiting for EFT$/.test(row.status)) row.sh.getRange(row.r, OC.status).setValue(test ? 'TEST (ignore)' : 'New');
          row.method = '';
        }
        if (d.code) usedCount_(d.code);
        if (old && old !== d.code) usedCount_(old);
      }
    } finally { lock.releaseLock(); }
  }
  if (o.method === 'eft' && !(row.paid > 0)) {
    payHeaders_(row.sh);
    const first = !row.method;
    row.sh.getRange(row.r, OC.method).setValue('Direct EFT');
    if (/^(TEST \(ignore\)|New)$/.test(row.status)) row.sh.getRange(row.r, OC.status).setValue((test ? 'TEST ' : '') + 'Waiting for EFT');
    if (row.code) usedCount_(row.code);
    if (first && validEmail_(normEmail_(row.email))) {
      try {
        MailApp.sendEmail({ to: normEmail_(row.email), replyTo: SHOP_EMAIL, name: 'Aurora Studios',
          subject: (test ? 'TEST ' : '') + 'Your gang sheet order ' + no + ': bank details',
          htmlBody: brandEmail_(eftEmail_(row)) });
      } catch (err) { console.warn('EFT email: ' + err.message); }
    }
    if (first) {
      // Same subject as the order email, so Gmail shows it in the same conversation.
      try {
        MailApp.sendEmail({ to: SHOP_EMAIL, replyTo: validEmail_(normEmail_(row.email)) ? normEmail_(row.email) : SHOP_EMAIL,
          subject: row.name.trim() + ' - ' + no,
          htmlBody: '<p><b>' + esc_(no) + ': the customer chose direct EFT.</b></p>' +
            '<p>Sheet total: R' + row.total.toFixed(2) + (row.ship ? ' (incl. R' + row.ship + ' delivery)' : '') +
            (row.code ? '<br>Discount code ' + esc_(row.code) + ': -R' + row.disc.toFixed(2) : '<br>No discount code') +
            '<br><b>To pay: R' + row.due.toFixed(2) + '</b></p>' +
            '<p>Wait for proof of payment (subject ' + esc_(no) + ') before printing.</p>' });
      } catch (err) { console.warn('Shop EFT email: ' + err.message); }
    }
    row.method = 'Direct EFT';
  }
  return { ok: true, order: row.no, name: row.name, phone: row.phone, email: row.email, where: row.where,
    sheet: row.sheet, qty: row.qty, total: row.total, ship: row.ship, method: row.method, paid: row.paid > 0, test,
    discount: row.code ? { code: row.code, amount: row.disc, label: codeLabel_(row.code) } : null, due: row.due, codeError,
    bank: BANK, pop: SHOP_EMAIL, pay: payForm_(row, o.origin) };
}
function eftEmail_(row) {
  const td = 'padding:4px 10px 4px 0;font-size:15px', tv = td + ';font-weight:bold';
  return '<p>Hi ' + esc_(row.name.trim().split(/\s+/)[0]) + ',</p><p>Thank you for your gang sheet order <b>' + esc_(row.no) + '</b> (' +
    esc_(row.qty + ' x ' + row.sheet) + ')' + (row.code ? ' with discount code <b>' + esc_(row.code) + '</b>' : '') + '. Please pay <b>R' + row.due.toFixed(2) + '</b> into this account:</p>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 10px">' +
    [['Account holder', BANK.holder], ['Bank', BANK.bank], ['Account number', BANK.account], ['Branch code', BANK.branch], ['Reference', row.no]]
      .map(x => '<tr><td style="' + td + '">' + x[0] + '</td><td style="' + tv + '">' + esc_(x[1]) + '</td></tr>').join('') + '</table>' +
    '<p>Then please send proof of payment to cell 084 988 2977 and email <a href="mailto:' + SHOP_EMAIL + '?subject=' + encodeURIComponent(row.no) + '">' + SHOP_EMAIL + '</a> with <b>' + esc_(row.no) + '</b> as the subject.</p>' +
    '<p style="background:#fdf0dc;border-left:4px solid #b4532a;padding:8px 12px"><b>Please note:</b> the full amount is due before we print.</p>';
}

// Payfast's payment notification (ITN), passed on by the Netlify function as the raw form body.
function payfastItn_(o) {
  const pairs = String(o.body || '').split('&').filter(Boolean).map(kv => {
    const i = kv.indexOf('='), k = i < 0 ? kv : kv.slice(0, i), v = i < 0 ? '' : kv.slice(i + 1);
    return [decodeURIComponent(k.replace(/\+/g, ' ')), decodeURIComponent(v.replace(/\+/g, ' '))];
  });
  const d = {}; pairs.forEach(p => d[p[0]] = p[1]);
  const no = d.m_payment_id || '', test = /^TEST-/.test(no), acc = pfAccount_(test);
  if (!acc) return { ok: false, error: 'payments off' };
  // 1. Signature: every field before "signature", in the order Payfast sent them.
  const before = [];
  for (const p of pairs) { if (p[0] === 'signature') break; before.push(p); }
  if (!acc.unsigned && pfSign_(before, acc.pass, false) !== d.signature) { console.warn('ITN bad signature ' + no); return { ok: false, error: 'bad signature' }; }
  if (String(d.merchant_id) !== acc.id) return { ok: false, error: 'wrong merchant' };
  // 2. Ask Payfast to confirm it really sent this.
  const check = UrlFetchApp.fetch('https://' + acc.host + '/eng/query/validate', { method: 'post', muteHttpExceptions: true,
    payload: before.map(p => p[0] + '=' + pfEnc_(p[1])).join('&'), contentType: 'application/x-www-form-urlencoded' }).getContentText().trim();
  if (check !== 'VALID') { console.warn('ITN not valid ' + no + ': ' + check); return { ok: false, error: 'not valid' }; }
  // 3. Match the order and the amount.
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const row = orderRow_(no);
    if (!row) return { ok: false, error: 'no order ' + no };
    if (d.payment_status !== 'COMPLETE') return { ok: true, status: d.payment_status };
    if (row.paid > 0) return { ok: true, already: true };
    const gross = parseFloat(d.amount_gross), short = gross + 0.009 < row.due;
    payHeaders_(row.sh);
    row.sh.getRange(row.r, OC.status).setValue((test ? 'TEST ' : '') + (short ? 'CHECK: paid R' + gross + ' of R' + row.due : 'Paid'));
    row.sh.getRange(row.r, OC.method, 1, 4).setValues([['Payfast', gross, d.pf_payment_id || '', new Date()]]);
    MailApp.sendEmail({ to: SHOP_EMAIL, subject: (test ? 'TEST ' : '') + 'Paid: ' + row.name.trim() + ' - ' + no + ' (R' + gross.toFixed(2) + ')',
      htmlBody: (test ? '<p style="color:#b45309"><b>TEST payment from the Payfast sandbox. No real money.</b></p>' : '') +
        '<p><b>' + esc_(row.name) + ' paid R' + gross.toFixed(2) + ' with Payfast for order ' + esc_(no) + '.</b></p>' +
        (row.code ? '<p>Discount code ' + esc_(row.code) + ': R' + row.disc.toFixed(2) + ' off (order R' + row.total.toFixed(2) + ').</p>' : '') +
        (short ? '<p style="color:#b3261e"><b>The amount due is R' + row.due + '. Do not print yet: please check.</b></p>' : '<p>The order is paid in full and ready to print.</p>') +
        '<p>Sheet: ' + esc_(row.qty + ' x ' + row.sheet) + '<br>Payfast payment ID: ' + esc_(d.pf_payment_id || '') +
        '<br>Payfast fee: R' + Math.abs(parseFloat(d.amount_fee) || 0).toFixed(2) + ', you receive R' + (parseFloat(d.amount_net) || 0).toFixed(2) + '</p>' });
    if (row.code) usedCount_(row.code);
    return { ok: true, paid: gross };
  } finally { lock.releaseLock(); }
}

/* ======================================================================
 * Discount codes (promotions). Michelle adds a row to the "Discounts" tab:
 *   Code            what the customer types (not case sensitive), e.g. SUMMER10
 *   Type            %  = percent off the sheets, R = rand off the sheets, delivery = free delivery
 *   Amount          10 for 10% or R10 (not needed for delivery)
 *   Min order (R)   sheets must add up to at least this (blank = any order)
 *   Starts / Ends   dates the code works (blank = no limit; the end date still counts)
 *   Max uses        how many orders can use it in total (blank = no limit)
 *   One per customer  yes = each email address can use it once
 *   Active          yes/no: switch a code off at any time
 *   Times used      filled in by the script (paid orders and EFT orders)
 *   Sizes           only for these sheet sizes, e.g. A3, 1 metre (blank = every size)
 * The customer types the code at checkout; the discount comes off before they pay.
 * ====================================================================== */
const DC = { code: 1, type: 2, amount: 3, min: 4, start: 5, end: 6, max: 7, once: 8, active: 9, used: 10, note: 11, sizes: 12 };
function discountTab_(ss) {
  const sh = tab_(ss || ss_(), 'Discounts', [
    ['Code', 'Type (% / R / delivery)', 'Amount', 'Min order (R)', 'Starts', 'Ends', 'Max uses', 'One per customer (yes/no)', 'Active (yes/no)', 'Times used', 'Note', 'Sizes (blank = all)'],
    ['WELCOME10', '%', 10, '', '', '', '', 'yes', 'no', '', 'Example: 10% off for a new customer. Set Active to yes to use it.', '']
  ]);
  if (sh.getRange(1, DC.sizes).getValue() === '') sh.getRange(1, DC.sizes).setValue('Sizes (blank = all)').setFontWeight('bold');
  return sh;
}
function findCode_(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return null;
  const sh = discountTab_();
  const vals = sh.getDataRange().getValues();
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][DC.code - 1]).trim().toUpperCase() === c) {
      const g = k => vals[i][DC[k] - 1];
      return { sh, r: i + 1, code: String(g('code')).trim().toUpperCase(), type: String(g('type')).trim().toLowerCase(), amount: Number(g('amount')) || 0,
        min: Number(g('min')) || 0, start: g('start'), end: g('end'), max: Number(g('max')) || 0,
        once: /^y/i.test(String(g('once'))), active: /^y/i.test(String(g('active'))),
        sizes: String(g('sizes') || '').split(/[,;|\n]/).map(x => x.trim()).filter(Boolean) };
    }
  }
  return null;
}
function codeLabel_(code) {
  const d = findCode_(code);
  if (!d) return '';
  return /^d/.test(d.type) ? 'Free delivery' : /%/.test(d.type) ? d.amount + '% off' : 'R' + d.amount + ' off';
}
// Orders (other than this one) that used the code and are paid or waiting for an EFT.
// TEST orders are counted only against other TEST orders, so testing never uses up a real promotion.
function codeOrders_(code, exceptNo, test) {
  const sh = ss_().getSheetByName('Orders'), last = sh.getLastRow();
  if (last < 2 || sh.getLastColumn() < OC.code) return [];
  const v = sh.getRange(2, 1, last - 1, OC.code).getValues();
  return v.filter(x => String(x[OC.code - 1]).toUpperCase() === code && String(x[OC.no - 1]) !== exceptNo &&
    /^TEST-/.test(String(x[OC.no - 1])) === !!test && (Number(x[OC.paid - 1]) > 0 || x[OC.method - 1] === 'Direct EFT'));
}
function usedCount_(code) {
  const d = findCode_(code);
  if (d) d.sh.getRange(d.r, DC.used).setValue(codeOrders_(d.code, '').length);
}
function checkCode_(code, row) {
  const d = findCode_(code);
  if (!d || !d.active) return { error: 'That discount code isn\'t valid.' };
  const tz = Session.getScriptTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  // A date cell, or text like 31/12/2026 or 2026-12-31.
  const day = x => {
    if (x instanceof Date || typeof x === 'number') return Utilities.formatDate(new Date(x), tz, 'yyyy-MM-dd');
    const t = String(x).trim(), m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
    return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : t;
  };
  if (d.start && day(d.start) > today) return { error: 'That discount code isn\'t active yet.' };
  if (d.end && day(d.end) < today) return { error: 'That discount code has expired.' };
  const norm = x => String(x).toLowerCase().replace(/\s+/g, '');
  if (d.sizes.length && !d.sizes.some(z => norm(z) === norm(row.sheet)))
    return { error: 'That code is only for ' + d.sizes.join(', ').replace(/, ([^,]*)$/, ' and $1') + ' sheets.' };
  const sub = Math.round((row.total - row.ship) * 100) / 100;
  if (d.min && sub < d.min) return { error: 'That code needs an order of at least R' + d.min + ' (before delivery).' };
  const others = codeOrders_(d.code, row.no, /^TEST-/.test(row.no));
  if (d.max && others.length >= d.max) return { error: 'Sorry, that discount code has been used up.' };
  if (d.once && normEmail_(row.email) && others.some(x => normEmail_(x[OC.email - 1]) === normEmail_(row.email))) return { error: 'You\'ve already used that discount code.' };
  let amount;
  if (/^d/.test(d.type)) { if (!row.ship) return { error: 'That code gives free delivery, and your order has no delivery cost.' }; amount = row.ship; }
  else if (/%/.test(d.type)) amount = Math.round(sub * Math.min(d.amount, 100)) / 100;
  else amount = Math.min(d.amount, sub);
  amount = Math.round(amount * 100) / 100;
  if (!(amount > 0)) return { error: 'That discount code isn\'t valid.' };
  if (row.total - amount < 5) return { error: 'That code can\'t be used online for this order. Please WhatsApp us.' };
  return { code: d.code, amount };
}

/* Run once from the editor (pick "authorizeCheckout" and press Run) so Google asks
 * for the "connect to an external service" permission that Payfast checks need. */
function authorizeCheckout() {
  UrlFetchApp.fetch('https://www.payfast.co.za/', { muteHttpExceptions: true });
  console.log('Checkout permission OK');
}

/* Run once from the editor (pick "setupOrderTools" and press Run). On the Orders tab:
 *  - Status (N) becomes a dropdown with a colour per status (any other text is still allowed,
 *    and the website keeps writing New / Waiting for EFT / Paid / TEST ...).
 *  - Paid at (T) gets a calendar: double-click a cell to pick the date.
 *  - A "Printed" tick box column (W).
 *  - When Michelle picks "Paid", Paid (R) is filled with the amount to pay (always in full)
 *    and Paid at with today's date, if they are empty (an installed edit trigger does this). */
const OC_PRINTED = 23;
function setupOrderTools() {
  const sh = ss_().getSheetByName('Orders'), rows = sh.getMaxRows() - 1;
  payHeaders_(sh);
  sh.getRange(1, OC_PRINTED).setValue('Printed').setFontWeight('bold');
  const status = sh.getRange(2, OC.status, rows, 1), paidAt = sh.getRange(2, OC.paidAt, rows, 1), printed = sh.getRange(2, OC_PRINTED, rows, 1);
  const list = ['New', 'Waiting for EFT', 'Paid', 'Ready', 'Collected', 'Sent', 'Cancelled', 'TEST (ignore)', 'TEST Waiting for EFT', 'TEST Paid'];
  status.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(true).build());
  paidAt.setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(true).setHelpText('Double-click to pick the date from the calendar').build());
  paidAt.setNumberFormat('dd/mm/yyyy');
  printed.setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  const colour = [   // [match, background, text colour, how]
    ['TEST', '#e0e0e0', '#666666', 'start'], ['CHECK', '#f4c7c3', '#a50e0e', 'start'],
    ['New', '#fff2cc'], ['Waiting for EFT', '#fce5cd'], ['Paid', '#d9ead3'], ['Ready', '#d9d2e9'],
    ['Collected', '#b6d7a8'], ['Sent', '#b6d7a8'], ['Cancelled', '#f4cccc', '#990000']
  ];
  const mine = r => r.getRanges().some(x => (x.getColumn() === OC.status || x.getColumn() === OC_PRINTED) && x.getNumColumns() === 1);
  const rules = sh.getConditionalFormatRules().filter(r => !mine(r));
  colour.forEach(([t, bg, fg, how]) => {
    let b = SpreadsheetApp.newConditionalFormatRule().setRanges([status]).setBackground(bg);
    b = how === 'start' ? b.whenTextStartsWith(t) : b.whenTextEqualTo(t);
    if (fg) b = b.setFontColor(fg);
    rules.push(b.build());
  });
  rules.push(SpreadsheetApp.newConditionalFormatRule().setRanges([printed]).whenFormulaSatisfied('=$W2=TRUE').setBackground('#b6d7a8').build());
  sh.setConditionalFormatRules(rules);
  // the edit trigger (once)
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'onOrdersEdit').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('onOrdersEdit').forSpreadsheet(ss_()).onEdit().create();
}
function onOrdersEdit(e) {
  const r = e && e.range;
  if (!r || r.getSheet().getName() !== 'Orders' || r.getColumn() > OC.status || r.getLastColumn() < OC.status || r.getRow() < 2) return;
  const sh = r.getSheet();
  for (let row = r.getRow(); row <= r.getLastRow(); row++) {
    if (!/Paid$/.test(String(sh.getRange(row, OC.status).getValue()).trim())) continue;
    const v = sh.getRange(row, 1, 1, OC.disc).getValues()[0];
    const due = Math.round(((Number(v[OC.total - 1]) || 0) - (Number(v[OC.disc - 1]) || 0)) * 100) / 100;
    if (v[OC.paid - 1] === '' && due > 0) sh.getRange(row, OC.paid).setValue(due);
    if (v[OC.paidAt - 1] === '') sh.getRange(row, OC.paidAt).setValue(new Date());
  }
}

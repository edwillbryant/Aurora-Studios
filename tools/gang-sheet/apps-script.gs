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
  if (a === 'items') return json_(publicItems_());
  if (a === 'school') return json_(schoolPublic_());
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
  if (o.action === 'school_quote') {
    try { return json_(schoolQuote_(o)); }
    catch (err) { console.warn(err); return json_({ ok: false, error: 'Sorry, your request could not be saved. Please try again, or WhatsApp us on 084 988 2977.' }); }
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
  if (/^admin_/.test(o.action)) {
    if (!isAdmin_(me.email)) return { ok: false, notAdmin: true, error: 'This email is not allowed to use the shop dashboard.' };
    return admin_(o, me);
  }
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


/* ======================================================================
   SHOP DASHBOARD (aurorastudiosvaal.co.za/shop/)
   Michelle's app. She signs in like a customer (emailed code or password), but only
   the shop email and any emails in Script Property ADMIN_EMAILS (comma separated)
   get past isAdmin_. Everything it changes is written to this Sheet:
     Orders (status, Paid, Printed), Items (the website's gifts), Discounts,
     Sizes (UV DTF prices), Settings (delivery prices, notice board).
   Items: photos and short videos go to Drive / "Aurora website items", shared
   "anyone with the link can view" so the website can show them. The website reads
   GET ?action=items (cached for 10 minutes, cleared on every change), so a change
   needs no Netlify deploy.
   Run "setupItems" once from the editor: it makes the Items tab with the gifts that
   were on the website on 15 Dec 2026.
   ====================================================================== */
const ITEMS_FOLDER = 'Aurora website items';
// school = an advert on /back-to-school/products/; school-wa = that advert's button opens WhatsApp instead of the order form.
const AREAS = ['main', 'sublimation', 'laser', 'vinyl', '3d-printing', 'uv-dtf', 'school', 'school-wa'];
const IC = { id: 1, added: 2, name: 3, price: 4, desc: 5, areas: 6, show: 7, photo: 8, video: 9, alt: 10, badge: 11, photoId: 12, videoId: 13, groups: 14 };
const ITEM_HEAD = ['ID', 'Added', 'Name', 'Price', 'Description', 'Show on (main, sublimation, laser, vinyl, 3d-printing, uv-dtf, school)', 'Show (yes/no)', 'Photo', 'Video', 'Photo description (for Google)', 'Label on the photo', 'Photo file (do not edit)', 'Video file (do not edit)', 'Groups (comma separated)'];
/* Groups: the buttons above the photos on a service page (e.g. Sublimation: Tumblers, Pet products ...).
   Each service's list is a Settings row "groups_<service>" (names split by |), changed in the shop app
   under More. An item belongs to one or more groups (Items tab, Groups column). A group with no
   shown items is left off the website. */
const GROUP_AREAS = ['sublimation', 'laser', 'vinyl', '3d-printing', 'uv-dtf'];
const GROUP_SEED = { sublimation: ['Tumblers', 'Pet products', 'Festive season goodies', "Book lovers' items", 'Key rings', 'Personalised cups', 'Stationery', 'Awards and trophies', 'Puzzles'] };
function groupsOf_(settings) {
  const s = settings || config_().settings, out = {};
  GROUP_AREAS.forEach(a => {
    const v = s['groups_' + a];
    out[a] = v == null ? (GROUP_SEED[a] || []).slice() : String(v).split('|').map(t => t.trim()).filter(Boolean);
  });
  return out;
}
const cleanGroup_ = t => String(t || '').replace(/[|,]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
// { area, groups: [names in order], renames?: {old: new} }  Renaming a group moves its items along.
function saveGroups_(o) {
  const area = String(o.area || '');
  if (GROUP_AREAS.indexOf(area) < 0) return { ok: false, error: 'Unknown service.' };
  const seen = {}, list = (o.groups || []).map(cleanGroup_).filter(g => g && !seen[g.toLowerCase()] && (seen[g.toLowerCase()] = 1));
  saveSetting_('groups_' + area, list.join('|'), 'Groups (buttons) on the ' + area + ' page, split by |. Changed from the shop app.');
  const ren = o.renames || {};
  const keys = Object.keys(ren).filter(k => cleanGroup_(ren[k]) && cleanGroup_(ren[k]) !== k);
  if (keys.length) {
    const sh = itemsTab_();
    readItems_().forEach(x => {
      if (x.areas.indexOf(area) < 0) return;
      let hit = false;
      const g = x.groups.map(n => { if (ren[n] != null && keys.indexOf(n) >= 0) { hit = true; return cleanGroup_(ren[n]); } return n; });
      if (hit) sh.getRange(x.row, IC.groups).setValue(g.join(', '));
    });
  }
  return { ok: true, groups: groupsOf_(), items: adminItems_() };
}
const ITEMS_SEED = [
  ["Pencil holders", "R130", "3D printed knitted pots and puffer jackets for pens, pencils and craft tools. Available in different colours.", "main,3d-printing", "/img/pencil-holders.jpg", "3D printed pencil holders shaped like knitted pots and puffer jackets, filled with pencils", ""],
  ["Gnome night light", "R130", "3D printed in your favourite colour, with a battery-operated candle included.", "main,3d-printing", "/img/gnome-night-lights-colours.jpg", "Gnome night lights in pink, white, purple and teal", ""],
  ["London tumbler", "R220", "Stamps, red phone box and Big Ben, printed all the way round. Flip lid and carry handle.", "main,sublimation", "/img/london-tumbler.jpg", "White tumbler with London design, front and back view", "Available immediately"],
  ["Custom tumblers", "Ask for a quote", "Names, quotes, Bible verses or your own design. Keeps drinks hot or cold for longer.", "main,sublimation,vinyl", "/img/floral-verse-tumbler.jpg", "Pink floral tumbler printed with Proverbs 31:25: she is clothed in strength and dignity, and she laughs without fear of the future", ""],
  ["Name ornaments", "From R20", "Laser-cut snowflakes with a name or wording, on a red ribbon. A keepsake for every year.", "main,laser", "/img/name-snowflake-ornaments.jpg", "Wooden snowflake ornaments engraved with the names Paula, Louis and Antonio on a Christmas tree", ""],
  ["Photo ornaments", "From R30", "Your favourite photo turned into a tree ornament for family, friends or a special occasion.", "main,sublimation", "/img/photo-ornament.jpg", "Round photo ornament showing a couple, on a red ribbon", ""],
  ["Book lovers' ornaments", "From R50", "A tiny stack of your favourite books, made with your own selection of titles. Each stack is made to order.", "main,laser", "/img/book-stack-ornament.jpg", "Book-stack Christmas ornament of six tiny painted books on a red ribbon", ""],
  ["Wooden gift boxes", "Priced by size and design", "Cut and engraved boxes for teachers, book lovers and special occasions, ready to fill.", "main,laser", "/img/wooden-gift-box.jpg", "Laser-cut wooden gift box engraved Best Teacher Ever, filled with paper shred", ""],
  ["Personalised mugs", "From R50", "Fun, one-of-a-kind mugs with a pet, a photo, a name or a joke only they will get.", "main,sublimation", "/img/yorkie-mug.jpg", "White mug printed with a Yorkshire terrier bursting through a wall", ""]
];

// The back to school adverts that were on the page on 22 Dec 2026. Added to the Items tab once,
// the first time the shop app loads, so Michelle can change them there.
const SCHOOL_ADS_SEED = [
  ["Name labels, your way", "Waterproof labels for lunch boxes, bottles, stationery and books. Tell us how many you need of each.", "school", "https://aurorastudiosvaal.co.za/back-to-school/products/img/labels-your-way.jpg", "Advert: custom UV DTF labels on a bottle, lunch box, pencil case, pens and books. No fixed pack size or set price."],
  ["3D printed bag tags", "A letter with the name across it, or just the name, in your colours.", "school", "https://aurorastudiosvaal.co.za/back-to-school/products/img/bag-tags.jpg", "Advert: custom bag tags with the names Annie, Gianna, Kristin and Liam"],
  ["3D printed subject tags", "Keep each subject's books together in their own bag. Bags are not included.", "school", "https://aurorastudiosvaal.co.za/back-to-school/products/img/subject-tags.jpg", "Advert: subject tags Eng, Afr, Math, Wisk and Gesk on zip bags"],
  ["Acrylic and wooden timetables", "Your child's own timetable. Acrylic is stronger than wood and waterproof.", "school", "https://aurorastudiosvaal.co.za/back-to-school/products/img/timetables.jpg", "Advert: school timetable tags in wood, clear acrylic and coloured acrylic"],
  ["Classroom door signs", "A minimalist or colourful sign with the teacher's name.", "school, school-wa", "https://aurorastudiosvaal.co.za/back-to-school/products/img/door-signs.jpg", "Advert: personalised classroom door signs in a minimalist and a colourful style"],
  ["Every child is unique", "Labels, tags or a mix of everything. We work with your needs and your budget.", "school", "https://aurorastudiosvaal.co.za/back-to-school/products/img/every-child-unique.jpg", "Advert: every child is unique, no one size fits it all, flexible options"]
];
function seedSchoolAds_() {
  if (prop_('SCHOOL_ADS_SEEDED')) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (props_().getProperty('SCHOOL_ADS_SEEDED')) return;
    const sh = itemsTab_(), now = Date.now();
    SCHOOL_ADS_SEED.forEach((x, i) => sh.appendRow([Utilities.getUuid().slice(0, 8), new Date(now - i * 60000), x[0], '', x[1], x[2], 'yes', x[3], '', x[4], '', '', '', '']));
    props_().setProperty('SCHOOL_ADS_SEEDED', 'yes');
    clearItemsCache_();
  } finally { lock.releaseLock(); }
}

function isAdmin_(email) {
  email = normEmail_(email);
  const extra = prop_('ADMIN_EMAILS').split(/[,;\s]+/).map(normEmail_).filter(Boolean);
  return email === normEmail_(SHOP_EMAIL) || extra.indexOf(email) >= 0;
}

function setupItems() {
  const ss = ss_();
  if (ss.getSheetByName('Items')) { console.log('Items tab already exists'); return; }
  const now = Date.now();
  // The first gift is the newest, as on the website: one minute apart.
  const rows = ITEMS_SEED.map((x, i) => [Utilities.getUuid().slice(0, 8), new Date(now - i * 60000), x[0], x[1], x[2], x[3], 'yes', x[4], '', x[5], x[6], '', '']);
  tab_(ss, 'Items', [ITEM_HEAD].concat(rows));
  folderNamed_(ITEMS_FOLDER);
  console.log(rows.length + ' items added');
}
function itemsTab_() {
  const ss = ss_();
  const sh = ss.getSheetByName('Items') || tab_(ss, 'Items', [ITEM_HEAD]);
  if (sh.getRange(1, IC.groups).getValue() === '') sh.getRange(1, IC.groups).setValue(ITEM_HEAD[IC.groups - 1]).setFontWeight('bold');   // tabs made before groups
  return sh;
}
function folderNamed_(name) {
  const it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}
function readItems_() {
  const sh = itemsTab_(), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, ITEM_HEAD.length).getValues().map((v, i) => {
    const g = k => v[IC[k] - 1];
    const added = g('added') instanceof Date ? g('added').getTime() : (Date.parse(g('added')) || 0);
    return { row: i + 2, id: String(g('id')), added, name: String(g('name')).trim(), price: String(g('price')).trim(), desc: String(g('desc')).trim(),
      areas: String(g('areas')).toLowerCase().split(/[,;|\s]+/).map(a => a === '3d' ? '3d-printing' : a === 'uv' ? 'uv-dtf' : a).filter(a => AREAS.indexOf(a) >= 0),
      show: !/^n/i.test(String(g('show')).trim()), photo: String(g('photo')).trim(), video: String(g('video')).trim(),
      alt: String(g('alt')).trim(), badge: String(g('badge')).trim(), photoId: String(g('photoId')), videoId: String(g('videoId')),
      groups: String(g('groups') || '').split(',').map(cleanGroup_).filter(Boolean) };
  }).filter(x => x.name);
}
function noticeOf_(settings) {
  const s = settings || config_().settings;
  return { on: !/^n/i.test(String(s.notice_on == null ? '' : s.notice_on).trim()), title: String(s.notice_title || ''), text: String(s.notice_text || '') };
}
function publicItems_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('items_v1');
  if (hit) return JSON.parse(hit);
  const settings = config_().settings;
  const shown = readItems_().filter(x => x.show && x.areas.length).sort((a, b) => b.added - a.added);
  const isAd = a => a === 'school' || a === 'school-wa';
  // Adverts have their own list, so they never land in the gallery or on a service page.
  const adverts = prop_('SCHOOL_ADS_SEEDED') ? shown.filter(x => x.areas.some(isAd))
    .map(x => ({ id: x.id, name: x.name, price: x.price, desc: x.desc, photo: x.photo, video: x.video, alt: x.alt, badge: x.badge, wa: x.areas.indexOf('school-wa') >= 0 })) : null;
  const items = shown.map(x => Object.assign(x, { areas: x.areas.filter(a => !isAd(a)) })).filter(x => x.areas.length)
    .map(x => ({ id: x.id, name: x.name, price: x.price, desc: x.desc, areas: x.areas, groups: x.groups, photo: x.photo, video: x.video, alt: x.alt, badge: x.badge, added: x.added }));
  const out = { ok: true, items, adverts, groups: groupsOf_(settings), notice: noticeOf_(settings), school: schoolSettings_().open };
  try { cache.put('items_v1', JSON.stringify(out), 600); } catch (err) {}
  return out;
}
function clearItemsCache_() { CacheService.getScriptCache().remove('items_v1'); }

/* Every dashboard request: { action: 'admin_...', token, ... } */
function admin_(o, me) {
  const lock = /^admin_(load|order_files|school_pic)$/.test(o.action) ? null : LockService.getScriptLock();
  if (lock) lock.waitLock(30000);
  try {
    switch (o.action) {
      case 'admin_load': return adminLoad_(me);
      case 'admin_order_files': return orderFiles_(o.no);
      case 'admin_order': return { ok: true, order: updateOrder_(o) };
      case 'admin_review': { const row = orderRow_(o.no); if (!row) throw new Error('Order not found.'); sendReviewEmail_(row, /Sent$/.test(row.status)); return { ok: true, order: adminOrders_().find(x => x.no === row.no) }; }
      case 'admin_item_save': { const r = saveItem_(o); clearItemsCache_(); return r; }
      case 'admin_item_delete': deleteItem_(o.id); clearItemsCache_(); return { ok: true, items: adminItems_() };
      case 'admin_disc_save': return saveDiscount_(o);
      case 'admin_disc_delete': return deleteDiscount_(o.code);
      case 'admin_prices': savePrices_(o); clearItemsCache_(); return adminLoad_(me);
      case 'admin_school_save': return schoolSave_(o);
      case 'admin_school_pic': return schoolPic_(o);
      case 'admin_school_order': return schoolOrder_(o);
      case 'admin_school_settings': return schoolSaveSettings_(o.settings || {});
      case 'admin_costing': return costingSave_(o);
      case 'admin_book_save': return bookSave_(o.order);
      case 'admin_book_delete': return bookDelete_(o);
      case 'admin_groups': { const r = saveGroups_(o); clearItemsCache_(); return r; }
      case 'admin_notice': saveSetting_('notice_on', o.on ? 'yes' : 'no', 'Show the notice board on the main page (yes/no). Changed from the shop app.');
        saveSetting_('notice_title', String(o.title || '').slice(0, 120), 'Notice board heading. Empty = the festive closure notice built into the website.');
        saveSetting_('notice_text', String(o.text || '').slice(0, 1500), 'Notice board text (new line = new paragraph). Empty = the festive closure notice built into the website.');
        clearItemsCache_(); return { ok: true, notice: noticeOf_() };
    }
    return { ok: false, error: 'Unknown request.' };
  } finally { if (lock) lock.releaseLock(); }
}

function adminLoad_(me) {
  seedSchoolAds_();
  const cfg = config_(), ss = ss_();
  return { ok: true, me: { email: me.email, name: me.name }, orders: adminOrders_(), items: adminItems_(), discounts: adminDiscounts_(),
    sizes: ss.getSheetByName('Sizes').getDataRange().getValues().slice(1).filter(r => r[0] !== '').map(r => ({ name: String(r[0]), w: Number(r[1]) || 0, h: Number(r[2]) || 0, price: Number(r[3]) || 0, show: !/^no$/i.test(String(r[4]).trim()) })),
    delivery: String(cfg.settings.delivery_options || '').split('|').map(t => t.trim()).filter(Boolean).map(t => {
      const m = t.match(/^(.*?)\s*=\s*R?\s*(\d+(?:[.,]\d+)?)\s*$/);
      return m ? { name: m[1].trim(), price: Math.round(parseFloat(m[2].replace(',', '.'))) } : { name: t, price: 0 };
    }),
    notice: noticeOf_(cfg.settings), groups: groupsOf_(cfg.settings), school: schoolAdmin_(), costing: costing_(), book: bookAdmin_(), sheetUrl: ss.getUrl(), now: Date.now() };
}

function adminOrders_() {
  const sh = ss_().getSheetByName('Orders'), last = sh.getLastRow();
  if (last < 2) return [];
  const from = Math.max(2, last - 499);   // the newest 500 orders
  const width = Math.max(OC_PRINTED, sh.getLastColumn());
  const vals = sh.getRange(from, 1, last - from + 1, width).getValues();
  return vals.map(v => {
    const g = c => v[c - 1];
    const d = x => x instanceof Date ? x.getTime() : (x ? Date.parse(x) || null : null);
    const total = Number(g(OC.total)) || 0, disc = Number(g(OC.disc)) || 0;
    return { no: String(g(OC.no)), date: d(g(2)), name: String(g(OC.name)), phone: String(g(OC.phone)).replace(/^'/, ''), email: String(g(OC.email)),
      where: String(g(OC.where)), sheet: String(g(OC.sheet)), qty: Number(g(OC.qty)) || 1, total, ship: Number(g(OC.ship)) || 0, disc, code: String(g(OC.code) || ''),
      due: Math.round((total - disc) * 100) / 100, designs: Number(g(11)) || 0, notes: String(g(12) || ''), folder: String(g(13) || ''),
      status: String(g(OC.status) || ''), method: String(g(OC.method) || ''), paid: Number(g(OC.paid)) || 0, paidAt: d(g(OC.paidAt)),
      printed: g(OC_PRINTED) === true, account: String(g(16) || ''), reviewSent: reviewSent_(String(g(OC.no))) };
  }).filter(x => x.no).reverse();
}

function folderOf_(url) {
  const m = String(url || '').match(/[-\w]{25,}/);
  return m ? DriveApp.getFolderById(m[0]) : null;
}
// The sheet picture (as the customer saw it) and links to the print file and folder.
function orderFiles_(no) {
  const row = orderRow_(no);
  if (!row) return { ok: false, error: 'Order not found.' };
  const dir = folderOf_(row.sh.getRange(row.r, 13).getValue());
  if (!dir) return { ok: true, files: [] };
  let pic = '', print = '', files = [];
  const it = dir.getFiles();
  while (it.hasNext()) {
    const f = it.next(), n = f.getName();
    files.push({ name: n, url: f.getUrl() });
    if (/ PRINT /.test(n)) print = f.getUrl();
    if (/sheet preview/i.test(n) && !pic) pic = 'data:image/jpeg;base64,' + Utilities.base64Encode(f.getBlob().getBytes());
  }
  if (!pic) {   // older orders: Drive's own small picture of the print file
    const it2 = dir.getFiles();
    while (it2.hasNext()) { const f = it2.next(); if (/ PRINT /.test(f.getName())) { try { pic = 'data:image/png;base64,' + Utilities.base64Encode(f.getThumbnail().getBytes()); } catch (e) {} break; } }
  }
  return { ok: true, pic, print, folder: dir.getUrl(), files };
}

// { no, status?, printed?, paid? (true/false) }
function updateOrder_(o) {
  const row = orderRow_(o.no);
  if (!row) throw new Error('Order not found.');
  const sh = row.sh, test = /^TEST-/.test(row.no);
  if (o.status != null) {
    let st = String(o.status).trim().slice(0, 40);
    if (test && !/^TEST/.test(st)) st = 'TEST ' + st;
    sh.getRange(row.r, OC.status).setValue(st);
    if (/Paid$/.test(st)) o.paid = o.paid == null ? true : o.paid;
    // Collected or sent: thank the customer and ask for a Google review (once per order)
    if (/(Collected|Sent)$/.test(st) && !reviewSent_(row.no)) try { sendReviewEmail_(row, /Sent$/.test(st)); } catch (e) { console.warn('review email ' + row.no + ': ' + e.message); }
  }
  if (o.paid === true) {
    if (!row.paid && row.due > 0) sh.getRange(row.r, OC.paid).setValue(row.due);
    if (sh.getRange(row.r, OC.paidAt).getValue() === '') sh.getRange(row.r, OC.paidAt).setValue(new Date());
    if (o.status == null && /^(TEST )?(New|Waiting for EFT|TEST \(ignore\))$/.test(row.status)) sh.getRange(row.r, OC.status).setValue((test ? 'TEST ' : '') + 'Paid');
    if (!row.method) sh.getRange(row.r, OC.method).setValue('Direct EFT');
    if (row.code) try { usedCount_(row.code); } catch (e) {}
  } else if (o.paid === false) {
    sh.getRange(row.r, OC.paid).setValue('');
    sh.getRange(row.r, OC.paidAt).setValue('');
    if (/Paid$/.test(String(sh.getRange(row.r, OC.status).getValue()))) sh.getRange(row.r, OC.status).setValue((test ? 'TEST ' : '') + 'Waiting for EFT');
  }
  if (o.printed != null) sh.getRange(row.r, OC_PRINTED).setValue(!!o.printed);
  return adminOrders_().find(x => x.no === row.no);
}

function adminItems_() {
  return readItems_().sort((a, b) => b.added - a.added).map(x => { delete x.row; return x; });
}
function driveUrl_(id, video) {
  return video ? 'https://drive.google.com/uc?export=download&id=' + id : 'https://lh3.googleusercontent.com/d/' + id + '=w1000';
}
function saveMedia_(b64, type, name) {
  const dir = folderNamed_(ITEMS_FOLDER);
  const f = dir.createFile(Utilities.newBlob(Utilities.base64Decode(b64), type, name));
  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return f.getId();
}
function trash_(id) { if (id) try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { console.warn('trash ' + id + ': ' + e.message); } }

// { item: {id?, name, price, desc, areas[], groups[], show, alt, badge}, photo?: {b64,type}, video?: {b64,type}, removeVideo? }
function saveItem_(o) {
  const it = o.item || {}, sh = itemsTab_();
  const name = String(it.name || '').trim().slice(0, 80);
  if (!name) return { ok: false, error: 'Please give the item a name.' };
  const areas = (it.areas || []).filter(a => AREAS.indexOf(a) >= 0 && (a !== 'school-wa' || it.areas.indexOf('school') >= 0));
  if (!areas.length) return { ok: false, error: 'Tick at least one place to show it.' };
  const list = readItems_();
  let cur = it.id ? list.find(x => x.id === String(it.id)) : null;
  if (!cur && !o.photo && !o.video) return { ok: false, error: 'Please add a photo or a short video.' };
  const safe = name.replace(/[^\w\- ]+/g, '').slice(0, 40);
  let photo = cur ? cur.photo : '', video = cur ? cur.video : '', photoId = cur ? cur.photoId : '', videoId = cur ? cur.videoId : '';
  if (o.photo && o.photo.b64) {
    const id = saveMedia_(o.photo.b64, o.photo.type || 'image/jpeg', safe + ' photo.jpg');
    trash_(photoId); photoId = id; photo = driveUrl_(id);
  }
  if (o.video && o.video.b64) {
    const ext = /mp4/.test(o.video.type) ? 'mp4' : 'webm';
    const id = saveMedia_(o.video.b64, o.video.type || 'video/mp4', safe + ' video.' + ext);
    trash_(videoId); videoId = id; video = driveUrl_(id, true);
  } else if (o.removeVideo && videoId) { trash_(videoId); videoId = ''; video = ''; }
  else if (o.removeVideo) video = '';
  const row = [cur ? cur.id : Utilities.getUuid().slice(0, 8), cur ? new Date(cur.added) : new Date(), name, String(it.price || '').trim().slice(0, 60),
    String(it.desc || '').trim().slice(0, 400), areas.join(', '), it.show === false ? 'no' : 'yes', photo, video,
    String(it.alt || '').trim().slice(0, 200) || name, String(it.badge || '').trim().slice(0, 40), photoId, videoId,
    (it.groups || []).map(cleanGroup_).filter(Boolean).slice(0, 10).join(', ')];
  if (cur) sh.getRange(cur.row, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  return { ok: true, id: row[0], items: adminItems_() };
}
function deleteItem_(id) {
  const cur = readItems_().find(x => x.id === String(id));
  if (!cur) return;
  trash_(cur.photoId); trash_(cur.videoId);
  itemsTab_().deleteRow(cur.row);
}

function adminDiscounts_() {
  const sh = discountTab_(), vals = sh.getDataRange().getValues();
  const tz = Session.getScriptTimeZone();
  const day = x => x instanceof Date ? Utilities.formatDate(x, tz, 'yyyy-MM-dd') : String(x || '');
  return vals.slice(1).map(v => {
    const g = k => v[DC[k] - 1];
    return { code: String(g('code')).trim().toUpperCase(), type: String(g('type')).trim().toLowerCase().charAt(0) === 'd' ? 'delivery' : /%/.test(String(g('type'))) ? '%' : 'R',
      amount: Number(g('amount')) || 0, min: Number(g('min')) || 0, start: day(g('start')), end: day(g('end')), max: Number(g('max')) || 0,
      once: /^y/i.test(String(g('once'))), active: /^y/i.test(String(g('active'))), used: Number(g('used')) || 0, note: String(g('note') || ''), sizes: String(g('sizes') || '') };
  }).filter(x => x.code);
}
// { orig?: old code (when editing), d: { code, type, amount, min, start, end, max, once, active, note, sizes } } or { toggle: code, active }
function saveDiscount_(o) {
  const sh = discountTab_();
  if (o.toggle) {
    const f = findCode_(o.toggle);
    if (!f) return { ok: false, error: 'Code not found.' };
    sh.getRange(f.r, DC.active).setValue(o.active ? 'yes' : 'no');
    return { ok: true, discounts: adminDiscounts_() };
  }
  const d = o.d || {}, code = String(d.code || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return { ok: false, error: 'Use 3 to 30 letters, numbers, _ or - for the code (no spaces).' };
  const orig = o.orig ? findCode_(o.orig) : null, clash = findCode_(code);
  if (clash && (!orig || clash.r !== orig.r)) return { ok: false, error: 'There is already a code ' + code + '.' };
  const asDate = t => { const m = String(t || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : ''; };
  const vals = {
    code, type: d.type === 'delivery' ? 'delivery' : d.type === 'R' ? 'R' : '%', amount: Number(d.amount) || 0, min: Number(d.min) || '',
    start: asDate(d.start), end: asDate(d.end), max: Number(d.max) || '', once: d.once ? 'yes' : 'no', active: d.active === false ? 'no' : 'yes',
    note: String(d.note || '').slice(0, 200), sizes: String(d.sizes || '').slice(0, 200)
  };
  const r = orig ? orig.r : sh.getLastRow() + 1;
  ['code', 'type', 'amount', 'min', 'start', 'end', 'max', 'once', 'active', 'note', 'sizes'].forEach(k => sh.getRange(r, DC[k]).setValue(vals[k]));
  if (!orig) sh.getRange(r, DC.used).setValue(0);
  [DC.start, DC.end].forEach(c => sh.getRange(r, c).setNumberFormat('dd/mm/yyyy'));
  return { ok: true, discounts: adminDiscounts_() };
}
function deleteDiscount_(code) {
  const f = findCode_(code);
  if (f) f.sh.deleteRow(f.r);
  return { ok: true, discounts: adminDiscounts_() };
}

// { sizes: [{name, price}], delivery: [{name, price}] }
function savePrices_(o) {
  const ss = ss_(), sz = ss.getSheetByName('Sizes'), vals = sz.getDataRange().getValues();
  (o.sizes || []).forEach(s => {
    const i = vals.findIndex((v, k) => k && String(v[0]) === s.name);
    const p = Number(s.price);
    if (i > 0 && p >= 0 && isFinite(p)) sz.getRange(i + 1, 4).setValue(p);
  });
  if (o.delivery && o.delivery.length) {
    const txt = o.delivery.filter(x => String(x.name || '').trim()).map(x => String(x.name).trim().replace(/[|=]/g, '') + (Number(x.price) > 0 ? '=' + Math.round(Number(x.price)) : '')).join('|');
    if (txt) saveSetting_('delivery_options', txt);
  }
}
function saveSetting_(key, value, help) {
  const sh = ss_().getSheetByName('Settings'), r = rowOf_(sh, 1, key);
  if (r) sh.getRange(r, 2).setValue(value);
  else sh.appendRow([key, value, help || '']);
}

/* ======================================================================
 * Google reviews
 * When an order's Status becomes Collected or Sent in the shop app, the customer gets one
 * thank-you email with a button to Google's review page. Michelle can also send it again
 * (or for an order whose status was changed in the Sheet) with "Email review request".
 * Sent dates are kept in Script Properties as review_<order number>.
 * Set the Script Property REVIEW_EMAIL to off to stop the automatic email.
 * ====================================================================== */
const REVIEW_URL = 'https://g.page/r/Cel0gmwJ1sqhEBM/review';
let reviewProps_ = null;
function reviewSent_(no) {
  if (!reviewProps_) reviewProps_ = props_().getProperties();
  return reviewProps_['review_' + no] || '';
}
function sendReviewEmail_(row, sent) {
  if (/^off$/i.test(prop_('REVIEW_EMAIL'))) return;
  const to = normEmail_(row.email);
  if (!validEmail_(to)) return;
  const test = /^TEST-/.test(row.no), first = String(row.name).trim().split(/\s+/)[0] || 'there';
  const btn = '<a href="' + REVIEW_URL + '" style="display:inline-block;background:#7a1f2b;color:#fff8ec;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px;font-size:16px">&#9733; Leave a Google review</a>';
  MailApp.sendEmail({ to, replyTo: SHOP_EMAIL, name: 'Aurora Studios',
    subject: (test ? 'TEST ' : '') + 'Thank you for your order ' + row.no + ', how did we do?',
    htmlBody: brandEmail_(
      '<p>Hi ' + esc_(first) + ',</p>' +
      '<p>Thank you for ordering from Aurora Studios. ' + (sent ? 'Your parcel is on its way, and we hope you love your prints when they arrive.' : 'We hope you love your prints!') + '</p>' +
      '<p>If you\'re happy with them, would you please leave us a quick review on Google? It only takes a minute, and it helps a small, handmade business like ours more than you know.</p>' +
      '<div style="text-align:center;margin:20px 0 8px">' + btn + '</div>' +
      '<p style="text-align:center;color:#e0a526;font-size:22px;letter-spacing:4px;margin:4px 0 14px">&#9733;&#9733;&#9733;&#9733;&#9733;</p>' +
      '<p>Something not right? Please reply to this email or WhatsApp Michelle on 084 988 2977 first, and we\'ll make it right.</p>' +
      '<p>With love,<br>Michelle<br>Aurora Studios</p>') });
  const when = new Date().toISOString();
  props_().setProperty('review_' + row.no, when);
  if (reviewProps_) reviewProps_['review_' + row.no] = when;
}

/* ======================================================================
 * Back to school quotes (/back-to-school/)
 * Parents fill in what each child needs; the request lands in the "School quotes" tab and in
 * the School screen of the shop app, where Michelle prices it and sends it on WhatsApp.
 * - Prices never go to the customer's page. Michelle's school prices, label sizes and the
 *   open/closed switch are in the Script Property SCHOOL_SETTINGS (not in the Settings tab,
 *   because that tab is sent to the website). Change them in the shop app.
 * - Timetable pictures go to Drive > Aurora school quotes > BS-... Name (not shared).
 * - Each quote keeps the prices and sizes of the day it was sent ("Data" column).
 * ====================================================================== */
const SCHOOL_FOLDER = 'Aurora school quotes';
const SCHOOL_HEAD = ['Quote', 'Date', 'Name', 'WhatsApp', 'Email', 'Delivery', 'Needed by', 'Children', 'Labels', 'Tags and timetables', 'Status', 'Total (R)', 'Notes', 'Files', 'Data (do not edit)', 'Prices (do not edit)'];
const SC = { no: 1, date: 2, status: 11, total: 12, files: 14, data: 15, edit: 16 };
const SCHOOL_STATUS = ['New', 'Quoted', 'Accepted', 'Printed', 'Declined'];
const SCHOOL_LABELS = { pencil: [50, 8], small: [35, 12], ruler: [90, 12], ruler30: [150, 12], book: [70, 70], case: [80, 40], lunch: [100, 60], bottle: [60, 80] };   // id: [width, height] in mm
const SCHOOL_TAGS = ['bagL', 'bagN', 'subject', 'timeA', 'timeC', 'timeW'];
const SCHOOL_ACRYLIC = ['Blue', 'Pink', 'Purple', 'Green', 'Red'];

function schoolSettings_() {
  let s = {};
  try { s = JSON.parse(prop_('SCHOOL_SETTINGS') || '{}'); } catch (e) { console.warn('SCHOOL_SETTINGS: ' + e.message); }
  const num = (v, d) => v == null || v === '' || !isFinite(v) ? d : Math.max(0, Number(v));
  const own = s.labels || {}, tags = s.tags || {};
  return { open: s.open === true, fee: num(s.fee, 50), gap: num(s.gap, 3), paper: num(s.paper, null),   // paper: what she charges for one A4 page of sticker paper (book labels)
    labels: Object.keys(SCHOOL_LABELS).map(id => { const x = own[id] || {}; return { id: id, w: num(x.w, SCHOOL_LABELS[id][0]), h: num(x.h, SCHOOL_LABELS[id][1]), price: num(x.price, null) }; }),
    tags: SCHOOL_TAGS.reduce((o, id) => { o[id] = num(tags[id], null); return o; }, {}) };
}
// What the customer's page may know: open or closed, label sizes and the delivery choices. No prices.
function schoolPublic_() {
  const s = schoolSettings_();
  return { ok: true, open: s.open, labels: s.labels.map(l => ({ id: l.id, w: l.w, h: l.h })),
    delivery: String(config_().settings.delivery_options || '').split('|').map(t => t.split('=')[0].trim()).filter(Boolean) };
}
function schoolTab_() {
  const ss = ss_();
  let sh = ss.getSheetByName('School quotes');
  if (!sh) { sh = tab_(ss, 'School quotes', [SCHOOL_HEAD]); sh.hideColumns(SC.data, 2); }
  return sh;
}

// Only known fields, cut to a sensible length: nothing else from the browser is kept.
function schoolClean_(o) {
  // Text that starts like a formula gets a space in front, so the Sheet keeps it as text.
  const t = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n).replace(/^([=+\-@])/, ' $1');
  const n = v => Math.max(0, Math.min(500, Math.round(Number(v)) || 0));
  const pick = (from, ids) => ids.reduce((r, id) => { const x = n((from || {})[id]); if (x) r[id] = x; return r; }, {});
  const kids = (o.kids || []).slice(0, 10).map(k => {
    const own = k.own || {}, acr = pick(k.acr, SCHOOL_ACRYLIC), tags = pick(k.tags, SCHOOL_TAGS), col = {};
    const acrN = Object.keys(acr).reduce((s, c) => s + acr[c], 0);
    if (acrN) tags.timeC = acrN; else delete tags.timeC;
    ['bagL', 'bagN', 'subject'].forEach(id => { const c = (k.tagCol || {})[id]; if (tags[id] && c) col[id] = [t(c[0], 30), t(c[1], 30)]; });
    // Subject tags: one row per tag, each with its own two colours. [{ name, bg, col }]
    const subs = Array.isArray(k.subs) ? k.subs.slice(0, 40).map(s => ({ name: t((s || {}).name, 40), bg: t((s || {}).bg, 30), col: t((s || {}).col, 30) })).filter(s => s.name) : null;
    if (subs) { delete col.subject; if (subs.length) tags.subject = subs.length; else delete tags.subject; }
    return { name: t(k.name, 28), nameStat: t(k.nameStat, 28), nameLunch: t(k.nameLunch, 28), nameTag: t(k.nameTag, 28), grade: t(k.grade, 60), subjects: t(k.subjects, 400), subs: subs || [],
      theme: t(k.theme, 120), nameOnly: k.nameOnly === true, colours: t(k.colours, 80), font: Math.min(3, n(k.font)), q: pick(k.q, Object.keys(SCHOOL_LABELS)), tags: tags, acr: acr, tagCol: col,
      own: { w: Math.min(990, n(own.w) ? Number(own.w) : 0), h: Math.min(990, Number(own.h) || 0), n: n(own.n), what: t(own.what, 60) } };
  });
  const c = o.c || {};
  return { kids: kids, c: { name: t(c.name, 80), phone: String(c.phone || '').replace(/[^\d+ ]/g, '').slice(0, 20), email: t(c.email, 120), need: /^\d{4}-\d{2}-\d{2}$/.test(c.need) ? c.need : '', delivery: t(c.delivery, 80), address: t(c.address, 200), notes: t(c.notes, 1000) } };
}

// { order: { kids, c }, pics: [data URL of each child's timetable or ''], test, site (must be empty) }
function schoolQuote_(o) {
  if (o.site) return { ok: true, no: 'BS-0' };   // a robot filled in the hidden box
  const set = schoolSettings_(), test = o.test === true;
  if (!set.open && !test) return { ok: false, error: 'The back to school page is closed at the moment. Please send us a WhatsApp on 084 988 2977.' };
  const order = schoolClean_(o.order || {}), c = order.c;
  if (!c.name || c.phone.replace(/\D/g, '').length < 10) return { ok: false, error: 'Please fill in your name and full WhatsApp number.' };
  if (!order.kids.length || order.kids.some(k => !k.name)) return { ok: false, error: 'Please fill in the name to print for each child.' };
  const count = (k, f) => Object.keys(k[f]).reduce((s, id) => s + k[f][id], 0);
  const labels = order.kids.reduce((s, k) => s + count(k, 'q') + (k.own.w >= 5 && k.own.h >= 5 ? k.own.n : 0), 0), tags = order.kids.reduce((s, k) => s + count(k, 'tags'), 0);
  if (!labels && !tags) return { ok: false, error: 'Please add at least one label or tag.' };
  if (labels > 3000) return { ok: false, error: 'That is a very big order. Please send us a WhatsApp on 084 988 2977 so we can help you.' };

  const conf = config_();
  const cfg = { gap: set.gap, margin: Number(conf.settings.margin_mm) || 5, fee: set.fee, delivery: deliveryFee_(conf.settings.delivery_options, c.delivery), labels: set.labels, tags: set.tags, paper: set.paper,
    sizes: conf.sizes.map(s => ({ name: s.name, w: Math.round(s.width_cm * 10), h: Math.round(s.height_cm * 10), price: s.price })) };
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  let no, dir = null; const pics = {};
  try {
    const sh = schoolTab_();
    no = (test ? 'TEST-' : '') + 'BS-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyMMdd') + '-' + String(sh.getLastRow()).padStart(3, '0');
    order.kids.forEach((k, i) => {
      const m = String((o.pics || [])[i] || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+\/=]+)$/);
      if (!m || m[1].length > 4e6) return;
      if (!dir) dir = folderNamed_(SCHOOL_FOLDER).createFolder(no + ' ' + c.name.slice(0, 40));
      pics[i] = dir.createFile(Utilities.newBlob(Utilities.base64Decode(m[1]), 'image/jpeg', 'Timetable ' + k.name + '.jpg')).getId();
    });
    sh.appendRow([no, new Date(), c.name, "'" + c.phone, c.email, c.delivery + (c.address ? ': ' + c.address : ''), c.need, order.kids.map(k => k.name).join(', '), labels, tags,
      test ? 'TEST New' : 'New', '', c.notes, dir ? dir.getUrl() : '', JSON.stringify({ order: order, cfg: cfg, pics: pics }), '']);
  } finally { lock.releaseLock(); }

  try {
    const line = (a, b) => b ? '<br>' + a + ': ' + esc_(b) : '';
    MailApp.sendEmail({ to: SHOP_EMAIL, replyTo: validEmail_(c.email) ? c.email : SHOP_EMAIL, subject: c.name.trim() + ' - ' + no + ' (back to school quote)',
      htmlBody: (test ? '<p style="color:#b45309"><b>TEST REQUEST: sent from the test link.</b></p>' : '') + '<p><b>New back to school request ' + no + '</b></p>' +
        '<p>' + esc_(c.name) + line('WhatsApp', c.phone) + line('Email', c.email) + line('Delivery', c.delivery + (c.address ? ': ' + c.address : '')) + line('Needed by', c.need) + line('Note', c.notes) + '</p>' +
        '<p>' + order.kids.map(k => '<b>' + esc_(k.name) + '</b>: ' + (count(k, 'q') + k.own.n) + ' labels, ' + count(k, 'tags') + ' tags and timetables' +
          k.subs.map(s => '<br>&nbsp;&nbsp;Subject tag ' + esc_(s.name) + ': ' + esc_(s.bg || 'colour not given') + ' background, ' + esc_(s.col || 'colour not given') + ' subject').join('')).join('<br>') + '</p>' +
        '<p><a href="' + SITE + '/shop/#school">Open the quote in the shop app</a> to see the gang sheet, set the price and send it on WhatsApp.</p>' });
  } catch (err) { console.warn('School email ' + no + ': ' + err.message); }
  return { ok: true, no: no };
}

/* ---- the shop app ---- */
function schoolAdmin_() {
  const sh = ss_().getSheetByName('School quotes'), last = sh ? sh.getLastRow() : 0, set = schoolSettings_();
  if (last < 2) return { settings: set, quotes: [] };
  const from = Math.max(2, last - 299);   // the newest 300
  const quotes = sh.getRange(from, 1, last - from + 1, SCHOOL_HEAD.length).getValues().map(v => {
    try {
      const d = JSON.parse(v[SC.data - 1]);
      return { no: String(v[0]), date: v[1] instanceof Date ? v[1].getTime() : 0, status: String(v[SC.status - 1]).replace(/^TEST\s*/, '') || 'New', order: d.order, cfg: d.cfg, pics: d.pics || {},
        total: v[SC.total - 1] === '' ? null : Number(v[SC.total - 1]), folder: String(v[SC.files - 1] || ''), edit: JSON.parse(v[SC.edit - 1] || '{}') };
    } catch (e) { return null; }
  }).filter(Boolean).reverse();
  return { settings: set, quotes: quotes };
}
function schoolRow_(no) {
  const sh = schoolTab_(), r = rowOf_(sh, SC.no, no);
  if (!r) throw new Error('Quote not found.');
  return { sh: sh, r: r };
}
// { no, status?, edit?: Michelle's prices for this quote, total? }
function schoolSave_(o) {
  const x = schoolRow_(o.no), test = /^TEST-/.test(o.no);
  if (o.status != null) {
    if (SCHOOL_STATUS.indexOf(o.status) < 0) throw new Error('Unknown status.');
    x.sh.getRange(x.r, SC.status).setValue((test ? 'TEST ' : '') + o.status);
  }
  if (o.edit) {
    const s = JSON.stringify(o.edit);
    if (s.length > 20000) throw new Error('The message is too long.');
    x.sh.getRange(x.r, SC.edit).setValue(s);
  }
  if (o.total != null && isFinite(o.total)) x.sh.getRange(x.r, SC.total).setValue(Math.round(Number(o.total) * 100) / 100);
  return { ok: true };
}
/* An accepted quote becomes a row in the Orders tab (Web orders in the app) with the quote's own number, so it can
   never be there twice. Pressed again, it only brings the amount up to date, as long as the order isn't paid. { no } */
function schoolOrder_(o) {
  const x = schoolRow_(o.no), v = x.sh.getRange(x.r, 1, 1, SCHOOL_HEAD.length).getValues()[0], no = String(v[0]), test = /^TEST-/.test(no);
  const total = Number(v[SC.total - 1]) || 0, d = JSON.parse(v[SC.data - 1]), ship = Number(d.cfg.delivery) || 0, old = orderRow_(no);
  if (!(total > 0)) throw new Error('Please fill in the price first.');
  if (old) {
    if (old.paid > 0) throw new Error('This order is already paid, so its amount stays the same.');
    old.sh.getRange(old.r, OC.total, 1, 2).setValues([[total, total]]);
    old.sh.getRange(old.r, OC.ship).setValue(ship);
  } else {
    const status = String(v[SC.status - 1]).replace(/^TEST\s*/, '');
    if (!/^(Accepted|Printed)$/.test(status)) throw new Error('Only an accepted quote can move to Web orders.');
    const sh = ss_().getSheetByName('Orders'), nos = sh.getRange(1, OC.no, sh.getMaxRows(), 1).getValues();
    let r = nos.length;   // the last row with an order number: the Printed tick boxes run on far below it
    while (r > 1 && nos[r - 1][0] === '') r--;
    if (r === nos.length) sh.insertRowAfter(r);
    const c = d.order.c, n = d.order.kids.length;
    const notes = 'School quote for ' + (n > 1 ? n + ' children: ' : '') + v[7] + '. ' + [[v[8], 'labels'], [v[9], 'tags and timetables']].filter(y => Number(y[0]) > 0).map(y => y.join(' ')).join(', ') + '.' + (c.need ? ' Needed by ' + c.need + '.' : '') + (c.notes ? ' ' + c.notes : '');
    sh.getRange(r + 1, 1, 1, 15).setValues([[no, new Date(), c.name, "'" + c.phone, c.email || '', c.delivery + (c.address ? ': ' + c.address : ''), 'Back to school', 1, total, total,
      '', notes, String(v[SC.files - 1] || ''), (test ? 'TEST ' : '') + 'Waiting for EFT', ship]]);
    if (status === 'Printed') sh.getRange(r + 1, OC_PRINTED).setValue(true);
  }
  return { ok: true, order: adminOrders_().find(y => y.no === no) };
}
function schoolPic_(o) {
  const x = schoolRow_(o.no), id = (JSON.parse(x.sh.getRange(x.r, SC.data).getValue()).pics || {})[o.kid];
  if (!id) return { ok: false, error: 'No picture.' };
  return { ok: true, pic: 'data:image/jpeg;base64,' + Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()) };
}
function schoolSaveSettings_(s) {
  const keep = { open: s.open === true, fee: s.fee, gap: Math.min(20, Number(s.gap) || 0), paper: s.paper, labels: {}, tags: {} };
  (s.labels || []).forEach(l => { if (SCHOOL_LABELS[l.id]) keep.labels[l.id] = { w: Math.max(5, Math.min(280, Number(l.w) || SCHOOL_LABELS[l.id][0])), h: Math.max(5, Math.min(280, Number(l.h) || SCHOOL_LABELS[l.id][1])), price: l.price }; });
  SCHOOL_TAGS.forEach(id => { keep.tags[id] = (s.tags || {})[id]; });
  props_().setProperty('SCHOOL_SETTINGS', JSON.stringify(keep));
  clearItemsCache_();   // the main page button follows the switch
  return { ok: true, settings: schoolSettings_() };
}

/* ======================================================================
 * Costing screen of the shop app: what Michelle pays for the printer, film, ink and so on.
 * Kept in the Script Property COSTING as { start: {...}, now: {...} }: never in the Settings tab
 * (that is sent to the website) or in this file (the code is public). start = the figures from
 * the printer quote, now = what Michelle changed them to.
 * ====================================================================== */
function costing_() {
  let c = {};
  try { c = JSON.parse(prop_('COSTING') || '{}'); } catch (e) { console.warn('COSTING: ' + e.message); }
  return { start: c.start || null, now: c.now || c.start || {} };
}
// { figures: { name: number } } or { reset: true }
function costingSave_(o) {
  const c = costing_(), now = {};
  if (o.reset) { if (!c.start) throw new Error('There are no starting figures.'); c.now = c.start; }
  else {
    Object.keys(o.figures || {}).slice(0, 80).forEach(k => { const n = Number(o.figures[k]); if (/^\w{1,16}$/.test(k) && isFinite(n) && n >= 0) now[k] = n; });
    c.now = now;
  }
  props_().setProperty('COSTING', JSON.stringify(c));
  return { ok: true, costing: c };
}

/* ======================================================================
 * AURORA ORDER BOOK (shop app > Order Book)
 * Orders Michelle types in herself (WhatsApp, email). They live in their OWN spreadsheet,
 * "Aurora Order Book", not in the website's sheet. Its ID is in the Script Property BOOK_SHEET_ID.
 * To set up: run setupOrderBook once. Without the property the app does not show the Order Book.
 * Each row has a hidden ID, so two phones that add an order at the same time never overwrite each other.
 * ====================================================================== */
const BOOK_COLS = [['no', 'Order', 't'], ['name', 'Name', 't'], ['status', 'Status', 't'], ['date', 'Date', 'd'], ['via', 'Came in by', 't'], ['phone', 'WhatsApp', 't'], ['email', 'Email', 't'],
  ['type', 'Type', 't'], ['item', 'What they ordered', 't'], ['designs', 'Designs', 'n'], ['qty', 'How many', 'n'], ['price', 'Price each (R)', 'n'], ['ship', 'Delivery cost (R)', 'n'], ['total', 'Total (R)', 'n'],
  ['code', 'Discount code', 't'], ['disc', 'Discount (R)', 'n'], ['due', 'To pay (R)', 'n'], ['method', 'Payment method', 't'], ['paid', 'Paid (R)', 'n'], ['paidAt', 'Paid on', 'd'], ['ref', 'Payment reference', 't'],
  ['printed', 'Printed or made', 'y'], ['where', 'Delivery', 't'], ['notes', 'Notes', 't'], ['files', 'Files', 't'], ['auto', 'Paid filled in by the app (do not edit)', 'y'], ['id', 'ID (do not edit)', 't']];
const BOOK_STATUS = ['New', 'Waiting for EFT', 'Paid', 'Ready', 'Collected', 'Sent', 'Cancelled'];
function bookCol_(k) { return BOOK_COLS.findIndex(c => c[0] === k) + 1; }

function setupOrderBook() {
  if (prop_('BOOK_SHEET_ID')) { console.log('Already set up: ' + bookSheet_().getParent().getUrl()); return; }
  const ss = SpreadsheetApp.create('Aurora Order Book'), sh = ss.getSheets()[0], rows = sh.getMaxRows() - 1;
  ss.setSpreadsheetTimeZone(Session.getScriptTimeZone());
  sh.setName('Orders');
  if (sh.getMaxColumns() < BOOK_COLS.length) sh.insertColumnsAfter(sh.getMaxColumns(), BOOK_COLS.length - sh.getMaxColumns());
  sh.getRange(1, 1, 1, BOOK_COLS.length).setValues([BOOK_COLS.map(c => c[1])]).setFontWeight('bold').setBackground('#5e1520').setFontColor('#f6ead2');
  sh.setFrozenRows(1); sh.setFrozenColumns(2);
  BOOK_COLS.forEach((c, i) => { if (c[2] === 'd') sh.getRange(2, i + 1, rows, 1).setNumberFormat('dd/mm/yyyy'); });
  const status = sh.getRange(2, bookCol_('status'), rows, 1);
  status.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(BOOK_STATUS, true).setAllowInvalid(false).build());
  sh.setConditionalFormatRules(['#fff2cc', '#fce5cd', '#d9ead3', '#d9d2e9', '#b6d7a8', '#b6d7a8', '#f4cccc'].map((bg, i) =>
    SpreadsheetApp.newConditionalFormatRule().setRanges([status]).whenTextEqualTo(BOOK_STATUS[i]).setBackground(bg).build()));
  sh.hideColumns(bookCol_('auto'), 2);
  props_().setProperty('BOOK_SHEET_ID', ss.getId());
  console.log('Order Book made: ' + ss.getUrl());
}
function bookSheet_() {
  const id = prop_('BOOK_SHEET_ID');
  if (!id) throw new Error('The Order Book is not set up yet.');
  return SpreadsheetApp.openById(id).getSheetByName('Orders');
}
function bookRead_(sh) {
  const last = sh.getLastRow(), tz = Session.getScriptTimeZone();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, BOOK_COLS.length).getValues().map((v, i) => {
    const o = { row: i + 2 };
    BOOK_COLS.forEach(([k, , kind], j) => {
      const x = v[j];
      o[k] = kind === 'n' ? (x === '' || isNaN(x) ? null : Number(x)) : kind === 'y' ? x === true || /^yes$/i.test(x) : x instanceof Date ? Utilities.formatDate(x, tz, 'yyyy-MM-dd') : kind === 'd' ? (/^\d{4}-\d{2}-\d{2}$/.test(x) ? x : '') : String(x).replace(/^'/, '');
    });
    if (BOOK_STATUS.indexOf(o.status) < 0) o.status = 'New';
    return o;
  }).filter(o => o.no);
}
// For admin_load. A problem with this sheet must never stop the rest of the app.
function bookAdmin_() {
  if (!prop_('BOOK_SHEET_ID')) return null;
  try {
    const sh = bookSheet_();
    if (bookRead_(sh).some(o => !o.id)) {   // lines typed in the sheet itself: give them their hidden ID
      const lock = LockService.getScriptLock(); lock.waitLock(10000);
      try { bookRead_(sh).filter(o => !o.id).forEach(o => sh.getRange(o.row, bookCol_('id')).setValue('s' + Utilities.getUuid().slice(0, 13))); } finally { lock.releaseLock(); }
    }
    return { url: sh.getParent().getUrl(), orders: bookRead_(sh).map(o => { ['row', 'total', 'due'].forEach(k => delete o[k]); return o; }) };
  } catch (e) { console.error('Order Book: ' + e.message); return null; }
}
function bookFind_(all, o) { return all.find(x => x.id === String(o.id || '') && (x.id || x.no === String(o.no))); }
// { order } -> { no }: the order's number. Each line is one item; lines with the same number are one order.
// order.with = the ID of a saved line of the same order: only then may a number that is in use be shared.
// Otherwise another device used it first, and this order gets the next free number.
function bookSave_(p) {
  const o = p || {}, sh = bookSheet_(), all = bookRead_(sh), old = bookFind_(all, o);
  const mate = o.with ? all.find(x => x.id === String(o.with)) : null;
  let no = String(o.no || '');
  if (old && no === old.no) no = old.no;
  else if (mate) no = mate.no;
  else if (!/^AB-\d{3,7}$/.test(no) || all.some(x => x.no === no && x !== old))
    no = 'AB-' + String(all.reduce((m, x) => Math.max(m, Number((x.no.match(/\d+$/) || [0])[0])), 0) + 1).padStart(3, '0');
  const num = k => o[k] == null || o[k] === '' || !isFinite(o[k]) ? '' : Math.max(0, Math.min(1e7, Math.round(Number(o[k]) * 100) / 100));
  const total = Math.round(((num('price') || 0) * (num('qty') || 0) + (num('ship') || 0)) * 100) / 100;
  const own = { no: no, status: BOOK_STATUS.indexOf(o.status) < 0 ? 'New' : o.status, total: total, due: Math.max(0, Math.round((total - (num('disc') || 0)) * 100) / 100) };
  const row = BOOK_COLS.map(([k, , kind]) => {
    if (k in own) return own[k];
    if (kind === 'n') return num(k);
    if (kind === 'y') return o[k] === true ? 'yes' : '';
    if (kind === 'd') { const m = String(o[k] || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], m[2] - 1, +m[3]) : ''; }
    const t = String(o[k] == null ? '' : o[k]).slice(0, 1000);
    return t ? "'" + t : '';   // the ' keeps it as text: a phone number keeps its 0, and nothing becomes a formula
  });
  if (old) sh.getRange(old.row, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  return { ok: true, no: no };
}
function bookDelete_(o) {
  const sh = bookSheet_(), old = bookFind_(bookRead_(sh), o);
  if (old) sh.deleteRow(old.row);
  return { ok: true };
}
// Run in the editor to check the real sheet: adds an order, changes it, reads it back and removes it again.
function testOrderBook() {
  const id = 'test' + Date.now(), o = { id: id, no: 'AB-001', name: '=Test', status: 'Paid', date: '2026-12-31', phone: '0820000000', ref: '12/3', qty: 2, price: 10.5, ship: 5, disc: 1, paid: 25, paidAt: '2027-01-02', printed: true, notes: '- a\nb' };
  try {
    bookSave_(o); bookSave_(Object.assign(o, { qty: 3 }));
    bookSave_(Object.assign({}, o, { id: id + 'b', with: id }));   // a second item in the same order
    const all = bookAdmin_().orders, x = all.filter(y => y.id === id), two = all.filter(y => y.id === id + 'b' && x[0] && y.no === x[0].no).length === 1, bad = Object.keys(o).filter(k => k !== 'no' && (x[0] || {})[k] !== o[k]);
    console.log(x.length === 1 && two && !bad.length ? 'Order Book OK' : 'PROBLEM: ' + x.length + ' rows, wrong: ' + bad.join(', ') + ' ' + JSON.stringify(x));
  } finally { [id, id + 'b'].forEach(i => bookDelete_({ id: i })); }
  console.log('Orders left: ' + bookAdmin_().orders.length);
}

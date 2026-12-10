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
    ['gap_mm', 1, 'Space (mm) Auto arrange leaves between designs'],
    ['margin_mm', 5, 'Empty border (mm) around the edge of the sheet'],
    ['min_dpi', 300, 'Warn the customer when a design is below this DPI at its printed size'],
    ['print_dpi', 300, 'Resolution of the print file'],
    ['max_sheets', 20, 'Most copies of one sheet a customer can order'],
    ['delivery_options', 'Collect in SW5, Vanderbijlpark|Pretoria collection (monthly)|PUDO locker to locker (anywhere in SA)=65|PUDO to your door (anywhere in SA)=79', 'Choices in the delivery list, separated by |. Put a price after = to add it to the total (e.g. PUDO locker to locker=59)'],
    ['note', '', 'Optional short note shown under the price (e.g. a special or a holiday cut-off)']
  ]);
  tab_(ss, 'Orders', [
    ['Order', 'Date', 'Name', 'WhatsApp', 'Email', 'Delivery', 'Sheet', 'Number of sheets', 'Total (R)', 'To pay (R)', 'Designs', 'Notes', 'Files', 'Status', 'Delivery cost (R)', 'Account']
  ]);
  accountTabs_(ss);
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
  return { sizes, settings };
}

function doGet(e) {
  return json_(config_());
}

function doPost(e) {
  let o;
  try { o = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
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
      '<br>Total: R' + total + (ship ? ' (incl. R' + ship + ' delivery)' : '') + ' &nbsp; Paid in full before printing' + '<br>Designs on sheet: ' + (o.layout || []).length + '</p>' +
      (c.notes ? '<p>Notes: ' + esc_(c.notes) + '</p>' : '') +
      '<p>Customer confirmed: ' + ((c.confirmed || []).length >= 5 ? 'spelling, layout, quality, rights to use the designs, and no returns on custom prints' : esc_((c.confirmed || []).join(', ') || 'nothing')) + '</p>' +
      (o.originals_left_out ? '<p>Some original design files were too big to include; the print file is complete.</p>' : '') +
      '<p><a href="' + dir.getUrl() + '">Open the order folder</a> (print file, original designs and layout)<br>' +
      '<a href="' + printFile.getUrl() + '">Open the print file</a></p>' +
      '<p><a href="https://wa.me/' + waNumber_(c.phone) + '">WhatsApp the customer</a></p>';
    MailApp.sendEmail({ to: SHOP_EMAIL, subject: String(c.name).trim() + ' - ' + no, htmlBody: html, replyTo: c.email || SHOP_EMAIL });

    return json_({ ok: true, order: no, total: total, deposit: deposit, saved: savedId, savedFor: savedId ? owner : '' });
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

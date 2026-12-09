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
    ['gap_mm', 3, 'Space (mm) Auto arrange leaves between designs'],
    ['margin_mm', 5, 'Empty border (mm) around the edge of the sheet'],
    ['min_dpi', 300, 'Warn the customer when a design is below this DPI at its printed size'],
    ['print_dpi', 300, 'Resolution of the print file'],
    ['max_sheets', 20, 'Most copies of one sheet a customer can order'],
    ['delivery_options', 'Collect in SW5, Vanderbijlpark|Pretoria collection (monthly)|Drop-off in Vanderbijlpark|PUDO locker to locker (anywhere in SA)=59|PUDO to your door (anywhere in SA)=79', 'Choices in the delivery list, separated by |. Put a price after = to add it to the total (e.g. PUDO locker to locker=59)'],
    ['note', '', 'Optional short note shown under the price (e.g. a special or a holiday cut-off)']
  ]);
  tab_(ss, 'Orders', [
    ['Order', 'Date', 'Name', 'WhatsApp', 'Email', 'Delivery', 'Sheet', 'Number of sheets', 'Total (R)', 'Deposit (R)', 'Designs', 'Notes', 'Files', 'Status', 'Delivery cost (R)']
  ]);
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
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const o = JSON.parse(e.postData.contents);
    const c = o.customer || {};
    if (!c.name || !c.phone) return json_({ ok: false, error: 'Please add your name and WhatsApp number.' });

    // Never trust the price sent by the browser: look it up in the Sizes tab.
    const size = config_().sizes.find(s => s.name === (o.sheet && o.sheet.name));
    if (!size) return json_({ ok: false, error: 'That sheet size is no longer available. Please refresh the page.' });
    const max = Number(config_().settings.max_sheets) || 20;
    const qty = Math.min(max, Math.max(1, parseInt(o.qty, 10) || 1));
    const ship = deliveryFee_(config_().settings.delivery_options, c.delivery);
    const total = size.price * qty + ship, deposit = Math.ceil(total / 2);
    const where = (c.delivery || '') + (c.address ? ': ' + c.address : '');

    const ss = ss_();
    const orders = ss.getSheetByName('Orders');
    if (orders.getRange(1, 15).getValue() === '') orders.getRange(1, 15).setValue('Delivery cost (R)').setFontWeight('bold');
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
      (o.layout || []).length, c.notes || '', dir.getUrl(), o.test ? 'TEST (ignore)' : 'New', ship]);

    const html =
      (o.test ? '<p style="color:#b45309"><b>TEST ORDER: sent from the test link. Do not print.</b></p>' : '') +
      '<p><b>New gang sheet order ' + no + '</b></p>' +
      '<p>' + esc_(c.name) + '<br>WhatsApp: ' + esc_(c.phone) + (c.email ? '<br>Email: ' + esc_(c.email) : '') +
      '<br>Delivery: ' + esc_(where) + (ship ? ' (R' + ship + ')' : '') + '</p>' +
      '<p>Sheet: ' + esc_(size.name) + ' (' + Math.round(size.width_cm * 10) + ' x ' + Math.round(size.height_cm * 10) + ' mm) x ' + qty +
      '<br>Total: R' + total + (ship ? ' (incl. R' + ship + ' delivery)' : '') + ' &nbsp; Deposit (50%): R' + deposit + '<br>Designs on sheet: ' + (o.layout || []).length + '</p>' +
      (c.notes ? '<p>Notes: ' + esc_(c.notes) + '</p>' : '') +
      '<p>Customer confirmed: ' + ((c.confirmed || []).length >= 5 ? 'spelling, layout, quality, rights to use the designs, and no returns on custom prints' : esc_((c.confirmed || []).join(', ') || 'nothing')) + '</p>' +
      (o.originals_left_out ? '<p>Some original design files were too big to include; the print file is complete.</p>' : '') +
      '<p><a href="' + dir.getUrl() + '">Open the order folder</a> (print file, original designs and layout)<br>' +
      '<a href="' + printFile.getUrl() + '">Open the print file</a></p>' +
      '<p><a href="https://wa.me/' + waNumber_(c.phone) + '">WhatsApp the customer</a></p>';
    MailApp.sendEmail({ to: SHOP_EMAIL, subject: (o.test ? '[TEST] ' : '') + 'Gang sheet order ' + no + ' from ' + c.name + ' (R' + total + ')', htmlBody: html, replyTo: c.email || SHOP_EMAIL });

    return json_({ ok: true, order: no, total: total, deposit: deposit });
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

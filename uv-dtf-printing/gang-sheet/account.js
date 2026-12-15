/* ======================================================================
   CUSTOMER ACCOUNTS for the gang sheet builder.
   Sign in with an emailed 6-digit code, save sheets to "My designs",
   open a saved sheet again to change it or reorder it.
   Talks to the same Google Apps Script as the orders (ORDER_API).
   Loaded after the builder's own script, so it can use its state
   (images, items, sizeIdx, qty, CFG ...) directly.
   ====================================================================== */
(() => {
const API = AURORA_GANG.ORDER_API;
const KEY = "aurora_account";
const PREVIEW = !API;                       // claude.ai preview: fake account kept in this browser
let acct = null;                            // { token, email, name, phone }
let list = [];                              // saved designs
let editing = null;                         // { id, title } of the saved design open in the builder
const fileOf = {};                          // builder image id -> { file, cur } when it came from the open saved design
try { acct = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}

/* ---------------- server ---------------- */
async function call(o) {
  if (PREVIEW) return mock(o);
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(o) });
  const j = await r.json();
  if (j.signedOut) { forget(); paint(); }
  return j;
}
function remember(j) {
  acct = { token: j.token || acct.token, email: j.account.email, name: j.account.name, phone: j.account.phone, delivery: j.account.delivery || "", address: j.account.address || "", hasPassword: !!j.account.hasPassword };
  try { localStorage.setItem(KEY, JSON.stringify(acct)); } catch (e) {}
  if (j.designs) list = j.designs;
}
function forget() { acct = null; list = []; editing = null; try { localStorage.removeItem(KEY); } catch (e) {} }

/* ---------------- top bar ---------------- */
const bar = $("acctBar");
function paint() {
  bar.innerHTML = acct
    ? `<span class="who"></span> · <button type="button" class="linkbtn" data-a="mine">My designs${list.length ? ` (${list.length})` : ""}</button> · <button type="button" class="linkbtn" data-a="out">Sign out</button>`
    : `<button type="button" class="linkbtn" data-a="in">Sign in</button> to save your designs and order them again`;
  if (acct) bar.querySelector(".who").textContent = acct.name ? "Hi " + acct.name.split(" ")[0] : acct.email;
  $("saveRow").hidden = false;
  $("saveBtn").textContent = editing ? "Save changes" : "Save to My designs";
  $("saveAsNew").hidden = !editing;
  $("editingNote").hidden = !editing;
  if (editing) $("editingNote").querySelector("b").textContent = editing.title;
  $("saveHint").textContent = acct ? "" : "You'll be asked to sign in first. It's free.";
  fillForm();
}
bar.addEventListener("click", e => {
  const a = e.target.dataset.a;
  if (a === "in") openSignIn();
  if (a === "mine") openMine();
  if (a === "out") { call({ action: "logout", token: acct.token }).catch(() => {}); forget(); paint(); note("You're signed out."); }
});
/* Fill the order form with what we know: the account first, then this device's last order.
   Only empty boxes are filled, so nothing the customer typed is replaced. */
const LAST = "aurora_last_order";
function lastOrder() { try { return JSON.parse(localStorage.getItem(LAST) || "{}"); } catch (e) { return {}; } }
function fillForm() {
  const f = $("form"), last = lastOrder(), a = acct || {};
  const put = (el, v) => { if (v && !el.value) el.value = v; };
  put(f.name, a.name || last.name); put(f.phone, a.phone || last.phone); put(f.email, a.email || last.email);
  const del = a.delivery || last.delivery, addr = a.delivery ? a.address : last.address;
  if (del && !$("delivery").value) pendingDel = { del, addr };
  applyDelivery();
}
let pendingDel = null;
function applyDelivery() {
  const sel = $("delivery");
  if (!pendingDel || sel.value || ![...sel.options].some(o => o.value === pendingDel.del)) return;
  if (pendingDel.addr && !$("addr").value) $("addr").value = pendingDel.addr;  // before "change", so door delivery can split it into its fields
  sel.value = pendingDel.del; sel.dispatchEvent(new Event("change"));
  pendingDel = null;
}
// the delivery list is filled once the prices have loaded
new MutationObserver(applyDelivery).observe($("delivery"), { childList: true });
function note(t) { alertMsg(t); }

/* ---------------- dialog ---------------- */
const dlg = $("acctDlg"), body = $("acctBody");
$("acctClose").onclick = () => dlg.close();
function show(html) { body.innerHTML = html; if (!dlg.open) dlg.showModal(); }
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
let afterSignIn = null;
/* small in-page questions (no browser pop-ups) */
function ask(title, text, def, okLabel) {
  return new Promise(res => {
    show(`<h3>${esc(title)}</h3>${text ? `<p class="muted">${text}</p>` : ""}<form id="askF">${def !== null ? `<label>Name<input name="v" maxlength="80" value="${esc(def)}"></label>` : ""}
      <div class="cfbtns"><button type="button" class="btn ghost" id="askNo">Cancel</button><button class="btn" type="submit">${esc(okLabel)}</button></div></form>`);
    const f = $("askF");
    if (f.v) { f.v.focus(); f.v.select(); }
    let done = false;
    const end = v => { if (done) return; done = true; dlg.removeEventListener("close", onClose); res(v); };
    const onClose = () => end(null);
    dlg.addEventListener("close", onClose);
    $("askNo").onclick = () => { end(null); dlg.close(); };
    f.onsubmit = e => { e.preventDefault(); end(f.v ? f.v.value.trim() : true); };
  });
}

function openSignIn(then, create) {
  afterSignIn = then || null;
  show(`<h3>${create ? "Create your free account" : "Sign in"}</h3>
    <p class="muted">${create ? "Type your email and tap <b>Email me a code</b>. We'll send you a 6-digit code to confirm it. That's all: no form to fill in. After that you can set a password if you like. Already have an account? Use your password or a code here too." : "Sign in to keep your gang sheets and order them again later."}</p>
    <form id="siEmail"><label>Your email<input name="email" type="email" autocomplete="email" required value="${esc($("form").email.value || "")}"></label>
    <label>Password <span class="muted" style="font-weight:400">(only if you've set one)</span><input name="pw" type="password" autocomplete="current-password"></label>
    <p class="err" hidden></p>
    <div class="cfbtns"><button class="btn ghost" type="button" id="siCodeBtn">Email me a code</button><button class="btn" type="submit" id="siPwBtn">Sign in</button></div>
    <p class="muted" style="margin:.7rem 0 0;font-size:.85rem">No password yet, or forgot it? Tap <b>Email me a code</b> and we'll send a 6-digit code to your email.</p></form>`);
  const f = $("siEmail"), err = f.querySelector(".err");
  f.email.focus();
  const bad = t => { err.textContent = t; err.hidden = false; };
  const emailOk = () => { const v = f.email.value.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { bad("Please type a valid email address."); return ""; } return v; };
  $("siCodeBtn").onclick = async () => {
    err.hidden = true; const email = emailOk(); if (!email) return;
    const btn = $("siCodeBtn"); btn.disabled = true; btn.textContent = "Sending…";
    try {
      const j = await call({ action: "login_start", email });
      if (!j.ok) throw new Error(j.error);
      askCode(email);
    } catch (ex) { bad(ex.message || "Couldn't send the code. Please try again."); btn.disabled = false; btn.textContent = "Email me a code"; }
  };
  f.onsubmit = async e => {
    e.preventDefault(); err.hidden = true;
    const email = emailOk(); if (!email) return;
    if (!f.pw.value) return $("siCodeBtn").click();   // no password typed: send a code
    const btn = $("siPwBtn"); btn.disabled = true; btn.textContent = "Checking…";
    try {
      const j = await call({ action: "login_password", email, password: f.pw.value });
      if (!j.ok) throw new Error(j.error);
      signedIn(j, false);
    } catch (ex) { bad(ex.message); btn.disabled = false; btn.textContent = "Sign in"; }
  };
}
/* Before sending, a guest is asked once if they'd like a free account (Edwill). Either
   way the order goes on: "then" carries on with sending. */
function offerAccount(then) {
  show(`<h3>Would you like a free account?</h3>
    <p>With an account we keep your gang sheet for you, so you can:</p>
    <ul><li>open it again and order it again any time</li><li>change it and send it as a new order</li><li>skip typing your details next time</li></ul>
    <p class="muted" style="font-size:.88rem">It's free: just your email and a 6-digit code we email you, or you can set a password.</p>
    <div class="cfbtns"><button type="button" class="btn ghost" id="oaNo">No thanks, send without an account</button><button type="button" class="btn" id="oaYes">Create my free account</button></div>`);
  $("oaNo").onclick = () => { dlg.close(); then(); };
  $("oaYes").onclick = () => openSignIn(() => { dlg.close(); then(); }, true);
}
function signedIn(j, viaCode) {
  remember(j); paint();
  const then = afterSignIn; afterSignIn = null;
  const finish = () => { if (then) then(); else { dlg.close(); note(`✓ Signed in as ${acct.email}.`); } };
  if (viaCode && !j.account.hasPassword) return offerPassword(finish);
  finish();
}
/* After signing in with a code: offer a password for next time (optional). */
function offerPassword(done, change) {
  show(`<h3>${change ? "Change your password" : "Set a password for next time?"}</h3>
    <p class="muted">${change ? "Type a new password for " + esc(acct.email) + "." : "You're signed in. If you like, choose a password so next time you can sign in without waiting for an email. You can always use an emailed code instead."}</p>
    <form id="pwF"><label>New password <span class="muted" style="font-weight:400">(at least 6 characters)</span><input name="pw" type="password" autocomplete="new-password" minlength="6" required></label>
    <label><input type="checkbox" id="pwShow" style="width:auto;display:inline;margin:0 .4rem 0 0">Show password</label>
    <p class="err" hidden></p>
    <div class="cfbtns"><button class="btn ghost" type="button" id="pwSkip">${change ? "Cancel" : "Not now"}</button><button class="btn" type="submit">Save password</button></div></form>`);
  const f = $("pwF"), err = f.querySelector(".err");
  f.pw.focus();
  $("pwShow").onchange = () => { f.pw.type = $("pwShow").checked ? "text" : "password"; };
  $("pwSkip").onclick = () => done();
  f.onsubmit = async e => {
    e.preventDefault();
    if (f.pw.value.length < 6) { err.textContent = "Please use at least 6 characters."; err.hidden = false; return; }
    const btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Saving…";
    try {
      const j = await call({ action: "set_password", token: acct.token, password: f.pw.value });
      if (!j.ok) throw new Error(j.error);
      acct.hasPassword = true; try { localStorage.setItem(KEY, JSON.stringify(acct)); } catch (e) {}
      done(); note("✓ Password saved. Next time, sign in with your email and password.");
    } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = "Save password"; }
  };
}
function askCode(email) {
  show(`<h3>Check your email</h3>
    <p class="muted">We sent a 6-digit code to <b>${esc(email)}</b>. It can take a minute, and may land in Spam or Promotions.${PREVIEW ? " <br><i>Preview: no email is sent. Use 123456.</i>" : ""}</p>
    <form id="siCode"><label>Code<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required class="code"></label>
    <p class="err" hidden></p>
    <div class="cfbtns"><button type="button" class="btn ghost" id="siBack">Use another email</button><button class="btn" type="submit">Sign in</button></div></form>`);
  const f = $("siCode");
  f.code.focus();
  $("siBack").onclick = () => openSignIn(afterSignIn);
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector("button[type=submit]"), err = f.querySelector(".err");
    btn.disabled = true; btn.textContent = "Checking…";
    try {
      const j = await call({ action: "login_verify", email, code: f.code.value });
      if (!j.ok) throw new Error(j.error);
      signedIn(j, true);
    } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = "Sign in"; }
  };
}

/* ---------------- My designs ---------------- */
async function openMine() {
  show(`<h3>My designs</h3><p class="muted">Loading…</p>`);
  try {
    const j = await call({ action: "me", token: acct.token });
    if (!j.ok) throw new Error(j.error);
    remember(j); paint(); drawMine();
  } catch (ex) { show(`<h3>My designs</h3><p class="err"></p>`); body.querySelector(".err").textContent = ex.message; }
}
const day = iso => new Date(iso).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
function drawMine(msg) {
  show(`<h3>My designs</h3>
    <p class="muted">${list.length ? "Open a sheet to change it or order it again. Designs are kept for 6 months after you last open or order them." : "Nothing saved yet. Build a sheet, then tap <b>Save to My designs</b>. Every sheet you order while signed in is saved here too."}</p>
    <p class="muted" style="font-size:.85rem;margin:.3rem 0 0">Signed in as ${esc(acct.email)} · <button type="button" class="linkbtn" id="pwLink" style="color:var(--wine)">${acct.hasPassword ? "Change password" : "Set a password"}</button></p>
    ${msg ? `<p class="okmsg">${esc(msg)}</p>` : ""}
    <div class="mine">${list.map(d => `<div class="md" data-id="${esc(d.id)}">
      <div class="mt">${d.thumb ? `<img alt="" src="${esc(d.thumb)}">` : ""}</div>
      <div class="mi"><b class="tt"></b><span class="muted">${esc(d.sheet)} · ${d.count} design${d.count === 1 ? "" : "s"}${d.order ? ` · ordered (${esc(d.order)})` : ""}</span>
      <span class="muted">Saved ${day(d.used)} · kept until ${day(d.keepUntil)}</span>
      <span class="acts"><button type="button" class="btn small" data-a="open">Open</button><button type="button" class="btn small ghost" data-a="ren">Rename</button><button type="button" class="btn small ghost del" data-a="del">Delete</button></span></div></div>`).join("")}</div>`);
  $("pwLink").onclick = () => offerPassword(() => drawMine(), acct.hasPassword);
  body.querySelectorAll(".md").forEach(el => { el.querySelector(".tt").textContent = list.find(d => d.id === el.dataset.id).title; });
  body.onclick = async e => {
    const a = e.target.dataset.a, el = e.target.closest(".md"); if (!a || !el) return;
    const d = list.find(x => x.id === el.dataset.id);
    if (a === "open") return openDesign(d);
    if (a === "ren") {
      const t = await ask("Rename this sheet", "", d.title, "Save name");
      if (!t) return t === null ? undefined : drawMine();
      const j = await call({ action: "rename_design", token: acct.token, id: d.id, title: t });
      if (j.ok) { list = j.designs; if (editing && editing.id === d.id) editing.title = t; paint(); }
      drawMine();
    }
    if (a === "del") {
      if (e.target.dataset.sure !== "1") { e.target.dataset.sure = "1"; e.target.textContent = "Tap again to delete"; return; }
      e.target.disabled = true;
      const j = await call({ action: "delete_design", token: acct.token, id: d.id });
      if (j.ok) { list = j.designs; if (editing && editing.id === d.id) { editing = null; } paint(); drawMine("Deleted."); }
    }
  };
}
const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("An image could not be opened.")); i.src = url; });
async function openDesign(d) {
  if (items.length && !(await ask("Open this sheet?", "What's on your sheet now will be replaced by the saved sheet.", null, "Open it"))) return drawMine();
  show(`<h3>Opening ${esc(d.title)}…</h3><p class="muted" id="opn">Loading the sheet…</p>`);
  try {
    const j = await call({ action: "get_design", token: acct.token, id: d.id });
    if (!j.ok) throw new Error(j.error);
    const ids = Object.keys(j.images), got = {};
    let n = 0;
    await Promise.all(ids.map(async k => {
      const meta = j.images[k];
      const r = await call({ action: "get_image", token: acct.token, id: d.id, file: meta.file });
      if (!r.ok) throw new Error(r.error);
      const url = `data:${r.type || meta.type};base64,${r.b64}`;
      const img = await loadImg(url);
      got[k] = { name: meta.name, type: r.type || meta.type, dataURL: url, pxW: img.naturalWidth, pxH: img.naturalHeight, img, opaque: isOpaque(img, r.type || meta.type), file: meta.file };
      $("opn").textContent = `Loading images… ${++n} of ${ids.length}`;
    }));
    // empty the builder
    Object.keys(images).forEach(k => { images[k].gone = true; showThumb(k); });
    $("thumbs").innerHTML = "";
    $("added").hidden = true;   // the "x is uploaded" note was about the old sheet
    Object.keys(fileOf).forEach(k => delete fileOf[k]);
    const map = {};
    for (const k of ids) {
      const id = "i" + nextId++, im = got[k];
      im.vers = [verOf(im)]; im.cur = 0;
      images[id] = im; map[k] = id; fileOf[id] = { file: im.file, cur: 0 };
      addThumb(id);
    }
    let si = CFG.sizes.findIndex(s => s.name === (j.sheet && j.sheet.name));
    if (si < 0) si = CFG.sizes.findIndex(s => j.sheet && s.width_cm === j.sheet.width_cm && s.height_cm === j.sheet.height_cm);
    if (si >= 0) sizeIdx = si;
    qty = Math.max(1, Math.min(set("max_sheets"), j.qty || 1));
    items = j.layout.filter(l => map[l.design]).map(l => ({ id: "t" + nextId++, img: map[l.design], x: l.x_mm, y: l.y_mm, w: l.w_mm, h: l.h_mm, rot: l.rotate || 0 }));
    selId = null; undoStack.length = 0; redoStack.length = 0; lastState = null;
    editing = { id: j.id, title: j.title };
    drawSizes(); layoutSheet(); refreshUpload(); paint();
    dlg.close();
    $("sheetWrap").scrollIntoView({ behavior: "smooth", block: "start" });
    note(si < 0 ? `Opened "${j.title}". Its sheet size is no longer available, so please pick a size and check the layout.` : `✓ Opened "${j.title}". Change anything you like, then save or order it.`);
  } catch (ex) { show(`<h3>Couldn't open that sheet</h3><p class="err"></p><div class="cfbtns"><button type="button" class="btn ghost" id="bk">Back to My designs</button></div>`); body.querySelector(".err").textContent = ex.message; $("bk").onclick = openMine; }
}

/* ---------------- save ---------------- */
function thumbnail() {
  const W = sheetW(), H = sheetH(), k = 200 / Math.max(W, H);
  const c = document.createElement("canvas"); c.width = Math.round(W * k); c.height = Math.round(H * k);
  const x = c.getContext("2d"); x.fillStyle = "#fffaf1"; x.fillRect(0, 0, c.width, c.height);
  drawItems(x, k);
  return c.toDataURL("image/jpeg", 0.72);
}
function payload(asNew) {
  const used = [...new Set(items.map(i => i.img))], s = S();
  return {
    sheet: { name: s.name, width_cm: s.width_cm, height_cm: s.height_cm }, qty,
    layout: items.map(it => ({ design: it.img, x_mm: +it.x.toFixed(1), y_mm: +it.y.toFixed(1), w_mm: +it.w.toFixed(1), h_mm: +it.h.toFixed(1), rotate: it.rot })),
    designs: used.map(id => {
      const im = images[id], same = !asNew && editing && fileOf[id] && fileOf[id].cur === im.cur;
      return same ? { id, name: im.name, type: im.type, px: [im.pxW, im.pxH], file: fileOf[id].file }
                  : { id, name: im.name, type: im.type, px: [im.pxW, im.pxH], b64: im.dataURL.split(",")[1] };
    }),
    thumb: thumbnail()
  };
}
async function save(asNew) {
  if (!items.length) return note("Add at least one design to your sheet first.");
  if (!acct) return openSignIn(() => save(asNew));
  let title = editing && !asNew ? editing.title : await ask("Save to My designs", "Give this sheet a name so you can find it again.", `${S().name} sheet, ${new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}`, "Save");
  if (dlg.open) dlg.close();
  if (title === null) return;
  title = title || "My gang sheet";
  const o = Object.assign({ action: "save_design", token: acct.token, title, designId: asNew ? "" : editing ? editing.id : "" }, payload(asNew));
  const size = o.designs.reduce((a, d) => a + (d.b64 ? d.b64.length : 0), 0);
  if (size > 45e6) return note("These images are too big to save together (Google takes about 45 MB). Try fewer or smaller images.");
  const btn = asNew ? $("saveAsNew") : $("saveBtn"); btn.disabled = true; btn.textContent = "Saving…";
  try {
    const j = await call(o);
    if (!j.ok) throw new Error(j.error);
    list = j.designs || list;
    editing = { id: j.id, title };
    // what's saved now becomes the "unchanged" copy for the next save
    Object.keys(fileOf).forEach(k => delete fileOf[k]);
    refreshFiles(j.id);
    note(`✓ Saved to My designs as "${title}".`);
  } catch (ex) { note(ex.message || "Couldn't save. Please try again."); }
  finally { btn.disabled = false; paint(); }
}
/* After a save, ask which Drive file holds each image so the next save only sends changed ones. */
async function refreshFiles(id) {
  try {
    const j = await call({ action: "get_design", token: acct.token, id });
    if (!j.ok) return;
    const byName = {};
    for (const k of Object.keys(j.images)) byName[k] = j.images[k].file;
    for (const k of Object.keys(byName)) if (images[k]) fileOf[k] = { file: byName[k], cur: images[k].cur };
  } catch (e) {}
}
$("saveBtn").onclick = () => save(false);
$("saveAsNew").onclick = () => save(true);

/* ---------------- orders ---------------- */
// The builder asks for these when sending an order.
AURORA_GANG.account = {
  signedIn: () => !!acct,
  offer: offerAccount,
  extra: () => acct ? { token: acct.token, designId: editing ? editing.id : "", title: editing ? editing.title : "", thumb: thumbnail() } : {},
  sent: (j, o) => {
    try { const c = o.customer; localStorage.setItem(LAST, JSON.stringify({ name: c.name, phone: c.phone, email: c.email, delivery: c.delivery, address: c.address })); } catch (e) {}
    if (PREVIEW && acct) {   // preview: save it in this browser like the real site does
      const pl = payload(true);
      mock(Object.assign({ action: "save_design", token: acct.token, title: editing && editing.title || `${o.sheet.name} sheet, order PREVIEW`, designId: editing ? editing.id : "", order: "PREVIEW" }, pl)).then(r => { if (r.ok) { list = r.designs; paint(); } });
      return "This sheet is saved in My designs, so you can order it again any time.";
    }
    if (!acct) return j.saved ? `Your sheet is saved under ${esc(j.savedFor)}. Tap <b>Sign in</b> at the top with that email any time to open it again or reorder it.` : "";
    if (j.saved) { editing = { id: j.saved, title: editing ? editing.title : "" }; call({ action: "me", token: acct.token }).then(r => { if (r.ok) { remember(r); paint(); } }).catch(() => {}); }
    return j.saved ? "This sheet is saved in My designs, so you can order it again any time." : "";
  },
  signedIn: () => !!acct
};

/* ---------------- preview mode (no server) ---------------- */
const MK = "aurora_account_preview";
function mockDb() { try { return JSON.parse(localStorage.getItem(MK) || '{"designs":{}}'); } catch (e) { return { designs: {} }; } }
function mockSave(db) { try { localStorage.setItem(MK, JSON.stringify(db)); } catch (e) { /* too big for this browser's storage: keep in memory */ mockMem = db; } }
let mockMem = null;
async function mock(o) {
  await new Promise(r => setTimeout(r, 400));
  const db = mockMem || mockDb(), email = acct ? acct.email : "";
  const mine = () => Object.values(db.designs).filter(d => d.email === (acct ? acct.email : "")).map(d => ({ id: d.id, title: d.title, saved: d.saved, used: d.used,
    keepUntil: new Date(new Date(d.used).setMonth(new Date(d.used).getMonth() + 6)).toISOString(), sheet: d.sheet.name, count: d.layout.length, order: d.order || "", thumb: d.thumb, qty: d.qty })).sort((a, b) => b.used.localeCompare(a.used));
  switch (o.action) {
    case "login_start": return { ok: true };
    case "login_verify": {
      if (String(o.code).replace(/\D/g, "") !== "123456") return { ok: false, error: "That code is not right. Please check the email and try again." };
      acct = { token: "preview", email: o.email.toLowerCase() };
      return { ok: true, token: "preview", account: { email: acct.email, name: "", phone: "", hasPassword: !!(db.pw || {})[acct.email] }, designs: mine() };
    }
    case "me": return { ok: true, account: { email, name: acct.name || "", phone: acct.phone || "", hasPassword: !!(db.pw || {})[email] }, designs: mine() };
    case "set_password": db.pw = db.pw || {}; db.pw[email] = o.password; mockSave(db); return { ok: true };
    case "login_password": {
      const e2 = String(o.email).toLowerCase();
      if (!(db.pw || {})[e2] || db.pw[e2] !== o.password) return { ok: false, error: "That email and password don't match. If you haven't set a password yet, or forgot it, tap \"Email me a code\" instead." };
      acct = { token: "preview", email: e2 };
      return { ok: true, token: "preview", account: { email: e2, name: "", phone: "", hasPassword: true }, designs: mine() };
    }
    case "logout": return { ok: true };
    case "save_design": {
      const id = o.designId && db.designs[o.designId] ? o.designId : "D" + Date.now();
      const old = db.designs[id], files = {};
      o.designs.forEach(d => { files[d.id] = { file: d.b64 ? "f" + Math.random().toString(36).slice(2) : d.file, name: d.name, type: d.type, px: d.px, b64: d.b64 || (old && Object.values(old.images).find(x => x.file === d.file) || {}).b64 }; });
      const now = new Date().toISOString();
      db.designs[id] = { id, email, title: o.title, saved: old ? old.saved : now, used: now, sheet: o.sheet, qty: o.qty, layout: o.layout, images: files, thumb: o.thumb, order: o.order || (old && old.order) };
      mockSave(db);
      return { ok: true, id, designs: mine() };
    }
    case "get_design": {
      const d = db.designs[o.id]; if (!d) return { ok: false, error: "That design was not found." };
      const images = {}; Object.entries(d.images).forEach(([k, v]) => images[k] = { file: v.file, name: v.name, type: v.type, px: v.px });
      return { ok: true, id: d.id, title: d.title, sheet: d.sheet, qty: d.qty, layout: d.layout, images };
    }
    case "get_image": { const d = db.designs[o.id], f = d && Object.values(d.images).find(x => x.file === o.file); return f ? { ok: true, type: f.type, b64: f.b64 } : { ok: false, error: "That image was not found." }; }
    case "delete_design": delete db.designs[o.id]; mockSave(db); return { ok: true, designs: mine() };
    case "rename_design": if (db.designs[o.id]) db.designs[o.id].title = o.title; mockSave(db); return { ok: true, designs: mine() };
  }
  return { ok: false, error: "Unknown request." };
}

/* ---------------- start ---------------- */
paint();
if (acct && !PREVIEW) call({ action: "me", token: acct.token }).then(j => { if (j.ok) { remember(j); paint(); } }).catch(() => {});
else if (acct) mock({ action: "me" }).then(j => { list = j.designs; paint(); });
})();

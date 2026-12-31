/* The customer's back to school page: fill in what each child needs, send it to Michelle for a quote.
   Label sizes, delivery choices and whether the page is open come from the Apps Script (?action=school).
   Michelle opens and closes the page in the shop app (School > Page is open). While it is closed only the
   test link (?test=1) and Netlify previews show the form, and requests from there are marked TEST. */
(() => {
'use strict';
const { esc, GROUP_HINT, TAGS, ACRYLIC, FONTS, newSub, newKid, nameSize, labelSvg, subTags, subjects, itemsOf, tagsOf, withSizes, forgetWidths } = window.AuroraSchool;
const GANG = window.AURORA_GANG || {}, API = GANG.ORDER_API;
const TEST = GANG.PREVIEW || /[?&]test=1\b/.test(location.search);
const $ = id => document.getElementById(id);
const KEY = 'aurora_school_form_v1';
const CARDS = [['pencils', 'pencil'], ['eraser', 'small'], ['ruler', 'ruler'], ['book', 'book'], ['case', 'case'], ['lunch', 'lunch']];
const newOrder = () => ({ kids: [newKid()], c: { name: '', phone: '', email: '', need: new Date() < new Date(2027, 0, 13) ? '2027-01-13' : '', delivery: '', address: '', notes: '' } });
let DELIVERY = ['Collect in SW5, Vanderbijlpark'];
const S = { cfg: { labels: withSizes() }, order: newOrder(), kid: 0 };
/* A form saved before each subject had its own colours: give every subject the colours that were typed. */
const oldSubs = k => !k.subs && k.subjects ? { subs: subjects(k).map(n => newSub(n, ...(k.tagCol?.subject || []))) } : {};
/* The form is kept in this browser until it is sent, so a refresh loses nothing. */
let saveT; const saveNow = () => { clearTimeout(saveT); saveT = 0; try { localStorage.setItem(KEY, JSON.stringify(S.order)); } catch (e) {} };
function save() { clearTimeout(saveT); saveT = setTimeout(saveNow, 300); }
addEventListener('pagehide', () => { if (saveT) saveNow(); });
try { const o = JSON.parse(localStorage.getItem(KEY)); if (o && o.kids && o.kids.length) { S.order = { kids: o.kids.map(k => ({ ...newKid(), ...oldSubs(k), ...k })), c: { ...newOrder().c, ...o.c } }; } } catch (e) {}

const kid = () => S.order.kids[S.kid];
const btns = (key, list, cur) => `<div class="opts">${list.map(([html, name], i) => `<button type="button" data-set="${key}" data-v="${i}" aria-pressed="${i === cur}">${html}${esc(name)}</button>`).join('')}</div>`;
const stepper = (kind, id, n, name) => `<div class="stepper"><button type="button" data-step="-1" data-kind="${kind}" data-id="${id}" aria-label="One less: ${esc(name)}">−</button><input id="n-${kind}-${id}" type="number" min="0" max="500" inputmode="numeric" data-kind="${kind}" data-id="${id}" value="${n}" aria-label="How many: ${esc(name)}"><button type="button" data-step="1" data-kind="${kind}" data-id="${id}" aria-label="One more: ${esc(name)}">+</button></div>`;

function drawTabs() {
  $('kidtabs').innerHTML = S.order.kids.map((k, i) => `<button type="button" data-tab="${i}" class="${i === S.kid ? 'on' : ''}" aria-pressed="${i === S.kid}">${esc(k.name || 'Child ' + (i + 1))}</button>`).join('') + `<button type="button" id="addKid">+ Add another child</button>`;
}
const hintHtml = l => esc(l.hint) + (l.bold ? `. <strong>${esc(l.bold)}</strong> ${esc(l.then)}.` : '');
const tagRow = t => `<div class="item"><div class="pic"><img src="/back-to-school/img/${t.img}.jpg" alt=""></div><div><b>${t.name}</b><span>${t.hint}</span></div>${stepper('tags', t.id, kid().tags[t.id] || 0, t.name)}</div>`;
const colourBoxes = (k, t) => `<div class="tcol">${t.c.map((c, i) => `<label>${i ? 'Colour of the ' + c : 'Choose the background colour'}<input id="tc-${t.id}-${i}" data-tc="${t.id}" data-i="${i}" maxlength="30" value="${esc(k.tagCol[t.id]?.[i])}" placeholder="${i ? 'e.g. white' : 'e.g. pink'}" autocomplete="off"></label>`).join('')}</div>`;
function drawSubs() {
  const subs = kid().subs, box = (i, f, lab, ph) => `<label>${lab}<input id="sub-${i}-${f}" data-sub="${i}" data-f="${f}" maxlength="${f === 'name' ? 40 : 30}" value="${esc(subs[i][f])}" placeholder="${ph}" autocomplete="off"></label>`;
  $('subs').innerHTML = subs.map((s, i) => `<div class="subrow" role="group" aria-label="Subject ${i + 1}">${box(i, 'name', 'Subject', 'e.g. English')}${box(i, 'bg', 'Background colour', 'e.g. pink')}${box(i, 'col', 'Colour of the subject', 'e.g. white')}${subs.length > 1 ? `<button type="button" class="link" data-delsub="${i}" aria-label="Remove subject ${i + 1}">Remove</button>` : ''}</div>`).join('');
  countSubs();
}
/* One row is one tag. The subjects also go on the book labels. */
function countSubs() {
  const k = kid(), list = subTags(k), n = list.length;
  k.subjects = [...new Set(list.map(s => s.name.trim()))].join(', '); k.tags.subject = n;
  $('subn').textContent = n === 1 ? '1 tag' : n + ' tags'; $('addSub').textContent = n ? '+ Add another subject' : '+ Add a subject';
}
function drawKid() {
  const k = kid();
  $('kid').innerHTML = `
  <div class="paper"><h3>1. The name on the labels</h3>
    <div class="two"><label>Name, exactly as it should print<input id="kname" data-k="name" maxlength="28" value="${esc(k.name)}" autocomplete="off"></label>
    <label>Grade and additional information for book labels<input id="kgrade" data-k="grade" maxlength="60" value="${esc(k.grade)}" placeholder="e.g. Grade 2, Mrs Nel" autocomplete="off"></label></div>
    <p class="subh"><b>A different name on some items?</b> Leave these empty to use the name above.</p>
    <div class="three">${[['nameStat', 'Stationery'], ['nameLunch', 'Lunch boxes and bottles'], ['nameTag', '3D tag (name only)']].map(([f, t]) => `<label>${t}<input id="k${f}" data-k="${f}" maxlength="28" value="${esc(k[f])}" placeholder="${esc(k.name || 'Same name')}" autocomplete="off"></label>`).join('')}</div>
    <p class="hint"><b>For your child's safety</b>, please leave out the school's name and your address.</p><p class="hint warn" id="longname" hidden></p>
    ${S.order.kids.length > 1 ? `<button class="btn2" type="button" id="delKid" style="margin-top:12px">Remove this child</button>` : ''}
  </div>
  <div class="paper"><h3>2. The look</h3>
    <div id="themeBox" ${k.nameOnly ? 'hidden' : ''}><label>Tell us which theme you would like<input id="ktheme" data-k="theme" maxlength="120" value="${esc(k.theme)}" placeholder="e.g. butterflies, rugby or dinosaurs" autocomplete="off"></label></div>
    <label class="tick"><input type="checkbox" id="konly" ${k.nameOnly ? 'checked' : ''}> <span>Only the name, no image</span></label>
    <p class="note"><b>Important:</b> We cannot use copyrighted images like Disney, etc.</p>
    <label>Which colour theme would you like?<input id="kcolours" data-k="colours" maxlength="80" value="${esc(k.colours)}" placeholder="e.g. pink and purple" autocomplete="off"></label>
    <label>Lettering</label>${btns('font', FONTS.map(f => [`<span style="font:600 20px/1 '${f[1]}'">Abc</span>`, f[0]]), k.font)}
    <p class="hint">Michelle will generate the artwork for your approval before printing.</p>
  </div>
  <div class="paper"><h3>3. Let's build your pack</h3>
    <p class="hint">Tell us how many labels you need of each.</p>
    ${S.cfg.labels.map((l, i, all) => (l.group && all[i - 1]?.group !== l.group ? `<div class="ghead"><b>${esc(l.group)}</b><span>${esc(GROUP_HINT[l.group])}</span></div>` : '') + `<div class="item ${l.group ? 'sub' : ''}"><div class="pic" data-pic="${l.id}"></div><div><b>${esc(l.group ? l.hint : l.name)}</b><span>${l.group ? '' : esc(l.hint).replace(/\.$/, '') + '. '}${l.w} × ${l.h} mm</span>${l.bold ? `<span class="no"><strong>${esc(l.bold)}</strong> ${esc(l.then)}.</span>` : ''}</div>${stepper('q', l.id, k.q[l.id] || 0, l.name)}</div>`).join('')}
    <details style="margin-top:14px" ${k.own.n ? 'open' : ''}><summary><b>Need additional stickers?</b></summary>
      <label>What is it for?<input id="own-what" data-own="what" value="${esc(k.own.what)}" placeholder="e.g. a hockey stick" autocomplete="off"></label>
      <div class="own"><label>Width in mm<input id="own-w" data-own="w" type="number" min="5" max="990" inputmode="numeric" value="${k.own.w}"></label><label>Height in mm<input id="own-h" data-own="h" type="number" min="5" max="990" inputmode="numeric" value="${k.own.h}"></label></div>
      <div style="margin-top:12px">${stepper('own', 'n', k.own.n, 'own size')}</div></details>
    <h3 class="part">3D printed tags</h3>
    <p class="hint">Good for fabric backpacks and pencil cases.</p>
    <p class="note"><b>Please note:</b> this is for tags only and does not include any bags.</p>
    <h4>Bag tag: choose your style</h4>
    <div class="styles">${TAGS.filter(t => /^bag[LN]$/.test(t.id)).map(t => `<div class="style ${k.tags[t.id] ? 'on' : ''}" data-style="${t.id}"><button type="button" class="ph" data-choose="${t.id}" aria-pressed="${!!k.tags[t.id]}"><img src="/back-to-school/img/${t.img}.jpg" alt="${t.alt}"><b>${t.title}</b><span>${t.hint}</span></button>${stepper('tags', t.id, k.tags[t.id] || 0, t.name)}${colourBoxes(k, t)}</div>`).join('')}</div>
    <h4>Subject tags</h4>
    ${TAGS.filter(t => t.id === 'subject').map(t => `<div class="item"><div class="pic"><img src="/back-to-school/img/${t.img}.jpg" alt=""></div><div><b>${t.name}</b><span>${t.hint}</span></div><b id="subn" aria-live="polite"></b></div>`).join('')}
    <p class="hint">Add one subject at a time and choose the colours for each one. You can add as many as you like.</p>
    <div id="subs"></div>
    <button type="button" class="btn2" id="addSub" style="margin-top:12px"></button>
  </div>
  <div class="paper"><h3>4. Timetables</h3>
    <p class="hint"><b>Good to know:</b> acrylic is stronger than wood, and it is waterproof.</p>
    <p class="note"><b>Note for timetables:</b> the timetable can be ordered now and finalised when the information is available.</p>
    <div class="ghead" style="margin-top:14px"><b>Acrylic timetable</b><span>Choose how many you want of each colour</span></div>
    <div class="acr"><div class="acrpics"><img src="/back-to-school/img/timetable.jpg" alt="A clear acrylic timetable"><img src="/back-to-school/img/timetable-colour.jpg" alt="A blue acrylic timetable"></div>
      <div class="acrlist">${[['Clear', ''], ...ACRYLIC].map(([c, hex]) => `<div class="${(hex ? k.acr[c] : k.tags.timeA) ? 'on' : ''}"><span><i class="sw ${hex ? '' : 'clear'}" ${hex ? `style="background:${hex}"` : ''}></i>${c}</span>${hex ? stepper('acr', c, k.acr[c] || 0, c + ' acrylic timetable') : stepper('tags', 'timeA', k.tags.timeA || 0, 'Clear acrylic timetable')}</div>`).join('')}</div></div>
    ${TAGS.filter(t => t.id === 'timeW').map(tagRow).join('')}
    <div class="up"><b>Your timetable</b><div class="uprow"><label class="btn2" for="tpic">${k.timePic ? 'Change the picture' : 'Upload your timetable'}</label><input id="tpic" type="file" accept="image/*">${k.timePic ? `<img src="${k.timePic}" alt="Your timetable"><button type="button" class="link" id="tdel">Remove</button>` : ''}</div>
      <p class="hint" id="tnote"><b>Please note:</b> the image should be clear and readable.</p></div>
  </div>`;
  drawSubs(); drawPics();
}
function drawPics() {
  const k = kid();
  document.querySelectorAll('[data-pic]').forEach(e => { const l = S.cfg.labels.find(x => x.id === e.dataset.pic); e.innerHTML = labelSvg(k, l, subjects(k)[0]); });
  const small = S.cfg.labels.filter(l => k.q[l.id] && nameSize(k, l) < 3.4), w = $('longname');
  w.hidden = !small.length; w.textContent = small.length ? `This name will print very small on: ${small.map(l => l.name.toLowerCase()).join(', ')}. A shorter name or different lettering will be easier to read.` : '';
}
/* Closed until 5 January, ready 5 working days after payment, PUDO up to 4 more. */
function workdays(d, n) { d = new Date(d); while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) n--; } return d; }
/* Aurora's December closure: the 4 hour promise does not hold until it opens again. */
const slowNote = () => new Date() < new Date(2027, 0, 5) ? ' We are closed until 5 January 2027, so quotes can take longer until then.' : '';
function drawWhen() {
  $('slow').textContent = slowNote();
  const c = S.order.c, open = new Date(2027, 0, 5), now = new Date(), start = now < open ? open : now, pudo = /PUDO/.test(c.delivery), end = workdays(start, 5 + (pudo ? 4 : 0));
  const need = c.need ? new Date(c.need + 'T00:00') : null, late = need && end > need;
  $('when').innerHTML = (now < open ? 'We are closed until 5 January 2027, but we are open to receive orders already. ' : '') + 'Your order will be ready 5 working days after full payment has been received.' + (late ? ` <b class="warn">${pudo ? 'With PUDO delivery it' : 'It'} may come after the date you need it, so ask Michelle first.</b>` : '');
  $('pudoBox').hidden = !pudo; $('pudoLab').textContent = /door/.test(c.delivery) ? 'Delivery address' : 'Nearest PUDO locker or suburb';
}
function drawCustomer() {
  $('prods').innerHTML = CARDS.map(([img, id]) => { const l = S.cfg.labels.find(x => x.id === id); return `<div class="prod"><img src="/back-to-school/img/${img}.jpg" alt="" loading="lazy"><h3>${esc(l.group || l.name)}</h3><p>${l.group ? esc(GROUP_HINT[l.group]) : hintHtml(l)}</p></div>`; }).join('')
    + `<div class="prod wide2"><div class="pair"><img src="/back-to-school/img/bag-tag.jpg" alt="A backpack with a pink letter A tag and the name Annie" loading="lazy"><img src="/back-to-school/img/name-tags.jpg" alt="3D printed name tags for Gianna and Kristin" loading="lazy"><img src="/back-to-school/img/tags.jpg" alt="Subject bags with 3D printed Afr and Math tags" loading="lazy"><img src="/back-to-school/img/timetable.jpg" alt="A clear acrylic school timetable" loading="lazy"></div><div><h3>3D printed tags and acrylic or wooden timetables</h3><p>Bag tags and subject tags to keep your child organised, and a timetable for the school week</p></div></div>`;
  $('cdel').innerHTML = DELIVERY.map(d => `<option>${esc(d)}</option>`).join('');
  if (!DELIVERY.includes(S.order.c.delivery)) S.order.c.delivery = DELIVERY[0];
  document.querySelectorAll('[data-c]').forEach(e => e.value = S.order.c[e.dataset.c] || '');
  drawTabs(); drawKid(); drawWhen();
}
/* Set how many of a tag from elsewhere on the form: a typed colour means one tag. */
function putTag(id, n) { $('n-tags-' + id).value = setCount('tags', id, n); }
function setCount(kind, id, n) {
  n = Math.max(0, Math.min(500, Math.round(n) || 0)); const k = kid();
  if (kind === 'own') k.own.n = n; else k[kind][id] = n;
  if (kind === 'acr') k.tags.timeC = Object.values(k.acr).reduce((t, x) => t + x, 0);
  $(`n-${kind}-${id}`)?.closest('.acrlist > div')?.classList.toggle('on', n > 0);
  if (kind === 'tags') { const s = document.querySelector(`[data-style="${id}"]`); if (s) { s.classList.toggle('on', n > 0); s.querySelector('.ph').setAttribute('aria-pressed', n > 0); } }
  return n;
}
$('page').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const k = kid(), d = b.dataset;
  if (d.tab) { S.kid = +d.tab; drawTabs(); drawKid(); }
  else if (b.id === 'addKid') { S.order.kids.push(newKid()); S.kid = S.order.kids.length - 1; drawTabs(); drawKid(); $('kname').focus(); }
  else if (b.id === 'delKid') { S.order.kids.splice(S.kid, 1); S.kid = 0; drawTabs(); drawKid(); }
  else if (d.step) { const inp = $(`n-${d.kind}-${d.id}`); inp.value = setCount(d.kind, d.id, +inp.value + +d.step); drawPics(); }
  else if (d.choose) { const inp = $('n-tags-' + d.choose); inp.value = setCount('tags', d.choose, +inp.value ? 0 : 1); if (+inp.value) $(`tc-${d.choose}-0`).focus(); }
  else if (d.set) {
    k[d.set] = +d.v; b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
    drawPics();
  }
  else if (b.id === 'addSub') { const empty = k.subs.findIndex(s => !s.name.trim()); if (empty < 0) { k.subs.push(newSub()); drawSubs(); } $(`sub-${empty < 0 ? k.subs.length - 1 : empty}-name`).focus(); }
  else if (d.delsub) { k.subs.splice(+d.delsub, 1); drawSubs(); drawPics(); $('addSub').focus(); }
  else if (b.id === 'tdel') { k.timePic = ''; const y = scrollY; drawKid(); scrollTo(0, y); }
  else return;
  save();
});
$('page').addEventListener('input', e => {
  const t = e.target, d = t.dataset;
  if (t.id === 'konly') { kid().nameOnly = t.checked; $('themeBox').hidden = t.checked; drawPics(); save(); }
  else if (d.tc) { (kid().tagCol[d.tc] ||= ['', ''])[d.i] = t.value; if (t.value.trim() && !kid().tags[d.tc]) { putTag(d.tc, 1); drawPics(); } save(); }
  else if (d.sub) { kid().subs[d.sub][d.f] = t.value; if (d.f === 'name') { countSubs(); drawPics(); } save(); }
  else if (d.k) {
    kid()[d.k] = t.value; if (d.k === 'name') { drawTabs(); document.querySelectorAll('.three input').forEach(x => x.placeholder = t.value || 'Same name'); }
    drawPics(); save();
  }
  else if (d.kind) { setCount(d.kind, d.id, +t.value); drawPics(); save(); }
  else if (d.own) { kid().own[d.own] = d.own === 'what' ? t.value : Math.min(2000, +t.value || 0) || ''; save(); }
  else if (d.c) { S.order.c[d.c] = t.value; if (d.c === 'delivery' || d.c === 'need') { drawWhen(); } save(); }
});
/* Several subjects typed in one box: a row for each. The cursor still goes to the box that was tapped. */
$('page').addEventListener('focusout', e => {
  const d = e.target.dataset, to = e.relatedTarget?.id;
  if (d.f !== 'name' || !e.target.isConnected || !e.target.value.includes(',')) return;
  const subs = kid().subs, s = subs[d.sub], list = s.name.split(',').map(x => x.trim()).filter(Boolean);
  subs.splice(+d.sub, 1, ...(list.length ? list : ['']).map(n => newSub(n, s.bg, s.col)));
  setTimeout(() => { drawSubs(); drawPics(); save(); if (to) $(to)?.focus(); });
});
/* The timetable picture: kept large enough to read, on white, as a JPEG. */
$('page').addEventListener('change', e => {
  const f = e.target.id === 'tpic' && e.target.files[0]; if (!f) return;
  const k = kid(), url = URL.createObjectURL(f), im = new Image(), say = t => { $('tnote').textContent = t; $('tnote').classList.add('warn'); };
  im.onload = () => {
    const z = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas'), x = c.getContext('2d'); c.width = im.width * z; c.height = im.height * z;
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    k.timePic = c.toDataURL('image/jpeg', .82); save(); if (k !== kid()) return; const y = scrollY; drawKid(); scrollTo(0, y);
    if (Math.max(im.width, im.height) < 700) say('This image is small and may be hard to read. Please upload a clearer one if you can.');
  };
  im.onerror = () => { URL.revokeObjectURL(url); say('We could not open that file. Please choose a photo or screenshot of the timetable.'); };
  im.src = url;
});
$('go').onclick = e => { e.preventDefault(); $('build').scrollIntoView(); };


$('send').onclick = async () => {
  const o = S.order, fail = (m, id) => { $('err').textContent = m; $('err').hidden = false; if (id) { $(id).focus(); } };
  const noName = o.kids.findIndex(k => !k.name.trim());
  if (noName >= 0) { S.kid = noName; drawTabs(); drawKid(); return fail('Please fill in the name to print for each child.', 'kname'); }
  if (!itemsOf(o, S.cfg).length && !tagsOf(o).length && !o.kids.some(k => k.own.n)) return fail('Please add at least one label or tag.');
  const own = o.kids.findIndex(k => k.own.n && !(k.own.w >= 5 && k.own.h >= 5));
  if (own >= 0) { S.kid = own; drawTabs(); drawKid(); return fail('Please fill in the width and height for your own size (at least 5 mm).', 'own-w'); }
  const big = o.kids.findIndex(k => k.own.n && (Math.min(k.own.w, k.own.h) > 290 || Math.max(k.own.w, k.own.h) > 990));
  if (big >= 0) { S.kid = big; drawTabs(); drawKid(); return fail('Your own size is too big. The biggest sticker we can print is 290 × 990 mm.', 'own-w'); }
  for (let i = 0; i < o.kids.length; i++) for (const t of TAGS) if (t.c && t.id !== 'subject' && o.kids[i].tags[t.id]) for (const j of [0, 1]) if (!o.kids[i].tagCol[t.id]?.[j]?.trim()) { S.kid = i; drawTabs(); drawKid(); return fail(`Please give the two colours for ${o.kids[i].name.trim()}'s bag tag.`, `tc-${t.id}-${j}`); }
  for (let i = 0; i < o.kids.length; i++) for (const [j, s] of o.kids[i].subs.entries()) {
    const gap = s.name.trim() || s.bg.trim() || s.col.trim() ? ['name', 'bg', 'col'].find(f => !s[f].trim()) : '';
    if (gap) { S.kid = i; drawTabs(); drawKid(); return fail(gap === 'name' ? `Please fill in the subject for ${o.kids[i].name.trim()}'s tag, or clear its colours.` : `Please give the two colours for ${o.kids[i].name.trim()}'s ${s.name.trim()} tag.`, `sub-${j}-${gap}`); }
  }
  if (!o.c.name.trim()) return fail('Please fill in your name.', 'cname');
  if (o.c.phone.replace(/\D/g, '').length < 10) return fail('Please fill in your full WhatsApp number.', 'cphone');
  if (/PUDO/.test(o.c.delivery) && !o.c.address.trim()) return fail('Please tell us where to deliver.', 'caddr');
  if (!$('cok').checked) return fail('Please check the spelling, then tick the box.', 'cok');
  $('err').hidden = true;
  const b = $('send'); b.disabled = true; b.textContent = 'Sending…';
  let no = '';
  try {
    if (!API) throw new Error('The page is not connected.');
    const order = { kids: o.kids.map(({ timePic, ...k }) => ({ ...k, subs: subTags(k) })), c: o.c };
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'school_quote', test: TEST, site: $('cweb').value, order, pics: o.kids.map(k => k.timePic || '') }) });
    const j = await r.json(); if (!j.ok) throw Object.assign(new Error(j.error), { told: true }); no = j.no;
  } catch (e) {
    return fail(e.told ? e.message : 'Sorry, your request could not be sent. Please check your connection and try again, or WhatsApp us on 084 988 2977.');
  } finally { b.disabled = false; b.textContent = 'Ask for my quote'; }
  S.order = newOrder(); S.kid = 0; $('cok').checked = false; saveNow(); drawCustomer();
  $('page').hidden = true; $('thanks').hidden = false; scrollTo(0, 0);
  $('thanks').innerHTML = `<div class="paper"><h1>Thank you, ${esc(o.c.name.trim().split(' ')[0])}!</h1><p>Your quote request is <b>${esc(no)}</b>. Michelle will check it and send your price on WhatsApp within 4 hours, during business hours (Monday to Friday, 9 to 5).${slowNote()} The quote is valid for 7 days. EFT details will be sent on acceptance of the quote.</p>${TEST ? '<p class="hint">This was a test request. It is marked TEST in the shop app.</p>' : ''}<a class="btn" href="/">Back to Aurora Studios</a></div>`;
};

/* ---------- Open or closed ---------- */
function noindex(on) { let m = document.querySelector('meta[name=robots]'); m.content = on ? 'noindex' : 'index,follow'; }
async function start() {
  let d = null;
  try { d = await (await fetch(API + '?action=school')).json(); } catch (e) {}
  $('loading').hidden = true;
  if (!d || !d.ok) { $('closed').hidden = false; $('closedText').textContent = 'The page could not load. Please check your connection and refresh, or send us a WhatsApp.'; return; }
  if (!d.open && !TEST) { noindex(true); $('closed').hidden = false; return; }
  noindex(!d.open);
  $('testBar').hidden = !TEST;
  if (d.delivery && d.delivery.length) DELIVERY = d.delivery;
  S.cfg.labels = withSizes(d.labels);
  $('page').hidden = false; drawCustomer();
  if (document.fonts) Promise.all(FONTS.map(f => document.fonts.load(`600 20px "${f[1]}"`))).then(() => { forgetWidths(); drawPics(); }).catch(() => {});
}
start();
})();

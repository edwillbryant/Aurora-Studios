/* Back to school: what can be ordered, and how a label is drawn (in mm).
   Shared by the customer's page (/back-to-school/) and Michelle's Quotes screen in the shop app (/shop/).
   No prices here: those stay in the Apps Script and are only sent to the signed-in shop.
   The label sizes below are the starting sizes; the ones Michelle sets in the shop app replace them. */
window.AuroraSchool = (() => {
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// paper: printed with the inkjet printer on A4 photo sticker paper, not on a UV DTF gang sheet.
const LABELS = [
  { id: 'pencil', name: 'Pencils and pens', one: 'pencil label', many: 'pencil labels', hint: 'One label for each pencil, pen, crayon, etc.', w: 50, h: 8 },
  { id: 'small', name: 'Small items', one: 'small label', many: 'small labels', hint: 'Sharpener, glue stick, eraser cover, calculator, etc.', w: 35, h: 12 },
  { id: 'ruler', name: 'Rulers, 15 cm', group: 'Rulers', one: 'label for a 15 cm ruler', many: 'labels for 15 cm rulers', hint: '15 cm ruler', w: 90, h: 12 },
  { id: 'ruler30', name: 'Rulers, 30 cm', group: 'Rulers', one: 'label for a 30 cm ruler', many: 'labels for 30 cm rulers', hint: '30 cm ruler', w: 150, h: 12 },
  { id: 'book', name: 'Books and files', one: 'book label', many: 'book labels', hint: 'Name, grade and subject, for plastic-covered books. Printed on water-resistant photo sticker paper', w: 70, h: 70, paper: true },
  { id: 'case', name: 'Pencil cases', one: 'pencil case label', many: 'pencil case labels', hint: 'Plastic or metal cases', bold: 'NO FABRIC PENCIL CASES.', then: 'Rather consider a 3D printed tag', w: 80, h: 40 },
  { id: 'lunch', name: 'Lunch boxes', group: 'Lunch boxes and water bottles', one: 'lunch box label', many: 'lunch box labels', hint: 'Lunch box', w: 100, h: 60 },
  { id: 'bottle', name: 'Water bottles', group: 'Lunch boxes and water bottles', one: 'bottle label', many: 'bottle labels', hint: 'Water bottle', w: 60, h: 80 }
];
/* Two sizes that belong together are shown under one heading (label.group). */
const GROUP_HINT = { 'Rulers': 'For 15 cm or 30 cm rulers', 'Lunch boxes and water bottles': 'Colourful picture and name' };
const TAGS = [
  { id: 'bagL', name: '3D printed letter bag tag', many: '3D printed letter bag tags', title: 'Letter with the name', hint: 'The first letter, with the name across it', img: 'bag-tag', alt: 'A pink letter A with the name Annie across it, on a backpack', c: ['background', 'name'] },
  { id: 'bagN', name: '3D printed name bag tag', many: '3D printed name bag tags', title: 'Name only', hint: 'The name on its own', img: 'name-tags', alt: 'Pink tags with the names Gianna and Kristin', c: ['background', 'name'] },
  { id: 'subject', name: '3D printed subject tag', many: '3D printed subject tags', hint: 'Keeps the books for each subject together', img: 'subject-tag', c: ['background', 'subject'] },
  { id: 'timeA', name: 'Clear acrylic timetable', many: 'Clear acrylic timetables', hint: 'The school week at a glance', img: 'timetable' },
  { id: 'timeC', name: 'Coloured acrylic timetable', many: 'Coloured acrylic timetables', hint: 'The school week at a glance', img: 'timetable-colour' },
  { id: 'timeW', name: 'Wooden timetable', many: 'Wooden timetables', hint: 'The school week at a glance', img: 'timetable-wood' },
];
const ACRYLIC = [['Blue', '#0a3cae'], ['Pink', '#ef0a78'], ['Purple', '#7a2a9e'], ['Green', '#1f9d45'], ['Red', '#e01818']];   // the only colours Michelle has; clear is its own tag
const FONTS = [['Rounded', 'Fredoka'], ['Chunky', 'Luckiest Guy'], ['Curly', 'Pacifico'], ['Handwriting', 'Patrick Hand']];

/* A subject tag: the subject, its background colour and the colour of the subject. One row is one tag. */
const newSub = (name = '', bg = '', col = '') => ({ name, bg, col });
const newKid = (name = '') => ({ name, nameStat: '', nameLunch: '', nameTag: '', grade: '', subjects: '', theme: '', nameOnly: false, colours: '', font: 0, q: {}, tags: {}, acr: {}, timePic: '', tagCol: {}, subs: [newSub()], own: { w: '', h: '', n: 0, what: '' } });
/* ---------- Drawing a label (in mm) ---------- */
const mctx = document.createElement('canvas').getContext('2d'), widths = {};
function textW(t, font) { const k = font + '|' + t; if (!(k in widths)) { mctx.font = `600 100px "${font}"`; widths[k] = mctx.measureText(t).width / 100; } return widths[k] || .5; }
function fit(t, font, w, h) { return Math.min(h, w / textW(t, font)); }
/* A child can have another name on the stationery, the lunch box and bottle, or the 3D tag. Empty means the main name. */
const nameFor = (k, id) => ((id === 'lunch' || id === 'bottle' ? k.nameLunch : id === 'tag' ? k.nameTag : id === 'own' ? '' : k.nameStat) || '').trim() || k.name.trim();
const INK = '#2b2b2b', tall = l => l.w / l.h < 1.3;   // a (nearly) square book label: picture on top, name under it
function nameSize(k, l) {              // font size in mm the name gets on this label
  const font = FONTS[k.font][1], n = nameFor(k, l.id) || 'Name', ic = !k.nameOnly, { w, h } = l;
  if (h > w) return fit(n, font, w * .86, h * .26);
  if (l.id === 'book') return tall(l) ? fit(n, font, w - 10, h * .17) : fit(n, font, w - (ic ? h * .5 + 7 : 8), h * .3);
  if (w / h >= 2.8) return fit(n, font, w - 3 - (ic ? h * (w / h > 4 ? 1.9 : 1) : 0), h * .72);
  return fit(n, font, w - (ic ? w * .42 : 0) - 6, h * .5);
}
function label(k, l, subject) {
  const ink = INK, font = FONTS[k.font][1], n = esc(nameFor(k, l.id) || 'Name'), { w, h } = l, ic = !k.nameOnly, r = Math.min(w, h) * .16, fs = nameSize(k, l);
  // Michelle makes the artwork, so the label only shows where the picture goes.
  const pic = (x, y, s) => !ic ? '' : `<g transform="translate(${x} ${y}) scale(${s / 32})"><rect x="1" y="1" width="30" height="30" rx="5" fill="#eee3cd" stroke="#b79a6c" stroke-width="1.2" stroke-dasharray="3 2"/><circle cx="11" cy="11" r="3" fill="#b79a6c"/><path d="M5 25l7-8 5 5 4-5 6 8z" fill="#b79a6c"/></g>`;
  const txt = (x, y, a, s, t) => `<text x="${x}" y="${y}" font-size="${s}" text-anchor="${a}" fill="${ink}" font-family="${font}, sans-serif" font-weight="600">${t}</text>`;
  let g = `<rect width="${w}" height="${h}" rx="${r}" fill="#fff"/><rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="${r}" fill="none" stroke="${ink}" stroke-opacity=".35" stroke-width=".4"/>`;
  if (h > w) { const s = Math.min(w * .78, h * .56); g += pic((w - s) / 2, h * .08, s) + txt(w / 2, h * .8 + fs * .2, 'middle', fs, n); }
  else if (l.id === 'book') {
    const sq = tall(l), s = h * (sq ? .46 : .5), sub = (y, a, b) => `<text x="5" y="${y}" font-size="${Math.min(4.6, (w - 10) / (textW(a + ' ' + b, 'Fredoka') || 1))}" fill="${ink}" font-family="Fredoka, sans-serif">${a} ${esc(b) || '____________'}</text>`;
    g += sq ? pic((w - s) / 2, h * .05, s) + txt(w / 2, h * (ic ? .61 : .35) + fs * .36, 'middle', fs, n) + sub(h * .82, 'Subject:', subject || '') + (k.grade.trim() ? sub(h * .92, k.grade.trim(), ' ') : sub(h * .92, 'Grade:', '')) : pic(3, 3, s) + txt(ic ? s + 5 + (w - s - 8) / 2 : w / 2, h * .28 + fs * .36, 'middle', fs, n) + sub(h * .73, 'Subject:', subject || '') + (k.grade.trim() ? sub(h * .9, k.grade.trim(), ' ') : sub(h * .9, 'Grade:', ''));
  } else if (w / h >= 2.8) {
    const s = h * .8, two = w / h > 4, L = ic ? s + 2.5 : 1.5, R = ic && two ? s + 2.5 : 1.5;
    g += pic(1.5, h * .1, s) + (two ? pic(w - s - 1.5, h * .1, s) : '') + txt(L + (w - L - R) / 2, h / 2 + fs * .34, 'middle', fs, n);
  } else { const s = Math.min(w * .38, h * .8); g += pic(3, (h - s) / 2, s) + txt(ic ? s + 4 + (w - s - 7) / 2 : w / 2, h / 2 + fs * .34, 'middle', fs, n); }
  return g;
}
const labelSvg = (k, l, sub) => `<svg viewBox="0 0 ${l.w} ${l.h}" width="${l.w * 2.4}" height="${l.h * 2.4}" role="img" aria-label="${esc(k.name || 'Name')}: ${esc(l.name)}">${label(k, l, sub)}</svg>`;

const subTags = k => (k.subs || []).filter(s => s.name.trim());   // none on quotes from before 24 December 2026
const subjects = k => k.subjects.split(',').map(s => s.trim()).filter(Boolean);
const ownLabel = k => ({ id: 'own', name: k.own.what || 'Own size', one: 'label in your own size', many: 'labels in your own size', w: +k.own.w || 0, h: +k.own.h || 0 });
function itemsOf(o, cfg) {
  const out = [];
  o.kids.forEach((k, ki) => {
    const subs = subjects(k);
    cfg.labels.forEach(l => { for (let i = 0; i < (k.q[l.id] || 0); i++) out.push({ ki, id: l.id, w: l.w, h: l.h, sub: l.id === 'book' ? subs[i % (subs.length || 1)] || '' : '' }); });
    const w = ownLabel(k); if (w.w >= 5 && w.h >= 5) for (let i = 0; i < k.own.n; i++) out.push({ ki, id: 'own', w: w.w, h: w.h, sub: '' });
  });
  return out;
}
const labelOf = (o, cfg, it) => it.id === 'own' ? ownLabel(o.kids[it.ki]) : cfg.labels.find(l => l.id === it.id);
const tagsOf = o => TAGS.map(t => ({ ...t, n: o.kids.reduce((s, k) => s + (k.tags[t.id] || 0), 0) })).filter(t => t.n);
/* The label list with Michelle's own sizes (and, in the shop app, prices): [{ id, w, h, price? }] */
const withSizes = own => LABELS.map(l => ({ ...l, ...((own || []).find(x => x.id === l.id) || {}) }));
const forgetWidths = () => { for (const k in widths) delete widths[k]; };   // after the lettering has loaded
return { esc, LABELS, GROUP_HINT, TAGS, ACRYLIC, FONTS, newSub, newKid, nameFor, nameSize, label, labelSvg, subTags, subjects, ownLabel, itemsOf, labelOf, tagsOf, withSizes, forgetWidths };
})();

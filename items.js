/* Website items (gifts) from the shop app.
   Michelle adds, edits and hides items in the shop app (/shop/); they are kept in the
   "Items" tab of the Google Sheet. This script asks the Apps Script for them
   (?action=items) and fills:
     - the main page "Our latest gifts": the 10 newest items ticked "Main page"
     - each service page: every item ticked for that service, newest first, with a row of
       group buttons above them (e.g. Tumblers, Pet products) when Michelle has sorted items
       into groups. A button shows only that group; the page link can open one: #tumblers.
   It also updates the notice board when Michelle has written one in the app.
   The gifts written in the HTML stay as they are if the Sheet can't be reached,
   and are what Google sees first. The last list is kept in this browser, so a
   return visit shows the newest items at once. */
(function () {
  var API = window.AURORA_GANG && AURORA_GANG.ORDER_API;
  if (!API) return;
  var KEY = 'aurora_items_v1', WA = '27849882977', SITE = 'https://aurorastudiosvaal.co.za';
  var CATS = { sublimation: 1, laser: 1, vinyl: 1, '3d-printing': 1, 'uv-dtf': 1 };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function card(it) {
    var msg = encodeURIComponent("Hi Aurora Studios, I'd like to order: " + it.name);
    var pic = it.video
      ? '<video src="' + esc(it.video) + '"' + (it.photo ? ' poster="' + esc(it.photo) + '"' : '') + ' muted playsinline loop autoplay preload="metadata" aria-label="' + esc(it.alt || it.name) + '"></video>'
      : '<img loading="lazy" decoding="async" src="' + esc(it.photo) + '" alt="' + esc(it.alt || it.name) + '">';
    return '<article class="prod polaroid" data-groups="' + esc((it.groups || []).join('|')) + '"><div class="ph">' + pic + (it.badge ? '<span class="badge">' + esc(it.badge) + '</span>' : '') + '</div>' +
      '<h3>' + esc(it.name) + '</h3>' + (it.desc ? '<p>' + esc(it.desc) + '</p>' : '') +
      '<div class="card-foot"><div class="price">' + esc(it.price) + '</div><a class="wa-box" href="https://wa.me/' + WA + '?text=' + msg + '" target="_blank" rel="noopener" aria-label="Order ' + esc(it.name) + ' on WhatsApp"><svg><use href="#wa"/></svg>Order</a></div></article>';
  }
  function fill(box, list) {
    if (!box) return;
    box.innerHTML = list.map(card).join('');
    box.className = box.className.replace(/\bn\d\b/g, '').trim() + (box.closest('.cat-page') ? ' n' + Math.min(list.length, 4) : '');
    // Muted videos only start on some phones once they are on screen.
    [].forEach.call(box.querySelectorAll('video'), function (v) { v.muted = true; var p = v.play && v.play(); if (p && p.catch) p.catch(function () {}); });
  }
  function slug(t) { return String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  // Group buttons above a service page's photos. Only groups with at least one item are shown.
  function groupBar(sec, box, names, list) {
    var old = sec.querySelector('.groups'); if (old) old.remove();
    var used = (names || []).filter(function (g) { return list.some(function (i) { return (i.groups || []).indexOf(g) >= 0; }); });
    if (!used.length) return;
    var bar = document.createElement('div'); bar.className = 'groups'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Show a group');
    ['All'].concat(used).forEach(function (g, k) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = g;
      b.dataset.group = k ? g : ''; b.setAttribute('aria-pressed', k ? 'false' : 'true');
      bar.appendChild(b);
    });
    box.parentNode.insertBefore(bar, box);
    function pick(g, fromClick) {
      [].forEach.call(bar.children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.group === g)); });
      var n = 0;
      [].forEach.call(box.children, function (c) {
        var inG = !g || (c.dataset.groups || '').split('|').indexOf(g) >= 0;
        c.classList.toggle('out', !inG); if (inG) n++;
      });
      box.className = box.className.replace(/\bn\d\b/g, '').trim() + ' n' + Math.min(n, 4);
      if (fromClick && history.replaceState) history.replaceState(null, '', g ? '#' + slug(g) : location.pathname + location.search);
    }
    bar.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) pick(b.dataset.group, true); });
    var h = decodeURIComponent(location.hash.slice(1)), want = used.filter(function (g) { return slug(g) === h; })[0];
    if (want) pick(want);
  }
  function notice(n) {
    var box = document.getElementById('festive-closure');
    if (!n || !box) return;
    if (!n.on) { box.remove(); return; }
    if (!n.title && !n.text) return;   // nothing written in the app: keep the notice in the page
    var inner = box.querySelector('.notice');
    if (!inner) return;
    var h = inner.querySelector('h2'), kicker = inner.querySelector('.notice-kicker');
    inner.innerHTML = '';
    if (kicker) inner.appendChild(kicker);
    if (h) { h.textContent = n.title || 'Notice'; inner.appendChild(h); }
    String(n.text || '').split(/\n+/).forEach(function (t) { if (t.trim()) { var p = document.createElement('p'); p.textContent = t.trim(); inner.appendChild(p); } });
  }
  function show(d) {
    if (!d || !d.items) return;
    var items = d.items.slice().sort(function (a, b) { return b.added - a.added; });
    var main = document.querySelector('#gifts .products');
    if (main && !document.body.dataset.cat) fill(main, items.filter(function (i) { return i.areas.indexOf('main') >= 0; }).slice(0, 10));
    [].forEach.call(document.querySelectorAll('.cat-page'), function (sec) {
      if (!CATS[sec.id] || (document.body.dataset.cat && document.body.dataset.cat !== sec.id)) return;
      var list = items.filter(function (i) { return i.areas.indexOf(sec.id) >= 0; });
      var box = sec.querySelector('.products');
      if (!box) {
        if (!list.length) return;
        box = document.createElement('div'); box.className = 'products';
        var at = sec.querySelector('.cat-other');
        at ? at.parentNode.insertBefore(box, at) : sec.querySelector('.wrap').appendChild(box);
      }
      fill(box, list);
      groupBar(sec, box, d.groups && d.groups[sec.id], list);
    });
    if (!document.body.dataset.cat) notice(d.notice);
  }
  try { show(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) {}
  fetch(API + '?action=items').then(function (r) { return r.json(); }).then(function (d) {
    if (!d || !d.ok) return;
    show(d);
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {}
  }).catch(function () {});
})();

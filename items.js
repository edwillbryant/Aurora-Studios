/* Website items (gifts) from the shop app.
   Michelle adds, edits and hides items in the shop app (/shop/); they are kept in the
   "Items" tab of the Google Sheet. This script asks the Apps Script for them
   (?action=items) and fills:
     - the main page "Our latest gifts": the 12 newest items ticked "Main page"
     - each service page: every item ticked for that service, newest first, with a row of
       group buttons above them (e.g. Tumblers, Pet products) when Michelle has sorted items
       into groups. A button shows only that group; the page link can open one: #tumblers.
   The main page also has "Our gallery": a slow slideshow of every item on the website. It
   pauses while someone touches, swipes or points at it, and a tap opens the item with its
   Order button. Before the Sheet answers it uses the gifts written in the page.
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
  /* ---------- gallery slideshow (main page only) ---------- */
  var gal = null;
  function galleryItems(d) {
    if (d && d.items && d.items.length) return d.items.slice().sort(function (a, b) { return b.added - a.added; });
    var seen = {}, out = [];   // the gifts written in the page
    [].forEach.call(document.querySelectorAll('article.prod'), function (a) {
      var h = a.querySelector('h3'), img = a.querySelector('.ph img'), name = h && h.textContent.trim();
      if (!name || !img || seen[name]) return; seen[name] = 1;
      var p = a.querySelector('p'), pr = a.querySelector('.price');
      out.push({ name: name, photo: img.getAttribute('src'), alt: img.alt, desc: p ? p.textContent.trim() : '', price: pr ? pr.textContent.trim() : '' });
    });
    return out;
  }
  function gallery(d) {
    var sec = document.getElementById('gallery');
    if (!sec || document.body.dataset.cat) return;
    var list = galleryItems(d);
    if (!list.length) return;
    sec.hidden = false;
    var track = sec.querySelector('.gal-track');
    var key = list.map(function (i) { return i.name + i.photo; }).join('|');
    if (gal && gal.key === key) return;
    track.innerHTML = list.map(function (it, k) {
      return '<button type="button" class="gal-slide polaroid" data-k="' + k + '" aria-label="' + esc(it.name) + ', see more"><div class="ph"><img loading="' + (k < 4 ? 'eager' : 'lazy') + '" decoding="async" src="' + esc(it.photo) + '" alt="' + esc(it.alt || it.name) + '"></div>' +
        (it.video ? '<span class="vid">&#9654; Video</span>' : '') + '<b>' + esc(it.name) + '</b></button>';
    }).join('');
    track.scrollLeft = 0;
    if (!gal) setupGallery(sec, track);
    gal.key = key; gal.list = list;
  }
  function setupGallery(sec, track) {
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var play = sec.querySelector('.gal-play'), timer = 0, held = false, resume = 0, onScreen = true, stopped = reduce;
    gal = {};
    function step(dir) {
      var s = track.querySelector('.gal-slide'); if (!s) return;
      var w = s.getBoundingClientRect().width + 19, max = track.scrollWidth - track.clientWidth - 4;
      if (dir > 0 && track.scrollLeft >= max) track.scrollTo({ left: 0 });
      else if (dir < 0 && track.scrollLeft <= 4) track.scrollTo({ left: max + 4 });
      else track.scrollBy({ left: dir * w });
    }
    function tick() { if (!stopped && !held && onScreen && !document.hidden && !(gal.box && gal.box.open)) step(1); }
    function label() { play.textContent = stopped ? 'Play' : 'Pause'; play.setAttribute('aria-pressed', String(stopped)); }
    // A touch, swipe or mouse over the slideshow holds it; it carries on a few seconds after.
    function hold() { held = true; clearTimeout(resume); }
    function release(ms) { clearTimeout(resume); resume = setTimeout(function () { held = false; }, ms); }
    track.addEventListener('pointerdown', hold); track.addEventListener('touchstart', hold, { passive: true });
    track.addEventListener('pointerup', function () { release(6000); }); track.addEventListener('touchend', function () { release(6000); });
    track.addEventListener('wheel', function () { hold(); release(6000); }, { passive: true });
    sec.querySelector('.gal').addEventListener('mouseenter', hold);
    sec.querySelector('.gal').addEventListener('mouseleave', function () { release(1500); });
    track.addEventListener('focusin', hold); track.addEventListener('focusout', function () { release(3000); });
    sec.querySelector('.gal-prev').addEventListener('click', function () { step(-1); });
    sec.querySelector('.gal-next').addEventListener('click', function () { step(1); });
    play.addEventListener('click', function () { stopped = !stopped; held = false; label(); });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { onScreen = e[0].isIntersecting; }).observe(track);
    track.addEventListener('click', function (e) { var b = e.target.closest('.gal-slide'); if (b) openItem(gal.list[+b.dataset.k]); });
    label();
    timer = setInterval(tick, 3500);
  }
  function openItem(it) {
    if (!it) return;
    var box = gal.box;
    if (!box) {
      box = gal.box = document.createElement('dialog'); box.className = 'gal-box';
      box.addEventListener('click', function (e) { if (e.target === box || e.target.closest('.gal-x')) box.close(); });
      box.addEventListener('close', function () { box.innerHTML = ''; });
      document.body.appendChild(box);
    }
    if (!box.showModal) { location.href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent("Hi Aurora Studios, I'd like to order: " + it.name); return; }
    box.innerHTML = '<div style="position:relative">' + card(it).replace('<article class="prod polaroid"', '<article class="polaroid"') + '<button type="button" class="gal-x" aria-label="Close">&times;</button></div>';
    [].forEach.call(box.querySelectorAll('video'), function (v) { v.muted = true; var p = v.play && v.play(); if (p && p.catch) p.catch(function () {}); });
    box.showModal();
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
    if (main && !document.body.dataset.cat) fill(main, items.filter(function (i) { return i.areas.indexOf('main') >= 0; }).slice(0, 12));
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
    var school = document.getElementById('school');   // Michelle opens and closes the back to school page in the shop app
    if (school) {
      var test = /[?&]test=1\b/.test(location.search) || (window.AURORA_GANG && AURORA_GANG.PREVIEW);
      school.hidden = !d.school && !test;
      var badge = document.getElementById('school-badge'), row = document.querySelector('.services'), mine = row && row.querySelector('.svc-school');
      if (badge && row && !school.hidden && !mine) {
        mine = document.importNode(badge.content, true).querySelector('.svc'); mine.classList.add('svc-school'); row.appendChild(mine);
      } else if (mine && school.hidden) mine.remove();
      if (row) row.classList.toggle('six', !school.hidden);
      if (test) [].forEach.call(document.querySelectorAll('#school a, .svc-school a'), function (x) { x.search = '?test=1'; });
    }
    gallery(d);
  }
  try { show(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) {}
  if (!gal) gallery(null);
  fetch(API + '?action=items').then(function (r) { return r.json(); }).then(function (d) {
    if (!d || !d.ok) return;
    show(d);
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {}
  }).catch(function () {});
})();

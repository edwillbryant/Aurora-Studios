/* Back to school quote engine: works out which sheets a set of labels fits on, and the price.
   No page code in here, so the website, the shop app and tests can all use the same sums.
   All sizes are in millimetres, prices in rand. */
const QuoteEngine = (() => {
  /* One sheet being filled ("maximal rectangles": keeps a list of every free rectangle left). */
  function newBin(size, gap, margin) {
    return { size, gap, margin, placed: [], free: [{ x: 0, y: 0, w: size.w - 2 * margin + gap, h: size.h - 2 * margin + gap }] };
  }
  function place(bin, item) {
    const g = bin.gap; let best = null;
    for (const f of bin.free) for (const turn of item.w === item.h ? [false] : [false, true]) {
      const w = (turn ? item.h : item.w) + g, h = (turn ? item.w : item.h) + g;
      if (w > f.w + 1e-6 || h > f.h + 1e-6) continue;
      const short = Math.min(f.w - w, f.h - h), long = Math.max(f.w - w, f.h - h);
      if (!best || short < best.short - 1e-6 || (Math.abs(short - best.short) < 1e-6 && long < best.long)) best = { x: f.x, y: f.y, w, h, turn, short, long };
    }
    if (!best) return false;
    const next = [];
    for (const f of bin.free) {
      if (best.x >= f.x + f.w - 1e-6 || best.x + best.w <= f.x + 1e-6 || best.y >= f.y + f.h - 1e-6 || best.y + best.h <= f.y + 1e-6) { next.push(f); continue; }
      if (best.x > f.x + 1e-6) next.push({ x: f.x, y: f.y, w: best.x - f.x, h: f.h });
      if (best.x + best.w < f.x + f.w - 1e-6) next.push({ x: best.x + best.w, y: f.y, w: f.x + f.w - best.x - best.w, h: f.h });
      if (best.y > f.y + 1e-6) next.push({ x: f.x, y: f.y, w: f.w, h: best.y - f.y });
      if (best.y + best.h < f.y + f.h - 1e-6) next.push({ x: f.x, y: best.y + best.h, w: f.w, h: f.y + f.h - best.y - best.h });
    }
    const inside = (a, b) => a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.w <= b.x + b.w + 1e-6 && a.y + a.h <= b.y + b.h + 1e-6;
    bin.free = next.filter((a, i) => !next.some((b, j) => i !== j && inside(a, b) && (!inside(b, a) || j < i)));
    bin.placed.push({ item, x: best.x + bin.margin, y: best.y + bin.margin, w: best.w - g, h: best.h - g, turn: best.turn });
    return true;
  }
  const SORTS = [
    (a, b) => b.w * b.h - a.w * a.h || b.w - a.w,
    (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h,
    (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h) || b.w * b.h - a.w * a.h
  ];
  /* Try to put every item on this set of sheets. Returns the filled sheets, or null. */
  function pack(items, sheets, gap, margin) {
    for (const sort of SORTS) {
      const bins = sheets.map(s => newBin(s, gap, margin));
      if ([...items].sort(sort).every(it => bins.some(b => place(b, it)))) return bins;
    }
    return null;
  }
  const capacity = (s, gap, margin) => Math.max(0, s.w - 2 * margin + gap) * Math.max(0, s.h - 2 * margin + gap);
  const fitsOn = (it, s, m) => { const W = s.w - 2 * m, H = s.h - 2 * m; return (it.w <= W && it.h <= H) || (it.h <= W && it.w <= H); };

  /* The cheapest mix of sheets that holds every label.
     items: [{w, h, ...}]   sizes: [{name, w, h, price}]
     -> { sheets: [filled sheets], price, tooBig: [items that fit on no sheet] } */
  function plan(items, sizes, gap, margin) {
    const tooBig = items.filter(it => !sizes.some(s => fitsOn(it, s, margin)));
    let left = items.filter(it => !tooBig.includes(it));
    const done = [], area = l => l.reduce((t, it) => t + (it.w + gap) * (it.h + gap), 0);
    if (!left.length) return { sheets: [], price: 0, tooBig };
    // Very big orders: fill whole sheets of the best-value size first, then fine-tune the rest.
    const value = [...sizes].sort((a, b) => a.price / capacity(a, gap, margin) - b.price / capacity(b, gap, margin))[0];
    while (area(left) > 2 * capacity(value, gap, margin)) {
      const bin = newBin(value, gap, margin), rest = [];
      for (const it of [...left].sort(SORTS[0])) if (!place(bin, it)) rest.push(it);
      if (!bin.placed.length) break;
      done.push(bin); left = rest;
    }
    const need = area(left), per = Math.ceil(need / capacity(value, gap, margin)) + 1;
    // Every mix of sheets up to a safe top price, cheapest first (same price: the roomier one first).
    const top = value.price * per, mixes = [], bySize = [...sizes].sort((a, b) => capacity(b, gap, margin) - capacity(a, gap, margin));
    (function mix(i, chosen, price, cap) {
      if (cap >= need) mixes.push({ chosen, price, cap });
      for (let j = i; j < bySize.length; j++) if (price + bySize[j].price <= top && chosen.length < 8) mix(j, [...chosen, bySize[j]], price + bySize[j].price, cap + capacity(bySize[j], gap, margin));
    })(0, [], 0, 0);
    mixes.sort((a, b) => a.price - b.price || a.chosen.length - b.chosen.length || b.cap - a.cap);
    let bins = null;
    for (const m of mixes) if ((bins = pack(left, m.chosen, gap, margin))) break;
    if (!bins) {                                   // safety net: one sheet after another
      bins = []; let rest = [...left].sort(SORTS[0]);
      while (rest.length) {
        const s = sizes.filter(z => fitsOn(rest[0], z, margin)).sort((a, b) => capacity(b, gap, margin) - capacity(a, gap, margin))[0];
        const bin = newBin(s, gap, margin); rest = rest.filter(it => !place(bin, it)); bins.push(bin);
      }
    }
    const sheets = [...done, ...bins];
    return { sheets, price: sheets.reduce((t, b) => t + b.size.price, 0), tooBig };
  }

  /* How many more of one label fit without paying for more sheets (checked with a full re-plan). */
  function roomFor(label, items, current, sizes, gap, margin) {
    const bins = current.sheets.map(b => ({ ...b, placed: [...b.placed], free: [...b.free] }));
    let n = 0; while (n < 200 && bins.some(b => place(b, { ...label }))) n++;
    while (n > 0) {
      const more = items.concat(Array.from({ length: n }, () => ({ ...label })));
      if (plan(more, sizes, gap, margin).price <= current.price) return n;
      n = Math.floor(n * 0.8);
    }
    return 0;
  }
  return { plan, roomFor };
})();
if (typeof module !== 'undefined') module.exports = QuoteEngine;

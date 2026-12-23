#!/usr/bin/env python3
"""Build the service pages and sitemap.xml from index.html.

index.html is the only file to edit by hand. It holds every gift, including the
hidden <section class="cat-page" id="..."> blocks for each service. This script
copies each of those blocks into its own page (e.g. /sublimation-printing/index.html)
with its own title, description and structured data, so Google can list each
service separately. Run it after every change to index.html:

    python3 tools/build_pages.py

The questions and answers (<div class="parch faq">) are also written by hand in
index.html. This script turns them, and the prices on the page, into the
structured data that search engines and AI tools read, and into llms.txt.
"""
import re, datetime, html as htmllib, json, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = "https://aurorastudiosvaal.co.za"

PAGES = {
    # section id in index.html: (url slug, page title, meta description, service name, h1)
    "sublimation": ("sublimation-printing",
        "Personalised Mugs & Tumblers, Vanderbijlpark | Aurora Studios",
        "Custom printed mugs, tumblers and photo ornaments from Vanderbijlpark. From R30, with delivery to the Vaal, Johannesburg, Pretoria and all of SA.",
        "Sublimation printing",
        "Personalised mugs, tumblers and photo ornaments in Vanderbijlpark"),
    "laser": ("laser-engraving",
        "Laser Engraving & Wooden Gifts, Vanderbijlpark | Aurora Studios",
        "Laser engraved wooden gift boxes, name ornaments and keepsakes, made in Vanderbijlpark for the Vaal, Johannesburg, Pretoria and all of SA.",
        "Laser cutting and engraving",
        "Laser engraving and wooden gifts in Vanderbijlpark"),
    "vinyl": ("vinyl-decals",
        "Custom Vinyl Decals & Names, Vanderbijlpark | Aurora Studios",
        "Custom vinyl names, quotes and decals for tumblers, cars and laptops, cut in Vanderbijlpark. Serving the Vaal, Johannesburg and Pretoria.",
        "Vinyl cutting",
        "Custom vinyl decals and names in Vanderbijlpark"),
    "3d-printing": ("3d-printing",
        "3D Printing & 3D Printed Gifts, Vanderbijlpark | Aurora Studios",
        "3D printed night lights, pencil holders, cookie cutters, toys and decor, made to order in Vanderbijlpark. Delivered across the Vaal and all of SA.",
        "3D printing",
        "3D printed gifts and decor in Vanderbijlpark"),
    "uv-dtf": ("uv-dtf-printing",
        "UV DTF Printing & Stickers, Vanderbijlpark | Aurora Studios",
        "Full-colour UV DTF stickers and wraps for tumblers, glass, mugs and wood, printed in Vanderbijlpark. Delivered across the Vaal, Johannesburg, Pretoria and SA.",
        "UV DTF printing",
        "UV DTF printing and stickers in Vanderbijlpark"),
}

def esc(t):
    return t.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;")

def section(html, sid):
    m = re.search(r'\n  <section class="wood on-wood cat-page" id="%s" hidden>.*?\n  </section>' % re.escape(sid), html, re.S)
    if not m:
        raise SystemExit("No cat-page section with id %r in index.html" % sid)
    return m

def text(fragment):
    """Plain text of a piece of HTML; list items become sentences."""
    t = re.sub(r"</li>\s*<li>", "; ", fragment)
    t = re.sub(r"</(p|ul|li)>|<(ul|li)>", " ", t)
    return re.sub(r"\s+", " ", htmllib.unescape(re.sub(r"<[^>]+>", "", t))).strip()

def faqs(html):
    """[(question, answer HTML)] in a piece of index.html. Dated questions (data-until) are left out."""
    return [(text(q), a) for q, a in re.findall(r'<details><summary>(.*?)</summary><div class="a">(.*?)</div></details>', html, re.S)]

def faq_ld(html, url):
    return {"@type": "FAQPage", "@id": url + "#faq", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": text(a)}} for q, a in faqs(html)]}

def offers(html):
    """The priced examples in a service section: gift cards, and the UV DTF sheet sizes."""
    found = [(text(n), text(p)) for n, p in re.findall(r'<h3>(.*?)</h3>.*?<div class="price">(.*?)</div>', html, re.S)]
    found += [(f"UV DTF sheet, {text(n)}", "R" + p) for p, n in re.findall(r'<option value="[^"]*" data-price="(\d+)">(.*?)</option>', html)]
    out = []
    for name, price in found:
        offer = {"@type": "Offer", "itemOffered": {"@type": "Service", "name": name}}
        m = re.fullmatch(r"(From )?R(\d+)", price)
        if m and m.group(1):
            offer["priceSpecification"] = {"@type": "PriceSpecification", "minPrice": int(m.group(2)), "priceCurrency": "ZAR"}
        elif m:
            offer.update(price=int(m.group(2)), priceCurrency="ZAR")
        out.append(offer)
    return out

def ld(data):
    return '<script type="application/ld+json">\n' + json.dumps(data, ensure_ascii=False, indent=1).replace("</", "<\\/") + "\n</script>"

def llms_txt(src):
    """Short plain-text summary of the business for AI tools (https://llmstxt.org)."""
    main_faq = re.search(r'<section class="wood on-wood" id="faq">.*?</section>', src, re.S).group(0)
    out = ["# Aurora Studios", "",
           "> Personalised, handmade gifts and custom printing from Vanderbijlpark, Gauteng, South Africa, run by Michelle Bryant. Delivery anywhere in South Africa.", "",
           "- Website: " + SITE + "/", "- WhatsApp: 084 988 2977 (+27 84 988 2977)", "- Email: aurorastudios74@gmail.com",
           "- Turnaround: 3 to 5 working days after payment", "- Payment: in full before work starts",
           "- Collection: SW5, Vanderbijlpark, or once a month in Garsfontein, Pretoria",
           "- Festive closure: 16 December 2026 until 5 January 2027",
           "- The gifts and prices on the website are examples and starting prices, not the full range. Custom requests are welcome.", "", "## Services", ""]
    out += [f"- [{service}]({SITE}/{slug}/): {desc}" for slug, _, desc, service, _ in PAGES.values()]
    out += [f"- [UV DTF gang sheet builder]({SITE}/uv-dtf-printing/gang-sheet/): upload designs, arrange them on a sheet, see the price and order online.",
            f"- [Terms and conditions]({SITE}/terms/): payment, delivery, cancellations, returns and refunds, and privacy."]
    for head, html in [("General questions", main_faq)] + [(v[3], section(src, k).group(0)) for k, v in PAGES.items()]:
        out += ["", f"## {head}" + ("" if head == "General questions" else ": questions"), ""]
        for q, a in faqs(html):
            out += [f"### {q}", "", text(a), ""]
        out.pop()
    return "\n".join(out) + "\n"

def main():
    src = (ROOT / "index.html").read_text(encoding="utf-8")
    main_faq = re.search(r'<section class="wood on-wood" id="faq">.*?</section>', src, re.S).group(0)
    data = faq_ld(main_faq, SITE + "/")
    block = "<!-- seo:faq -->\n" + ld({"@context": "https://schema.org", **data}) + "\n<!-- /seo:faq -->"
    src, n = re.subn(r"<!-- seo:faq -->.*?<!-- /seo:faq -->", lambda m: block, src, count=1, flags=re.S)
    assert n == 1, "seo:faq marker missing in index.html"
    (ROOT / "index.html").write_text(src, encoding="utf-8")
    (ROOT / "llms.txt").write_text(llms_txt(src), encoding="utf-8")
    print("wrote llms.txt")
    today = datetime.date.today().isoformat()
    urls = [(SITE + "/", "1.0")]
    for sid, (slug, title, desc, service, h1) in PAGES.items():
        url = f"{SITE}/{slug}/"
        page = src
        # head: title, description, canonical, social tags
        page = re.sub(r"<title>.*?</title>", f"<title>{esc(title)}</title>", page, count=1)
        for pat, val in [
            (r'(<meta name="description" content=")[^"]*', desc),
            (r'(<meta property="og:title" content=")[^"]*', title),
            (r'(<meta property="og:description" content=")[^"]*', desc),
            (r'(<meta name="twitter:title" content=")[^"]*', title),
            (r'(<meta name="twitter:description" content=")[^"]*', desc),
            (r'(<link rel="canonical" href=")[^"]*', url),
            (r'(<meta property="og:url" content=")[^"]*', url),
        ]:
            page, n = re.subn(pat, lambda m, v=val: m.group(1) + esc(v), page, count=1)
            assert n == 1, pat
        own_html = section(src, sid).group(0)
        jsonld = "<!-- seo:jsonld -->\n" + ld({"@context": "https://schema.org", "@graph": [
            {"@type": "Service", "name": service, "serviceType": service, "description": desc, "url": url,
             "provider": {"@type": "Store", "@id": f"{SITE}/#business", "name": "Aurora Studios", "url": f"{SITE}/", "telephone": "+27849882977",
                          "address": {"@type": "PostalAddress", "addressLocality": "Vanderbijlpark", "addressRegion": "Gauteng", "addressCountry": "ZA"}},
             "areaServed": ["Vanderbijlpark", "Vereeniging", "Sasolburg", "Meyerton", "Johannesburg", "Pretoria", "South Africa"],
             "hasOfferCatalog": {"@type": "OfferCatalog", "name": f"{service}: examples and prices", "itemListElement": offers(own_html)}},
            {"@type": "BreadcrumbList", "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "Aurora Studios", "item": f"{SITE}/"},
                {"@type": "ListItem", "position": 2, "name": service, "item": url}]},
            faq_ld(own_html, url),
        ]}) + "\n<!-- /seo:jsonld -->"
        page = re.sub(r"<!-- seo:faq -->.*?<!-- /seo:faq -->\n", "", page, count=1, flags=re.S)
        page = re.sub(r"<!-- seo:jsonld -->.*?<!-- /seo:jsonld -->", lambda m: jsonld, page, count=1, flags=re.S)
        # body: keep only this service's section, the order section and the footer
        own = section(src, sid).group(0).replace(" hidden>", ">", 1)
        own = own.replace('<h2 class="script">', f'<h1 class="sr-only">{esc(h1)}</h1>\n      <h2 class="script">', 1)
        page = re.sub(r"<body>", f'<body class="cat-mode" data-cat="{sid}">', page, count=1)
        page = re.sub(r"\n<header class=\"wood\">.*?\n</header>\n", "\n", page, count=1, flags=re.S)
        main_start = page.index("<main>") + len("<main>")
        order_start = page.index('\n  <section class="wood on-wood" id="order">')
        page = page[:main_start] + own + page[order_start:]
        out = ROOT / slug / "index.html"
        out.parent.mkdir(exist_ok=True)
        out.write_text(page, encoding="utf-8")
        urls.append((url, "0.8"))
        print("wrote", out.relative_to(ROOT))
    # extra hand-written pages (not built from index.html)
    urls.append((f"{SITE}/uv-dtf-printing/gang-sheet/", "0.7"))
    urls.append((f"{SITE}/terms/", "0.3"))
    sm = ['<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u, p in urls:
        sm.append(f"  <url><loc>{u}</loc><lastmod>{today}</lastmod><priority>{p}</priority></url>")
    sm.append("</urlset>\n")
    (ROOT / "sitemap.xml").write_text("\n".join(sm), encoding="utf-8")
    print("wrote sitemap.xml")

if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Build the service pages and sitemap.xml from index.html.

index.html is the only file to edit by hand. It holds every gift, including the
hidden <section class="cat-page" id="..."> blocks for each service. This script
copies each of those blocks into its own page (e.g. /sublimation-printing/index.html)
with its own title, description and structured data, so Google can list each
service separately. Run it after every change to index.html:

    python3 tools/build_pages.py
"""
import re, datetime, pathlib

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

def main():
    src = (ROOT / "index.html").read_text(encoding="utf-8")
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
        jsonld = f'''<!-- seo:jsonld -->
<script type="application/ld+json">
{{
  "@context": "https://schema.org",
  "@graph": [
    {{
      "@type": "Service",
      "name": "{service}",
      "serviceType": "{service}",
      "description": "{esc(desc)}",
      "url": "{url}",
      "provider": {{"@type": "Store", "@id": "{SITE}/#business", "name": "Aurora Studios", "url": "{SITE}/", "telephone": "+27849882977",
        "address": {{"@type": "PostalAddress", "addressLocality": "Vanderbijlpark", "addressRegion": "Gauteng", "addressCountry": "ZA"}}}},
      "areaServed": ["Vanderbijlpark", "Vereeniging", "Sasolburg", "Meyerton", "Johannesburg", "Pretoria", "South Africa"]
    }},
    {{
      "@type": "BreadcrumbList",
      "itemListElement": [
        {{"@type": "ListItem", "position": 1, "name": "Aurora Studios", "item": "{SITE}/"}},
        {{"@type": "ListItem", "position": 2, "name": "{service}", "item": "{url}"}}
      ]
    }}
  ]
}}
</script>
<!-- /seo:jsonld -->'''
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
    sm = ['<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u, p in urls:
        sm.append(f"  <url><loc>{u}</loc><lastmod>{today}</lastmod><priority>{p}</priority></url>")
    sm.append("</urlset>\n")
    (ROOT / "sitemap.xml").write_text("\n".join(sm), encoding="utf-8")
    print("wrote sitemap.xml")

if __name__ == "__main__":
    main()

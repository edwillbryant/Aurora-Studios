# Aurora Studios website

Live site for Aurora Studios, personalised gifts made in Vanderbijlpark, South Africa.

- `index.html`: main site
- `img/`: images, including the WhatsApp link-preview pictures (`share-*.jpg`)

Live site: https://aurorastudiosvaal.co.za (also https://aurorastudiosgifts.netlify.app) (Netlify, deploys automatically from `main`). Planned domain: aurorastudios.co.za. Orders: WhatsApp 084 988 2977.

## Editing the site (important)

`index.html` is the only page to edit by hand. It holds every gift, including the hidden service sections (`id="sublimation"`, `"laser"`, `"vinyl"`, `"3d-printing"`). After any change to `index.html`, run:

    python3 tools/build_pages.py

This rebuilds the service pages (`/sublimation-printing/`, `/laser-engraving/`, `/vinyl-decals/`, `/3d-printing/`) and `sitemap.xml`. Commit the rebuilt files with your change. Images live in `img/` (no more inline base64 images, which keeps the page fast).

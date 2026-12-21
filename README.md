# Aurora Studios website

Live site for Aurora Studios, personalised gifts made in Vanderbijlpark, South Africa.

- `index.html`: main site
- `img/`: images, including the WhatsApp link-preview pictures (`share-*.jpg`)

Live site: https://aurorastudiosvaal.co.za (Netlify, deploys automatically from `main`; https://aurorastudiosgifts.netlify.app also still works). Orders: WhatsApp 084 988 2977.

## Editing the site (important)

`index.html` is the only page to edit by hand. It holds every gift, including the hidden service sections (`id="sublimation"`, `"laser"`, `"vinyl"`, `"3d-printing"`). After any change to `index.html`, run:

    python3 tools/build_pages.py

This rebuilds the service pages (`/sublimation-printing/`, `/laser-engraving/`, `/vinyl-decals/`, `/3d-printing/`) and `sitemap.xml`. It also turns the questions and answers (`<div class="parch faq">`) and prices in `index.html` into the structured data for search engines and into `llms.txt`, the summary AI tools read. Commit the rebuilt files with your change. Images live in `img/` (no more inline base64 images, which keeps the page fast).

## UV DTF gang sheet builder

`uv-dtf-printing/gang-sheet/index.html` is a hand-written page (not built by `build_pages.py`). Customers upload designs, arrange them on a sheet and send the order. Sizes and prices come from a Google Sheet through a Google Apps Script, so price changes need no deploy. Setup and day-to-day use: `tools/gang-sheet/SETUP.md`.

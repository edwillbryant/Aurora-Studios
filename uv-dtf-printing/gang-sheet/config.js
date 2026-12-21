/* ======================================================================
   SETTINGS
   Shared by the gang sheet builder and the UV DTF page (/uv-dtf-printing/).
   ORDER_API: the web app URL of the Google Apps Script that reads the price
   sheet and receives orders (see tools/gang-sheet/SETUP.md). Leave it empty
   and the page runs in preview mode with the example sizes below.
   ====================================================================== */
window.AURORA_GANG = {};
AURORA_GANG.ORDER_API = "https://script.google.com/macros/s/AKfycbzniHEkCr3HPp_GoMbUbZ4nHMYdaF8C5l5061MFTVIY1DlRU8kczoOjEN-2pSGN6-21/exec";
// Test copy of the script, used only on Netlify preview links (e.g. deploy-preview-3--aurorastudiosgifts.netlify.app).
// Orders sent from a preview are always marked TEST and paid in the Payfast sandbox (no real money).
AURORA_GANG.TEST_API = "https://script.google.com/macros/s/AKfycbzwz805Q2BimDPS6xsK4yZbTpD1fsEXgWdnWoK2imeW91QEYmNs9GUumTrHt4BezjMZ/exec";
AURORA_GANG.PREVIEW = /--aurorastudiosgifts\.netlify\.app$/.test(location.hostname);
if (AURORA_GANG.PREVIEW && AURORA_GANG.TEST_API) AURORA_GANG.ORDER_API = AURORA_GANG.TEST_API;
AURORA_GANG.WHATSAPP = "27849882977";
// Office hours for the WhatsApp button in the "Need help?" panel (South African time).
// Days: 0 = Sunday ... 6 = Saturday. Leave a day out to close all day.
// closed: whole days off, as [first day, last day]. Outside these hours the panel offers email instead.
AURORA_GANG.OFFICE_HOURS = {
  days: { 1: ["08:00", "17:00"], 2: ["08:00", "17:00"], 3: ["08:00", "17:00"], 4: ["08:00", "17:00"], 5: ["08:00", "17:00"] },
  closed: [["2026-12-16", "2027-01-04"]]
};
// Discount codes the checkout adds by itself for a sheet size (the code must also be Active in the Discounts tab).
// The customer can still remove it or type another code. Empty this list when the specials end.
AURORA_GANG.AUTO_CODES = { "1 metre": "INTRO1M_15", "Half metre": "INTROHALF_10", "A3": "INTROA3A4_5", "A4": "INTROA3A4_5" };
AURORA_GANG.DEFAULTS = {
  sizes: [
    { name: "A4", width_cm: 21, height_cm: 29.7, price: 93 },
    { name: "A3", width_cm: 29.7, height_cm: 42, price: 170 },
    { name: "Half metre", width_cm: 30, height_cm: 50, price: 205 },
    { name: "1 metre", width_cm: 30, height_cm: 100, price: 325 }
  ],
  settings: {
    gap_mm: 1,             // space left between designs by Auto arrange
    margin_mm: 5,          // empty border around the sheet edge
    min_dpi: 300,          // warn when a design is stretched below this quality (the printer needs 300 DPI)
    print_dpi: 300,        // resolution of the print file we create
    max_sheets: 20,
    delivery_options: "Collect in SW5, Vanderbijlpark|Pretoria collection, Garsfontein (monthly)|PUDO locker to locker (anywhere in SA)=69|PUDO to your door (anywhere in SA)=97",
    // a price after "=" is added to the total, e.g. "PUDO locker to locker=59"
    note: ""
  }
};

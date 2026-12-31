# Gang sheet builder: setup (one time, about 5 minutes)

The page `/uv-dtf-printing/gang-sheet/` lets customers upload designs, arrange them on a UV DTF sheet, see the price and send the order. Prices live in a Google Sheet, so changing them never needs a website deploy.

## 1. Make the price sheet

1. Sign in to Google with the Aurora Studios account (aurorastudios74@gmail.com) so orders and emails land there.
2. Create a new Google Sheet called **Aurora gang sheet prices**.
3. In the Sheet: **Extensions > Apps Script**. Delete what is there and paste in all of `apps-script.gs`. Press **Save**.
4. In the function list at the top, choose **setup** and press **Run**. Google asks for permission (Sheets, Drive, sending email): choose the account, then **Advanced > Go to project > Allow**. This makes the **Sizes**, **Settings** and **Orders** tabs and a Drive folder **Aurora gang sheet orders**.

## 2. Put it online

1. In Apps Script: **Deploy > New deployment**, type **Web app**.
2. Execute as: **Me**. Who has access: **Anyone**. Press **Deploy** and copy the **Web app URL** (ends in `/exec`).
3. Send that URL to Claude, which puts it in `ORDER_API` at the top of the script in `uv-dtf-printing/gang-sheet/index.html` and pushes once.

## Day to day

- **Change prices or sizes:** edit the **Sizes** tab. Set "Show on website" to `no` to hide a size. Changes show on the website straight away (refresh the page).
- **Other settings** (gap between designs, delivery choices, a note under the price): **Settings** tab.
- **New orders:** an email to aurorastudios74@gmail.com with links, a row in the **Orders** tab, and a folder in Drive holding the print-ready PNG, the original designs and `layout.json`. Use the **Status** column to track them (New, Paid, Printed, Sent).
- **Changing the script later:** after editing it, use **Deploy > Manage deployments > Edit > Version: New version > Deploy**, so the URL stays the same.

## Notes

- The print file is a transparent PNG at 300 DPI for every sheet size (the DPI is stored in the file). The original designs are saved beside it when they fit (Google takes about 50 MB per order).
- The order price is always recalculated from the Sizes tab, so it can't be changed from the browser.
- Google's free limits (about 100 emails a day, 15 GB Drive) are far more than needed. Clear old order folders from Drive now and then.

## Customer accounts (My designs)

Customers can sign in on the gang sheet page with their email and a 6-digit code (no passwords). Signed-in customers can save sheets to **My designs**, open them again later to change or reorder them, and every sheet they order while signed in is saved there too.

To switch it on (one time):

1. Paste the new `apps-script.gs` over the old one in the Apps Script project and press **Save**.
2. Choose **setupCleanup** in the function list and press **Run** (allow the permission Google asks for). This adds the **Accounts**, **Sessions** and **Designs** tabs, the `keep_designs_months` setting (6) and a nightly clean-up.
3. **Deploy > Manage deployments > Edit > Version: New version > Deploy**, so the URL stays the same.

Day to day:

- **Accounts** tab: one row per customer (email, name, WhatsApp, when they joined, designs saved).
- **Designs** tab: every saved sheet. Files are in Drive under **Aurora customer designs / customer email / design**. Don't edit the last two columns.
- **How long designs are kept:** `keep_designs_months` in **Settings**. A design is deleted that many months after it was last opened or ordered. The clean-up runs every night at about 2 am.
- **Orders** tab: the **Account** column shows the email of a signed-in customer.
- Sign-in codes are emails too, so they count toward Google's limit of about 100 emails a day.

## Checkout: Payfast or direct EFT

After sending a gang sheet, the customer goes straight to a checkout page (`/uv-dtf-printing/pay/?order=...`) showing their details and the order total. They choose:

- **Payfast** (card, Instant EFT, Capitec Pay, SnapScan): they pay on Payfast's secure page. Payfast tells the website, which checks the payment with Payfast and marks the order **Paid** in the **Orders** tab (columns **Payment method**, **Paid (R)**, **Payfast payment ID**, **Paid at**). You get a "Paid: name - order" email.
- **Direct EFT**: they see the bank details, with the order number as reference, and get them by email too. The order's Status becomes **Waiting for EFT**. They email proof of payment to aurorastudios74@gmail.com with the order number as the subject. Check your bank, then set the Status to **Paid** yourself.

Before paying, the customer must tick that printing only starts once the full amount is paid. Only print orders whose Status is **Paid**. The shop's order email holds the checkout link, to send a customer who didn't finish paying.

Settings (Apps Script: **Project Settings (gear) > Script Properties**):

- `PAY_MODE`: `off` (no checkout; customers WhatsApp for payment details, as before), `eft` (checkout with direct EFT only) or `live` (Payfast and direct EFT)
- `PF_MERCHANT_ID`, `PF_MERCHANT_KEY`, `PF_PASSPHRASE`: from Payfast **Settings > Developer settings** (set a Salt Passphrase there first)
- `PUDO_API_KEY`: the API key from The Courier Guy / PUDO portal (portal.thecourierguy.co.za, **Settings > API keys**). PUDO lockers now come from that portal's API (`pickup-points?type=locker`, about 2,200 lockers). It powers the "Find a PUDO locker" search in the builder. Keep it here only: it can also book shipments on the account. To check it, run `testPudoLockers` in the editor; the log shows how many lockers came back. The list is kept for 6 hours (and a copy is saved as `pudo-lockers.json` in the orders Drive folder, used if PUDO is down).

TEST orders (the `?test=1` link) always get the checkout and pay in the Payfast sandbox, with no real money. Sandbox card or wallet details are shown on the sandbox page.

The bank details are in `BANK` near the bottom of `apps-script.gs`. Payfast payment notices come in through the website (`netlify/functions/payfast-itn.mjs`), because Google Apps Script can't answer Payfast the way it needs.

After pasting a new `apps-script.gs`: **Save**, then **Deploy > Manage deployments > Edit > Version: New version > Deploy**. Google asks once for permission to "connect to an external service" (that's Payfast, to confirm payments).

## Discount codes (promotions)

The checkout has a "Discount code" box (in the order summary; on a phone, tap "Order summary & discount code").
Codes live in the **Discounts** tab of the Sheet (made by `setup`, or the first time someone types a code). One row per code:

| Column | What to put |
|---|---|
| Code | What the customer types, e.g. `SUMMER10` (capitals or not, it doesn't matter) |
| Type | `%` (percent off the sheets), `R` (rand off the sheets) or `delivery` (free delivery) |
| Amount | `10` for 10% or R10. Leave blank for `delivery` |
| Min order (R) | The sheets must add up to at least this, before delivery. Blank = any order |
| Starts / Ends | Dates the code works (the end date still counts). Blank = no limit |
| Max uses | How many orders can use it altogether. Blank = no limit |
| One per customer | `yes` = each email address can use it once |
| Active | `yes` to switch it on, `no` to switch it off at any time |
| Times used | Filled in by the script (paid orders plus orders waiting for an EFT) |
| Sizes | Only for these sheet sizes, e.g. `A3, 1 metre` (names as in the Sizes tab). Blank = every size |

The discount comes off before the customer pays (Payfast is charged the lower amount, the EFT details show it).
The Orders tab shows the code and the rand amount in columns U and V, and "To pay (R)" is updated.
A code can't bring an order below R5 (Payfast's minimum). TEST orders only count against other TEST orders, so testing never uses up a real promotion ("Times used" shows real orders only).

## Shop app (Michelle's dashboard)

The app is at **aurorastudiosvaal.co.za/shop/** (not listed on Google). Michelle signs in with the shop email (emailed code or her password) and can install it on her phone or computer from the app's **More** screen.

- Only `aurorastudios74@gmail.com` can sign in. To let another email in too, add Script Property `ADMIN_EMAILS` (comma separated).
- **Items** (the gifts on the website) live in the **Items** tab; photos and videos in Drive folder **Aurora website items** (shared "anyone with the link can view", so the website can show them). The website reads them live (`?action=items`, cached 10 minutes, cleared on every change in the app), so no Netlify deploy is needed. The main page shows the 12 newest items ticked "main"; each service page shows every item ticked for it.
- First time: run **setupItems** in the editor. It makes the Items tab with the gifts that were on the website on 15 Dec 2026.
- The notice board: Settings rows `notice_on`, `notice_title`, `notice_text` (set from the app). Empty title and text = the notice built into the page.

## Back to school quotes (/back-to-school/)

- Customers fill in what each child needs; the request goes to the **School quotes** tab (created with the first request), an email to the shop, and the **School** screen of the shop app.
- **Open or close the page:** shop app > School > switch at the top. No deploy needed. When open, the main page also shows a "Back to school" section at the top (within about 10 minutes). When closed, visitors see a "not open yet" note.
- **Test link:** `/back-to-school/?test=1` works even when the page is closed. Those requests are numbered `TEST-BS-...`.
- **Quotes are valid for 7 days** from the day they are sent (Quoted, or the WhatsApp button; `sent` in the *Prices* column; older quotes count from the request). After that a Quoted one shows as Expired in the app. The status in the tab stays Quoted. The website and the WhatsApp message say the same.
- **Move to Web orders:** a quote with status Accepted (or Printed) gets a "Move to Web orders" button. It adds one row to the **Orders** tab under the quote's own number (Waiting for EFT), so it can never be there twice. The quote stays in *School quotes* for the sheets; status, paid and printed are then changed on the order.
- **Prices and label sizes:** shop app > School > Prices and sizes. They are kept in the Script Property `SCHOOL_SETTINGS`, not in the Settings tab, because that tab is sent to the website.
- **Book labels** are printed on A4 photo sticker paper with the inkjet printer (`paper: true` in `core.js`), so they get their own A4 pages and are not on the gang sheets. What Michelle charges for one page is under Prices and sizes (empty = she fills it in on each quote). Quotes from before this change keep their old sums.
- Timetable pictures: Drive > *Aurora school quotes*.
- Code: `back-to-school/core.js` (labels and tags, shared), `back-to-school/page.js` (customer form), `shop/school.js` (Michelle's screen), `shop/quote-engine.js` (fits labels on sheets), last block of `apps-script.gs`.

## Costing screen (shop app)

- Shows what each gang sheet costs to print, what is left, and how many have to be sold to pay off the printer. Sheet prices come from the **Sizes** tab. Trying a price on this screen doesn't change the website.
- What Michelle pays is kept in the Script Property `COSTING`, as `{"start":{...},"now":{...}}`. This repository is public, so **never put those figures in the code**.
- First time: add `COSTING` under Project settings > Script properties with the starting figures as `start`. Without it the screen opens with empty boxes.
- **Labels on A4 paper:** `paper_p`, `paper_s` (sticker paper: price of a pack, sheets in it), `iron_p`, `iron_s` (the same for iron-on paper), `dtf_p`, `dtf_s` (A4 DTF sheets bought printed) and `jet_p`, `jet_s`, `jet_u` (price of the ink set, ml in it, ml used on a page).
- **Printer wear:** `life` (years the printer lasts, 5 when empty) and `mpm` (metres of film printed a month, 20 when empty). School quotes use them for "Costs you" under each label price. The metres are a guess until Michelle types her real ones.
- Code: `shop/costing.js`, `shop/costing.css`, last block of `apps-script.gs`.

## Aurora Order Book (shop app)

Run `setupOrderBook` once in the script editor. It makes a separate Google Sheet, "Aurora Order Book", and
remembers it in the Script Property `BOOK_SHEET_ID`. Then deploy a new version. Without that property the
app hides the Order Book and the Dashboard.

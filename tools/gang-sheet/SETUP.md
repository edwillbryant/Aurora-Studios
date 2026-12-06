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
- **New orders:** an email to aurorastudios74@gmail.com with links, a row in the **Orders** tab, and a folder in Drive holding the print-ready PNG, the original designs and `layout.json`. Use the **Status** column to track them (New, Deposit paid, Printed, Sent).
- **Changing the script later:** after editing it, use **Deploy > Manage deployments > Edit > Version: New version > Deploy**, so the URL stays the same.

## Notes

- The print file is a transparent PNG at 300 dpi. Very long sheets (the 1 metre) come out at about 185 dpi because phones can't build bigger images; the original designs are in the folder if a full-resolution rebuild is needed.
- The order price is always recalculated from the Sizes tab, so it can't be changed from the browser.
- Google's free limits (about 100 emails a day, 15 GB Drive) are far more than needed. Clear old order folders from Drive now and then.

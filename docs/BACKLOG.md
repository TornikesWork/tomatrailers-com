# Toma Finance backlog

Shared work list for every session, including the scheduled night runs. Top item first. Keep it short: move finished work to "Done" as one line, with the date.

## Next
1. Pages can be looked at without a server: `node tests/ui/demo.mjs`, then open tests/ui/demo-built.html in the built-in browser (made-up answers; add answers for a new page in tests/ui/demo.html). Every page was looked at this way at 390px on 2026-12-17 except documents, print and users; clicks with real data still need the local server.
2. Contrast: white text on the accent colour #ff4b2b is below 4.5:1. It is the brand colour, so wait for the owner's answer below.
3. Screen reader check of the stacked phone tables. Keyboard: on 2026-12-17 every link, button and field of 23 pages was checked for a name and a tab stop.
4. Bank CSV import, low priority: the owner said on 2026-12-16 that the project is in test mode before launch and real bank files are not needed yet. Do not ask for them; made-up samples are enough.
5. An unattended run cannot start `finance-local`: it needs a person's approval. Use the demo page then.
6. A cancelled booking whose days were taken by another booking cannot become active again, so its deposit return can never be undone. Rare; needs a way out if it ever happens.

Remember: D1 allows 50 queries per request on the free plan (a batch counts as one) and 100 bound values per query. Never query in a loop; pass lists with json_each. Never use LIKE for text the user types: patterns over 50 bytes (16 Georgian letters) fail. Use `contains` from listing.js.

## Only with the owner's yes
- Changes to how money, VAT or payroll is calculated
- The cost of a sale made from a work order can be edited by hand afterwards, so stock and cost of sales may differ. Lock it?
- A supplier paid in another currency than the order: the payment does not reduce what we owe on the order (landed in purchases.js). Sales got this rule on 2026-12-17 (src/fin/paid.js); do the same here?
- Exchange differences: a payment goes to 1410 at the rate of its day, delivery at the rate of the sale, so a small sum stays on 1410. Which account takes it? Ask the accountant.
- Deleting data, changing sign-in or security, new paid services
- The stock can be counted on paper (CSV), but a difference cannot be recorded. Writing parts off changes the books, so it first needs a rule from the owner and the accountant.
- RS.ge export format and tax deadlines (the accountant has to confirm)

## Questions for the owner
(write in Georgian, one line each)
- ნარინჯისფერ ღილაკებზე თეთრი წარწერა ცუდად იკითხება მზეზე. გავამუქოთ ღილაკის ფერი ოდნავ, თუ ბრენდის ფერი უცვლელი დარჩეს?
- თუ მომწოდებლის შეკვეთა დოლარშია და ლარით იხდით, ჩვენი ვალი იმავე წესით შევამციროთ, როგორც გაყიდვაზე (გადახდის დღის კურსით)?

## Done
- 2026-12-16 Reorder alerts, Georgian CSV headers, debts in every currency, helpful empty screens
- 2026-12-16 Audit of ledger, sales, rentals, purchases, production, bank, recurring, reports, search: query limits, simultaneous edits of a sale, purchase status while parts are in use, rates for future days, returned rentals with open money, undo of a rejected receipt, search in purchases and production, Georgian dialogs, double-tap protection
- 2026-12-16 Recurring costs of earlier months stay in "to do" until posted or skipped; filter, search and paging on sales, purchases and production; next number suggested; P&L next to the previous period; labels tied to fields, page titles, focus, scroll position; read through ai.js, users.js, intake.js and the print pages
- 2026-12-16 Failed second reading keeps the receipt's data; bank suggestion follows the direction of the money, total shown; quick filter on parties and stock; new report: profit by model
- 2026-12-17 List of all bookings with filter; entries by text and account; no money on a cancelled booking; add a person to a payroll draft; long Georgian searches no longer fail
- 2026-12-17 Gemini size limit checked: 100 MB per request, 50 MB for a PDF (https://ai.google.dev/gemini-api/docs/file-input-methods), so the 20 MB upload limit (about 27 MB as base64) is fine
- 2026-12-17 Nothing owed on cancelled bookings and sales, also in the sales CSV; chosen customer or supplier survives a save after a type change; offers print as offers; report: rent and days by unit; purchase and settings pages read through
- 2026-12-17 Next 30 days (money in, money out), months side by side, one account with running balance and CSV, "repeat" on an entry, warning before saving the same expense twice, reminder text for a customer (src/fin/insights.js). Bookings, entries and payroll looked at in a browser at 390px
- 2026-12-17 The owner left the choice to us: a payment in another currency reduces the debt at the rate of the payment day (src/fin/paid.js, migration 0020). Reminders with a date (migration 0021). Warning before unsaved changes are lost. One-tap "taken" and "returned" on a booking, texts for the customer, the same parts ordered again, a finished work order ignores a late save
- 2026-12-17 Add a customer or supplier from inside the sale, booking and purchase form; the back button also asks about unsaved changes; entries easier to read on a phone
- 2026-12-17 Month closing checklist (#/close), a new work order with the same parts, list of parts to buy, search opens the entry
- 2026-12-17 A sale number is used once; which units are free on chosen days; a booking offers the new price when its days change; offers without an answer for a week in the to-do list. Looked at on the demo page only, not with the local server
- 2026-12-17 A payment is undone on the page of the sale or booking (the old message told the owner to record an expense, which did not help); an open work order can be corrected; warnings for a repeated purchase number, VIN, customer or supplier; stock count sheet. Looked at on the demo page only
- 2026-12-17 The deposit return of a cancelled booking cannot be undone until the booking is active again; a finished work order takes a new name, model, VIN and note, and can go back to production until it is sold. Looked at on the demo page only
- 2026-12-17 Receipts uploaded without AI count as waiting (home page, month closing: they were left out and the month looked ready); inbox with search, a "waiting" filter and more than 50 receipts; a reminder closed by mistake comes back; purchases with costs not yet in the books. Looked at on the demo page only
- 2026-12-17 Invoice and offer carry the date of the sale (the owner said yes); the link on a confirmed receipt opens the day of its entry; a handover sheet to print for a sale and a booking (#/print/sale-act, #/print/booking-act; a checklist, not a contract, not read by a lawyer). Looked at on the demo page only
- 2026-12-17 A sale delivered without a cost no longer shows its whole price as profit: warning before delivery, filter on sales, model report, month closing. The cancel button of questions says only „არა“. The night's features (free units, undo of a payment, correcting and reopening orders, inbox, reminders, stock sheet) were tried with the local server and a real database
- 2026-12-18 Taking the finance permission away in the site's panel (or switching the account off) also stops receipts by Telegram and email at once (tests/fin/intake.test.js). Not tried with a real bot or mailbox
- 2026-12-18 tomatrailers.com moved to its own Worker `tomatrailers-site` (site/, phase 1: same D1 and KV). Left for phase 2: its own D1 (copy site_content, models, messages), its own mail (owner enters CONTACT_TO on tomatrailers-site in the dashboard), then drop /api/contact and the site/src import from tomatrailers-com (SiteContent already removed there on 2026-12-18; the panel uses tomatrailers-site#SiteContent). Optional: a Workers Builds connection for tomatrailers-site (root site/).

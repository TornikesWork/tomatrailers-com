# Toma Finance backlog

Shared work list for every session, including the scheduled night runs. Top item first. Keep it short: move finished work to "Done" as one line, with the date.

## Next
1. Look at the changes of 2026-12-17 in a browser at 390px and desktop (all bookings, filter row on entries, "add to draft" in payroll). The scheduled run could not start the local server: it needs a person's approval.
2. Unsaved changes: on a sale, purchase, rental or work order, recording a payment, cost or material redraws the page and drops what was typed in the main form but not saved. Leaving by a link does the same. Ask first.
3. A cancelled booking still shows "დარჩა" in red on its own page; nothing is owed.
4. Contrast: white text on the accent colour #ff4b2b is below 4.5:1. It is the brand colour, so wait for the owner's answer below.
5. Keyboard-only pass through the main tasks; screen reader check of the stacked phone tables.
6. Not yet audited line by line: the rest of public/finance/app.js (purchase and settings pages).
7. Bank CSV import, low priority: the owner said on 2026-12-16 that the project is in test mode before launch and real bank files are not needed yet. Do not ask for them; made-up samples are enough.

Remember: D1 allows 50 queries per request on the free plan (a batch counts as one) and 100 bound values per query. Never query in a loop; pass lists with json_each. Never use LIKE for text the user types: patterns over 50 bytes (16 Georgian letters) fail. Use `contains` from listing.js.

## Only with the owner's yes
- Changes to how money, VAT or payroll is calculated
- The cost of a sale made from a work order can be edited by hand afterwards, so stock and cost of sales may differ. Lock it?
- Deleting data, changing sign-in or security, new paid services
- RS.ge export format and tax deadlines (the accountant has to confirm)

## Questions for the owner
(write in Georgian, one line each)
- ნარინჯისფერ ღილაკებზე თეთრი წარწერა ცუდად იკითხება მზეზე. გავამუქოთ ღილაკის ფერი ოდნავ, თუ ბრენდის ფერი უცვლელი დარჩეს?

## Done
- 2026-12-16 Reorder alerts, Georgian CSV headers, debts in every currency, helpful empty screens
- 2026-12-16 Audit of ledger, sales, rentals, purchases, production, bank, recurring, reports, search: query limits, simultaneous edits of a sale, purchase status while parts are in use, rates for future days, returned rentals with open money, undo of a rejected receipt, search in purchases and production, Georgian dialogs, double-tap protection
- 2026-12-16 Recurring costs of earlier months stay in "to do" until posted or skipped; filter, search and paging on sales, purchases and production; next number suggested; P&L next to the previous period; labels tied to fields, page titles, focus, scroll position; read through ai.js, users.js, intake.js and the print pages
- 2026-12-16 Failed second reading keeps the receipt's data; bank suggestion follows the direction of the money, total shown; quick filter on parties and stock; new report: profit by model
- 2026-12-17 List of all bookings with filter; entries by text and account; no money on a cancelled booking; add a person to a payroll draft; long Georgian searches no longer fail
- 2026-12-17 Gemini size limit checked: 100 MB per request, 50 MB for a PDF (https://ai.google.dev/gemini-api/docs/file-input-methods), so the 20 MB upload limit (about 27 MB as base64) is fine

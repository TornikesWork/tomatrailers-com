# Toma Finance backlog

Shared work list for every session, including the scheduled night runs. Top item first. Keep it short: move finished work to "Done" as one line, with the date.

## Next
1. Recurring costs: a month that was never posted disappears from "to do" when the next month starts. Keep reminding, and let it be posted for that month.
2. Sales, purchases and production lists: filter by text and status; they stop at 300 rows without saying so.
3. Accessibility: labels tied to inputs, keyboard use, focus after navigation, contrast in light and dark.
4. Bank CSV import: cover more layouts with made-up samples (separators, encodings, separate debit/credit columns). Real bank files are still needed.
5. P&L: compare with the previous period.
6. Suggested numbers (WO-, S-, PO-) come from the list length: they repeat after a long history. Use the highest number.
7. Not yet audited line by line: ai.js, users.js, intake.js (Telegram, email), the print pages, most of public/finance/app.js.
8. Speed with a few hundred records on every page.

Remember: D1 allows 50 queries per request on the free plan (a batch counts as one) and 100 bound values per query. Never query in a loop; pass lists with json_each.

## Only with the owner's yes
- Changes to how money, VAT or payroll is calculated
- The cost of a sale made from a work order can be edited by hand afterwards, so stock and cost of sales may differ. Lock it?
- Deleting data, changing sign-in or security, new paid services
- RS.ge export format and tax deadlines (the accountant has to confirm)

## Questions for the owner
(write in Georgian, one line each)
- ბანკის ნამდვილი ამონაწერი (CSV) გვჭირდება, რომ იმპორტი შევამოწმოთ.

## Done
- 2026-12-16 Reorder alerts, Georgian CSV headers, debts in every currency, helpful empty screens
- 2026-12-16 Audit of ledger, sales, rentals, purchases, production, bank, recurring, reports, search: query limits, simultaneous edits of a sale, purchase status while parts are in use, rates for future days, returned rentals with open money, undo of a rejected receipt, search in purchases and production, Georgian dialogs, double-tap protection

# tomatrailers.com

International brand site for TomaTrailers (cargo trailers and teardrop campers): one page, no menu, no sign-in.

**Two Workers in this repo since 2026-12-18:**
- `tomatrailers-site` (folder `site/`, config `site/wrangler.jsonc`) is tomatrailers.com and www. It is deployed by hand: `npm run deploy:site` (Workers Builds deploys only `tomatrailers-com`). Pushing to `main` does not release the site, and releasing the site does not touch finance or enterprise.
- `tomatrailers-com` (root `wrangler.jsonc`) is finance.tomatrailers.com and enterprise.tomatrailers.com. Never add tomatrailers.com or www back to its routes: each deploy would take the address from the site.
- The site hands the tomatrailers-com Worker, through the `FIN` service binding, the paths on its address that are not the page: `/hooks/telegram` (finance's Telegram webhook), `/people`, `/auth/*`, `/api/me`, `/api/logout`, `/api/people*`, `/finance*`, `/enterprise*`, `/api/fin/*`, `/api/ent/*`, and for now `/api/contact` (the mail secret `CONTACT_TO` lives on tomatrailers-com). See `FORWARD` in site/src/worker.js.
- Phase 1 (now): both Workers use the same D1 `tomatrailers-com-db` and KV `IMAGES`; the site tables come from `migrations/`. The panel's `SITE` binding points at `tomatrailers-site#SiteContent`; tomatrailers-com dropped its copy on 2026-12-18 and keeps only `/api/contact` (it holds the mail secret). Phase 2: the site gets its own D1 and its own mail, then tomatrailers-com drops `/api/contact` and the `site/src` import.

The site:
- Rendered on the server in 6 languages: `/` (English), `/ka`, `/hy`, `/az`, `/ru`, `/zh` (`site/src/page.js`, style `site/public/site.css`). Raise `?v=` in page.js and privacy.html when the style changes. Languages are shown as flags with their own names.
- The page (2026-12-19) is a manufacturer's page: the claim, four products (cargo, moto, tent, campers; a drawing each until the panel gives a photo), about with the tomatrailers.ge button (store.show), contact. A saved text equal to an old default (OLD in content.js) follows the new default.
- Texts, photos, links and models are edited from the panel at auth.tomatrailers.com through the `SiteContent` entrypoint (service binding; `site/src/content.js`). Saved versions are kept in D1 `site_content` (the last 30, for undo); photos in KV `IMAGES` under `u/`. Without any saved version the page shows `DEFAULTS`.
- Old pages (`/cargo-trailers`, `/about`, …) redirect to their section; unknown paths are a 404; `/sitemap.xml`; `/privacy` stays (Google sign-in links to it).
- The contact form (site/src/contact.js) posts to `/api/contact` without JavaScript, keeps each message in `messages` (migration 0025) and mails it to the secret `CONTACT_TO` from `CONTACT_FROM` through the `MAILER` binding; at most 5 an hour per IP, plus a hidden field robots fill in. The panel reads them through `SiteContent.messages({ limit })` (read only, no IP).
- Tests: `npx vitest run --config site/vitest.config.mjs` (`npm test` runs both Workers).

## Local dev

```
npm install
npx wrangler d1 migrations apply tomatrailers-com-db --local
npx wrangler dev --port 8821 --local-upstream localhost:8821
```
Without `--local-upstream` wrangler gives the Worker the live address over http, and the page redirects to https forever.

## ფინანსები (`finance.tomatrailers.com`)

შპს Toma Trailers-ის ფინანსების აპი: შესვლა როლებით (მფლობელი, ბუღალტერი, თანამშრომელი), ჩეკების და ინვოისების შემოსულები, AI-ით ამოკითხვა (Google Gemini), ორმაგი ჩანაწერის ბუღალტერია ლარში (USD/EUR/CNY ეროვნული ბანკის კურსით), ცვლილებების ჟურნალი, თვის დახურვა და ყოველდღიური სარეზერვო ასლი.

- სერვერი: `src/fin/*` (`/api/fin/*` მარშრუტები), ბაზის სქემა: `migrations/0001_finance.sql`
- ეკრანები: `public/finance/` (ქართულად, ტელეფონზე შეიძლება „მთავარ ეკრანზე დამატება“)
- მისამართი: `https://finance.tomatrailers.com` (ცვლადი `FINANCE_HOST`). ამ ქვედომენზე მხოლოდ ფინანსების აპი იხსნება; `tomatrailers.com/finance` იქ გადამისამართდება, საჯარო საიტის API და ადმინი ქვედომენზე დახურულია. ქვედომენს `wrangler deploy` თვითონ ქმნის (custom domain).
- დიზაინი და გეგმა: `docs/superpowers/specs/`, `docs/superpowers/plans/`

### პირველი გაშვება (ერთხელ)

1. **ფაილების საცავი (R2):** `npx wrangler r2 bucket create tomatrailers-fin-docs`. R2-ის ჩასართავად Cloudflare შეიძლება ბარათის მიბმას მოითხოვდეს (10 GB უფასოა).
2. **საიდუმლო გასაღებები:**
   - `npx wrangler secret put FIN_SETUP_TOKEN` — ნებისმიერი გრძელი შემთხვევითი ტექსტი, მფლობელის ანგარიშის შესაქმნელად.
   - `npx wrangler secret put GEMINI_API_KEY` — გასაღები Google AI Studio-დან.
3. **Gemini მოდელი:** `wrangler.jsonc`-ში `GEMINI_MODEL` (ახლა `gemini-flash-latest`, Google-ის ფსევდონიმი, რომელიც ყოველთვის ახალ Flash მოდელზე მიუთითებს). ხელმისაწვდომი მოდელების სია: `/api/fin/ai/models` (მხოლოდ მფლობელი).
4. **ბაზის ცხრილები:** `npx wrangler d1 migrations apply tomatrailers-com-db --remote`
5. **გაშვება:** `npm run deploy`
6. **მფლობელის ანგარიში:** გახსენით `https://finance.tomatrailers.com/#/setup`, ჩაწერეთ `FIN_SETUP_TOKEN`, სახელი, ელფოსტა და პაროლი (მინ. 10 სიმბოლო). ეს მხოლოდ ერთხელ მუშაობს.

### მნიშვნელოვანი

- **Gemini უფასო ვერსია:** Google გაგზავნილ ფაილებს საკუთარი პროდუქტების გასაუმჯობესებლად იყენებს. Google AI-ს გამოწერა API-ის ლიმიტს არ ზრდის. ლიმიტის ამოწურვისას დოკუმენტი 15 წუთში ერთხელ თავიდან ცდის (მაქს. 5-ჯერ), ხელით შეყვანა კი ყოველთვის შეიძლება.
- **AI თანხმობა:** AI იკითხავს მხოლოდ იმ მომხმარებლის ატვირთულ დოკუმენტებს, ვისაც „AI თანხმობა“ აქვს მონიშნული (მომხმარებლების გვერდი).
- **ანგარიშთა გეგმა** დროებითია. ოფიციალურ ქართულ გეგმასთან ბუღალტერმა უნდა შეადაროს და აპშივე შეცვალოს.
- **კურსები** ეროვნული ბანკიდან ავტომატურად მოდის. თუ ვერ მოვიდა, აპი სთხოვს კურსის ხელით ჩაწერას.
- **დაგეგმილი ამოცანები (cron):** ყოველ 15 წუთში AI-ს განმეორება; ყოველდღე 02:00 UTC სარეზერვო ასლი.

### სარეზერვო ასლი და აღდგენა

- ასლები ინახება R2-ში: `tomatrailers-fin-docs/backups/YYYY-MM-DD.json` (ყველა ფინანსური ცხრილი; პაროლები და სესიები არ ინახება).
- ჩამოტვირთვა: `npx wrangler r2 object get tomatrailers-fin-docs/backups/2026-12-16.json --remote --file backup.json`
- აღდგენა: ცარიელ ბაზაზე `migrations apply`, შემდეგ JSON-ის ცხრილები ჩაიწერება იგივე სახელის ცხრილებში (`wrangler d1 execute --command` ან სკრიპტით). აღდგენის შემდეგ ყველა მომხმარებელს პაროლი თავიდან ენიჭება მფლობელის მიერ (`fin_users.pw_hash` ასლში არ არის; მფლობელისთვის: წაშალეთ `fin_users` და გაიარეთ `#/setup`).

### ლოკალური ტესტები

```
npm install
npm test
```
`.dev.vars`-ში ლოკალურად: `ADMIN_PASSWORD`, `FIN_SETUP_TOKEN`, `GEMINI_API_KEY` და `FINANCE_HOST=` (ცარიელი: ლოკალურად აპი `http://127.0.0.1:8787/finance/`-ზე გაიხსნება). ლოკალური ბაზა: `npx wrangler d1 migrations apply tomatrailers-com-db --local`.

## შესვლა და ნებართვები

**18 დეკემბრიდან:** Studio, ფინანსები და საწარმო შედის საერთო ფანჯრით (auth.tomatrailers.com). ადამიანებს და მათ დონეს მართავთ იქ: auth.tomatrailers.com/panel. ამ საიტს საკუთარი შესვლა აღარ აქვს: `/people` პანელზე გადადის. ქვემოთ აღწერილი ძველი გზაა; ის ბრუნდება, თუ wrangler.jsonc-იდან `AUTH`-ის ხაზი წაიშლება.

Google-ით შესვლა და მფლობელის პანელი (`/people`). ერთი სია: ვის რაზე აქვს წვდომა (`src/site/access.js`). ახალი დახურული რამის დასამატებლად ჩაწერეთ ის `RESOURCES`-ში (და სახელი `public/app.js`-ში: `r_<id>` და `RN`). აპი ნებართვას service binding-ით ეკითხება (`Access.check`).

ჩართვა (მფლობელი, ტერმინალში; მნიშვნელობას ბრძანება თვითონ იკითხავს):

1. Google Cloud → Clients → Authorized redirect URIs: `https://tomatrailers.com/auth/callback`
2. `npx wrangler d1 migrations apply tomatrailers-com-db --remote`
3. `npm run deploy`
4. `npx wrangler secret put OWNER_EMAIL`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`

სანამ სამივე საიდუმლო არ ჩაიწერება, ღილაკი „შესვლა“ არ ჩანს. კონფიდენციალურობის გვერდი: `/privacy`.


### ფინანსების შესვლა Google-ით

ირთვება საიდუმლოთი: `npx wrangler secret put FINANCE_GOOGLE` (მნიშვნელობა `1`). მერე პაროლი და `#/setup` გამორთულია. ვინ შედის, საიტის სია წყვეტს (`/people`, „ფინანსები“), რას აკეთებს, ფინანსების როლი. საიტის მფლობელს მფლობელის ანგარიში პირველ შესვლაზე ექმნება. Google-ში საჭიროა `https://finance.tomatrailers.com/auth/callback`. პაროლზე დასაბრუნებლად: ჯერ Cloudflare Access ჩართეთ `finance.tomatrailers.com`-ზე (თორემ პაროლის ფორმა მთელ ინტერნეტს ეხსნება), მერე `npx wrangler secret delete FINANCE_GOOGLE` (გაშვება არ სჭირდება). `wrangler.jsonc`-ის `vars`-ში ნუ ჩაწერთ: საიდუმლოს დაეჯახება.

## საწარმოს დაგეგმვა (`enterprise.tomatrailers.com`)

სერვერი `src/ent/*` (`/api/ent/*`), ეკრანები `public/enterprise/`, ცხრილები `ent_*`, ცვლადი `ENTERPRISE_HOST`. შესვლა: Google და `enterprise` უფლება `/people`-ზე; ცვლის მხოლოდ მფლობელი. Google Cloud-ში საჭიროა `https://enterprise.tomatrailers.com/auth/callback`. სარეზერვო ასლი: R2 `ent-backups/YYYY-MM-DD.json`. ლოკალურად `ENTERPRISE_HOST=` (ცარიელი): `/enterprise/`.

# tomatrailers.com

International brand site for TomaTrailers (cargo trailers and teardrop campers).

- Static pages in `public/` (6 languages: EN, KA, HY, AZ, RU, ZH), routed client-side.
- `src/worker.js`: Cloudflare Worker API
  - `GET /api/models`: visible models
  - `POST /api/contact`: contact form, stored in D1 and emailed via Email Routing
  - `/api/admin/*`: password-protected admin (models CRUD, photo upload to R2, messages)
  - `/img/*`: photos from R2
- Admin panel: `/admin`

## Cloudflare setup

Bindings (see `wrangler.jsonc`): D1 `DB`, R2 `IMAGES` (auto-created on first deploy), `send_email` `MAILER`.

Secrets / variables to set on the Worker:
- `ADMIN_PASSWORD`: admin panel password (secret)
- `CONTACT_TO`: address that receives contact form mail; must be a verified destination in Email Routing (secret)
- `CONTACT_FROM`: sender on the domain, default `website@tomatrailers.com`

## Local dev

```
npm install
echo "ADMIN_PASSWORD=test" > .dev.vars
npm run dev
```

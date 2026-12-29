# CEH AI — SprintHost cutover, 2026-12-29

## Design boundary

Keep existing X-4 without additional purchase. Public AutoSklad63 site and Telegram
shop stay on their current runtime. CRM/office uses the existing second Node 24
webserver under crm.autosklad63.ru; laptop is build/test only. Cloudflare stays
optional for DNS/CDN/edge protection, not state. No storage or application
secrets are committed to Git, or copied through chat.

## Stages and acceptance gates

1. Deploy the versioned empty, locked local office candidate. Keep the previous
   private deployment and config unchanged; swap only the PassengerAppRoot of
   crm.autosklad63.ru, back up its .htaccess first. No production data or owner
   credential creation. Probe Node imports, HTTPS local login, 401/302 for
   anonymous owner pages, and the public shop. Roll back only the candidate
   pointer on failure.
2. Verify physical location of main DB and backups in Russia with the hosting
   provider; protect private directory (0700), configuration, credential and
   SQLite files (0600); configure encrypted/versioned backups and perform a
   restore drill. User sets owner credential securely; verify manager cannot
   access owner pages. Existing CRM and direct-order webhook receipts stay
   unchanged until new owner login is proven.
3. Cloudflare D1 quota resets 30 Dec 04:00 Samara; repair the known index first.
   Do not query exhausted D1 repeatedly. D1 export can temporarily make the
   source DB unavailable, so do it during an agreed low-load window, one DB at a
   time; do not stop the existing website or bot. Use official D1 export (SQL
   format sqlite3_cli_only where supported), secure short-lived download, and
   no external recipient or extra paid service. Do not post export URLs to chat.
   Databases to reconcile: finance/order history, WB reports, MS production,
   content-factory. Source IDs must come from the actual deployment binding list;
   do not infer names for missing bindings. Export includes schema, sites'
   saved orders and financial records; filter/transfer only necessary data.
4. On the Russian host, convert an exported SQL file to a NEW SQLite file,
   never overwrite the existing CRM DB. Use a private directory and an
   independent expected manifest (source IDs, dates, SHA256, table row counts,
   Ozon accrued kopeck total, coverage). Run snapshot-verify.mjs and separately
   verify WB amount totals by reporting period, content calendar state/date and
   production generation. Never report incomplete coverage as zero. Import
   local access from the CRM only, never trust Cloudflare auth rows. Apply
   origin-adjusted routes with real local snapshots mounted read-only.
5. Test authenticated order history, Ozon profit, WB, Yandex, social, production
   and actual money reconciliations; endpoints not migrated intentionally
   return source_not_migrated and no false data. Verify SQL indexes and bounded
   runtime; production and finance data stay read-only until write path passes.
6. Move workers independently: Ozon/WB/Yandex and warehouse read-only sync
   first, then content schedule and official publication. Use single active
   scheduler per job; retain old scheduler until the candidate has imported
   its checkpoint and completed a dry-run with dedupe, but do not run both
   against real write targets. Disable Cloudflare schedule only after verifying
   new local scheduler. Use atomic locks, small batches, timeouts and measured
   CPU. No advertising budget changes, order changes or posts from tests.
7. Switch website order form only after specific local webhook and security
   validation, with backup and test lead receipt. Preserve current Stripe/Ozon
   payment and bot flow. Old Cloudflare resources are retained read-only until
   data and flow have been reconciled; no deletion. Measure X-4 CPU, disk usage
   and RAM before authorizing any extra hosting.

## Implemented candidate

- Existing combined CRM/local authentication and owner-only original office UI.
- Read-only Node SQLite compatibility for saved order history, marketing,
  public Telegram observations, content calendar, production status, Ozon
  profit SQL/RPC and finance endpoints; absent real snapshots fail closed.
- Workers RPC shim loads the exact original Ozon read methods without remote
  Cloudflare. Tests cover one synthetic amount 1,234.56 RUB and explicit
  incomplete coverage; no new live sync or publication enabled.
- Original cloud build still defaults to its existing origin. New local
  origin is fixed by host config. Local server uses private database paths.
- New mirror intentionally excludes unaccepted routes and all writes to
  imported snapshots. No transition to real data until gates 2–5 pass.

Official references:
https://developers.cloudflare.com/d1/best-practices/import-export-data/
https://developers.cloudflare.com/api/d1/methods/export/
https://help.sprinthost.ru/framework/express
https://nodejs.org/download/release/v24.22.2/docs/api/sqlite.html

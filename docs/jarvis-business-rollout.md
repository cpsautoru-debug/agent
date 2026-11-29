# JARVIS Business rollout (#167)
Draft PR #168. No live deployment, secrets, migrations or Telegram installation by this PR alone.

## Sources and scope
- Daily sales: unavailable until actual sales per channel and day coverage are verified. The existing Ozon RPC getAccrualDailyTotals supplies only a reconciled accrual snapshot for its operation date, not sales, revenue or profit. Samara business date is used as requested day; do not infer transaction timezone equivalence. WB/Yandex monthly settlement is not daily sales.
- Stock: optional JARVIS_STOCK_SCOPE JSON with exact keys store, catalogPaths (array), unit. Keep unset until owner confirms the exact warehouse, approved finished-product catalogue paths and unit from actual data. One bounded nonzero snapshot, up to 40 positions and 6 upstream GET requests. Partial positive/negative quantities are not a company total or available-to-promise stock; no aggregation across units or stores. No automatic polling.
- Sewing: existing order-demand projection; only full verified fresh coverage and nontruncated queue may yield a number. Historical monitor is not live task count.
- Director: at most three data-quality actions; no invented losses or LLM guesses.

## Deployment gate
1. Review targeted CI and code, then separately authorize merge and staging deploy.
2. Confirm correct staging D1 binding; apply only migrations/20261129_jarvis_overview_nonces.sql on that database. This is auth bookkeeping, not accounting.
3. Generate independent 32-byte random base64url secret (43 characters) privately. Store JARVIS_OVERVIEW_SECRET in Cloudflare staging runtime secret and on the owner's machine through protected local configuration; never paste into chat, GitHub, logs or URLs. Existing OAuth and other credentials remain untouched.
4. Keep optional stock scope unset initially. Verify unauthenticated requests fail, valid signed request succeeds, replay and expired requests fail. Compare with owner UI and record actual source freshness and coverage. No live result asserted before verification.
5. Run scripts/jarvis_overview_probe.py locally with Python 3.13; it prompts for the secret without echo, does not persist it. Do not send output containing private figures to shared chats.

## Telegram gate
Copy the two reviewed Python modules jarvis_overview_probe.py and jarvis_business.py to the local OpenJarvis environment only after checking current handler source and backup. Import handle_business_message and call it with the original Telegram Message in the authorized text handler before LLM dispatch; return immediately if it returns True. Exact commands only: /business /sales /stock /production /problems /director. No arbitrary URLs or subprocess execution. Use explicit owner ID, private chat ID equality, reject bots. Business feature defaults disabled; no secrets in source or task command line. Set JARVIS_OWNER_TELEGRAM_ID and supply JARVIS_OVERVIEW_SECRET through protected process configuration. Set JARVIS_BUSINESS_ENABLED=1 only after verifying existing bot-wide owner allowlist, including unrelated commands and file tools, from a separate Telegram account, and successful API probe. This adapter does not fix or verify the global OpenJarvis authorization by itself. Test with synthetic fixtures first. Never log secrets or document contents.

## Acceptance
Verify actual staging API authorization, current data and Telegram owner-only commands. Full daily sales and company-wide finished goods balance remain open until proven. Do not close #167 based on mock tests. No business writes allowed.

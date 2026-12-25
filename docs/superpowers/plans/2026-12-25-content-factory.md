# Content Factory Implementation Plan

> **For agentic workers:** Follow test-driven-development and verification-before-completion. Separate branch, no production deployment.

**Goal:** Working private content pipeline inside the office.
**Architecture:** Owner-authenticated Pages API backed by separate D1, scheduled Worker with outbound adapters, semantic responsive browser interface. No finance writes.
**Tech Stack:** ES modules, D1 SQLite, Node test runner, browser HTML/CSS.
**Spec:** docs/superpowers/specs/2026-12-25-content-factory.md

## Global Constraints
- Only fictional records and mocked network in acceptance; no live secrets, deployment or publication.
- Owner-only authorization via existing session; no additional DB finance queries beyond authorized-user lookup.
- Data in dedicated CONTENT_FACTORY_DB; bounded indexed queries and no unbounded retry.
- A changed asset/text or channel invalidates approval; no repeat after ambiguous delivery.

### Task 1: Data and lifecycle
- [ ] Test validation, scheduled approval, stale edits, concurrent atomic claim, ambiguous results, external records, metric evidence.
- [ ] Implement migrations/content/001_content_factory.sql and workers/content-factory/core.mjs, store.mjs.
- [ ] Run tests with in-memory SQLite using faithful D1 adapter.
### Task 2: API and scheduler
- [ ] Test denied authentication, origin, isolated DB, adapter request and redacted errors; explicit live switch.
- [ ] Implement functions/api/content-factory/index.js and workers/content-factory/{publish.mjs,scheduler.mjs}, example config.
- [ ] Run node --test tests/content-factory/*.test.mjs.
### Task 3: Office UI
- [ ] Install new sidebar route #contentFactory retaining #studio.
- [ ] Build web/office/content-factory.mjs + CSS: calendar, new/edit brief, preview, approval/scheduling, manual external and metrics, real links and statuses.
- [ ] Run auth/router regression + browser flow at desktop and 390px.
### Task 4: Handoff
- [ ] Add setup guide, bounded Cron, feature flags, separate migration and required rights.
- [ ] Review git diff, run full targeted tests and verify no credentials or data in diff. Stage independently; no merge or Deploy.

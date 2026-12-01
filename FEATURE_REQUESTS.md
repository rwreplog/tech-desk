# Feature requests

Things to do eventually. Add new items at the bottom; move finished ones to **Done** with the date.

## Open

### Login / authentication

The app has no login. It only listens on `127.0.0.1` by default for that reason, so using it from a phone means `HOST=0.0.0.0` on a trusted network.

Notes:
- A single-user password (hashed in the workbook or an env var) plus a session cookie would cover the current use.
- Every route in `server/routes/` would need protecting, plus the static files if the page itself should be private.
- The service worker caches static assets only, so it shouldn't need changes.
- After this, the `HOST` default and the README warning can be revisited.

### SQLite (or another real database) instead of the xlsx workbook

All data lives in `kanban.xlsx`, and every operation reads and rewrites the whole file. Saves are atomic, so a crash can't corrupt it, but it gets slower as the data grows and there are no transactions.

Notes:
- Every sheet has its own module under `server/db/` that exposes an `*Ops` object, so only that layer should need to change.
- Options: `better-sqlite3` (synchronous, so the current call sites work as-is) or Node's built-in `node:sqlite`.
- Needs a one-time import from the existing workbook, keeping the `.xlsx` as a backup.
- Features that assume a workbook need rework: daily backups and restore (`server/lib/backups.js`) and the "Download backup" button. An `.xlsx` export could stay as a feature.
- `test/` boots the server against `kanban.sample.xlsx`; the test setup would need a SQLite equivalent.

## Done

_Nothing yet._

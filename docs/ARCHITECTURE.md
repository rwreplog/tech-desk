# Architecture

One Node process serves one server-rendered page plus JSON routes. There is no build step except the note editor and spreadsheet bundles, which are committed; the packages they are built from are dev dependencies, so a production install (`npm ci --omit=dev`, as in the Dockerfile) leaves them out.

```
app.js                  Middleware order, routes, startup jobs, clean shutdown
server/
  paths.js              Where data, backups and exports live
  middleware/           security.js (host/origin checks, headers), auth.js (who may enter), errors.js
  routes/               Express routers, one per feature
  lib/                  Feature logic shared by routes and scheduled jobs
  db/                   Data layer: store.js (SQLite) and one *Ops module per table
views/                  board.ejs and its partials; login.ejs
public/js/              Browser ES modules, entry app.js
public/styles/          One CSS file per area, imported in order by main.css
scripts/                demo, icons, password reset, start at login
test/                   node:test; support/ starts a real server on a temporary desk
```

## Requests

`checkHost, checkOrigin` → static files → `headers, requireAuth` → JSON body → routes → `notFound, errorHandler`.

- Static files come before sign-in because the sign-in page needs them. Never put desk data in `public/`.
- The page may only run its own scripts. Inline `<script>` needs `nonce="<%= locals.cspNonce %>"`; inline handlers such as `onclick=` don't run, so use event listeners.
- Routes can throw or reject: the error handler logs the details and answers `{ error }`.

## Data

`*Ops` functions follow one pattern: `loadStore()` → `getRows(store, "Cards")` → change → `setRows()` → `saveStore()`. Saving writes only the changed rows, in one transaction. Rows are plain objects, columns are added when a row first uses them, and empty (NULL) fields are left out when reading. One-time data changes go in `migrations.js`, recorded in `Profile.AppliedMigrations`.

`server/lib/excel.js` is the only code that uses `xlsx`: for importing old workbooks and exporting. It is installed from SheetJS's own site because the npm package no longer gets security fixes.

## Shared with the browser

`public/js/card-render.js` and `card-links.js` run on both sides, so a card looks the same however it got on the page. Restart the server after changing them.

## Releasing

Update `version` in `package.json` and add a section to `CHANGELOG.md` (it feeds Help → What's new). Raise `CACHE_NAME` in `public/sw.js` if the list of precached files changes. Run `REQUIRE_BROWSER=1 npm test`, then merge into `develop` with `--no-ff`; releases aren't tagged.

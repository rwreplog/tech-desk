# Kanban

Personal Kanban board backed by a local Excel workbook (`kanban.xlsx`). Built with Node.js, Express, EJS, and vanilla JavaScript.

## Requirements

- [Node.js](https://nodejs.org/) 18 or newer recommended

## Setup

```bash
npm install
npm start
```

The app listens on **port 3000** by default (override with `PORT`). Open [http://localhost:3000](http://localhost:3000).

On first run, if `kanban.xlsx` is missing, it is created in the project root with empty sheets for cards, templates, profile settings, and related data.

## Data file

Card and profile data live in **`kanban.xlsx`** in the project root. Set `KANBAN_DATA_FILE` to keep it somewhere else (e.g. a synced folder). Back up that file to preserve your board.

## Environment variables

| Variable | Default | Effect |
| -------- | ------- | ------ |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address. There is no login, so only set `0.0.0.0` (e.g. to use it from your phone) on a network you trust |
| `KANBAN_DATA_FILE` | `./kanban.xlsx` | Workbook path (created if missing) |
| `AUTO_ARCHIVE_DONE_DAYS` | Settings value | Overrides days-in-Done before auto-archive (`0` = off) |
| `DISABLE_WEEKLY_EXPORT` | unset | `1` forces the weekly CSV export off |
| `KANBAN_BACKUP_DIR` | `backups/` next to the workbook | Where the daily workbook backups are written |

## Project layout

```
app.js                 Express entry: middleware, route mounting, startup jobs
server/
  paths.js             Shared filesystem locations (root, public, views, data file)
  db/                  Data layer — one module per workbook sheet (cards, music, calendar, …)
    workbook.js        Load/save kanban.xlsx, sheet helpers, missing-sheet creation
    migrations.js      Startup data migrations (initializeDatabase)
    index.js           Re-exports every *Ops object
  lib/                 Server-side domain helpers (card status, labels, settings, weekly export, …)
  routes/              Express routers grouped by feature (board, desk-files, music, insights, …)
views/board.ejs        The single server-rendered page
public/js/             Browser ES modules (entry: app.js); card-links.js is also used server-side
public/styles/         CSS per feature
public/vendor/         Pinned third-party browser scripts (Sortable, Lucide)
test/                  node:test end-to-end tests
```

## Features (overview)

- Drag-and-drop columns, card details, labels (with customizable palette on the profile sheet), tags, subtasks, due dates, and notes
- **New** button (sidebar, or the floating button on phones) for everything you create: card, Today's TODO, quick win, note, link, calendar event. Press `N` for a new card; `Ctrl/⌘+Shift+K` for quick capture
- Dashboard with column counts and who's out today; starts collapsed to one row so cards stay above the fold. Card checklists collapse to their `0/3` ring — click it to expand
- On phones: a bottom tab bar (Board, Notebook, Calendar, Review, More)
- **Settings** in tabs (General, Board, Daily routine, Calendar & links, Data); changes save as you make them
- **Review** workspace: *Today* (standup — yesterday, today, blockers), *This week* (summary, burndown, activity heatmap, text export), *History* (archive and activity log) and *Saved CSVs*
- **Day plan** (Review → Today): a timeline of today's meetings; drag cards planned for today into the gaps, resize them, or use the buttons / arrow keys. Times apply to that day only
- **Notebook** for all text: notes with folders and pinning, a *Snippets* folder with one-click Copy, a pinned *Scratchpad* note, and Compare (line diff against the open note). Type `[[` to link a card or note; **Make cards** turns selected lines into To Do cards linked from the note, struck through once done
- **Meeting notes**: *Take notes* on a feed meeting opens a note with its time, place and attendees filled in (if the feed includes them) and a link to the previous note of a repeating meeting; they live in the *Meetings* folder
- **Calendar** with PTO, holidays, team roster (People) and read-only **calendar feeds** — subscribe to Outlook/Google `.ics` links in **Settings → Calendar feeds**; meetings appear on each day and in the morning briefing
- **Recurring cards**: choose *Repeat* when adding a card (daily, weekdays, weekly, monthly); manage them in **Settings → Recurring cards**. A new card isn't added while the previous one is still open
- **Due-date reminders**: notifications for cards due today or overdue, even with the desk closed (Web Push; needs `localhost` or HTTPS — elsewhere they work while the desk is open). Keys and subscriptions live in `push.json` next to the workbook
- **Search everything** from the command palette (`Ctrl/⌘+K`): cards including archived ones, notes, links, calendar events and people; tolerant of small typos
- **Live board**: changes made elsewhere (another tab, your phone, recurring cards) appear within about 20 seconds without reloading
- **Import & export** (Settings → Data): import cards from a Trello board export or a CSV; export everything as JSON
- No third-party requests on page load: fonts are self-hosted and link icons are fetched from each site by the server (cached in `.favicon-cache/`)
- **Backup & restore**: the workbook is copied to `backups/` once a day (last 14 kept) and images in notes to `backups/note-images/` (checked hourly, all kept); restoring puts missing images back. Downloads contain the workbook only; download or restore from **Settings → Backup & restore** (the current workbook is kept before a restore)
- Quick wins, templates, a morning briefing (with an optional daily checklist), and opt-in break reminders; the Music player can be switched off in **Settings → Sidebar & tools**
- Optional **weekly CSV export** (Fridays, in your Settings time zone): configurable in **Settings**; set `DISABLE_WEEKLY_EXPORT=1` in the environment to force it off
- **Columns** (Settings → Board): rename them, or add in-progress columns between To Do and Done (e.g. Review, Blocked) — they behave like Doing; removing one moves its cards to the column before it
- **Settings → Calendar & links**: set the time zone, choose a public-holiday set (US, Canada, UK, or none) for the Calendar, and define link shortcuts that turn tracker URLs into short card labels (ClickUp, Jira and GitHub included by default)

## Scripts

| Command    | Description        |
| ---------- | ------------------ |
| `npm start` | Run the web server |
| `npm run dev` | Run with auto-restart on server file changes |
| `npm test` | Boot the server against a temp copy of `kanban.sample.xlsx` and run the API tests, plus phone-sized browser checks (skipped unless Puppeteer has a browser: `npx puppeteer browsers install chrome-headless-shell`) |
| `npm run build:desk-editor` | Rebuild the bundled WYSIWYG editor |

## License

ISC (see `package.json`).

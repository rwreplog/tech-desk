# Tech Desk

A personal desk in your browser: a board, notes, calendar and day plan, all stored on your own computer. No account and no cloud service.

![The board](docs/images/board.png)

| Plan your day | Take notes | See who's out and what's due |
| --- | --- | --- |
| ![Review → Today with the day plan](docs/images/today.png) | ![The notebook](docs/images/notebook.png) | ![The calendar with time off, a release and cards due](docs/images/calendar.png) |

| Dawn | Arcade | Harbor |
| --- | --- | --- |
| ![The board in the Dawn theme](docs/images/theme-dawn.png) | ![The board in the Arcade theme](docs/images/theme-arcade.png) | ![The board in the Harbor theme](docs/images/theme-harbor.png) |

Eight themes in all, in **Settings → Appearance**.

## Quick start

You need [Node.js](https://nodejs.org/) 22.13 or newer.

```bash
npm install
npm start
```

Open <http://localhost:3000>. In Chrome or Edge, use **Install app** in the address bar to give it its own window.

To look around with example content first, run `npm run demo` and open <http://localhost:3100>. It uses a temporary folder that is deleted when you stop it.

### Start it automatically

- **Linux, including WSL with systemd:** `npm run service:install` starts the desk when you log in; `npm run service:remove` undoes it.
- **Windows:** press `Win+R`, enter `shell:startup`, and put a shortcut to `start.bat` in that folder.
- **Docker:** `DESK_PASSWORD="something long" docker compose up -d`. Data is kept in the `desk-data` volume.

## Use it from your phone

1. On the computer running the desk, set a password in **Settings → Data → Password**.
2. Start it with `HOST=0.0.0.0 npm start`.
3. Open `http://<computer's IP>:3000` on the phone and sign in.

Without a password, only the computer running the desk can open it. Plain `http` isn't encrypted, so use this on a network you trust, or put an HTTPS proxy in front (keep the original `Host` header, set `X-Forwarded-For` and `X-Forwarded-Proto`, and list the name in `ALLOWED_HOSTS`).

On a phone the desk has a bottom tab bar, compact cards you move with a small ‹ › pill (or a swipe), and the calendar as a list of the days that have something on them.

<p>
  <img src="docs/images/phone-board.png" alt="The board on a phone" width="250">
  <img src="docs/images/phone-review.png" alt="Review → Today and the day plan on a phone" width="250">
  <img src="docs/images/phone-calendar.png" alt="The calendar as a day list on a phone" width="250">
</p>

Forgot the password? Run `npm run reset-password` on the computer running the desk.

## Your data

Everything is in **`tech-desk.db`** (SQLite) in the project folder, with `note-images/`, `backups/` and `logs/` beside it. `auth.json` (password hash and sessions) and `push.json` (notification keys) are kept out of the database, so backups and exports never contain them.

**Coming from `kanban.xlsx`?** The first start imports it, compares every value with the original, and only then switches over. The workbook is never changed, and it isn't used afterwards. If `KANBAN_DATA_FILE` points to a `.xlsx`, the database is created next to it under the same name.

## Environment variables

| Variable | Default | Effect |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | `0.0.0.0` opens the desk to other devices (password required) |
| `DESK_PASSWORD` | unset | Sets the password at startup; it can't be changed in Settings then |
| `DESK_ALLOW_NO_PASSWORD` | unset | `1` lets other devices in without a password. Anyone on the network can then read and change everything |
| `ALLOWED_HOSTS` | unset | Extra host names the desk may be opened under, separated by commas |
| `KANBAN_DATA_FILE` | `./tech-desk.db` | Database path (created if missing) |
| `KANBAN_BACKUP_DIR` | `backups/` next to the database | Where daily backups go |
| `KANBAN_EXPORTS_DIR` | `./exports` | Where weekly CSV exports go |
| `AUTO_ARCHIVE_DONE_DAYS` | Settings value | Overrides days in Done before auto-archive (`0` = off) |
| `DISABLE_WEEKLY_EXPORT` | unset | `1` turns the weekly CSV export off |
| `DESK_LOG_FILE` | on | `0` logs to the console only |

## Features

- Drag-and-drop columns, card details, labels (with customizable palette on the profile sheet), tags, subtasks, due dates, and notes. Each card is a title, a line or two of text and one footer line with the due date, signals and labels; switch the board between full cards, collapsed cards and a table
- **New** button (sidebar, or the floating button on phones) for everything you create: card, Today's TODO, quick win, note, link, calendar event. Press `N` for a new card; `Ctrl/⌘+Shift+K` for quick capture
- One header row: active cards and % done, the Filter menu (filters, modes and saved views), and a strip of who's out today and what's coming up. Card checklists collapse to their `0/3` ring — click it to expand
- The sidebar counts overdue cards (Board), blockers (Review) and people out today (Calendar). On a big monitor, a slim **Today panel** beside the board lists cards planned for today, what's due, your next meeting and who's out
- **Eight themes** in **Settings → Appearance**: Midnight, Slate, Dawn, Evergreen, Ember, Carbon, Harbor and Arcade
- On phones: a bottom tab bar (Board, Notebook, Calendar, Review, More), compact cards with a ‹ › move pill, and the calendar as a day list
- **Settings** in tabs (General, Board, Daily routine, Calendar & links, Data); changes save as you make them
- **Review** workspace: *Today* (standup — planned for today, yesterday, in progress, blockers; **Copy standup** puts it on the clipboard), *This week* (what got done, notes, a week planner for this and next week, clean-up list, text export), *History* (archive and activity log) and *Saved CSVs*
- **Day plan** (Review → Today): a timeline of today's meetings; drag cards planned for today into the gaps, resize them, or use the buttons / arrow keys. Times apply to that day only
- **Notebook** for all text: notes in folders and subfolders (**New folder** beside the search; each folder's ⋯ or right-click menu makes a note or subfolder there, renames, moves or deletes it; drag notes between them), pinning and a line of each note's text in the list, a *Snippets* folder with one-click Copy, a pinned *Scratchpad* note, Compare (line diff against the open note), and templates for Meeting notes, a Runbook or an Incident (the arrow beside **New note**). Type `[[` to link a card or note; **Make cards** turns selected lines into To Do cards linked from the note, struck through once done. Insert tables, highlighted code blocks and [Mermaid](https://mermaid.js.org/) diagrams; make **spreadsheet notes** (formulas, open and download `.xlsx` / `.ods` / `.csv`)
- **Meeting notes**: *Take notes* on a feed meeting opens a note with its time, place and attendees filled in (if the feed includes them) and a link to the previous note of a repeating meeting; they live in the *Meetings* folder
- **Calendar** with PTO, holidays, releases, cards due (three or more on a day fold into one "3 due" chip), team roster (**People**, with each person's next time off and the open cards that mention them) and read-only **calendar feeds** — subscribe to Outlook/Google `.ics` links in **Settings → Calendar feeds**; meetings appear on each day and in the morning briefing
- **Recurring cards**: choose *Repeat* when adding a card (daily, weekdays, weekly, monthly); manage them in **Settings → Recurring cards**. A new card isn't added while the previous one is still open
- **Due-date reminders**: notifications for cards due today or overdue, even with the desk closed (Web Push; needs `localhost` or HTTPS — elsewhere they work while the desk is open). Keys and subscriptions live in `push.json` next to the database
- **Search everything** from the command palette (`Ctrl/⌘+K`): cards including archived ones, notes, links, calendar events and people; tolerant of small typos. It's also a toolbox: Unix timestamps both ways, Base64, JSON formatting and UUIDs
- **Live board**: changes made elsewhere (another tab, your phone, recurring cards) appear within about 20 seconds without reloading
- **Import & export** (Settings → Data): import cards from a Trello board export or a CSV; export everything as JSON or Excel
- No third-party requests on page load: fonts are self-hosted and link icons are fetched from each site by the server (cached in `.favicon-cache/`)
- **Backup & restore**: the database is copied to `backups/` once a day (last 14 kept) and images in notes to `backups/note-images/` (checked hourly, all kept); restoring puts missing images back. Downloads contain the database only; download or restore from **Settings → Data** (the current desk is kept before a restore; old `.xlsx` backups work too)
- **Focus timer** with a ring that fills as the session goes and a total for today; **Links** for bookmarks with pinning and site icons
- Quick wins, templates, a morning briefing (with an optional daily checklist), and opt-in break reminders; the Music player can be switched off in **Settings → Sidebar & tools**
- Optional **weekly CSV export** (Fridays, in your Settings time zone): configurable in **Settings**; set `DISABLE_WEEKLY_EXPORT=1` in the environment to force it off
- **Columns** (Settings → Board): rename them, or add in-progress columns between To Do and Done (e.g. Review, Blocked) — they behave like Doing; removing one moves its cards to the column before it
- **Settings → Calendar & links**: set the time zone, choose a public-holiday set (US, Canada, UK, or none) for the Calendar, and define link shortcuts that turn tracker URLs into short card labels (ClickUp, Jira and GitHub included by default)

## Development

| Command | What it does |
| --- | --- |
| `npm run dev` | Run with auto-restart on server changes |
| `npm test` | API and browser tests against temporary desks; never your own data |
| `npm run lint` / `npm run format` | ESLint / Prettier |
| `npm run build:desk-editor` | Rebuild the note editor bundle (committed) after changing `desk-wysiwyg-editor.js`, `desk-code-block.js` or TipTap |
| `npm run build:desk-sheet` | Rebuild the spreadsheet bundle (committed) after changing `desk-sheet.js`, `sheet-formula.js`, `sheet-csv.js` or Jspreadsheet; it swaps in the CSP-safe formula engine |
| `npm run build:icons` | Rebuild the PNG icons from `public/icon.svg` |

Browser tests are skipped if Puppeteer has no browser: `npx puppeteer browsers install chrome-headless-shell`. Set `REQUIRE_BROWSER=1` to fail instead, as CI does. Set `SLOW_CPU=4` (or higher) to run the pages several times slower, like a busy CI machine, when chasing a test that only fails there.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the code fits together, [CHANGELOG.md](CHANGELOG.md) lists releases, and [FEATURE_REQUESTS.md](FEATURE_REQUESTS.md) holds ideas for later. To keep `git blame` useful, run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once.

## License

[MIT](LICENSE)

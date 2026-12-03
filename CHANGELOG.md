# Changelog

Shown in the app under Help → What's new. Newest first; versions follow [semantic versioning](https://semver.org/).

## 3.1.0 — 2026-12-03

### Changed

- Review → History → Activity is one scrolling list grouped by day. It keeps and shows the last 500 changes (it showed 50).
- The activity chart in Review → This week fills its card, with month and weekday names. Tall monitors show a full year.

## 3.0.0 — 2026-12-03

### Added

- Optional password (Settings → Data). Set one to use the desk from your phone or another computer.
- Day plan in Review → Today: drag today's cards into the gaps between meetings.
- Meeting notes in one click, with time, place, attendees and a link to last time's note.
- Make cards: turn selected lines of a note into To Do cards.
- Export everything to Excel (Settings → Data).
- Welcome screen with optional example content, a demo mode (npm run demo), and this What's new list.
- Docker setup, start at login on Linux, and proper icons for phone home screens.

### Changed

- The app is now called Tech Desk everywhere.
- Your desk is stored in a database (tech-desk.db) instead of kanban.xlsx. The workbook is imported the first time you start this version and is left as it was.
- Notes can be any length; Excel limited them to 32,767 characters.
- Other devices need a password. Before, anyone on the network could open a desk started with HOST=0.0.0.0.
- Node 22.13 or newer is required.

### Fixed

- A card due today no longer counts as overdue in the dashboard and weekly summary.
- Card history keeps the right order when the computer's clock is adjusted.
- Security updates for the libraries the app uses, and stricter protection against other websites.

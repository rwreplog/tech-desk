# Kanban

Personal Kanban board backed by a local Excel workbook (`kanban.xlsx`). Built with Node.js, Express, EJS, and vanilla JavaScript.

## Requirements

- [Node.js](https://nodejs.org/) 18 or newer recommended

## Setup

```bash
npm install
npm start
```

The app listens on **port 3000** by default. Open [http://localhost:3000](http://localhost:3000).

On first run, if `kanban.xlsx` is missing, it is created in the project root with empty sheets for cards, templates, profile settings, and related data.

## Data file

Card and profile data live in **`kanban.xlsx`** next to `app.js`. The path is set in `db.js` as `EXCEL_FILE` (currently `path.join(__dirname, 'kanban.xlsx')`). Back up that file to preserve your board.

## Features (overview)

- Drag-and-drop columns, card details, labels (with customizable palette on the profile sheet), tags, subtasks, due dates, and notes
- Stats panel with column counts, filters, compact/table views, and a **burndown** view: last 14 days of cumulative “open” vs “completed” counts (completed uses the card’s completion date when present)
- Quick wins, templates, daily standup helpers, and optional gamification (XP, streaks) driven by the workbook
- Optional **weekly CSV export** (Fridays, US Eastern): configurable in **Settings**; set `DISABLE_WEEKLY_EXPORT=1` in the environment to force it off

## Scripts

| Command    | Description        |
| ---------- | ------------------ |
| `npm start` | Run the web server |

## License

ISC (see `package.json`).

# Changelog

Shown in the app under Help → What's new. Newest first; versions follow [semantic versioning](https://semver.org/).

## 3.26.1 — 2026-12-11

### Fixed

- On phones, card titles and priority tags use the card's full width; space is no longer kept for hover buttons a touch screen never shows (the focus timer is in the long-press menu).
- On phones, Review's tabs span the screen evenly.
- On touch screens, a notebook folder shows one finger-sized ⋯ menu instead of a pencil beside its count (Rename is in the menu).
- On a wide monitor, Review → Today's day plan stops at a comfortable width and the lists get the room.
- Review → This week shows a note's folder as "Ops › Printers", like the notebook, and the average days shows "—" when nothing was finished.

## 3.26.0 — 2026-12-11

### Added

- Notebook subfolders: a folder can hold folders as well as notes, up to five levels deep. Each folder's count includes the notes in its subfolders.
- A New folder button beside the notebook search.
- A folder menu (⋯ beside a folder, or right-click it): New note here, New subfolder, Rename, Move to… (another folder or the top level) and Delete folder. Deleting a folder never deletes notes: its notes and subfolders move up into the folder it was in.

### Changed

- Folders stay until you delete them, even when empty, so you can make one before filing anything in it. An empty folder says so and takes a dropped note.
- Renaming a folder in place edits just its name; it stays where it is in the tree.
- The note's folder picker and Recent notes show the folder's place in the tree ("Projects › Wi-Fi").

## 3.25.0 — 2026-12-11

### Added

- The top bar shows today's date beside the greeting and, on the right, your next meeting (or the one in progress). Click it to open the day plan.

### Changed

- Calendar: a card due on a day is a plain outlined chip, so more of its title fits; the "N due" chip keeps its icon. Time off, releases and holidays are softer tints with their colour on the left edge.
- Review → Today: the lists' panel runs as tall as the day plan beside it, so both end on one line.
- Notebook: the toolbar shows bold, headings and so on as on only while you're editing a note.
- Link pills on cards show the generic link icon until the site's icon has loaded, and dark site icons (such as GitHub's) sit on a light tile on dark themes so they stay visible.

### Fixed

- On Fridays, the reminder dot beside Review no longer sits on top of its blocker count.

## 3.24.0 — 2026-12-11

### Changed

- Board cards are all one size on a laptop or monitor: a one-line title, two lines of text (the space stays even when a card has none) and one footer line. A long title ends in "…" and shows in full when you point at it; with four or more labels a card shows two and "+N", which names the rest when you point at it. Compact cards are one size too, with one line of text. Phones keep their layout.

## 3.23.1 — 2026-12-10

### Fixed

- The Notebook list's preview line no longer runs a note's heading into its first paragraph ("PlanReplace…"), and shows characters such as & as themselves.

### Changed

- The README has new screenshots (board, Review, notebook, calendar, phone and three themes) and covers the features added since 3.19.

## 3.23.0 — 2026-12-10

### Changed

- Every page's header follows one pattern: title and count on the left, the view switcher right after, actions on the right.
- Boxed areas share one panel style. Review's Today lists are one panel with dividers, and the calendar's side lists are no longer a box inside a box.
- Review is quieter: the helper lines under each heading are now tooltips, the section icons are one colour, and empty sections say so in a few words.
- Focus timer: a thin ring that fills as the session goes, and a "Focused today" total beside it.
- Calendar: softer weekends; today is marked by its number and a thin line instead of a shaded column; edit and delete appear when you point at an event in the side list.
- Buttons come in three kinds: filled for the page's main action, outlined for the rest, and plain text links beside section headings.
- The sidebar's New button is solid and shows its N shortcut.
- Links hides the table headings until there's a link; Music's player sits inside the page as a panel, and an empty library is a short note.

## 3.22.0 — 2026-12-09

### Changed

- A cleaner card look. Each card is a title, up to two lines of text and one footer line with the due date, signals and labels, so cards are shorter and line up.
- Due dates are plain text with a calendar icon: red when overdue, amber when due today, grey otherwise.
- Labels are a coloured dot and a name instead of a filled chip.
- Cards have a crisp hairline edge; columns lose their box and coloured top line (Arcade keeps its neon rails).
- Blocked cards have a thin orange edge and a plain blocker icon instead of an orange fill and dashed edge.

### Fixed

- Titles of collapsed cards (in Done) no longer squeeze the spaces between words.

## 3.21.0 — 2026-12-09

### Changed

- Phone board: cards are more compact. Moving a card is a small ‹ › pill beside its due date instead of two wide buttons (swiping still works), and the drag dots are gone.
- Phone calendar: the month is a list of the days that have something on them, starting today, with events, meetings and cards due. Tap a day for its details, or an event to edit it. The toolbar fits in three rows.
- Phone People: edit and delete sit beside each person's name.
- On a phone, the end of every page scrolls clear of the + button.

### Fixed

- Opening a note's menu while the note was still loading could close the menu straight away.

## 3.20.0 — 2026-12-08

### Added

- Arcade, a neon dark theme: deep violet, a hot magenta accent and cyan, yellow and green columns with a soft glow.
- On a big monitor, a slim Today panel sits to the right of the board: cards planned for today, what's due or overdue, your next meeting and who's out. Click a card there to open it.
- The sidebar shows how many cards are overdue (Board) and how many blockers there are (Review), next to the people out today (Calendar).
- People cards show each person's next time off and how many open cards mention them; click the count to see those cards on the board.
- The Notebook list shows a line of each note under its title.
- The week planner shows each card's priority and labels.
- A card that lands in Done gets a short, soft glow.

### Changed

- When three or more cards are due on the same day, the calendar shows one "3 due" chip; click it to see them.
- Cards are calmer: the drag handle appears when you point at a card, time in a column only shows once a card has sat for a week (amber, then red after two), and Low priority is just an arrow.
- Settings → Appearance lays the themes out in even rows.
- Dawn: buttons and links use a crisper indigo, so they no longer look disabled.
- People, the calendar, card history and the archive show placeholder shapes while they load, instead of a blank space or "Loading…".

## 3.19.0 — 2026-12-05

### Added

- Two new dark themes: Carbon (near-black and monochrome, with white buttons) and Harbor (a softer, lower-contrast blue-grey for long sessions). Pick them in Settings → Appearance.

### Changed

- On a big monitor, board columns stop at a comfortable card width instead of stretching across the screen.
- Checkboxes in notes, card checklists, the week planner and everywhere else match the theme.
- Labels that aren't in your label palette get a bright, readable color instead of a random one that could be nearly invisible.
- The command palette lists results whose title starts with what you typed first.
- Review: "Today" is now "In progress", the copy button says "Copy standup", the Today lists are only as tall as what's in them, an empty History is one short line without paging, and Saved CSVs explains itself in plain words.
- Calendar: the toolbar fits on one line on a laptop, and events in the side panel only carry a tag when it says something (Release, Holiday).
- Links: no empty column before the title; pin sits with the other row buttons, and pinned links show a pin by the title. Addresses aren't cut short when there's room, and on a phone each link is one compact row.
- Music: the library sort menu matches the rest of the desk, and the library list is only as tall as its tracks.
- Focus timer: Start and Pause are larger.
- Morning briefing: the buttons say what they do ("Show today's cards", "Open Review").

### Fixed

- The table view now shows only the cards that match the board search, filter or saved view.
- An event that runs into a new week on the calendar is labelled there too.
- Spreadsheet notes no longer show bright grid lines on dark themes.

## 3.18.0 — 2026-12-05

### Changed

- Notifications are smaller and appear at the bottom centre of the screen, with the newest nearest the edge. Confirmations clear after 3 seconds; warnings and errors stay for 5. While a card is open they move to the bottom left so they don't cover the form. On a phone they sit above the + button.
- "Dismiss all" shows only when three or more notifications are on screen.

### Fixed

- The note editor's outer frame no longer carries a stray label that screen readers can't use; the editor inside keeps its own.

## 3.17.1 — 2026-12-05

### Changed

- The board header shows one quiet line at every size, such as "4 active · 33% done". Done this week and average days to done are in Review → This week.

## 3.17.0 — 2026-12-04

### Changed

- Cards are no longer minimized one at a time. Done cards show their title only, and Collapse all (the board's view buttons) shrinks every card; the − button and Minimize are gone.
- The card right-click menu matches the other menus. It offers only the columns a card can move to, shows Focus timer only for cards in progress, and closes with Escape or when you switch workspace.
- Phones: the board's filters are in the Filter menu, and the header shows two stats on one line.
- A template note's title left as it was ("Runbook — ") is saved without the dash.
- Calendar: weekends are one even shade, and on laptops ⋯ and Add event stay at the right when the header wraps.

### Removed

- Unused code: old helpers, the full-page loading overlay and unused styles.

## 3.16.0 — 2026-12-04

### Added

- Note templates: the arrow beside New note starts Meeting notes, a Runbook or an Incident with its headings and a checklist ready.
- Cards that a note links to show a small note mark on the board; Edit card → Linked notes lists the notes.

### Changed

- A card's move buttons are two small arrows that show on hover (phones keep the worded buttons).
- Empty board columns are one quiet line with a small action, not a large picture.
- Labels use sentence case everywhere ("Focus timer", "Quick win", "Weekly review").
- Moving between workspaces fades in briefly.
- Counts and stats keep their width as the numbers change.

### Fixed

- Review → This week no longer draws a stray line in Next week when no focus is chosen.

## 3.15.0 — 2026-12-04

### Changed

- The board's filters and modes are in one Filter menu. The filter in use shows beside it; its × clears it.
- Review → This week folds empty sections into one line per column ("Nothing in Overdue or Clean up").
- The command palette opens on your recent notes, actions and workspaces; New card and Help show their keys. Cards and people appear once you type.
- The notebook's text-size menu is gone; zoom does the same job, and a size you had chosen carries over to it.
- Make cards shows in the notebook toolbar only while text is selected.
- The note list says when notes changed as "5m ago", "Yesterday" or "Dec 1".
- Scratchpad is a quieter row at the top of the note list.
- Help and Settings sit at the bottom of the side menu; Focus Timer and Music are in their own Focus group.
- On Fridays, Review shows a small dot instead of a highlighted row.
- Menus open with a short fade, and all share one look.
- Delete and other confirmations use the same short wording.

## 3.14.1 — 2026-12-04

### Added

- Delete note is its own trash button beside the star again, not in the ⋯ menu.
- Delete a table from the Delete table button at its top right (shown when you point at it), and a code block or diagram from Delete in its top bar. Ctrl+Z brings it back.

## 3.14.0 — 2026-12-04

### Added

- Tables in notes: Insert → Table. Inside a table, the toolbar adds and deletes rows and columns.
- Code blocks with highlighting: Insert → Code block. Pick the language (PowerShell, Bash, JSON, YAML, SQL, Python and more) from the block's top bar, and Copy copies the code.
- Diagrams: Insert → Diagram draws a flowchart from text in Mermaid. Edit diagram (or a double-click) shows the text; the drawing follows your theme.
- Spreadsheet notes: the arrow beside New note makes one, or opens an .xlsx, .ods or .csv file as one. Formulas start with = (SUM, AVERAGE, MIN, MAX, COUNT, COUNTIF, IF, IFERROR, ROUND and more). File downloads it for Excel, LibreOffice or as CSV.
- Tools in the command palette: type a Unix time or `ts` and a date to convert it, `now` for the time now, `b64` and some text to encode or decode Base64, `json` and some JSON to format it (or open it as a note), and `uuid` for a new UUID. Enter copies the answer.

## 3.13.0 — 2026-12-03

### Added

- Review → This week looks ahead: next week's due cards and calendar time off and events, with next week's focus beside them.
- A Clean up list in Review: To Do cards untouched for two weeks and cards parked that long, each with Move to Doing, Snooze a week and Archive.
- Notes this week in Review: the notes you wrote or changed, one click to open.
- The completed count says how it compares with last week.

### Changed

- Review → This week is two columns: Looking back (done, grouped by label; notes; quick wins) and Looking ahead (next week, clean up, in progress, overdue, aging).
- A note's title row keeps only star and close; copy, compare, print and delete are in its ⋯ menu.

### Removed

- The burndown and activity charts in Review.

## 3.12.0 — 2026-12-03

### Added

- Saved board views: the menu at the start of the board filters. Start with Needs attention, Today or This week, or make your own: cards that match any of the conditions you pick, optionally with one label. Views are kept in this browser.
- Calendar and People switch from a control in their headers.

### Changed

- The side menu groups its pages under small Work, Notes and Focus labels.
- The calendar's lines are quieter, weekends are shaded, past days are fainter and today stands out.
- Links show nothing instead of a dash where there are no notes or tags, and site icons are larger in card view.
- With nothing playing, Music's player is one slim line.
- Review → This week on a big monitor shows three sections per row, with the charts side by side.
- Counts, times and dates use figures of one width, so they line up in lists.
- Label chips are softer in the dark themes.

## 3.11.0 — 2026-12-03

### Added

- Empty pages and columns have a small line drawing in the theme's color.
- A card tilts when you pick it up and settles when you drop it.
- Focus Timer, Music and the notebook have the same header as the other pages.

### Changed

- Every page header has the title on the left, views in the middle and actions on the right. The Calendar's fits on one line.
- On cards, only overdue, due today and High priority are in color. Low priority and later due dates are neutral.
- Page titles are larger, card titles a little stronger, and dates quieter.
- Cards and Review sections have no outline; their shade sets them apart.
- Buttons share one corner size, and icons one size with thinner lines.
- A faint glow of the theme's color sits behind the top of each page.

## 3.10.0 — 2026-12-03

### Added

- Match my computer (Settings → General → Appearance): Dawn when your computer is light, and the dark theme you choose when it's dark.
- Compact cards, chosen per device in the same place, to fit more on a laptop.

### Changed

- Board filters that don't fit move into a More menu, the ones with no cards first. The counts have the color of what they count.
- Board columns have a thin line in their color along the top.
- Review → This week: the numbers and section icons are colored, and empty sections are one line each.
- The board's "done this week" is now amber and its average days purple, so they match Review.
- The notebook's image and symbol buttons are in an Insert menu, so the toolbar fits on one row.

## 3.9.1 — 2026-12-03

### Changed

- The numbers at the top of the board (active, done, done this week, average days) each have their own color. Wide screens add an icon and a tinted background.

## 3.9.0 — 2026-12-03

### Added

- Print a note or the weekly review, or save it as a PDF: use the Print button, or Ctrl+P. It prints in light colors without the menus.
- Undo for deleted links, calendar entries, people, music tracks and archived cards, for up to 10 minutes while the page is open. They come back exactly as they were.

### Changed

- Those deletes no longer ask first. Bigger steps, such as restoring a backup or removing a column, ask in a dialog that matches your theme, and so does the notebook's link button.
- Pages and tabs fade in more smoothly, unless your system asks for reduced motion.

### Fixed

- The offline page uses your theme's current colors.

## 3.8.0 — 2026-12-03

### Changed

- Evergreen and Ember have their own side menu colors, deep green and deep brown, instead of Midnight's navy.
- Ember: To Do and "Due tomorrow" are soft blue, so orange is kept for buttons and what's due today.
- Evergreen: To Do is sky blue, so it no longer looks like Done.
- Dawn: darker amber and orange that are easier to see on white.
- Slate: cards are lighter than their columns, and warnings are amber instead of orange.
- Midnight: the current page in the side menu has the same soft tint as the other themes, and buttons glow less.
- Links and other accent-colored text are easier to read in Midnight, Slate and Dawn.
- The burndown uses the board's To Do and Done colors.

## 3.7.0 — 2026-12-03

### Added

- Drag a note onto a folder to move it, with Undo. Drop it on Unfiled to take it out of its folder.
- Rename a folder in place: point at it and select the pencil, or press F2.

### Changed

- Moving a note to another folder no longer changes its date.

## 3.6.1 — 2026-12-03

### Changed

- Notebook folders are a tidier tree: folder icons, one line per note with its date on the right, and Delete shown when you point at a note. On touch screens, delete from the open note.

## 3.6.0 — 2026-12-03

### Added

- Find a setting: a search box at the top of Settings looks through every tab.

### Changed

- Link shortcuts and calendar feeds are rows with their own fields. A row that can't be saved says why, and removed default shortcuts come back with Restore defaults.
- The Doing limit and auto-archive are under Settings → Board, Theme moments is with the themes, and the weekly CSV has its own section.

## 3.5.0 — 2026-12-03

### Added

- Focus Timer shows the pinned card's checklist, so you can tick items off as you work.
- Add link fills in the title from the address. Type your own and it stays.

### Changed

- Focus Timer is larger, with your sessions beside it on big screens.
- Help has tabs for Shortcuts, How to and Card colors.
- Snooze lists the days to choose from; one click snoozes the card.
- Review's Copy to Clipboard and Export summary are at the top of the page.
- Add event asks for a team member only for PTO, and opens from the bottom on phones.
- History on phones lists archived cards instead of a table that was cut off.
- Music and People say what to do first when they are empty.

### Fixed

- Dark site icons, such as GitHub's, are visible in Links on dark themes.
- The "snoozed" and Doing-limit notices sit above the board and no longer cover the New button or other pages' buttons.
- Dialog headers on phones line up with their close button.

## 3.4.0 — 2026-12-03

### Changed

- New card and Edit card are a centered dialog: description, checklist, notes and links on the left, and labelled details (column, priority, due date, labels, repeat, snooze) on the right. Nothing is hidden behind "+" buttons.
- Ctrl+Enter saves the card. Clicking outside the New card dialog no longer throws away what you typed.

## 3.3.0 — 2026-12-03

### Added

- A real checklist when you edit a card: tick, reword, reorder and remove items.
- Change a card's column while editing it, and choose the column for a new card.
- Quick choices for due dates and snoozing, such as Tomorrow and Next week.

### Changed

- New card and Edit card share a simpler layout: the title on top, options as small buttons, and empty sections hidden behind "+ Notes" and "+ Links". On big screens the options have their own column.

### Fixed

- On phones the tab bar no longer covers the buttons of an open dialog.
- Date picker icons are visible in the dark themes.
- Ticking a checklist item with a colon in it no longer cuts off its text.

## 3.2.1 — 2026-12-03

### Changed

- An open note is a page with a visible border, and it is wider on big screens.

## 3.2.0 — 2026-12-03

### Added

- Links can show as cards (the default on wide screens and phones) or as a list.
- The calendar's one-month view shows board cards on their due dates, with a "Due cards" filter.

### Changed

- Board columns run to the bottom of the window, and the numbers and filters share one header.
- Every page starts at the same left edge, with its title in the same place, and uses the width of big monitors.
- Review → Today: the lists are cards, and the day plan fills the window's height.
- High and Low priority are a tag with an icon and a word instead of a coloured dot.
- The calendar tints the whole of today and shows the neighbouring months' dates.
- Notebook has one main "New note" button, and an empty weekly focus is one slim line.

### Fixed

- The burndown chart has a scale, and a day with zero cards no longer shows a bar.
- The burndown chart's dates were a day ahead when the server's time zone is west of UTC.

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

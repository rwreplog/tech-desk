/** Example content for first-run setup and `npm run demo`. Dates are relative to today so it always looks current. */
const { cardOps, deskFileOps, quickWinOps, savedLinkOps, calendarEventOps } = require("../db");
const { zonedDateString } = require("./time-zone");

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (n) => new Date(Date.now() + n * DAY);
const iso = (n) => daysFromNow(n).toISOString();
const ymd = (n) => zonedDateString(daysFromNow(n));

const CARDS = [
    {
        title: "Write the release notes",
        status: "To Do",
        priority: "High",
        due: 1,
        labels: "Docs",
        age: 2,
        description: "Short and useful: what changed, and what people need to do."
    },
    {
        title: "Plan the team offsite",
        status: "To Do",
        priority: "Medium",
        due: 6,
        age: 4,
        subtasks: ["Pick a date", "Book the room", "Send the invite"],
        done: 1
    },
    { title: "Renew the domain name", status: "To Do", priority: "High", due: -1, labels: "Infra", age: 9 },
    { title: "Tidy up the onboarding guide", status: "To Do", priority: "Low", labels: "Docs", age: 12 },
    {
        title: "Speed up the search page",
        status: "Doing",
        priority: "High",
        due: 3,
        labels: "Backend",
        age: 6,
        today: true,
        subtasks: ["Measure it", "Add the index", "Measure again"],
        done: 2
    },
    {
        title: "Review the new dashboard design",
        status: "Doing",
        priority: "Medium",
        due: 0,
        labels: "Design",
        age: 3,
        today: true
    },
    { title: "Fix the sign-in email", status: "Done", priority: "High", labels: "Backend", age: 5, completed: -1 },
    { title: "Update the team calendar", status: "Done", priority: "Low", age: 4, completed: -2 }
];

const isFreshDesk = () => cardOps.getAll().length === 0;

function addSampleData() {
    const ids = cardOps.createMany(
        CARDS.map((c) => ({
            title: c.title,
            description: c.description || "",
            status: c.status,
            priority: c.priority,
            due_date: c.due === undefined ? "" : ymd(c.due),
            notes: "",
            tags: "",
            labels: c.labels || "",
            subtasks: (c.subtasks || []).map((text, i) => `${i < c.done ? 1 : 0}:${text}`).join("|"),
            created_at: iso(-c.age),
            status_entered_at: iso(c.completed ?? -Math.ceil(c.age / 2)),
            completed_at: c.completed === undefined ? "" : iso(c.completed)
        }))
    );
    CARDS.forEach((c, i) => c.today && cardOps.updateToday(ids[i], ymd(0)));
    deskFileOps.create({
        title: "Weekly sync",
        folder: "Meetings",
        body: "## Decisions\n\n- Ship the search work this week\n- Offsite moves to next month\n\n## Follow-ups\n\n- [ ] Share the dashboard link\n- [x] Book the room"
    });
    deskFileOps.create({ title: "Ideas", folder: "", body: "- Keyboard shortcuts cheat sheet\n- A shorter Monday meeting" });
    savedLinkOps.create({ title: "MDN Web Docs", url: "https://developer.mozilla.org/" });
    quickWinOps.create("Cleared the inbox before lunch", iso(0));
    calendarEventOps.create({ title: "Offsite", eventType: "other", startDate: ymd(6), endDate: ymd(7) });
    return ids.length;
}

module.exports = { isFreshDesk, addSampleData };

/** Notes for calendar feed meetings: one note per occurrence, filed in the Notebook's Meetings folder. */
const { deskFileOps } = require("../db");
const { getFeedEvents } = require("./calendar-feeds");

const FOLDER = "Meetings";

/** Adds `noteId` (null when there is no note yet) to feed events. */
function withNoteIds(events) {
    const byKey = new Map(
        deskFileOps
            .getAll()
            .filter((r) => r.MeetingKey)
            .map((r) => [String(r.MeetingKey), r.ID])
    );
    return events.map((e) => ({ ...e, noteId: byKey.get(e.noteKey) ?? null }));
}

/** Escapes Markdown in calendar text; URLs are left alone so they stay clickable. */
function escapeMd(text) {
    return String(text || "")
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => (/^https?:\/\//i.test(w) ? w : w.replace(/[\\`*_[\]<>~]/g, "\\$&")))
        .join(" ");
}

function dateLabel(ymd, options) {
    return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...options });
}

/** Title and Markdown body for a meeting's new note; `previous` is last time's note ({ ID, Title }) or null. */
function meetingNoteContent(meeting, previous) {
    const day = dateLabel(meeting.date, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    const facts = [`- **When:** ${day}${meeting.allDay ? "" : `, ${String(meeting.time).replace(/\s/g, " ")}`}`];
    if (meeting.location) facts.push(`- **Where:** ${escapeMd(meeting.location)}`);
    if (meeting.attendees?.length) facts.push(`- **Attendees:** ${meeting.attendees.map(escapeMd).join(", ")}`);
    if (previous) facts.push(`- **Last time:** [${escapeMd(previous.Title)}](note:${previous.ID})`);
    return {
        title: `${meeting.title} · ${dateLabel(meeting.date, { month: "short", day: "numeric", year: "numeric" })}`,
        body: `${facts.join("\n")}\n\n## Notes\n\n## Action items\n`
    };
}

/** The occurrence's note, created on first use. Returns { id, created }, or null if the feeds don't have it. */
async function openMeetingNote(noteKey, date) {
    const existing = deskFileOps.getAll().find((r) => r.MeetingKey && String(r.MeetingKey) === noteKey);
    if (existing) return { id: existing.ID, created: false };

    const from = new Date(`${date}T00:00:00Z`);
    const { events } = await getFeedEvents(new Date(+from - 86400000), new Date(+from + 2 * 86400000));
    const meeting = events.find((e) => e.noteKey === noteKey);
    if (!meeting) return null;

    // Read again after the await: a second click may have made the note meanwhile
    const rows = deskFileOps.getAll();
    const raced = rows.find((r) => String(r.MeetingKey || "") === noteKey);
    if (raced) return { id: raced.ID, created: false };
    const start = meeting.start || meeting.date;
    const previous = rows
        .filter((r) => r.MeetingUid && String(r.MeetingUid) === meeting.uid && String(r.MeetingStart) < start)
        .sort((a, b) => String(b.MeetingStart).localeCompare(String(a.MeetingStart)))[0];
    const { lastInsertRowid } = deskFileOps.create({
        ...meetingNoteContent(meeting, previous || null),
        folder: FOLDER,
        meeting: { key: noteKey, uid: meeting.uid, start }
    });
    return { id: lastInsertRowid, created: true };
}

module.exports = { withNoteIds, meetingNoteContent, openMeetingNote };

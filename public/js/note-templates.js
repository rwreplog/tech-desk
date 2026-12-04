/**
 * Starting points for new notes (Notebook → the arrow beside New note): a title and a heading skeleton.
 * Bodies are Markdown, as notes are saved.
 */

function shortDate(d) {
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function longDate(d) {
    return d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

function time(d) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** @type {Record<string, { label: string, icon: string, build: (now: Date) => { title: string, body: string } }>} */
export const NOTE_TEMPLATES = {
    meeting: {
        label: "Meeting notes",
        icon: "users",
        build: (now) => ({
            title: `Meeting — ${shortDate(now)}`,
            body: [
                `**When:** ${longDate(now)}, ${time(now)}`,
                "**Who:** ",
                "",
                "## Agenda",
                "",
                "- ",
                "",
                "## Notes",
                "",
                "- ",
                "",
                "## Action items",
                "",
                "- [ ] ",
                ""
            ].join("\n")
        })
    },
    runbook: {
        label: "Runbook",
        icon: "book-open-check",
        build: () => ({
            title: "Runbook — ",
            body: [
                "**Applies to:** ",
                "**Last checked:** ",
                "",
                "## When to use this",
                "",
                "- ",
                "",
                "## Before you start",
                "",
                "- [ ] ",
                "",
                "## Steps",
                "",
                "1. ",
                "",
                "## Check it worked",
                "",
                "- ",
                "",
                "## Roll back",
                "",
                "1. ",
                ""
            ].join("\n")
        })
    },
    incident: {
        label: "Incident",
        icon: "siren",
        build: (now) => ({
            title: `Incident — ${shortDate(now)}`,
            body: [
                `**Started:** ${longDate(now)}, ${time(now)}`,
                "**Affected:** ",
                "**Status:** Investigating",
                "",
                "## Timeline",
                "",
                `- ${time(now)} — `,
                "",
                "## Cause",
                "",
                "",
                "## Fix",
                "",
                "",
                "## Follow-ups",
                "",
                "- [ ] ",
                ""
            ].join("\n")
        })
    }
};

/** Title and body for a template, or null for an unknown name. */
export function buildNoteTemplate(name, now = new Date()) {
    const t = NOTE_TEMPLATES[name];
    return t ? t.build(now) : null;
}

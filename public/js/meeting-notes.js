/** One-click notes for calendar feed meetings (Review → Today, the day timeline and the calendar's day detail). */
import { escapeAttr } from "./labels.js";
import { showToast } from "./ui.js";
import { openDeskFileById } from "./desk-files.js";

/** Data attributes that make any button open the meeting's note. */
export function meetingNoteAttrs(m) {
    return `data-meeting-note="${escapeAttr(m.noteKey)}" data-meeting-date="${escapeAttr(m.date)}"`;
}

export function meetingNoteButtonHtml(m) {
    if (!m.noteKey) return "";
    const label = m.noteId ? "Open note" : "Take notes";
    return `<button type="button" class="productivity-section-link meeting-note-btn" ${meetingNoteAttrs(m)} aria-label="${label}: ${escapeAttr(m.title)}"><i data-lucide="${m.noteId ? "file-text" : "file-plus-2"}" class="icon-sm" aria-hidden="true"></i> ${label}</button>`;
}

let busy = false;

async function openMeetingNote(noteKey, date) {
    if (busy) return;
    busy = true;
    try {
        const res = await fetch("/meeting-notes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ noteKey, date })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Could not open the meeting note");
        document.getElementById("calendarDayDetailCloseX")?.click();
        await openDeskFileById(data.id);
        if (data.created) showToast("Meeting note created in Meetings", "success");
    } catch (e) {
        showToast(e.message || "Could not open the meeting note", "error");
    } finally {
        busy = false;
    }
}

document.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-meeting-note]");
    if (btn) void openMeetingNote(btn.dataset.meetingNote, btn.dataset.meetingDate);
});

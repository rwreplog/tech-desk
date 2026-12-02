/**
 * Recurring checklist (Settings → Daily routine): shown as a section of the morning briefing on scheduled days.
 * Ticks are remembered for the day so reopening the briefing keeps progress.
 */
import { userProfile } from "./profile.js";

const LS_TICKS = "kanban-recurring-checklist-ticks";

function normalizeItems(items) {
    if (!Array.isArray(items)) return [];
    return items
        .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
        .filter(Boolean)
        .slice(0, 40);
}

function todayKey(date = new Date()) {
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function isScheduledOn(date) {
    if (userProfile.recurringChecklistSchedule !== "weekly") return true;
    const days = Array.isArray(userProfile.recurringChecklistDays) ? userProfile.recurringChecklistDays : [];
    return days.includes(date.getDay());
}

/** @returns {{ title: string, items: string[] } | null} today's checklist, or null when off / not scheduled / empty */
export function checklistForToday(date = new Date()) {
    if (!userProfile.enableRecurringChecklist) return null;
    if (!isScheduledOn(date)) return null;
    const items = normalizeItems(userProfile.recurringChecklistItems);
    if (!items.length) return null;
    const title = String(userProfile.recurringChecklistTitle || "").trim() || "Routine check-in";
    return { title, items };
}

/** @returns {Set<number>} item indexes ticked today */
export function readTicks() {
    try {
        const raw = JSON.parse(localStorage.getItem(LS_TICKS) || "{}");
        return new Set(raw.day === todayKey() && Array.isArray(raw.done) ? raw.done : []);
    } catch {
        return new Set();
    }
}

export function writeTicks(done) {
    try {
        localStorage.setItem(LS_TICKS, JSON.stringify({ day: todayKey(), done: [...done] }));
    } catch {
        /* ignore */
    }
}

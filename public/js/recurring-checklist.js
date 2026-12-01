import { userProfile } from "./profile.js";

const LS_DISMISS = "kanban-recurring-checklist-dismissed";
const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

let tickTimer = null;
let previewItems = null;
let previewTitle = null;
let previewActive = false;

function normalizeChecklistItemTexts(items) {
    if (!Array.isArray(items)) return [];
    return items
        .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
        .filter(Boolean)
        .slice(0, 40);
}

function scheduleHour() {
    const h = userProfile.recurringChecklistHour;
    return typeof h === "number" && Number.isFinite(h) ? Math.min(23, Math.max(0, h)) : 9;
}

function scheduleMinute() {
    const m = userProfile.recurringChecklistMinute;
    return typeof m === "number" && Number.isFinite(m) ? Math.min(59, Math.max(0, m)) : 0;
}

function formatScheduleTime() {
    const hh = String(scheduleHour()).padStart(2, "0");
    const mm = String(scheduleMinute()).padStart(2, "0");
    return `${hh}:${mm}`;
}

function formatScheduleBadge() {
    const time = formatScheduleTime();
    if (userProfile.recurringChecklistSchedule === "weekly") {
        const days = Array.isArray(userProfile.recurringChecklistDays) ? userProfile.recurringChecklistDays : [];
        const labels = days.map((d) => DAY_LABELS[d] || "").filter(Boolean);
        if (labels.length === 7) return `Every day · ${time}`;
        if (labels.length === 5 && days.join(",") === "1,2,3,4,5") return `Weekdays · ${time}`;
        if (labels.length) return `${labels.join(", ")} · ${time}`;
        return `Weekly · ${time}`;
    }
    return `Daily · ${time}`;
}

function checklistItems() {
    if (previewActive) {
        return normalizeChecklistItemTexts(previewItems);
    }
    return normalizeChecklistItemTexts(userProfile.recurringChecklistItems);
}

function modalTitle() {
    if (typeof previewTitle === "string" && previewTitle.trim()) return previewTitle.trim();
    return (userProfile.recurringChecklistTitle || "Routine check-in").trim() || "Routine check-in";
}

function occurrenceKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    const hh = String(scheduleHour()).padStart(2, "0");
    const mm = String(scheduleMinute()).padStart(2, "0");
    return `${y}-${m}-${d}-${hh}${mm}`;
}

function isScheduledToday(date = new Date()) {
    if (userProfile.recurringChecklistSchedule === "weekly") {
        const days = Array.isArray(userProfile.recurringChecklistDays) ? userProfile.recurringChecklistDays : [];
        if (!days.includes(date.getDay())) return false;
    }
    const nowMinutes = date.getHours() * 60 + date.getMinutes();
    const targetMinutes = scheduleHour() * 60 + scheduleMinute();
    return nowMinutes >= targetMinutes;
}

function updateProgress() {
    const modal = document.getElementById("recurringChecklistModal");
    if (!modal) return;
    const boxes = modal.querySelectorAll(".recurring-checklist-item input[type='checkbox']");
    const total = boxes.length;
    const done = Array.from(boxes).filter((cb) => cb.checked).length;
    const progress = modal.querySelector("[data-recurring-progress]");
    const progressWrap = modal.querySelector("[data-recurring-progress-wrap]");
    const progressFill = modal.querySelector("[data-recurring-progress-fill]");
    const dismiss = document.getElementById("recurringChecklistDismiss");
    const pct = total ? Math.round((done / total) * 100) : 0;

    if (progress) progress.textContent = total ? `${done} of ${total}` : "0 of 0";
    if (progressWrap) progressWrap.hidden = !total;
    if (progressFill) progressFill.style.width = `${pct}%`;
    if (dismiss) dismiss.disabled = total > 0 && done < total;
}

function populateRecurringChecklistModal() {
    const modal = document.getElementById("recurringChecklistModal");
    if (!modal) return;

    const titleEl = modal.querySelector("[data-recurring-title]");
    const scheduleEl = modal.querySelector("[data-recurring-schedule]");
    const listEl = document.getElementById("recurringChecklistItemsList");
    const emptyEl = modal.querySelector("[data-recurring-empty]");
    const progressWrap = modal.querySelector("[data-recurring-progress-wrap]");

    if (titleEl) titleEl.textContent = modalTitle();
    if (scheduleEl) {
        scheduleEl.textContent = previewActive ? "Preview" : formatScheduleBadge();
        scheduleEl.hidden = false;
    }

    const items = checklistItems();
    if (!listEl) return;
    listEl.replaceChildren();

    if (items.length === 0) {
        if (emptyEl) emptyEl.hidden = false;
        if (progressWrap) progressWrap.hidden = true;
        listEl.hidden = true;
    } else {
        if (emptyEl) emptyEl.hidden = true;
        listEl.hidden = false;
        items.forEach((text, i) => {
            const li = document.createElement("li");
            li.className = "recurring-checklist-item";
            const id = `recurring-check-${Date.now()}-${i}`;
            li.innerHTML = `
                <label class="recurring-checklist-item-label" for="${id}">
                    <input type="checkbox" class="recurring-checklist-check" id="${id}" />
                    <span class="recurring-checklist-check-box" aria-hidden="true"><i data-lucide="check" class="icon-sm"></i></span>
                    <span class="recurring-checklist-item-text"></span>
                </label>
            `;
            li.querySelector(".recurring-checklist-item-text").textContent = text;
            li.querySelector("input")?.addEventListener("change", () => updateProgress());
            listEl.appendChild(li);
        });
    }

    updateProgress();
    if (typeof lucide !== "undefined") lucide.createIcons({ node: modal });
}

function showRecurringChecklistModal() {
    const modal = document.getElementById("recurringChecklistModal");
    if (!modal) return;
    if (!previewActive && !userProfile.enableRecurringChecklist) return;
    populateRecurringChecklistModal();
    modal.classList.add("open");
    document.body.style.overflow = "hidden";
}

function hideRecurringChecklistModal() {
    const modal = document.getElementById("recurringChecklistModal");
    if (!modal) return;
    modal.classList.remove("open");
    document.body.style.overflow = "";
    previewItems = null;
    previewTitle = null;
    previewActive = false;
}

function dismissRecurringChecklistForOccurrence() {
    if (!previewActive) {
        localStorage.setItem(LS_DISMISS, occurrenceKey());
    }
    hideRecurringChecklistModal();
}

export function previewRecurringChecklist({ title, items } = {}) {
    previewTitle = title;
    let resolved = normalizeChecklistItemTexts(items);
    if (resolved.length === 0) {
        resolved = normalizeChecklistItemTexts(userProfile.recurringChecklistItems);
    }
    previewItems = resolved;
    previewActive = true;
    showRecurringChecklistModal();
}

export function maybeShowRecurringChecklist() {
    if (!userProfile.enableRecurringChecklist) return;
    if (!checklistItems().length) return;
    if (!isScheduledToday()) return;
    if (localStorage.getItem(LS_DISMISS) === occurrenceKey()) return;

    const modal = document.getElementById("recurringChecklistModal");
    if (modal?.classList.contains("open")) return;
    const eod = document.getElementById("endOfDayModal");
    if (eod?.classList.contains("open")) return;

    showRecurringChecklistModal();
}

export function initRecurringChecklist() {
    document.getElementById("recurringChecklistDismiss")?.addEventListener("click", () => {
        dismissRecurringChecklistForOccurrence();
    });

    document.getElementById("recurringChecklistCloseX")?.addEventListener("click", () => {
        hideRecurringChecklistModal();
    });

    document.getElementById("recurringChecklistModal")?.addEventListener("click", (e) => {
        if (e.target === e.currentTarget) hideRecurringChecklistModal();
    });

    document.addEventListener("kanban-profile-applied", () => {
        maybeShowRecurringChecklist();
    });

    document.addEventListener(
        "keydown",
        (e) => {
            if (e.key !== "Escape") return;
            const m = document.getElementById("recurringChecklistModal");
            if (!m?.classList.contains("open")) return;
            e.preventDefault();
            hideRecurringChecklistModal();
        },
        true
    );

    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(() => maybeShowRecurringChecklist(), 60 * 1000);

    setTimeout(() => maybeShowRecurringChecklist(), 5000);
}

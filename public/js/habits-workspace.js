import { setPrimaryView } from "./desk-files.js";
import { escapeHtml, escapeAttr } from "./labels.js";
import { showToast, workspaceEmptyStateHtml } from "./ui.js";

/** @type {{ today: string, days: string[], habits: { id: number, title: string, streak: number, checked: boolean[] }[] }} */
let dash = { today: "", days: [], habits: [] };
let creating = false;

function parseYmdLocal(ymd) {
    const p = String(ymd || "").split("-");
    if (p.length !== 3) return null;
    const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return Number.isNaN(d.getTime()) ? null : d;
}

function isWeekendYmd(ymd) {
    const d = parseYmdLocal(ymd);
    if (!d) return false;
    const day = d.getDay();
    return day === 0 || day === 6;
}

function weekdayLabel(ymd) {
    const d = parseYmdLocal(ymd);
    if (!d) return "";
    return d.toLocaleDateString(undefined, { weekday: "short" });
}

function dayNum(ymd) {
    const p = String(ymd || "").split("-");
    return p[2] ? String(Number(p[2])) : "";
}

/** Drop Sat/Sun columns; keep checked[] aligned. */
function normalizeDash(data, fallback = dash) {
    const today = data?.today || fallback.today || "";
    const rawDays = Array.isArray(data?.days) ? data.days : fallback.days || [];
    const keepIdx = [];
    const days = [];
    rawDays.forEach((d, i) => {
        if (isWeekendYmd(d)) return;
        keepIdx.push(i);
        days.push(d);
    });
    const habits = (Array.isArray(data?.habits) ? data.habits : []).map((h) => {
        const checkedRaw = Array.isArray(h.checked) ? h.checked : [];
        return {
            ...h,
            checked: keepIdx.map((i) => Boolean(checkedRaw[i]))
        };
    });
    return { today, days, habits };
}

async function loadHabits() {
    const res = await fetch("/habits?days=14", { cache: "no-store" });
    if (!res.ok) throw new Error("load failed");
    const data = await res.json();
    dash = normalizeDash(data);
}

function applyDash(data) {
    if (!data || !Array.isArray(data.habits)) return;
    dash = normalizeDash(data, dash);
}

function renderHabits() {
    const host = document.getElementById("habitsBoard");
    if (!host) return;

    if (!dash.habits.length) {
        host.innerHTML = workspaceEmptyStateHtml({
            icon: "flame",
            messageHtml: "No habits yet — add something small you want to keep.",
            hintHtml: "Weekdays only — weekends don’t break your streak.",
            ctaHtml:
                '<button type="button" class="workspace-empty-cta" id="habitsEmptyAddBtn"><i data-lucide="plus" class="icon-sm"></i> Add habit</button>'
        });
        if (typeof lucide !== "undefined") lucide.createIcons({ node: host });
        host.querySelector("#habitsEmptyAddBtn")?.addEventListener("click", () => openHabitEntryModal());
        return;
    }

    const headCells = dash.days
        .map((d) => {
            const today = d === dash.today ? " is-today" : "";
            return `<th class="habits-day-head${today}" title="${escapeAttr(d)}"><span>${escapeHtml(weekdayLabel(d))}</span><span>${escapeHtml(dayNum(d))}</span></th>`;
        })
        .join("");

    const rows = dash.habits
        .map((h) => {
            const cells = (h.checked || [])
                .map((on, i) => {
                    const d = dash.days[i] || "";
                    const today = d === dash.today ? " is-today" : "";
                    const pressed = on ? "true" : "false";
                    return `<td><button type="button" class="habits-check${on ? " is-on" : ""}${today}" data-habit-id="${h.id}" data-date="${escapeAttr(d)}" aria-pressed="${pressed}" aria-label="Toggle ${escapeAttr(h.title)} for ${escapeAttr(d)}"></button></td>`;
                })
                .join("");
            return `<tr>
                <th scope="row" class="habits-title-cell">
                    <input type="text" class="habits-title-input" data-habit-id="${h.id}" value="${escapeAttr(h.title)}" maxlength="120" aria-label="Habit title" />
                    <span class="habits-streak" title="Weekday streak">${h.streak || 0}d</span>
                    <button type="button" class="icon-btn habits-delete-btn" data-habit-delete="${h.id}" title="Delete habit" aria-label="Delete habit"><i data-lucide="trash-2" class="icon-sm"></i></button>
                </th>
                ${cells}
            </tr>`;
        })
        .join("");

    host.innerHTML = `<div class="habits-table-wrap"><table class="habits-table"><thead><tr><th class="habits-corner">Habit</th>${headCells}</tr></thead><tbody>${rows}</tbody></table></div>`;
    if (typeof lucide !== "undefined") lucide.createIcons({ node: host });
}

function habitEntryModal() {
    return document.getElementById("habitEntryModal");
}

function openHabitEntryModal() {
    const modal = habitEntryModal();
    const input = document.getElementById("habitEntryTitle");
    if (!modal || !input) return;
    input.value = "";
    creating = false;
    const submit = document.getElementById("habitEntrySubmit");
    if (submit) submit.disabled = false;
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    if (typeof lucide !== "undefined") lucide.createIcons({ node: modal });
    requestAnimationFrame(() => {
        input.focus();
        input.select();
    });
}

function closeHabitEntryModal() {
    const modal = habitEntryModal();
    if (!modal) return;
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
}

async function submitHabitEntry(e) {
    e?.preventDefault?.();
    if (creating) return;
    const input = document.getElementById("habitEntryTitle");
    const submit = document.getElementById("habitEntrySubmit");
    const title = String(input?.value || "").trim();
    if (!title) {
        input?.focus();
        return;
    }
    creating = true;
    if (submit) submit.disabled = true;
    try {
        const res = await fetch("/habits/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not create habit", "error");
            return;
        }
        applyDash(data);
        renderHabits();
        closeHabitEntryModal();
        showToast("Habit added", "success");
    } catch {
        showToast("Could not create habit", "error");
    } finally {
        creating = false;
        if (submit) submit.disabled = false;
    }
}

async function toggleHabit(habitId, date) {
    try {
        const res = await fetch("/habits/toggle", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ habitId, date })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not update", "error");
            return;
        }
        applyDash(data);
        renderHabits();
    } catch {
        showToast("Could not update habit", "error");
    }
}

async function renameHabit(habitId, title) {
    try {
        const res = await fetch("/habits/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: habitId, title })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not rename", "error");
            await loadHabits();
            renderHabits();
            return;
        }
        applyDash(data);
        renderHabits();
    } catch {
        showToast("Could not rename habit", "error");
    }
}

async function deleteHabit(habitId) {
    if (!window.confirm("Delete this habit and its check history?")) return;
    try {
        const res = await fetch("/habits/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: habitId })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not delete", "error");
            return;
        }
        applyDash(data);
        renderHabits();
        showToast("Habit deleted", "success");
    } catch {
        showToast("Could not delete habit", "error");
    }
}

export async function openHabitsWorkspace() {
    setPrimaryView("habits");
    try {
        await loadHabits();
        renderHabits();
    } catch {
        showToast("Could not load habits", "error");
    }
    const ws = document.getElementById("habitsWorkspace");
    if (typeof lucide !== "undefined" && ws) lucide.createIcons({ node: ws });
}

export function initHabitsWorkspace() {
    document.getElementById("habitsWorkspaceBtn")?.addEventListener("click", () => void openHabitsWorkspace());
    document.getElementById("habitsAddBtn")?.addEventListener("click", () => openHabitEntryModal());

    document.getElementById("habitEntryForm")?.addEventListener("submit", (e) => void submitHabitEntry(e));
    document.getElementById("habitEntryCancel")?.addEventListener("click", () => closeHabitEntryModal());
    document.getElementById("habitEntryCloseX")?.addEventListener("click", () => closeHabitEntryModal());
    habitEntryModal()?.addEventListener("click", (e) => {
        if (e.target === e.currentTarget) closeHabitEntryModal();
    });
    document.getElementById("habitEntryForm")?.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-habit-suggest]");
        if (!chip) return;
        const input = document.getElementById("habitEntryTitle");
        if (!input) return;
        input.value = chip.getAttribute("data-habit-suggest") || "";
        input.focus();
        input.select();
    });
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        const modal = habitEntryModal();
        if (!modal?.classList.contains("open")) return;
        e.preventDefault();
        closeHabitEntryModal();
    });

    document.getElementById("habitsBoard")?.addEventListener("click", (e) => {
        const del = e.target.closest("[data-habit-delete]");
        if (del) {
            void deleteHabit(Number(del.getAttribute("data-habit-delete")));
            return;
        }
        const check = e.target.closest(".habits-check");
        if (!check) return;
        void toggleHabit(Number(check.getAttribute("data-habit-id")), check.getAttribute("data-date"));
    });

    document.getElementById("habitsBoard")?.addEventListener("change", (e) => {
        const input = e.target.closest(".habits-title-input");
        if (!input) return;
        void renameHabit(Number(input.getAttribute("data-habit-id")), input.value.trim());
    });

    window.addEventListener("kanban:primary-view-changed", (e) => {
        if (e.detail?.view !== "habits") return;
        void loadHabits()
            .then(() => renderHabits())
            .catch(() => {});
    });
}

import { setPrimaryView } from "./desk-files.js";
import { escapeHtml } from "./labels.js";
import { recordServerDeleteUndo } from "./destructive-undo.js";
import { showToast, workspaceEmptyStateHtml } from "./ui.js";

/** @type {{ id: number, name: string, role: string, notes: string, birthday: string }[]} */
let people = [];
/** @type {Set<string>} */
let outTodayNames = new Set();
/** @type {number|null} */

function personColor(name) {
    const s = String(name || "");
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    const hue = h % 360;
    return `hsl(${hue} 48% 48%)`;
}

function isOutToday(name) {
    const key = String(name || "")
        .trim()
        .toLowerCase();
    return key && outTodayNames.has(key);
}

function formatBirthday(ymd) {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return "";
    const [, m, d] = ymd.split("-");
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[Number(m) - 1] || m} ${Number(d)}`;
}

async function loadPeople() {
    const res = await fetch("/calendar-team", { cache: "no-store" });
    if (!res.ok) throw new Error("load failed");
    const raw = await res.json();
    people = Array.isArray(raw) ? raw : [];
}

async function loadOutToday() {
    try {
        const res = await fetch("/calendar-summary", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        outTodayNames = new Set(
            (Array.isArray(data?.outToday) ? data.outToday : [])
                .map((o) =>
                    String(o.personName || "")
                        .trim()
                        .toLowerCase()
                )
                .filter(Boolean)
        );
    } catch {
        outTodayNames = new Set();
    }
}

function renderStats() {
    const total = document.getElementById("peopleStatTotal");
    const out = document.getElementById("peopleStatOut");
    if (total) total.textContent = String(people.length);
    if (out)
        out.textContent = String([...outTodayNames].filter((n) => people.some((p) => p.name.trim().toLowerCase() === n)).length);
}

function renderGrid() {
    const el = document.getElementById("peopleGrid");
    if (!el) return;
    if (!people.length) {
        el.innerHTML = `<div class="page-empty">${workspaceEmptyStateHtml({
            icon: "users",
            messageHtml: "No one on the roster yet",
            hintHtml: "Add teammates to track their PTO and birthdays on the calendar.",
            ctaHtml:
                '<button type="button" class="workspace-empty-cta" data-people-empty-add><i data-lucide="user-plus" class="icon-sm"></i> Add person</button>'
        })}</div>`;
        if (typeof lucide !== "undefined") lucide.createIcons({ node: el });
        return;
    }
    el.innerHTML = people
        .map((p) => {
            const out = isOutToday(p.name);
            const bday = formatBirthday(p.birthday);
            return `<article class="people-card${out ? " people-card--out" : ""}" data-person-id="${p.id}">
                <div class="people-card-top">
                    <span class="people-avatar" style="background:${personColor(p.name)}" aria-hidden="true">${escapeHtml((p.name || "?").slice(0, 1).toUpperCase())}</span>
                    <div class="people-card-id">
                        <strong class="people-card-name">${escapeHtml(p.name)}</strong>
                        ${p.role ? `<span class="people-card-role">${escapeHtml(p.role)}</span>` : ""}
                    </div>
                    ${out ? '<span class="people-out-badge">Out today</span>' : ""}
                </div>
                ${p.notes ? `<p class="people-card-notes">${escapeHtml(p.notes)}</p>` : ""}
                ${bday ? `<p class="people-card-bday"><i data-lucide="cake" class="icon-sm" aria-hidden="true"></i> ${escapeHtml(bday)}</p>` : ""}
                <div class="people-card-actions">
                    <button type="button" class="people-card-btn row-action" data-people-edit="${p.id}" title="Edit" aria-label="Edit ${escapeHtml(p.name)}"><i data-lucide="pencil" class="icon-sm"></i></button>
                    <button type="button" class="people-card-btn people-card-btn--danger row-action" data-people-delete="${p.id}" title="Remove" aria-label="Remove ${escapeHtml(p.name)}"><i data-lucide="trash-2" class="icon-sm"></i></button>
                </div>
            </article>`;
        })
        .join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: el });
}

function openEditor(person) {
    const modal = document.getElementById("peopleEditModal");
    const title = document.getElementById("peopleEditModalTitle");
    if (title) title.textContent = person ? "Edit person" : "Add person";
    document.getElementById("peopleEditId").value = person ? String(person.id) : "";
    document.getElementById("peopleEditName").value = person?.name || "";
    document.getElementById("peopleEditRole").value = person?.role || "";
    document.getElementById("peopleEditBirthday").value = person?.birthday || "";
    document.getElementById("peopleEditNotes").value = person?.notes || "";
    modal?.classList.add("open");
    modal?.setAttribute("aria-hidden", "false");
    document.getElementById("peopleEditName")?.focus();
}

function closeEditor() {
    const modal = document.getElementById("peopleEditModal");
    modal?.classList.remove("open");
    modal?.setAttribute("aria-hidden", "true");
}

async function savePerson(e) {
    e.preventDefault();
    const idRaw = document.getElementById("peopleEditId")?.value;
    const name = document.getElementById("peopleEditName")?.value?.trim() || "";
    const role = document.getElementById("peopleEditRole")?.value?.trim() || "";
    const birthday = document.getElementById("peopleEditBirthday")?.value || "";
    const notes = document.getElementById("peopleEditNotes")?.value || "";
    if (!name) {
        showToast("Name is required", "warning");
        return;
    }
    const isEdit = Boolean(idRaw);
    try {
        const res = await fetch(isEdit ? "/calendar-team/update" : "/calendar-team/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(isEdit ? { id: Number(idRaw), name, role, notes, birthday } : { name, role, notes, birthday })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not save", "error");
            return;
        }
        closeEditor();
        await refresh();
        showToast(isEdit ? "Updated" : "Added", "success");
    } catch {
        showToast("Could not save", "error");
    }
}

async function deletePerson(id) {
    try {
        const res = await fetch("/calendar-team/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id })
        });
        if (!res.ok) {
            showToast("Could not remove", "error");
            return;
        }
        const { undo } = await res.json();
        await refresh();
        recordServerDeleteUndo({ message: "Removed from the roster", token: undo, onRestored: refresh });
    } catch {
        showToast("Could not remove", "error");
    }
}

async function refresh() {
    await Promise.all([loadPeople(), loadOutToday()]);
    renderStats();
    renderGrid();
}

export async function loadPeopleContent() {
    try {
        await refresh();
        const ws = document.getElementById("peopleWorkspace");
        if (typeof lucide !== "undefined" && ws) lucide.createIcons({ node: ws });
    } catch {
        showToast("Could not load people", "error");
    }
}

export async function openPeopleWorkspace() {
    setPrimaryView("people");
    await loadPeopleContent();
}

export function initPeopleWorkspace() {
    document.getElementById("peopleWorkspaceBtn")?.addEventListener("click", () => void openPeopleWorkspace());
    document.getElementById("peopleAddBtn")?.addEventListener("click", () => openEditor(null));
    document.getElementById("peopleOpenCalendarBtn")?.addEventListener("click", () => {
        void import("./calendar-workspace.js").then((m) => m.openCalendarWorkspace());
    });
    document.getElementById("peopleEditForm")?.addEventListener("submit", (e) => void savePerson(e));
    document.getElementById("peopleEditCancel")?.addEventListener("click", closeEditor);
    document.getElementById("peopleEditCloseX")?.addEventListener("click", closeEditor);
    document.getElementById("peopleGrid")?.addEventListener("click", (e) => {
        if (e.target.closest("[data-people-empty-add]")) return openEditor(null);
        const editBtn = e.target.closest("[data-people-edit]");
        if (editBtn) {
            const id = Number(editBtn.getAttribute("data-people-edit"));
            const person = people.find((p) => p.id === id);
            if (person) openEditor(person);
            return;
        }
        const delBtn = e.target.closest("[data-people-delete]");
        if (delBtn) {
            const id = Number(delBtn.getAttribute("data-people-delete"));
            if (Number.isFinite(id)) void deletePerson(id);
        }
    });
}

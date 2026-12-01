/** Settings sections backed by their own endpoints: recurring cards, and backup / restore. */
import { showToast } from "./ui.js";
import { escapeHtml, escapeAttr } from "./labels.js";

function formatBytes(n) {
    if (!Number.isFinite(n)) return "";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

async function loadRecurringCards() {
    const list = document.getElementById("recurringCardsList");
    const empty = document.getElementById("recurringCardsEmpty");
    if (!list) return;
    try {
        const { rules } = await (await fetch("/recurring-cards", { cache: "no-store" })).json();
        list.innerHTML = rules
            .map(
                (r) => `<li class="recurring-cards-row${r.paused ? " is-paused" : ""}" data-rule-id="${r.id}">
                    <span class="recurring-cards-row__title">${escapeHtml(r.title)}</span>
                    <span class="recurring-cards-row__meta">${escapeHtml(r.summary)}${r.paused ? " · paused" : ""}</span>
                    <button type="button" class="icon-btn" data-rule-action="pause" title="${r.paused ? "Resume" : "Pause"}" aria-label="${r.paused ? "Resume" : "Pause"} ${escapeAttr(r.title)}"><i data-lucide="${r.paused ? "play" : "pause"}" class="icon-sm"></i></button>
                    <button type="button" class="icon-btn" data-rule-action="delete" title="Stop repeating" aria-label="Stop repeating ${escapeAttr(r.title)}"><i data-lucide="trash-2" class="icon-sm"></i></button>
                </li>`
            )
            .join("");
        if (empty) empty.hidden = rules.length > 0;
        if (typeof lucide !== "undefined") lucide.createIcons({ node: list });
    } catch {
        list.innerHTML = "";
        if (empty) {
            empty.hidden = false;
            empty.textContent = "Could not load recurring cards.";
        }
    }
}

async function loadBackups() {
    const list = document.getElementById("backupList");
    if (!list) return;
    try {
        const { backups } = await (await fetch("/backups", { cache: "no-store" })).json();
        list.innerHTML = backups
            .slice(0, 8)
            .map(
                (b) =>
                    `<li><a href="/backups/${encodeURIComponent(b.name)}" download>${escapeHtml(b.name)}</a><span class="backup-list__meta">${escapeHtml(new Date(b.modifiedAt).toLocaleString())} · ${formatBytes(b.size)}</span></li>`
            )
            .join("");
    } catch {
        list.innerHTML = "";
    }
}

export function refreshSettingsData() {
    void loadRecurringCards();
    void loadBackups();
}

async function restoreFromFile(file) {
    if (!file) return;
    const ok = window.confirm(
        `Replace everything on this desk with "${file.name}"?\n\nThe current workbook is saved to backups/ first, and the page reloads afterwards.`
    );
    if (!ok) return;
    try {
        const res = await fetch("/backups/restore", {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: file
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Restore failed", "error", 6000);
            return;
        }
        showToast(`Restored. Previous desk saved as ${data.savedAs || "a backup"}.`, "success", 5000);
        window.setTimeout(() => window.location.reload(), 1200);
    } catch {
        showToast("Restore failed", "error");
    }
}

export function initSettingsData() {
    document.getElementById("recurringCardsList")?.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-rule-action]");
        const row = btn?.closest("[data-rule-id]");
        if (!btn || !row) return;
        const id = row.dataset.ruleId;
        const action = btn.dataset.ruleAction;
        try {
            if (action === "delete") {
                await fetch(`/recurring-cards/${id}/delete`, { method: "POST" });
                showToast("Stopped repeating. Existing cards stay on the board.", "success");
            } else if (action === "pause") {
                await fetch(`/recurring-cards/${id}/update`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ paused: !row.classList.contains("is-paused") })
                });
            }
        } catch {
            showToast("Could not update recurring card", "error");
        }
        void loadRecurringCards();
    });

    const input = document.getElementById("backupRestoreInput");
    document.getElementById("backupRestoreBtn")?.addEventListener("click", () => input?.click());
    input?.addEventListener("change", () => {
        const file = input.files?.[0];
        input.value = "";
        void restoreFromFile(file);
    });
}

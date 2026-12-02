import { showToast, showSaving, showSaved, dismissSaveIndicator } from "./ui.js";
import { logActivity } from "./gamification.js";
import { syncCardStatusBadges } from "./labels.js";
import { shouldShowStatusBanner, registerStatusBannerFingerprint, syncStatusBannerDockLayout } from "./status-banners.js";

const LS_SHOW_SNOOZED = "kanban-show-snoozed";

export function isSnoozeActiveOnClient(card) {
    const raw = card?.dataset?.snoozeUntil?.trim();
    if (!raw) return false;
    const p = raw.split("-");
    if (p.length !== 3) return false;
    const u = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
    if (Number.isNaN(u.getTime())) return false;
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t.getTime() < u.getTime();
}

export function syncCardSnoozeClass(card) {
    if (!card) return;
    card.classList.toggle("card--snoozed", isSnoozeActiveOnClient(card));
    syncCardStatusBadges(card);
}

export function formatYMDLocal(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function addLocalDays(n) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + n);
    return formatYMDLocal(d);
}

export function updateColumnHeaderCounts() {
    document.querySelectorAll(".column").forEach((col) => {
        const cards = col.querySelectorAll(".cards .card");
        let visible = 0;
        let snoozed = 0;
        cards.forEach((c) => {
            if (c.classList.contains("card--snoozed")) snoozed++;
            else visible++;
        });
        const cnt = col.querySelector(".card-count");
        if (cnt) cnt.textContent = String(visible);
        let badge = col.querySelector(".column-snoozed-badge");
        if (snoozed > 0) {
            if (!badge) {
                badge = document.createElement("span");
                badge.className = "column-snoozed-badge";
                cnt?.insertAdjacentElement("afterend", badge);
            }
            badge.textContent = `+${snoozed}`;
            badge.title = `${snoozed} snoozed (hidden)`;
        } else {
            badge?.remove();
        }
    });
}

export function refreshSnoozedBanner() {
    const n = document.querySelectorAll(".card.card--snoozed").length;
    const banner = document.getElementById("snoozedBanner");
    const countEl = document.getElementById("snoozedBannerCount");
    if (countEl) countEl.textContent = String(n);
    if (!banner) return;

    if (n === 0) {
        banner.classList.add("snoozed-banner--collapsed");
        banner.hidden = false;
        syncStatusBannerDockLayout();
        return;
    }

    banner.classList.remove("snoozed-banner--collapsed");
    const fingerprint = String(n);
    registerStatusBannerFingerprint("snoozed", fingerprint);
    banner.hidden = !shouldShowStatusBanner("snoozed", fingerprint);
    syncStatusBannerDockLayout();
}

export async function afterSnoozeDomChange() {
    document.querySelectorAll(".card").forEach((c) => syncCardSnoozeClass(c));
    refreshSnoozedBanner();
    updateColumnHeaderCounts();
    const { loadStats, updateCardCounts } = await import("./stats.js");
    updateCardCounts();
    loadStats();
}

function syncSnoozedBoardClass(on) {
    document.body.classList.toggle("board--show-snoozed", on);
    document.getElementById("mainContent")?.classList.toggle("board--show-snoozed", on);
}

export function syncSnoozedToggleLabel() {
    const showBtn = document.getElementById("snoozedShowBtn");
    if (!showBtn) return;
    const on =
        document.body.classList.contains("board--show-snoozed") ||
        document.getElementById("mainContent")?.classList.contains("board--show-snoozed");
    showBtn.textContent = on ? "Hide snoozed" : "Show on board";
    showBtn.setAttribute("aria-pressed", on ? "true" : "false");
}

let snoozeTargetCard = null;

function closeSnoozeModal() {
    document.getElementById("snoozeModal")?.classList.remove("open");
    snoozeTargetCard = null;
}

async function applySnooze(title, ymd) {
    showSaving();
    let res;
    try {
        res = await fetch("/snooze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: snoozeTargetCard?.dataset.id, title, snoozeUntil: ymd })
        });
    } catch {
        dismissSaveIndicator();
        showToast("Snooze failed", "error");
        return;
    }
    if (!res.ok) {
        dismissSaveIndicator();
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Snooze failed", "error");
        return;
    }
    const data = await res.json();
    const card =
        snoozeTargetCard ||
        [...document.querySelectorAll(".card")].find((c) => c.dataset.title === title);
    if (card) {
        card.dataset.snoozeUntil = data.snoozeUntil || "";
        syncCardSnoozeClass(card);
    }
    logActivity(ymd ? "Snoozed card" : "Cleared snooze", title, ymd || "");
    showSaved();
    showToast(ymd ? "Snoozed" : "Snooze cleared", "success");
    closeSnoozeModal();
    void afterSnoozeDomChange();
}

export function openSnoozeModal(card) {
    if (!card) return;
    snoozeTargetCard = card;
    const modal = document.getElementById("snoozeModal");
    const titleEl = document.getElementById("snoozeCardTitle");
    const hidden = document.getElementById("snoozeTargetTitle");
    const pick = document.getElementById("snoozeDatePick");
    if (titleEl) titleEl.textContent = card.dataset.title;
    if (hidden) hidden.value = card.dataset.title;
    if (pick) {
        pick.value = card.dataset.snoozeUntil || "";
        if (!pick.value) pick.value = addLocalDays(1);
    }
    modal?.classList.add("open");
    if (typeof lucide !== "undefined" && modal) lucide.createIcons({ node: modal });
}

export function initSnooze() {
    const stored = localStorage.getItem(LS_SHOW_SNOOZED) === "1";
    if (stored) syncSnoozedBoardClass(true);

    const showBtn = document.getElementById("snoozedShowBtn");
    showBtn?.addEventListener("click", () => {
        const on = !(
            document.body.classList.contains("board--show-snoozed") ||
            document.getElementById("mainContent")?.classList.contains("board--show-snoozed")
        );
        syncSnoozedBoardClass(on);
        localStorage.setItem(LS_SHOW_SNOOZED, on ? "1" : "0");
        syncSnoozedToggleLabel();
    });
    syncSnoozedToggleLabel();

    document.getElementById("snoozeCloseX")?.addEventListener("click", closeSnoozeModal);
    document.getElementById("snoozeModal")?.addEventListener("click", (e) => {
        if (e.target.id === "snoozeModal") closeSnoozeModal();
    });

    document.querySelectorAll(".snooze-chip[data-snooze-days]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const days = parseInt(btn.getAttribute("data-snooze-days"), 10);
            const pick = document.getElementById("snoozeDatePick");
            if (pick && Number.isFinite(days)) pick.value = addLocalDays(days);
        });
    });

    document.getElementById("snoozeClearBtn")?.addEventListener("click", async () => {
        const title = document.getElementById("snoozeTargetTitle")?.value;
        if (!title) return;
        await applySnooze(title, "");
    });

    document.getElementById("snoozeApplyBtn")?.addEventListener("click", async () => {
        const title = document.getElementById("snoozeTargetTitle")?.value;
        const pick = document.getElementById("snoozeDatePick");
        if (!title || !pick?.value) {
            showToast("Pick a date", "warning");
            return;
        }
        await applySnooze(title, pick.value);
    });

    document.addEventListener("click", (e) => {
        if (!e.target.classList.contains("snooze-btn")) return;
        openSnoozeModal(e.target.closest(".card"));
    });

    document.querySelectorAll(".card").forEach((c) => syncCardSnoozeClass(c));
    refreshSnoozedBanner();
    syncSnoozedToggleLabel();
}

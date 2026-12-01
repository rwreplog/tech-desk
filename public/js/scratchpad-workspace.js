import { setPrimaryView } from "./desk-files.js";
import { showToast } from "./ui.js";

const AUTOSAVE_MS = 900;
/** @type {ReturnType<typeof setTimeout>|null} */
let saveTimer = null;
let lastSaved = "";
let loaded = false;

function statusEl() {
    return document.getElementById("scratchpadStatus");
}

function setStatus(text) {
    const el = statusEl();
    if (el) el.textContent = text;
}

function bodyEl() {
    const el = document.getElementById("scratchpadBody");
    return el instanceof HTMLTextAreaElement ? el : null;
}

async function loadScratchpad() {
    const res = await fetch("/scratchpad", { cache: "no-store" });
    if (!res.ok) throw new Error("load failed");
    const data = await res.json();
    const ta = bodyEl();
    if (ta) {
        ta.value = data.body || "";
        lastSaved = ta.value;
    }
    loaded = true;
    if (data.autoCleared) {
        showToast("Scratchpad auto-cleared after 7 days idle", "info", 4500);
        setStatus("Cleared · ready for a fresh dump");
    } else if (data.updatedAt) {
        const when = new Date(data.updatedAt);
        setStatus(
            Number.isNaN(when.getTime())
                ? "Loaded"
                : `Saved ${when.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
        );
    } else {
        setStatus("Empty — type freely");
    }
}

async function saveScratchpad({ silent = false } = {}) {
    const ta = bodyEl();
    if (!ta || !loaded) return;
    const body = ta.value;
    if (body === lastSaved) {
        if (!silent) setStatus("Up to date");
        return;
    }
    setStatus("Saving…");
    try {
        const res = await fetch("/scratchpad", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ body })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            setStatus("Save failed");
            if (!silent) showToast(data.error || "Could not save scratchpad", "error");
            return;
        }
        lastSaved = body;
        const when = data.updatedAt ? new Date(data.updatedAt) : new Date();
        setStatus(
            `Saved ${when.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
        );
    } catch {
        setStatus("Save failed");
        if (!silent) showToast("Could not save scratchpad", "error");
    }
}

function scheduleSave() {
    if (saveTimer != null) clearTimeout(saveTimer);
    setStatus("Editing…");
    saveTimer = window.setTimeout(() => {
        saveTimer = null;
        void saveScratchpad({ silent: true });
    }, AUTOSAVE_MS);
}

async function clearScratchpad() {
    if (!window.confirm("Clear the scratchpad?")) return;
    try {
        const res = await fetch("/scratchpad/clear", { method: "POST" });
        if (!res.ok) throw new Error("clear failed");
        const ta = bodyEl();
        if (ta) ta.value = "";
        lastSaved = "";
        setStatus("Cleared");
        showToast("Scratchpad cleared", "success");
    } catch {
        showToast("Could not clear scratchpad", "error");
    }
}

export async function openScratchpadWorkspace() {
    setPrimaryView("scratchpad");
    try {
        await loadScratchpad();
    } catch {
        showToast("Could not load scratchpad", "error");
    }
    const ws = document.getElementById("scratchpadWorkspace");
    if (typeof lucide !== "undefined" && ws) lucide.createIcons({ node: ws });
    requestAnimationFrame(() => bodyEl()?.focus());
}

export function initScratchpadWorkspace() {
    document.getElementById("scratchpadWorkspaceBtn")?.addEventListener("click", () => void openScratchpadWorkspace());
    document.getElementById("scratchpadClearBtn")?.addEventListener("click", () => void clearScratchpad());
    document.getElementById("scratchpadSaveBtn")?.addEventListener("click", () => void saveScratchpad());
    bodyEl()?.addEventListener("input", scheduleSave);

    window.addEventListener("kanban:primary-view-changed", (e) => {
        if (e.detail?.view !== "scratchpad") return;
        void loadScratchpad().catch(() => {});
    });
}

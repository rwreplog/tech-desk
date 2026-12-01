import { setPrimaryView } from "./desk-files.js";
import { escapeHtml, escapeAttr } from "./labels.js";
import { showToast, workspaceEmptyStateHtml } from "./ui.js";

/** @type {{ id: number, title: string, body: string, tags: string, pinned: boolean, updatedAt: string }[]} */
let snippets = [];
/** @type {number|null} */
let selectedId = null;
let searchQuery = "";
let dirty = false;

function filteredSnippets() {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return snippets;
    return snippets.filter((s) => {
        const hay = `${s.title} ${s.body} ${s.tags}`.toLowerCase();
        return hay.includes(q);
    });
}

async function loadSnippets() {
    const res = await fetch("/snippets", { cache: "no-store" });
    if (!res.ok) throw new Error("load failed");
    const raw = await res.json();
    snippets = Array.isArray(raw) ? raw : [];
}

function renderList() {
    const el = document.getElementById("snippetsList");
    if (!el) return;
    const list = filteredSnippets();
    if (!list.length) {
        el.innerHTML = workspaceEmptyStateHtml({
            icon: "scissors",
            messageHtml: searchQuery.trim()
                ? "No snippets match your search."
                : "No snippets yet — capture a reply, PR blurb, or checklist.",
            hintHtml: "Short text you copy often."
        });
        return;
    }
    el.innerHTML = list
        .map((s) => {
            const active = s.id === selectedId ? " is-active" : "";
            const pin = s.pinned ? '<span class="snippets-pin" title="Pinned" aria-hidden="true">★</span>' : "";
            const preview = String(s.body || "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 90);
            return `<button type="button" class="snippets-list-item${active}" data-snippet-id="${s.id}">
                <span class="snippets-list-title">${pin}${escapeHtml(s.title || "Untitled")}</span>
                ${preview ? `<span class="snippets-list-preview">${escapeHtml(preview)}</span>` : ""}
            </button>`;
        })
        .join("");
}

function syncEditor() {
    const snip = snippets.find((s) => s.id === selectedId) || null;
    const empty = document.getElementById("snippetsEditorEmpty");
    const form = document.getElementById("snippetsEditorForm");
    const title = document.getElementById("snippetsTitleInput");
    const body = document.getElementById("snippetsBodyInput");
    const tags = document.getElementById("snippetsTagsInput");
    const pinBtn = document.getElementById("snippetsPinBtn");
    const delBtn = document.getElementById("snippetsDeleteBtn");
    const copyBtn = document.getElementById("snippetsCopyBtn");
    const saveBtn = document.getElementById("snippetsSaveBtn");

    if (!snip) {
        if (empty) empty.hidden = false;
        if (form) form.hidden = true;
        return;
    }
    if (empty) empty.hidden = true;
    if (form) form.hidden = false;
    if (title) title.value = snip.title || "";
    if (body) body.value = snip.body || "";
    if (tags) tags.value = snip.tags || "";
    if (pinBtn) {
        pinBtn.setAttribute("aria-pressed", snip.pinned ? "true" : "false");
        pinBtn.classList.toggle("is-on", snip.pinned);
        pinBtn.title = snip.pinned ? "Unpin" : "Pin";
    }
    if (delBtn) delBtn.disabled = false;
    if (copyBtn) copyBtn.disabled = false;
    if (saveBtn) saveBtn.disabled = !dirty;
    dirty = false;
    if (saveBtn) saveBtn.disabled = true;
}

function selectSnippet(id) {
    selectedId = id;
    dirty = false;
    renderList();
    syncEditor();
}

async function createSnippet() {
    try {
        const res = await fetch("/snippets/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: "New snippet", body: "", tags: "" })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not create snippet", "error");
            return;
        }
        await loadSnippets();
        selectSnippet(Number(data.id));
        document.getElementById("snippetsTitleInput")?.focus();
        showToast("Snippet created", "success");
    } catch {
        showToast("Could not create snippet", "error");
    }
}

async function saveSnippet() {
    if (!selectedId) return;
    const title = document.getElementById("snippetsTitleInput")?.value ?? "";
    const body = document.getElementById("snippetsBodyInput")?.value ?? "";
    const tags = document.getElementById("snippetsTagsInput")?.value ?? "";
    try {
        const res = await fetch("/snippets/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: selectedId, title, body, tags })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not save", "error");
            return;
        }
        dirty = false;
        await loadSnippets();
        renderList();
        syncEditor();
        showToast("Saved", "success");
    } catch {
        showToast("Could not save", "error");
    }
}

async function togglePin() {
    if (!selectedId) return;
    const snip = snippets.find((s) => s.id === selectedId);
    if (!snip) return;
    try {
        const res = await fetch("/snippets/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: selectedId, pinned: !snip.pinned })
        });
        if (!res.ok) {
            showToast("Could not update pin", "error");
            return;
        }
        await loadSnippets();
        renderList();
        syncEditor();
    } catch {
        showToast("Could not update pin", "error");
    }
}

async function deleteSnippet() {
    if (!selectedId) return;
    if (!confirm("Delete this snippet?")) return;
    try {
        const res = await fetch("/snippets/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: selectedId })
        });
        if (!res.ok) {
            showToast("Could not delete", "error");
            return;
        }
        selectedId = null;
        await loadSnippets();
        renderList();
        syncEditor();
        showToast("Deleted", "success");
    } catch {
        showToast("Could not delete", "error");
    }
}

async function copySnippet() {
    const body = document.getElementById("snippetsBodyInput")?.value ?? "";
    const title = document.getElementById("snippetsTitleInput")?.value ?? "";
    const text = body.trim() || title.trim();
    if (!text) {
        showToast("Nothing to copy", "warning");
        return;
    }
    try {
        await navigator.clipboard.writeText(text);
        showToast("Copied to clipboard", "success");
    } catch {
        showToast("Could not copy", "error");
    }
}

function markDirty() {
    dirty = true;
    const saveBtn = document.getElementById("snippetsSaveBtn");
    if (saveBtn) saveBtn.disabled = false;
}

export async function loadSnippetsContent() {
    try {
        await loadSnippets();
        if (selectedId && !snippets.some((s) => s.id === selectedId)) selectedId = null;
        if (!selectedId && snippets.length) selectedId = snippets[0].id;
        renderList();
        syncEditor();
        const ws = document.getElementById("snippetsWorkspace");
        if (typeof lucide !== "undefined" && ws) lucide.createIcons({ node: ws });
    } catch {
        showToast("Could not load snippets", "error");
    }
}

export async function openSnippetsWorkspace() {
    setPrimaryView("snippets");
    await loadSnippetsContent();
}

export function initSnippetsWorkspace() {
    document.getElementById("snippetsWorkspaceBtn")?.addEventListener("click", () => void openSnippetsWorkspace());
    document.getElementById("snippetsNewBtn")?.addEventListener("click", () => void createSnippet());
    document.getElementById("snippetsSaveBtn")?.addEventListener("click", () => void saveSnippet());
    document.getElementById("snippetsCopyBtn")?.addEventListener("click", () => void copySnippet());
    document.getElementById("snippetsPinBtn")?.addEventListener("click", () => void togglePin());
    document.getElementById("snippetsDeleteBtn")?.addEventListener("click", () => void deleteSnippet());
    document.getElementById("snippetsSearch")?.addEventListener("input", (e) => {
        searchQuery = e.target instanceof HTMLInputElement ? e.target.value : "";
        renderList();
    });
    document.getElementById("snippetsList")?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-snippet-id]");
        if (!btn) return;
        const id = Number(btn.getAttribute("data-snippet-id"));
        if (!Number.isFinite(id)) return;
        selectSnippet(id);
    });
    ["snippetsTitleInput", "snippetsBodyInput", "snippetsTagsInput"].forEach((id) => {
        document.getElementById(id)?.addEventListener("input", markDirty);
    });
}

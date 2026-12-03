import { setPrimaryView } from "./desk-files.js";
import { escapeHtml, escapeAttr } from "./labels.js";
import { linkFaviconAndHost, matchLinkRule } from "./card-links.js";
import { askConfirm } from "./ask-dialog.js";
import { recordServerDeleteUndo } from "./destructive-undo.js";
import { showToast, workspaceEmptyStateHtml, tableLoadingSkeletonHtml } from "./ui.js";

const LS_ACTIVE_LIST = "kanban-link-library-active-list-id";

const LS_VIEW = "kanban-link-library-view";
/** Cards on wide screens and on phones (the table is too tight there), a list between, until you pick one. */
const cardsQuery = window.matchMedia("(min-width: 1700px), (max-width: 768px)");

function linkView() {
    const saved = localStorage.getItem(LS_VIEW);
    if (saved === "cards" || saved === "list") return saved;
    return cardsQuery.matches ? "cards" : "list";
}

function syncLinkView() {
    const view = linkView();
    document.querySelector(".link-library-table-wrap")?.classList.toggle("link-library--cards", view === "cards");
    document.querySelectorAll("[data-link-view]").forEach((btn) => {
        const on = btn.dataset.linkView === view;
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-pressed", String(on));
    });
}

/** @type {{ id: number, name: string, sortOrder: number }[]} */
let linkLists = [];
/** @type {number} */
let activeListId = 1;

/** @type {{ id: number, listId: number, title: string, url: string, notes: string, tags: string, createdAt: string, pinned: boolean, sortOrder?: number }[]} */
let linkRows = [];

/** @type {number | null} */
let linkDragId = null;

function normalizeClientUrl(raw) {
    const s = String(raw ?? "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    if (/^\/\//.test(s)) return `https:${s}`;
    return `https://${s}`;
}

function truncateNotes(text, max = 160) {
    const s = String(text || "")
        .trim()
        .replace(/\s+/g, " ");
    if (!s) return "";
    if (s.length <= max) return s;
    return `${s.slice(0, max - 1)}…`;
}

function readStoredActiveListId() {
    try {
        const n = parseInt(String(localStorage.getItem(LS_ACTIVE_LIST) || "1"), 10);
        return Number.isFinite(n) && n > 0 ? n : 1;
    } catch {
        return 1;
    }
}

function writeStoredActiveListId(id) {
    try {
        localStorage.setItem(LS_ACTIVE_LIST, String(id));
    } catch {
        /* ignore */
    }
}

function syncActiveListId() {
    if (!linkLists.length) {
        activeListId = 1;
        return;
    }
    if (!linkLists.some((l) => l.id === activeListId)) {
        activeListId = linkLists[0].id;
        writeStoredActiveListId(activeListId);
    }
}

async function loadLinkLists() {
    const res = await fetch("/saved-link-lists", { cache: "no-store" });
    if (!res.ok) throw new Error("lists failed");
    const raw = await res.json();
    linkLists = Array.isArray(raw) ? raw : [];
}

function populateEditListSelect() {
    const sel = document.getElementById("linkLibraryEditListId");
    if (!sel || !(sel instanceof HTMLSelectElement)) return;
    sel.innerHTML = linkLists.map((l) => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join("");
}

function renderTabs() {
    const inner = document.getElementById("linkLibraryTabsInner");
    if (!inner) return;
    if (!linkLists.length) {
        inner.innerHTML = "";
        return;
    }
    inner.innerHTML = linkLists
        .map((l) => {
            const selected = l.id === activeListId;
            return `<button type="button" role="tab" class="link-library-tab${selected ? " is-active" : ""}" data-list-id="${l.id}" aria-selected="${selected ? "true" : "false"}" title="${escapeAttr(l.name)}">${escapeHtml(l.name)}</button>`;
        })
        .join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: inner });
}

function syncListToolbar() {
    const delBtn = document.getElementById("linkLibraryDeleteListBtn");
    if (delBtn) delBtn.hidden = activeListId === 1;
}

export function isLinkLibraryOpen() {
    return document.body?.dataset?.primaryView === "link-library";
}

export async function loadLinkLibraryContent() {
    const tbody = document.getElementById("linkLibraryTableBody");
    if (tbody) {
        tbody.closest(".link-library-table-wrap")?.classList.remove("link-library-table-wrap--reorder");
        tbody.innerHTML = tableLoadingSkeletonHtml(6, 6);
    }
    try {
        await loadLinkLists();
        activeListId = readStoredActiveListId();
        syncActiveListId();
        writeStoredActiveListId(activeListId);

        const res = await fetch(`/saved-links?listId=${activeListId}`, { cache: "no-store" });
        if (!res.ok) throw new Error("bad status");
        const raw = await res.json();
        linkRows = Array.isArray(raw) ? raw : [];
        renderTabs();
        syncListToolbar();
        populateEditListSelect();
        renderLinkLibrary();
    } catch {
        linkRows = [];
        showToast("Could not load saved links", "error");
        renderTabs();
        syncListToolbar();
        populateEditListSelect();
        renderLinkLibrary();
    }
    const root = document.getElementById("linkLibraryWorkspace");
    if (typeof lucide !== "undefined" && root) lucide.createIcons({ node: root });
}

export async function openLinkLibrary() {
    if (isLinkLibraryOpen()) return;
    setPrimaryView("link-library");
    await loadLinkLibraryContent();
}

function renderStats() {
    const totalEl = document.getElementById("linkLibraryStatTotal");
    const pinEl = document.getElementById("linkLibraryStatPinned");
    if (!totalEl || !pinEl) return;
    const n = linkRows.length;
    const p = linkRows.filter((r) => r.pinned).length;
    totalEl.textContent = String(n);
    pinEl.textContent = String(p);
}

function rowMatchesQuery(row, q) {
    if (!q) return true;
    const hay = `${row.title}\n${row.url}\n${row.tags}\n${row.notes}`.toLowerCase();
    return hay.includes(q);
}

/**
 * @param {HTMLElement} tbody
 * @param {number} clientX
 * @param {number} clientY
 */
function dragInsertMeta(tbody, clientX, clientY) {
    const rows = [...tbody.querySelectorAll("tr[data-link-id]")];
    if (!rows.length) return null;
    if (linkView() === "cards") {
        for (const card of rows) {
            const r = card.getBoundingClientRect();
            if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) continue;
            return { targetId: Number(card.dataset.linkId), insertBefore: clientX < r.left + r.width / 2 };
        }
        return null;
    }
    const first = rows[0];
    const fr = first.getBoundingClientRect();
    const fid = parseInt(first.getAttribute("data-link-id") || "", 10);
    if (Number.isFinite(fid) && clientY < fr.top) {
        return { targetId: fid, insertBefore: true };
    }
    for (const tr of rows) {
        const rect = tr.getBoundingClientRect();
        if (clientY < rect.top || clientY > rect.bottom) continue;
        const id = parseInt(tr.getAttribute("data-link-id") || "", 10);
        if (!Number.isFinite(id)) continue;
        return { targetId: id, insertBefore: clientY < rect.top + rect.height / 2 };
    }
    const last = rows[rows.length - 1];
    const lid = parseInt(last.getAttribute("data-link-id") || "", 10);
    const lr = last.getBoundingClientRect();
    if (Number.isFinite(lid) && clientY > lr.bottom) {
        return { targetId: lid, insertBefore: false };
    }
    return null;
}

function clearLinkDragOver(tbody) {
    tbody.querySelectorAll(".link-library-row-drag-over").forEach((el) => el.classList.remove("link-library-row-drag-over"));
}

/**
 * @param {number} dragId
 * @param {number} targetId
 * @param {boolean} insertBefore
 */
function reorderLinkRowsInMemory(dragId, targetId, insertBefore) {
    const arr = linkRows.slice();
    const from = arr.findIndex((r) => r.id === dragId);
    let to = arr.findIndex((r) => r.id === targetId);
    if (from < 0 || to < 0 || dragId === targetId) return false;
    const [item] = arr.splice(from, 1);
    if (!insertBefore) to += 1;
    if (from < to) to -= 1;
    arr.splice(to, 0, item);
    linkRows = arr;
    return true;
}

async function persistLinkRowOrder(tbody) {
    const orderedIds = linkRows.map((r) => r.id);
    try {
        const res = await fetch("/saved-links/reorder", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ listId: activeListId, orderedIds })
        });
        if (!res.ok) throw new Error("reorder failed");
    } catch {
        showToast("Could not save link order", "error");
        await loadLinkLibraryContent();
        if (tbody) clearLinkDragOver(tbody);
    }
}

function linkLibraryEmptyRow({ icon, art, messageHtml, hintHtml = "", ctaHtml = "" }) {
    const inner = workspaceEmptyStateHtml({ icon, art, messageHtml, hintHtml, ctaHtml });
    return `<tr class="link-library-empty-row"><td colspan="6">${inner}</td></tr>`;
}

function renderLinkLibrary() {
    renderStats();
    const tbody = document.getElementById("linkLibraryTableBody");
    if (!tbody) return;
    const q = (document.getElementById("linkLibrarySearch")?.value || "").toLowerCase().trim();
    const filtered = linkRows.filter((r) => rowMatchesQuery(r, q));
    const wrap = tbody.closest(".link-library-table-wrap");

    if (linkRows.length === 0) {
        wrap?.classList.remove("link-library-table-wrap--reorder");
        tbody.innerHTML = linkLibraryEmptyRow({
            art: "links",
            messageHtml: "No links in this list yet.",
            hintHtml: "Save URLs you use often — they'll open in your browser.",
            ctaHtml:
                '<button type="button" class="workspace-empty-cta" data-link-empty-add><i data-lucide="plus" class="icon-sm"></i> Add link</button>'
        });
        tbody.querySelector("[data-link-empty-add]")?.addEventListener("click", () => {
            document.getElementById("linkLibraryAddBtn")?.click();
        });
        if (typeof lucide !== "undefined") lucide.createIcons({ node: tbody });
        return;
    }
    if (filtered.length === 0) {
        wrap?.classList.remove("link-library-table-wrap--reorder");
        tbody.innerHTML = linkLibraryEmptyRow({
            icon: "search-x",
            messageHtml: "No links match your search.",
            hintHtml: "Try different keywords or clear the search box."
        });
        if (typeof lucide !== "undefined") lucide.createIcons({ node: tbody });
        return;
    }

    const canReorder = !q && filtered.length > 1;
    wrap?.classList.toggle("link-library-table-wrap--reorder", canReorder);
    // Columns nobody uses in this list just show dashes; hide them
    wrap?.classList.toggle("link-library--no-notes", !filtered.some((r) => String(r.notes || "").trim()));
    wrap?.classList.toggle("link-library--no-tags", !filtered.some((r) => String(r.tags || "").trim()));

    tbody.innerHTML = filtered
        .map((r) => {
            const pinIcon = r.pinned ? "pin" : "pin-off";
            const pinLabel = r.pinned ? "Unpin" : "Pin to top";
            const safeTitle = escapeHtml(r.title || "Untitled");
            const safeUrl = escapeAttr(r.url);
            const notesRaw = truncateNotes(r.notes);
            const notesCell = notesRaw ? escapeHtml(notesRaw) : `<span class="link-library-notes-empty">—</span>`;
            const tags = escapeHtml(r.tags || "—");
            const { faviconHtml, host } = linkFaviconAndHost(r.url || "");
            const openAria = `Open in browser (${r.title || "Untitled"})`;
            const editAria = `Edit (${r.title || "Untitled"})`;
            const delAria = `Delete (${r.title || "Untitled"})`;
            const dragCell = canReorder
                ? `<span class="link-library-drag-handle" draggable="true" data-drag-handle aria-hidden="true" title="Drag to reorder"><i data-lucide="grip-vertical" class="icon-sm" aria-hidden="true"></i></span>`
                : `<span class="link-library-drag-placeholder" aria-hidden="true"></span>`;
            return `<tr data-link-id="${r.id}" class="link-library-link-row">
                <td class="link-library-td-drag">${dragCell}</td>
                <td class="link-library-td-pin">
                    <button type="button" class="icon-btn link-library-pin-btn${r.pinned ? "" : " row-action"}" data-action="pin" title="${escapeAttr(pinLabel)}" aria-label="${escapeAttr(pinLabel)}" aria-pressed="${r.pinned ? "true" : "false"}">
                        <i data-lucide="${pinIcon}" class="icon-sm" aria-hidden="true"></i>
                    </button>
                </td>
                <td class="link-library-td-title"><a class="link-library-title-link" href="${safeUrl}" target="_blank" rel="noopener noreferrer" title="Open in browser" aria-label="${escapeAttr(openAria)}">${faviconHtml}<span class="link-library-title-text">${safeTitle}</span>${host ? `<span class="link-library-host">${escapeHtml(host)}</span>` : ""}</a></td>
                <td class="link-library-td-notes"><span class="link-library-notes-text">${notesCell}</span></td>
                <td class="link-library-td-tags${r.tags ? "" : " link-library-td-tags--empty"}">${tags}</td>
                <td class="link-library-td-actions">
                    <a class="icon-btn link-library-open-btn row-action" href="${safeUrl}" target="_blank" rel="noopener noreferrer" title="Open in browser" aria-label="${escapeAttr(openAria)}"><i data-lucide="external-link" class="icon-sm" aria-hidden="true"></i></a>
                    <button type="button" class="icon-btn link-library-edit-btn row-action" data-action="edit" title="Edit" aria-label="${escapeAttr(editAria)}"><i data-lucide="pencil" class="icon-sm" aria-hidden="true"></i></button>
                    <button type="button" class="icon-btn link-library-del-btn row-action" data-action="delete" title="Delete" aria-label="${escapeAttr(delAria)}"><i data-lucide="trash-2" class="icon-sm" aria-hidden="true"></i></button>
                </td>
            </tr>`;
        })
        .join("");

    if (typeof lucide !== "undefined") lucide.createIcons({ node: tbody });
    tbody.classList.remove("link-library-tbody--dragging");
}

/** A readable title from the address alone (no page is fetched): "docs.example.com/release-plan" → "Release plan". */
function titleFromUrl(raw) {
    let url;
    try {
        url = new URL(normalizeClientUrl(raw));
    } catch {
        return "";
    }
    if (!url.hostname.includes(".")) return "";
    const rule = matchLinkRule(url.href);
    if (rule) return `${rule.name}: ${rule.label}`;
    let last = url.pathname.split("/").filter(Boolean).pop() || "";
    try {
        last = decodeURIComponent(last);
    } catch {
        /* keep it as typed */
    }
    const words = last
        .replace(/\.[a-z0-9]{2,5}$/i, "")
        .replace(/[-_+]+/g, " ")
        .trim();
    // Ids and hashes don't read as titles
    if (!/[a-z]{3}/i.test(words) || /\d{4,}/.test(words) || /\S{25,}/.test(words)) return url.hostname.replace(/^www\./, "");
    return words[0].toUpperCase() + words.slice(1);
}

/** What we last put in the Title field; typing your own title stops the suggestions. */
let suggestedTitle = "";

function suggestTitle() {
    const titleEl = document.getElementById("linkLibraryEditTitle");
    if (titleEl.value.trim() && titleEl.value !== suggestedTitle) return;
    suggestedTitle = titleFromUrl(document.getElementById("linkLibraryEditUrl").value).slice(0, 200);
    titleEl.value = suggestedTitle;
}

function openEditModal(row) {
    const overlay = document.getElementById("linkLibraryEditModal");
    const titleHeading = document.getElementById("linkLibraryEditModalTitle");
    const idEl = document.getElementById("linkLibraryEditId");
    const titleEl = document.getElementById("linkLibraryEditTitle");
    const urlEl = document.getElementById("linkLibraryEditUrl");
    const notesEl = document.getElementById("linkLibraryEditNotes");
    const tagsEl = document.getElementById("linkLibraryEditTags");
    const listSel = document.getElementById("linkLibraryEditListId");
    const pinEl = document.getElementById("linkLibraryEditPinned");
    if (!overlay || !idEl || !titleEl || !urlEl || !notesEl || !tagsEl || !pinEl) return;
    populateEditListSelect();
    if (row) {
        if (titleHeading) {
            titleHeading.innerHTML = `<i data-lucide="bookmark" class="icon-md"></i> Edit link`;
        }
        idEl.value = String(row.id);
        titleEl.value = row.title || "";
        urlEl.value = row.url || "";
        notesEl.value = row.notes || "";
        tagsEl.value = row.tags || "";
        pinEl.checked = Boolean(row.pinned);
        if (listSel instanceof HTMLSelectElement) {
            const lid = row.listId != null ? Number(row.listId) : activeListId;
            listSel.value = String(Number.isFinite(lid) ? lid : activeListId);
        }
    } else {
        if (titleHeading) {
            titleHeading.innerHTML = `<i data-lucide="bookmark" class="icon-md"></i> Add link`;
        }
        idEl.value = "";
        titleEl.value = "";
        urlEl.value = "";
        notesEl.value = "";
        tagsEl.value = "";
        pinEl.checked = false;
        if (listSel instanceof HTMLSelectElement) {
            listSel.value = String(activeListId);
        }
    }
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    suggestedTitle = "";
    (row ? titleEl : urlEl).focus();
    if (typeof lucide !== "undefined") lucide.createIcons({ node: overlay });
}

function closeEditModal() {
    const overlay = document.getElementById("linkLibraryEditModal");
    if (!overlay) return;
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
}

function openListModal(mode, listId, currentName) {
    const overlay = document.getElementById("linkLibraryListModal");
    const modeEl = document.getElementById("linkLibraryListModalMode");
    const idEl = document.getElementById("linkLibraryListModalEditId");
    const titleEl = document.getElementById("linkLibraryListModalTitle");
    const input = document.getElementById("linkLibraryListNameInput");
    if (!overlay || !modeEl || !idEl || !input) return;
    modeEl.value = mode;
    idEl.value = listId != null ? String(listId) : "";
    if (titleEl) {
        titleEl.textContent = mode === "rename" ? "Rename list" : "New list";
    }
    input.value = currentName != null ? String(currentName) : "";
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    input.focus();
    if (typeof lucide !== "undefined") lucide.createIcons({ node: overlay });
}

function closeListModal() {
    const overlay = document.getElementById("linkLibraryListModal");
    if (!overlay) return;
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
}

async function saveLinkFromForm(e) {
    e.preventDefault();
    const idEl = document.getElementById("linkLibraryEditId");
    const titleEl = document.getElementById("linkLibraryEditTitle");
    const urlEl = document.getElementById("linkLibraryEditUrl");
    const notesEl = document.getElementById("linkLibraryEditNotes");
    const tagsEl = document.getElementById("linkLibraryEditTags");
    const listSel = document.getElementById("linkLibraryEditListId");
    const pinEl = document.getElementById("linkLibraryEditPinned");
    if (!idEl || !titleEl || !urlEl || !notesEl || !tagsEl || !pinEl) return;
    const url = normalizeClientUrl(urlEl.value);
    if (!url) {
        showToast("Enter a URL", "error");
        urlEl.focus();
        return;
    }
    let listId = activeListId;
    if (listSel instanceof HTMLSelectElement) {
        const parsed = parseInt(String(listSel.value), 10);
        if (Number.isFinite(parsed) && parsed > 0) listId = parsed;
    }
    const id = idEl.value.trim();
    try {
        if (id) {
            const res = await fetch("/saved-links/update", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: parseInt(id, 10),
                    title: titleEl.value,
                    url,
                    notes: notesEl.value,
                    tags: tagsEl.value,
                    pinned: pinEl.checked,
                    listId
                })
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || "Update failed");
            }
            showToast("Link updated", "success");
        } else {
            const res = await fetch("/saved-links/create", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    title: titleEl.value,
                    url,
                    notes: notesEl.value,
                    tags: tagsEl.value,
                    listId
                })
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || "Create failed");
            }
            const created = await res.json();
            if (pinEl.checked && created?.id != null) {
                const res2 = await fetch("/saved-links/update", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: created.id, pinned: true })
                });
                if (!res2.ok) {
                    const err = await res2.json().catch(() => ({}));
                    throw new Error(err.error || "Could not set pin");
                }
            }
            showToast("Link saved", "success");
        }
        closeEditModal();
        await loadLinkLibraryContent();
    } catch (err) {
        showToast(err.message || "Could not save link", "error");
    }
}

async function togglePin(id, nextPinned) {
    try {
        const res = await fetch("/saved-links/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, pinned: nextPinned })
        });
        if (!res.ok) throw new Error("pin failed");
        await loadLinkLibraryContent();
    } catch {
        showToast("Could not update pin", "error");
    }
}

async function deleteLink(id) {
    const link = linkRows.find((r) => r.id === id);
    try {
        const res = await fetch("/saved-links/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id })
        });
        if (!res.ok) throw new Error("delete failed");
        const { undo } = await res.json();
        recordServerDeleteUndo({
            message: `Link deleted: ${link?.title || link?.url || ""}`,
            token: undo,
            onRestored: loadLinkLibraryContent
        });
        await loadLinkLibraryContent();
    } catch {
        showToast("Could not delete link", "error");
    }
}

async function saveListModal(e) {
    e.preventDefault();
    const modeEl = document.getElementById("linkLibraryListModalMode");
    const idEl = document.getElementById("linkLibraryListModalEditId");
    const input = document.getElementById("linkLibraryListNameInput");
    if (!modeEl || !idEl || !input) return;
    const mode = modeEl.value;
    const name = input.value.trim();
    if (!name) {
        showToast("Enter a list name", "error");
        input.focus();
        return;
    }
    try {
        if (mode === "rename") {
            const lid = parseInt(idEl.value, 10);
            if (!Number.isFinite(lid)) throw new Error("Invalid list");
            const res = await fetch("/saved-link-lists/update", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: lid, name })
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || "Rename failed");
            }
            showToast("List renamed", "success");
        } else {
            const res = await fetch("/saved-link-lists/create", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name })
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || "Create failed");
            }
            const created = await res.json();
            if (created?.id != null) {
                activeListId = created.id;
                writeStoredActiveListId(activeListId);
            }
            showToast("List created", "success");
        }
        closeListModal();
        await loadLinkLibraryContent();
    } catch (err) {
        showToast(err.message || "Could not save list", "error");
    }
}

async function deleteCurrentList() {
    if (activeListId === 1) return;
    const list = linkLists.find((l) => l.id === activeListId);
    const label = list?.name || "this list";
    const ok = await askConfirm({
        title: `Delete list “${label}”?`,
        message: "The links in it move to General.",
        confirmLabel: "Delete list",
        danger: true
    });
    if (!ok) return;
    try {
        const res = await fetch("/saved-link-lists/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: activeListId })
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || "Delete failed");
        }
        activeListId = 1;
        writeStoredActiveListId(activeListId);
        showToast("List deleted", "success");
        await loadLinkLibraryContent();
    } catch (err) {
        showToast(err.message || "Could not delete list", "error");
    }
}

export function initLinkLibrary() {
    activeListId = readStoredActiveListId();

    document.getElementById("linkLibraryBtn")?.addEventListener("click", () => void openLinkLibrary());
    document.getElementById("linkLibraryMobileBtn")?.addEventListener("click", () => void openLinkLibrary());
    document.getElementById("linkLibraryAddBtn")?.addEventListener("click", () => openEditModal(null));
    document.getElementById("linkLibrarySearch")?.addEventListener("input", () => renderLinkLibrary());
    document.querySelectorAll("[data-link-view]").forEach((btn) => {
        btn.addEventListener("click", () => {
            localStorage.setItem(LS_VIEW, btn.dataset.linkView);
            syncLinkView();
        });
    });
    cardsQuery.addEventListener("change", syncLinkView);
    syncLinkView();

    document.getElementById("linkLibraryTabsInner")?.addEventListener("click", (e) => {
        const tab = e.target.closest(".link-library-tab[data-list-id]");
        if (!tab) return;
        const lid = parseInt(tab.getAttribute("data-list-id") || "", 10);
        if (!Number.isFinite(lid)) return;
        activeListId = lid;
        writeStoredActiveListId(activeListId);
        void loadLinkLibraryContent();
    });

    document.getElementById("linkLibraryAddListBtn")?.addEventListener("click", () => openListModal("create", null, ""));
    document.getElementById("linkLibraryRenameListBtn")?.addEventListener("click", () => {
        const cur = linkLists.find((l) => l.id === activeListId);
        openListModal("rename", activeListId, cur?.name || "");
    });
    document.getElementById("linkLibraryDeleteListBtn")?.addEventListener("click", () => void deleteCurrentList());

    document.getElementById("linkLibraryListForm")?.addEventListener("submit", (e) => void saveListModal(e));
    document.getElementById("linkLibraryListModalCancel")?.addEventListener("click", () => closeListModal());
    document.getElementById("linkLibraryListModalCloseX")?.addEventListener("click", () => closeListModal());

    document.getElementById("linkLibraryEditUrl")?.addEventListener("input", suggestTitle);
    document.getElementById("linkLibraryEditForm")?.addEventListener("submit", (e) => void saveLinkFromForm(e));
    document.getElementById("linkLibraryEditCancel")?.addEventListener("click", () => closeEditModal());
    document.getElementById("linkLibraryEditCloseX")?.addEventListener("click", () => closeEditModal());

    const linkTbody = document.getElementById("linkLibraryTableBody");
    linkTbody?.addEventListener("dragstart", (e) => {
        const handle = e.target.closest("[data-drag-handle]");
        if (!handle || !(handle instanceof HTMLElement)) return;
        const tr = handle.closest("tr[data-link-id]");
        if (!tr) return;
        const id = parseInt(tr.getAttribute("data-link-id") || "", 10);
        if (!Number.isFinite(id)) return;
        e.stopPropagation();
        linkDragId = id;
        tr.classList.add("is-dragging");
        linkTbody.classList.add("link-library-tbody--dragging");
        try {
            e.dataTransfer?.setData("text/plain", String(id));
            if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
        } catch {
            /* ignore */
        }
    });
    linkTbody?.addEventListener("dragend", () => {
        linkTbody.querySelectorAll(".link-library-link-row.is-dragging").forEach((el) => el.classList.remove("is-dragging"));
        linkTbody.classList.remove("link-library-tbody--dragging");
        clearLinkDragOver(linkTbody);
        linkDragId = null;
    });
    linkTbody?.addEventListener("dragover", (e) => {
        if (linkDragId == null || !linkTbody) return;
        e.preventDefault();
        try {
            if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        } catch {
            /* ignore */
        }
        clearLinkDragOver(linkTbody);
        const meta = dragInsertMeta(linkTbody, e.clientX, e.clientY);
        if (!meta) return;
        const row = linkTbody.querySelector(`tr[data-link-id="${meta.targetId}"]`);
        row?.classList.add("link-library-row-drag-over");
    });
    linkTbody?.addEventListener("drop", (e) => {
        if (linkDragId == null || !linkTbody) return;
        e.preventDefault();
        const fromId = linkDragId;
        linkDragId = null;
        clearLinkDragOver(linkTbody);
        linkTbody.querySelectorAll(".link-library-link-row.is-dragging").forEach((el) => el.classList.remove("is-dragging"));
        const meta = dragInsertMeta(linkTbody, e.clientX, e.clientY);
        if (!meta) return;
        if (!reorderLinkRowsInMemory(fromId, meta.targetId, meta.insertBefore)) return;
        renderLinkLibrary();
        linkTbody.classList.remove("link-library-tbody--dragging");
        void persistLinkRowOrder(linkTbody);
    });

    linkTbody?.addEventListener("click", (e) => {
        const tr = e.target.closest("tr[data-link-id]");
        if (!tr) return;
        const id = parseInt(tr.getAttribute("data-link-id") || "", 10);
        if (!Number.isFinite(id)) return;
        const pinBtn = e.target.closest("[data-action='pin']");
        if (pinBtn) {
            e.preventDefault();
            const row = linkRows.find((r) => r.id === id);
            void togglePin(id, !row?.pinned);
            return;
        }
        const editBtn = e.target.closest("[data-action='edit']");
        if (editBtn) {
            e.preventDefault();
            const row = linkRows.find((r) => r.id === id);
            if (row) openEditModal(row);
            return;
        }
        const delBtn = e.target.closest("[data-action='delete']");
        if (delBtn) {
            e.preventDefault();
            void deleteLink(id);
        }
    });

    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        const listOvl = document.getElementById("linkLibraryListModal");
        if (listOvl?.classList.contains("open")) {
            e.preventDefault();
            closeListModal();
            return;
        }
        const overlay = document.getElementById("linkLibraryEditModal");
        if (overlay?.classList.contains("open")) {
            e.preventDefault();
            closeEditModal();
            return;
        }
        if (!isLinkLibraryOpen()) return;
        const t = e.target;
        if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
        e.preventDefault();
        setPrimaryView("board");
    });
}

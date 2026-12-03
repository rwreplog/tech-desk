/** Music library: the "Edit tags" dialog and the saved tag list behind it. */
import { escapeAttr, escapeHtml } from "./labels.js";
import { showToast } from "./ui.js";
import { normalizeMusicTagsString, parseTagsFromTrack, tagsFromNormalizedString } from "./music-text.js";

/** Supplied by the player. */
let findTrack = () => undefined;
let onSaved = async () => {};

/** Saved tag names for quick-pick (server `MusicTagCatalog` table). @type {string[]} */
let musicTagCatalog = [];

function syncMusicTagsModalDatalist() {
    const dl = document.getElementById("musicTagsModalDatalist");
    if (!dl) return;
    dl.innerHTML = musicTagCatalog.map((t) => `<option value="${escapeAttr(t)}"></option>`).join("");
}

async function fetchMusicTagCatalog() {
    try {
        const res = await fetch("/music/tag-catalog", { cache: "no-store" });
        if (!res.ok) throw new Error();
        const data = await res.json();
        musicTagCatalog = Array.isArray(data.tags) ? data.tags.map((x) => String(x)) : [];
    } catch {
        musicTagCatalog = [];
    }
    syncMusicTagsModalDatalist();
    return musicTagCatalog;
}

function renderMusicTagsModalCatalogChips() {
    const host = document.getElementById("musicTagsModalCatalogChips");
    const inp = document.getElementById("musicTagsModalInput");
    if (!host || !(inp instanceof HTMLInputElement)) return;
    const norm = normalizeMusicTagsString(inp.value);
    const selected = tagsFromNormalizedString(norm);
    const selectedLower = new Set(selected.map((t) => t.toLowerCase()));
    if (musicTagCatalog.length === 0) {
        host.innerHTML =
            '<span class="music-tags-modal-catalog-empty" role="status">No saved names yet — use <strong>Edit saved list…</strong> or type tags above.</span>';
        return;
    }
    host.innerHTML = musicTagCatalog
        .map((tag) => {
            const on = selectedLower.has(tag.toLowerCase());
            return `<button type="button" class="music-lib-tag-chip music-tags-modal-pick-chip${on ? " is-active" : ""}" data-music-catalog-pick="${escapeAttr(tag)}">${escapeHtml(tag)}</button>`;
        })
        .join("");
}

/** @type {number | null} */
let musicTagsModalTrackId = null;
/** @type {HTMLElement | null} */
let musicTagsModalReturnFocus = null;

function updateMusicTagsModalPreview() {
    const inp = document.getElementById("musicTagsModalInput");
    const prevEl = document.getElementById("musicTagsModalPreview");
    if (!inp || !prevEl) return;
    const norm = normalizeMusicTagsString(inp.value);
    const tagsList = tagsFromNormalizedString(norm);
    if (tagsList.length === 0) {
        prevEl.innerHTML = '<span class="music-tags-modal-preview-empty">No tags on this track.</span>';
        renderMusicTagsModalCatalogChips();
        return;
    }
    prevEl.innerHTML = `<span class="music-tags-modal-chip-row">${tagsList
        .map((tag) => `<span class="music-lib-tag-chip music-tags-modal-chip">${escapeHtml(tag)}</span>`)
        .join("")}</span>`;
    renderMusicTagsModalCatalogChips();
}

export async function openMusicTagsModal(trackId, returnFocusEl) {
    const id = Number(trackId);
    if (!Number.isFinite(id)) return;
    const t = findTrack(id);
    if (!t) return;
    musicTagsModalTrackId = id;
    musicTagsModalReturnFocus = returnFocusEl instanceof HTMLElement ? returnFocusEl : null;
    const overlay = document.getElementById("musicTagsModal");
    const inp = document.getElementById("musicTagsModalInput");
    if (!overlay || !(inp instanceof HTMLInputElement)) return;
    await fetchMusicTagCatalog();
    inp.value = parseTagsFromTrack(t).join(", ");
    updateMusicTagsModalPreview();
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: overlay });
    window.setTimeout(() => {
        inp.focus();
        inp.select();
    }, 10);
}

export function closeMusicTagsModal() {
    const overlay = document.getElementById("musicTagsModal");
    if (overlay) {
        overlay.classList.remove("open");
        overlay.setAttribute("aria-hidden", "true");
    }
    musicTagsModalTrackId = null;
    const el = musicTagsModalReturnFocus;
    musicTagsModalReturnFocus = null;
    if (el && typeof el.focus === "function") {
        try {
            el.focus();
        } catch {
            /* ignore */
        }
    }
}

async function saveMusicTagsFromModal() {
    const id = musicTagsModalTrackId;
    const inp = document.getElementById("musicTagsModalInput");
    if (id == null || !(inp instanceof HTMLInputElement)) return;
    const payload = normalizeMusicTagsString(inp.value);
    try {
        const res = await fetch("/music/update-tags", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, tags: payload })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not save tags", "error");
            return;
        }
        if (payload) {
            const onTrack = tagsFromNormalizedString(payload);
            const catalogLower = new Set(musicTagCatalog.map((x) => x.toLowerCase()));
            for (const tag of onTrack) {
                if (catalogLower.has(tag.toLowerCase())) continue;
                try {
                    const r2 = await fetch("/music/tag-catalog", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ tag })
                    });
                    const d2 = await r2.json().catch(() => ({}));
                    if (r2.ok && Array.isArray(d2.tags)) {
                        musicTagCatalog = d2.tags;
                        catalogLower.add(tag.toLowerCase());
                    }
                } catch {
                    /* ignore individual catalog adds */
                }
            }
            syncMusicTagsModalDatalist();
        }
        closeMusicTagsModal();
        await onSaved();
        showToast("Tags saved", "success");
    } catch {
        showToast("Could not save tags", "error");
    }
}

function toggleMusicTagFromCatalogPick(tag) {
    const inp = document.getElementById("musicTagsModalInput");
    if (!(inp instanceof HTMLInputElement) || !tag) return;
    const list = tagsFromNormalizedString(normalizeMusicTagsString(inp.value));
    const idx = list.findIndex((t) => t.toLowerCase() === tag.toLowerCase());
    if (idx >= 0) list.splice(idx, 1);
    else list.push(tag);
    inp.value = normalizeMusicTagsString(list.join(", "));
    updateMusicTagsModalPreview();
}

function renderMusicTagCatalogList() {
    const ul = document.getElementById("musicTagCatalogList");
    if (!ul) return;
    if (musicTagCatalog.length === 0) {
        ul.innerHTML = '<li class="music-tag-catalog-empty">No tags yet. Add a name above.</li>';
        return;
    }
    ul.innerHTML = musicTagCatalog
        .map(
            (tag) =>
                `<li class="music-tag-catalog-item"><span class="music-tag-catalog-name">${escapeHtml(tag)}</span><button type="button" class="music-tag-catalog-remove" data-music-catalog-remove="${escapeAttr(tag)}" title="Remove from list" aria-label="Remove ${escapeAttr(tag)} from tag list"><i data-lucide="trash-2" class="icon-sm" aria-hidden="true"></i></button></li>`
        )
        .join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: ul });
}

function closeMusicTagCatalogModal() {
    const overlay = document.getElementById("musicTagCatalogModal");
    if (overlay) {
        overlay.classList.remove("open");
        overlay.setAttribute("aria-hidden", "true");
    }
    if (document.getElementById("musicTagsModal")?.classList.contains("open")) {
        void fetchMusicTagCatalog().then(() => renderMusicTagsModalCatalogChips());
    }
}

async function openMusicTagCatalogModal() {
    const overlay = document.getElementById("musicTagCatalogModal");
    const newInp = document.getElementById("musicTagCatalogNewInput");
    if (!overlay) return;
    await fetchMusicTagCatalog();
    renderMusicTagCatalogList();
    if (newInp instanceof HTMLInputElement) newInp.value = "";
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: overlay });
    window.setTimeout(() => {
        if (newInp instanceof HTMLElement) newInp.focus();
    }, 10);
}

async function addMusicTagToCatalogFromForm() {
    const newInp = document.getElementById("musicTagCatalogNewInput");
    if (!(newInp instanceof HTMLInputElement)) return;
    const raw = newInp.value;
    try {
        const res = await fetch("/music/tag-catalog", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tag: raw })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not add tag", "error");
            return;
        }
        if (Array.isArray(data.tags)) musicTagCatalog = data.tags;
        syncMusicTagsModalDatalist();
        newInp.value = "";
        renderMusicTagCatalogList();
        renderMusicTagsModalCatalogChips();
        showToast("Tag added to list", "success");
    } catch {
        showToast("Could not add tag", "error");
    }
}

async function removeMusicTagFromCatalog(tag) {
    if (!tag) return;
    try {
        const res = await fetch("/music/tag-catalog/remove", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tag })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not remove tag", "error");
            return;
        }
        if (Array.isArray(data.tags)) musicTagCatalog = data.tags;
        syncMusicTagsModalDatalist();
        renderMusicTagCatalogList();
        renderMusicTagsModalCatalogChips();
        showToast("Removed from tag list", "success");
    } catch {
        showToast("Could not remove tag", "error");
    }
}

export function initMusicTags(player) {
    ({ findTrack, onSaved } = player);

    const musicTagsModal = document.getElementById("musicTagsModal");
    musicTagsModal?.addEventListener("click", (e) => {
        if (e.target === musicTagsModal) closeMusicTagsModal();
    });
    document.getElementById("musicTagsModalCloseX")?.addEventListener("click", () => closeMusicTagsModal());
    document.getElementById("musicTagsModalCancel")?.addEventListener("click", () => closeMusicTagsModal());
    document.getElementById("musicTagsModalSave")?.addEventListener("click", () => void saveMusicTagsFromModal());
    document.getElementById("musicTagsModalInput")?.addEventListener("input", () => updateMusicTagsModalPreview());
    document.getElementById("musicTagsModalInput")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            void saveMusicTagsFromModal();
        }
    });
    document.getElementById("musicTagsModalCatalogChips")?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-music-catalog-pick]");
        if (!(btn instanceof HTMLButtonElement)) return;
        const tag = btn.getAttribute("data-music-catalog-pick");
        if (tag) toggleMusicTagFromCatalogPick(tag);
    });

    document.getElementById("musicTagsModalManageCatalogBtn")?.addEventListener("click", () => void openMusicTagCatalogModal());
    const musicTagCatalogModal = document.getElementById("musicTagCatalogModal");
    musicTagCatalogModal?.addEventListener("click", (e) => {
        if (e.target === musicTagCatalogModal) closeMusicTagCatalogModal();
    });
    document.getElementById("musicTagCatalogModalCloseX")?.addEventListener("click", () => closeMusicTagCatalogModal());
    document.getElementById("musicTagCatalogModalDone")?.addEventListener("click", () => closeMusicTagCatalogModal());
    document.getElementById("musicTagCatalogAddForm")?.addEventListener("submit", (e) => {
        e.preventDefault();
        void addMusicTagToCatalogFromForm();
    });
    document.getElementById("musicTagCatalogList")?.addEventListener("click", (e) => {
        const rm = e.target.closest("[data-music-catalog-remove]");
        if (!(rm instanceof HTMLButtonElement)) return;
        const tag = rm.getAttribute("data-music-catalog-remove");
        if (tag) void removeMusicTagFromCatalog(tag);
    });

    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        if (document.getElementById("musicTagCatalogModal")?.classList.contains("open")) {
            e.preventDefault();
            closeMusicTagCatalogModal();
            return;
        }
        if (!document.getElementById("musicTagsModal")?.classList.contains("open")) return;
        e.preventDefault();
        closeMusicTagsModal();
    });
}

import { escapeAttr, escapeHtml } from "./labels.js";
import { showToast } from "./ui.js";
import { closeDeskFiles, setPrimaryView } from "./desk-files.js";

/** @type {{ id: number; url: string; videoId: string; title: string; createdAt: string; tags?: string; sortOrder?: number }[]} */
let tracks = [];
let currentIndex = -1;
const MUSIC_SORT_LS = "kanban-music-sort";
const MUSIC_LIBRARY_EDIT_LS = "kanban-music-library-edit";
let libraryFilterText = "";
let libraryTagFilter = "";
let musicSortMode = "manual";
/** When true, show drag handles, title/tag actions, and allow reordering (manual sort, no filter). */
let libraryEditMode = false;
/** @type {{ destroy: () => void } | null} */
let librarySortable = null;

let listEl;
let urlInput;
let addBtn;
let iframeWrap;
let iframeEl;
let prevBtn;
let nextBtn;
/** @type {HTMLInputElement | null} */
let musicMiniVolumeRange = null;
/** @type {HTMLButtonElement | null} */
let musicMiniMuteBtn = null;

let musicMiniDock;
let musicMiniTitle;
let musicMiniPrevBtn;
let musicMiniNextBtn;
let musicMiniPauseBtn;
let musicMiniPlayBtn;
let musicMiniExpandBtn;

/** When IFrame API state is unavailable, reflect last play/pause tap for the mini visualizer. */
let miniUserThinksPlaying = false;
/** @type {number | null} */
let miniTitleFadeTimeoutId = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let embedLoadingClearTimer = null;

const MUSIC_VOLUME_LS = "kanban-music-volume";
const MUSIC_MUTED_LS = "kanban-music-muted";

/** @type {HTMLInputElement | null} */
let musicVolumeRange = null;
/** @type {HTMLButtonElement | null} */
let musicMuteBtn = null;

function readVolumePrefs() {
    let vol = 80;
    try {
        const n = parseInt(localStorage.getItem(MUSIC_VOLUME_LS) || "", 10);
        if (Number.isFinite(n)) vol = Math.max(0, Math.min(100, n));
    } catch {
        /* ignore */
    }
    let muted = false;
    try {
        muted = localStorage.getItem(MUSIC_MUTED_LS) === "1";
    } catch {
        /* ignore */
    }
    return { vol, muted };
}

function writeVolumePref(vol) {
    try {
        localStorage.setItem(MUSIC_VOLUME_LS, String(Math.max(0, Math.min(100, vol))));
    } catch {
        /* ignore */
    }
}

function writeMutedPref(m) {
    try {
        localStorage.setItem(MUSIC_MUTED_LS, m ? "1" : "0");
    } catch {
        /* ignore */
    }
}

function syncMuteIcons(muted) {
    const names = muted ? "volume-x" : "volume-2";
    for (const id of ["musicMuteIcon", "musicMiniMuteIcon"]) {
        const icon = document.getElementById(id);
        if (icon) {
            icon.setAttribute("data-lucide", names);
            if (typeof lucide !== "undefined" && icon.parentElement) {
                lucide.createIcons({ node: icon.parentElement });
            }
        }
    }
    const label = muted ? "Unmute" : "Mute";
    musicMuteBtn?.setAttribute("aria-label", label);
    musicMuteBtn?.setAttribute("title", label);
    musicMiniMuteBtn?.setAttribute("aria-label", label);
    musicMiniMuteBtn?.setAttribute("title", label);
}

function syncVolumeControlsFromPrefs() {
    const { vol, muted } = readVolumePrefs();
    const s = String(vol);
    if (musicVolumeRange) musicVolumeRange.value = s;
    if (musicMiniVolumeRange) musicMiniVolumeRange.value = s;
    syncMuteIcons(muted);
}

function applyVolumePrefsToYoutube() {
    if (!ytPlayer) return;
    const { vol, muted } = readVolumePrefs();
    try {
        ytPlayer.setVolume?.(vol);
        if (muted) ytPlayer.mute?.();
        else ytPlayer.unMute?.();
    } catch {
        /* ignore */
    }
}

function syncVolumeControlsFromPlayer() {
    if (!ytPlayer) return;
    try {
        const v = ytPlayer.getVolume?.();
        if (typeof v === "number" && Number.isFinite(v)) {
            const s = String(Math.max(0, Math.min(100, v)));
            if (musicVolumeRange) musicVolumeRange.value = s;
            if (musicMiniVolumeRange) musicMiniVolumeRange.value = s;
        }
        syncMuteIcons(ytPlayer.isMuted?.() === true);
    } catch {
        /* ignore */
    }
}

function syncAllVolumeControlsEnabled() {
    const can = Boolean(iframeEl?.getAttribute("src"));
    if (musicVolumeRange) musicVolumeRange.disabled = !can;
    if (musicMuteBtn) musicMuteBtn.disabled = !can;
    if (musicMiniVolumeRange) musicMiniVolumeRange.disabled = !can;
    if (musicMiniMuteBtn) musicMiniMuteBtn.disabled = !can;
}

function applyVolumeFromUserSliders(value) {
    const v = Math.max(0, Math.min(100, value));
    writeVolumePref(v);
    writeMutedPref(false);
    syncMuteIcons(false);
    if (musicVolumeRange) musicVolumeRange.value = String(v);
    if (musicMiniVolumeRange) musicMiniVolumeRange.value = String(v);
    if (ytPlayer) {
        try {
            ytPlayer.unMute?.();
            ytPlayer.setVolume?.(v);
        } catch {
            /* ignore */
        }
    }
}

function toggleYoutubeMuteFromUi() {
    if (!ytPlayer) return;
    try {
        if (ytPlayer.isMuted?.()) {
            ytPlayer.unMute?.();
            writeMutedPref(false);
        } else {
            ytPlayer.mute?.();
            writeMutedPref(true);
        }
        syncVolumeControlsFromPlayer();
    } catch {
        /* ignore */
    }
}

/** @type {ReturnType<typeof setInterval> | null} */
let heroProgressTimerId = null;

function stopHeroProgressTimer() {
    if (heroProgressTimerId != null) {
        window.clearInterval(heroProgressTimerId);
        heroProgressTimerId = null;
    }
}

function syncHeroProgressTimer() {
    const onMusic = document.body.dataset.primaryView === "music";
    if (!onMusic || !iframeEl?.getAttribute("src")) {
        stopHeroProgressTimer();
        return;
    }
    if (heroProgressTimerId != null) return;
    heroProgressTimerId = window.setInterval(() => {
        if (document.body.dataset.primaryView !== "music") {
            stopHeroProgressTimer();
            return;
        }
        updateHeroProgressUi();
    }, 450);
    updateHeroProgressUi();
}

function formatMusicTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, "0")}`;
}

function updateHeroProgressUi() {
    const fill = document.getElementById("musicHeroProgressFill");
    const timeEl = document.getElementById("musicHeroTime");
    const bar = document.getElementById("musicHeroProgressBar");
    if (!fill || !timeEl) return;
    let cur = 0;
    let dur = 0;
    if (ytPlayer) {
        try {
            cur = ytPlayer.getCurrentTime?.() ?? 0;
            dur = ytPlayer.getDuration?.() ?? 0;
        } catch {
            /* ignore */
        }
    }
    if (!Number.isFinite(dur) || dur <= 0) {
        fill.style.width = "0%";
        timeEl.textContent = "— / —";
        bar?.setAttribute("aria-valuenow", "0");
        bar?.setAttribute("aria-valuetext", "0:00");
        return;
    }
    const pct = Math.min(100, Math.max(0, (cur / dur) * 100));
    fill.style.width = `${pct}%`;
    timeEl.textContent = `${formatMusicTime(cur)} / ${formatMusicTime(dur)}`;
    bar?.setAttribute("aria-valuenow", String(Math.round(pct)));
    bar?.setAttribute("aria-valuetext", formatMusicTime(cur));
}

function seekHeroFromRatio(ratio) {
    if (!ytPlayer || typeof ytPlayer.getDuration !== "function" || typeof ytPlayer.seekTo !== "function") return;
    try {
        const dur = ytPlayer.getDuration();
        if (!Number.isFinite(dur) || dur <= 0) return;
        ytPlayer.seekTo(Math.max(0, Math.min(dur, ratio * dur)), true);
        updateHeroProgressUi();
    } catch {
        /* ignore */
    }
}

function splitTrackDisplayTitle(raw) {
    const t = (raw || "").trim() || "YouTube video";
    const m = t.match(/^(.+?)\s*[–—|]\s*(.+)$/);
    if (m) return { primary: m[1].trim(), secondary: m[2].trim() };
    const m2 = t.match(/^(.+?)\s+-\s+(.+)$/);
    if (m2) return { primary: m2[1].trim(), secondary: m2[2].trim() };
    return { primary: t, secondary: "" };
}

function parseTagsFromTrack(t) {
    const raw = t.tags != null ? String(t.tags) : "";
    return raw
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
}

/** Matches server `db.js` normalizeMusicTagsString — use before save and for preview. */
function normalizeMusicTagsString(raw) {
    const parts = String(raw ?? "")
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    const out = [];
    const seen = new Set();
    for (const p of parts) {
        const k = p.slice(0, 48);
        const key = k.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(k);
        if (out.length >= 12) break;
    }
    return out.join(", ");
}

/** Tags from a normalized comma-separated string (matches `normalizeMusicTagsString` output). */
function tagsFromNormalizedString(norm) {
    const n = String(norm ?? "").trim();
    if (!n) return [];
    return n.split(", ").filter(Boolean);
}

/** Saved tag names for quick-pick (server `MusicTagCatalog` sheet). @type {string[]} */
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
        prevEl.innerHTML =
            '<span class="music-tags-modal-preview-empty">No tags on this track.</span>';
        renderMusicTagsModalCatalogChips();
        return;
    }
    prevEl.innerHTML = `<span class="music-tags-modal-chip-row">${tagsList
        .map((tag) => `<span class="music-lib-tag-chip music-tags-modal-chip">${escapeHtml(tag)}</span>`)
        .join("")}</span>`;
    renderMusicTagsModalCatalogChips();
}

async function openMusicTagsModal(trackId, returnFocusEl) {
    const id = Number(trackId);
    if (!Number.isFinite(id)) return;
    const t = tracks.find((x) => Number(x.id) === id);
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

function closeMusicTagsModal() {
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
        await loadTracks();
        syncTrackListSelectionOnly();
        showToast("Tags saved", "success");
    } catch {
        showToast("Could not save tags", "error");
    }
}

function toggleMusicTagFromCatalogPick(tag) {
    const inp = document.getElementById("musicTagsModalInput");
    if (!(inp instanceof HTMLInputElement) || !tag) return;
    let list = tagsFromNormalizedString(normalizeMusicTagsString(inp.value));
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

function getDisplayTracks() {
    let list = [...tracks];
    const q = libraryFilterText.trim().toLowerCase();
    if (q) {
        list = list.filter(
            (t) =>
                (t.title || "").toLowerCase().includes(q) ||
                parseTagsFromTrack(t).some((tag) => tag.toLowerCase().includes(q))
        );
    }
    if (libraryTagFilter) {
        const lt = libraryTagFilter.toLowerCase();
        list = list.filter((t) => parseTagsFromTrack(t).some((x) => x.toLowerCase() === lt));
    }
    return list;
}

function playTrackById(trackId) {
    const n = Number(trackId);
    if (!Number.isFinite(n)) return;
    const idx = tracks.findIndex((x) => Number(x.id) === n);
    if (idx < 0) return;
    if (idx === currentIndex) {
        if (getMusicPlaybackPlaying()) {
            sendYoutubeCommand("pauseVideo");
            miniUserThinksPlaying = false;
        } else {
            sendYoutubeCommand("playVideo");
            miniUserThinksPlaying = true;
        }
        updateMiniBar();
        updateMusicHero();
        return;
    }
    playAt(idx);
}

/** Shared compact 16×9 mq thumbnail (sidebar + right-hand Queue). */
function musicTrackThumbWrapHtml(t) {
    const vid = t.videoId;
    if (vid) {
        return `<span class="music-player-queue-next-thumb-wrap" aria-hidden="true"><img class="music-player-queue-next-thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(
            vid
        )}/mqdefault.jpg" alt="" width="48" height="27" loading="lazy" decoding="async" /></span>`;
    }
    return `<span class="music-player-queue-next-thumb-wrap music-player-queue-next-thumb-wrap--empty" aria-hidden="true"></span>`;
}

function updateMusicQueuePanel() {
    const summaryEl = document.getElementById("musicQueueSummary");
    const nextList = document.getElementById("musicQueueNext");
    if (!summaryEl || !nextList) return;

    const n = tracks.length;
    if (n === 0) {
        summaryEl.textContent = "Add a YouTube link in Library to build a playlist.";
        nextList.innerHTML = "";
        nextList.hidden = true;
        return;
    }

    const upcoming = [];
    if (currentIndex >= 0) {
        for (let k = 1; k <= 3 && currentIndex + k < n; k++) {
            const idx = currentIndex + k;
            upcoming.push({ index: idx, t: tracks[idx] });
        }
    } else {
        for (let i = 0; i < Math.min(3, n); i++) {
            upcoming.push({ index: i, t: tracks[i] });
        }
    }

    if (currentIndex >= 0) {
        if (currentIndex >= n - 1) {
            summaryEl.textContent = `Now on track ${n} of ${n} — nothing follows.`;
        } else {
            summaryEl.textContent = `Now on track ${currentIndex + 1} of ${n} in Library.`;
        }
    } else {
        summaryEl.textContent =
            n === 1 ? "Choose the saved track in Library to start." : `Choose a track in Library to play (${n} saved).`;
    }

    if (upcoming.length === 0) {
        nextList.innerHTML = "";
        nextList.hidden = true;
        return;
    }

    nextList.hidden = false;
    nextList.setAttribute(
        "aria-label",
        currentIndex >= 0 ? "Coming up after current track" : "Suggested order when you press play"
    );
    nextList.innerHTML = upcoming
        .map(({ index, t }, ord) => {
            const raw = t.title || "YouTube video";
            const { primary } = splitTrackDisplayTitle(raw);
            return `<li class="music-player-coming-next-item" role="none">
  <button type="button" class="music-player-coming-next-btn" data-music-queue-index="${index}" aria-label="Play ${escapeAttr(raw)}">
    <span class="music-player-coming-next-idx" aria-hidden="true">${ord + 1}</span>
    <span class="music-player-coming-next-label">${escapeHtml(primary)}</span>
  </button>
</li>`;
        })
        .join("");
}

function updateMusicHero() {
    const onMusic = document.body.dataset.primaryView === "music";
    if (!onMusic) {
        stopHeroProgressTimer();
        syncAllVolumeControlsEnabled();
        return;
    }

    const art = document.getElementById("musicHeroArt");
    const ph = document.getElementById("musicHeroArtPh");
    const titleEl = document.getElementById("musicHeroTitle");
    const subEl = document.getElementById("musicHeroSubtitle");
    const has = currentIndex >= 0 && currentIndex < tracks.length && tracks[currentIndex];
    const t = has ? tracks[currentIndex] : null;

    if (art && ph) {
        if (t?.videoId) {
            const vid = encodeURIComponent(t.videoId);
            /* maxresdefault / mqdefault are 16:9; hqdefault is 4:3 and often letterboxed in a 16:9 frame */
            art.src = `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`;
            art.alt = t.title || "Video thumbnail";
            art.hidden = false;
            ph.hidden = true;
            art.onerror = () => {
                if (art.src.includes("/maxresdefault.jpg")) {
                    art.src = `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`;
                    art.onerror = () => {
                        art.hidden = true;
                        ph.hidden = false;
                    };
                } else {
                    art.hidden = true;
                    ph.hidden = false;
                }
            };
        } else {
            art.removeAttribute("src");
            art.hidden = true;
            ph.hidden = false;
        }
    }

    if (titleEl && subEl) {
        if (!t) {
            titleEl.textContent = "Nothing playing";
            subEl.textContent = "";
            subEl.hidden = true;
        } else {
            const { primary, secondary } = splitTrackDisplayTitle(t.title);
            titleEl.textContent = primary;
            if (secondary) {
                subEl.textContent = secondary;
                subEl.hidden = false;
            } else {
                subEl.textContent = "";
                subEl.hidden = true;
            }
        }
    }

    const canControl = Boolean(iframeEl?.getAttribute("src"));
    const playing = getMusicPlaybackPlaying();

    const hp = document.getElementById("musicHeroPlayBtn");
    const hq = document.getElementById("musicHeroPauseBtn");
    if (hp) hp.disabled = !canControl || playing;
    if (hq) hq.disabled = !canControl || !playing;

    const hero = document.getElementById("musicPlayerHero");
    if (hero) {
        hero.classList.toggle("music-player-hero--has-track", Boolean(has && canControl));
        hero.classList.toggle("music-player-hero--playing", Boolean(has && canControl && playing));
        hero.classList.toggle("music-player-hero--paused", Boolean(has && canControl && !playing));
    }

    updateNavButtons();
    updateHeroProgressUi();
    syncAllVolumeControlsEnabled();
    syncHeroProgressTimer();

    updateMusicQueuePanel();

    if (typeof lucide !== "undefined") {
        const hero = document.getElementById("musicPlayerHero");
        if (hero) lucide.createIcons({ node: hero });
        const panel = document.querySelector(".music-player-focus-panel");
        if (panel) lucide.createIcons({ node: panel });
    }
}

function bindMusicVolumeControls() {
    musicVolumeRange = document.getElementById("musicVolumeRange");
    musicMuteBtn = document.getElementById("musicMuteBtn");
    musicMiniVolumeRange = document.getElementById("musicMiniVolumeRange");
    musicMiniMuteBtn = document.getElementById("musicMiniMuteBtn");
    syncVolumeControlsFromPrefs();
    syncAllVolumeControlsEnabled();

    const onVolInput = (e) => {
        const el = e.target;
        if (!(el instanceof HTMLInputElement)) return;
        const v = Math.max(0, Math.min(100, parseInt(el.value, 10) || 0));
        applyVolumeFromUserSliders(v);
    };
    musicVolumeRange?.addEventListener("input", onVolInput);
    musicMiniVolumeRange?.addEventListener("input", onVolInput);

    musicMuteBtn?.addEventListener("click", () => toggleYoutubeMuteFromUi());
    musicMiniMuteBtn?.addEventListener("click", () => toggleYoutubeMuteFromUi());
}

function clearEmbedLoadingTimer() {
    if (embedLoadingClearTimer != null) {
        window.clearTimeout(embedLoadingClearTimer);
        embedLoadingClearTimer = null;
    }
}

function setEmbedLoading(on) {
    const wrap = document.getElementById("musicPlayerIframeWrap");
    if (!wrap) return;
    clearEmbedLoadingTimer();
    if (!on) {
        wrap.classList.remove("is-embed-loading");
        return;
    }
    wrap.classList.add("is-embed-loading");
    embedLoadingClearTimer = window.setTimeout(() => {
        embedLoadingClearTimer = null;
        wrap.classList.remove("is-embed-loading");
    }, 5000);
}

function syncMusicRailHint() {
    const hint = document.getElementById("musicMiniRailHint");
    if (!hint) return;
    const dock = document.getElementById("musicMiniDock");
    const view = document.body?.dataset?.primaryView || "board";
    const onBoard = view === "board";
    const dockHidden = !dock || dock.hidden;
    hint.hidden = !(onBoard && dockHidden);
}

/** Avoid reassigning iframe src for the same video (reloads the embed and stops audio). */
let lastLoadedVideoId = "";
/** @type {any} */
let ytPlayer = null;
let ytApiPromise = null;

const IFRAME_INNER_HTML = `<iframe id="musicPlayerIframe" title="YouTube player" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe><p class="music-player-empty-hint" id="musicPlayerEmptyHint">Choose a track from the list or add a YouTube link.</p>`;

function embedUrl(videoId) {
    const origin =
        typeof location !== "undefined" && location.origin ? encodeURIComponent(location.origin) : "";
    return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0&enablejsapi=1${
        origin ? `&origin=${origin}` : ""
    }`;
}

function ensureYoutubeIframeApi() {
    if (typeof window.YT !== "undefined" && window.YT.Player) return Promise.resolve();
    if (!ytApiPromise) {
        ytApiPromise = new Promise((resolve) => {
            const prev = window.onYouTubeIframeAPIReady;
            window.onYouTubeIframeAPIReady = function () {
                if (typeof prev === "function") prev();
                resolve();
            };
            const s = document.createElement("script");
            s.async = true;
            s.src = "https://www.youtube.com/iframe_api";
            document.head.appendChild(s);
        });
    }
    return ytApiPromise;
}

/**
 * YouTube embed: use IFrame API when bound, else postMessage (works with enablejsapi=1 before API loads).
 * @param {"pauseVideo" | "playVideo"} func
 */
function sendYoutubeCommand(func) {
    if (ytPlayer && typeof ytPlayer[func] === "function") {
        try {
            ytPlayer[func].call(ytPlayer);
            return;
        } catch {
            /* fall through */
        }
    }
    const win = iframeEl?.contentWindow;
    if (!win) return;
    try {
        win.postMessage(JSON.stringify({ event: "command", func, args: [] }), "*");
    } catch {
        /* ignore */
    }
}

function bindYoutubePlayerIfNeeded() {
    if (ytPlayer || !iframeEl?.getAttribute("src")) return;
    void ensureYoutubeIframeApi().then(() => {
        if (ytPlayer || !iframeEl?.getAttribute("src")) return;
        try {
            ytPlayer = new window.YT.Player("musicPlayerIframe", {
                events: {
                    onReady: () => {
                        setEmbedLoading(false);
                        applyVolumePrefsToYoutube();
                        syncVolumeControlsFromPlayer();
                        try {
                            const st = ytPlayer?.getPlayerState?.();
                            if (typeof st === "number") miniUserThinksPlaying = st === 1;
                        } catch {
                            /* ignore */
                        }
                        updateMiniBar();
                        updateMusicHero();
                    },
                    onStateChange: (ev) => {
                        try {
                            const st =
                                typeof ev?.data === "number" ? ev.data : ytPlayer?.getPlayerState?.();
                            if (typeof st === "number") {
                                miniUserThinksPlaying = st === 1;
                                if (st === 1 || st === 2 || st === 3 || st === 5) setEmbedLoading(false);
                                const YTg = window.YT;
                                const ended =
                                    YTg?.PlayerState != null ? st === YTg.PlayerState.ENDED : st === 0;
                                if (ended && currentIndex >= 0 && currentIndex < tracks.length - 1) {
                                    playAt(currentIndex + 1);
                                }
                            }
                        } catch {
                            /* ignore */
                        }
                        syncVolumeControlsFromPlayer();
                        updateMiniBar();
                        updateMusicHero();
                        syncMusicMediaSessionPlaybackState();
                    }
                }
            });
        } catch {
            ytPlayer = null;
        }
        updateMiniBar();
    });
}

function setPlayerVideo(videoId) {
    if (!iframeEl || !iframeWrap) return;
    if (videoId) {
        if (lastLoadedVideoId === videoId) {
            setEmbedLoading(false);
            iframeWrap.classList.remove("is-empty");
            updateMiniBar();
            updateMusicHero();
            return;
        }
        miniUserThinksPlaying = false;
        setEmbedLoading(true);
        if (ytPlayer && typeof ytPlayer.loadVideoById === "function") {
            try {
                ytPlayer.loadVideoById(videoId);
                lastLoadedVideoId = videoId;
                iframeWrap.classList.remove("is-empty");
                window.setTimeout(() => setEmbedLoading(false), 900);
            } catch {
                lastLoadedVideoId = videoId;
                iframeEl.src = embedUrl(videoId);
                iframeWrap.classList.remove("is-empty");
                iframeEl.addEventListener(
                    "load",
                    () => {
                        setEmbedLoading(false);
                        bindYoutubePlayerIfNeeded();
                    },
                    { once: true }
                );
            }
            updateMiniBar();
            return;
        }
        lastLoadedVideoId = videoId;
        iframeEl.src = embedUrl(videoId);
        iframeWrap.classList.remove("is-empty");
        iframeEl.addEventListener(
            "load",
            () => {
                setEmbedLoading(false);
                bindYoutubePlayerIfNeeded();
            },
            { once: true }
        );
        updateMiniBar();
        return;
    }

    setEmbedLoading(false);
    lastLoadedVideoId = "";
    miniUserThinksPlaying = false;
    if (ytPlayer) {
        try {
            ytPlayer.destroy();
        } catch {
            /* ignore */
        }
        ytPlayer = null;
    }
    if (iframeWrap) {
        iframeWrap.innerHTML = IFRAME_INNER_HTML;
        iframeEl = document.getElementById("musicPlayerIframe");
    }
    iframeWrap.classList.add("is-empty");
    updateMiniBar();
    syncMusicMediaSessionMetadata();
}

function relocateMiniDock() {
    const dock = document.getElementById("musicMiniDock");
    const mobileHost = document.getElementById("musicMiniMobileHost");
    const bottom = document.querySelector("#sideNav .side-nav-bottom");
    if (!dock || !bottom?.parentNode) return;
    const useMobile = window.matchMedia("(max-width: 768px)").matches;
    if (useMobile) {
        if (mobileHost && dock.parentElement !== mobileHost) mobileHost.appendChild(dock);
        dock.classList.add("music-mini-dock--navbar");
        dock.classList.remove("music-mini-dock--navbar-top", "music-mini-dock--rail");
    } else {
        bottom.parentNode.insertBefore(dock, bottom);
        dock.classList.add("music-mini-dock--rail");
        dock.classList.remove("music-mini-dock--navbar", "music-mini-dock--navbar-top");
    }
    if (typeof lucide !== "undefined") {
        lucide.createIcons({ node: dock });
        if (mobileHost) lucide.createIcons({ node: mobileHost });
    }
    requestAnimationFrame(() => syncMiniTitleMarquee());
}

function syncMiniTitleMarquee() {
    const wrap = document.getElementById("musicMiniTitleWrap");
    const el = musicMiniTitle;
    if (!wrap || !el) return;
    el.classList.remove("music-mini-title--scroll");
    el.style.removeProperty("--marquee-dist");
    el.style.removeProperty("--marquee-dur");
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
    }
    void wrap.offsetWidth;
    if (el.scrollWidth <= wrap.clientWidth + 1) return;
    const dist = el.scrollWidth - wrap.clientWidth + 8;
    el.style.setProperty("--marquee-dist", `${dist}px`);
    const sec = Math.max(5, Math.min(22, dist / 24));
    el.style.setProperty("--marquee-dur", `${sec}s`);
    el.classList.add("music-mini-title--scroll");
}

function scheduleMiniTitleMarqueeSync() {
    requestAnimationFrame(() => {
        requestAnimationFrame(() => syncMiniTitleMarquee());
    });
}

/**
 * @param {{ title?: string }} t
 */
function applyMiniBarTitleCrossfade(t) {
    const wrap = document.getElementById("musicMiniTitleWrap");
    const next = t.title || "YouTube video";
    const tip = t.title || "";
    if (!musicMiniTitle) {
        scheduleMiniTitleMarqueeSync();
        return;
    }
    if (musicMiniTitle.textContent === next) {
        musicMiniTitle.title = tip;
        scheduleMiniTitleMarqueeSync();
        return;
    }
    const reduceMotion =
        typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
        if (miniTitleFadeTimeoutId !== null) {
            window.clearTimeout(miniTitleFadeTimeoutId);
            miniTitleFadeTimeoutId = null;
            wrap?.classList.remove("music-mini-title-wrap--xfout");
        }
        musicMiniTitle.textContent = next;
        musicMiniTitle.title = tip;
        scheduleMiniTitleMarqueeSync();
        return;
    }
    if (miniTitleFadeTimeoutId !== null) {
        window.clearTimeout(miniTitleFadeTimeoutId);
        miniTitleFadeTimeoutId = null;
        wrap?.classList.remove("music-mini-title-wrap--xfout");
    }
    wrap?.classList.add("music-mini-title-wrap--xfout");
    miniTitleFadeTimeoutId = window.setTimeout(() => {
        miniTitleFadeTimeoutId = null;
        musicMiniTitle.textContent = next;
        musicMiniTitle.title = tip;
        wrap?.classList.remove("music-mini-title-wrap--xfout");
        scheduleMiniTitleMarqueeSync();
    }, 115);
}

function getMusicPlaybackPlaying() {
    if (ytPlayer && typeof ytPlayer.getPlayerState === "function") {
        try {
            return ytPlayer.getPlayerState() === 1;
        } catch {
            return miniUserThinksPlaying;
        }
    }
    return miniUserThinksPlaying;
}

let musicMediaSessionHandlersBound = false;

/** OS media keys / taskbar “now playing” (Chrome, Edge, Safari) — works for installed PWAs when supported. */
function setupMusicMediaSession() {
    if (musicMediaSessionHandlersBound || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    musicMediaSessionHandlersBound = true;
    try {
        navigator.mediaSession.setActionHandler("play", () => {
            sendYoutubeCommand("playVideo");
            miniUserThinksPlaying = true;
            updateMiniBar();
            updateMusicHero();
        });
        navigator.mediaSession.setActionHandler("pause", () => {
            sendYoutubeCommand("pauseVideo");
            miniUserThinksPlaying = false;
            updateMiniBar();
            updateMusicHero();
        });
        navigator.mediaSession.setActionHandler("previoustrack", () => {
            if (currentIndex > 0) playAt(currentIndex - 1);
        });
        navigator.mediaSession.setActionHandler("nexttrack", () => {
            if (currentIndex >= 0 && currentIndex < tracks.length - 1) playAt(currentIndex + 1);
        });
    } catch {
        /* Some browsers throw if handlers are unsupported */
    }
}

function syncMusicMediaSessionMetadata() {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (currentIndex < 0 || currentIndex >= tracks.length || !tracks[currentIndex]) {
        try {
            navigator.mediaSession.metadata = null;
        } catch {
            /* ignore */
        }
        return;
    }
    const t = tracks[currentIndex];
    const title = (t.title || "Track").trim() || "Track";
    const vid = t.videoId ? String(t.videoId).trim() : "";
    const artwork = vid
        ? [
              {
                  src: `https://img.youtube.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`,
                  sizes: "480x360",
                  type: "image/jpeg"
              }
          ]
        : [];
    try {
        const MD = typeof MediaMetadata !== "undefined" ? MediaMetadata : null;
        if (!MD) return;
        navigator.mediaSession.metadata = new MD({
            title,
            artist: "Music",
            album: typeof document !== "undefined" && document.title ? document.title : "Kanban",
            artwork
        });
    } catch {
        /* ignore */
    }
}

function syncMusicMediaSessionPlaybackState() {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
        navigator.mediaSession.playbackState = getMusicPlaybackPlaying() ? "playing" : "paused";
    } catch {
        /* ignore */
    }
}

function syncMiniPlayingAppearance() {
    if (!musicMiniDock) return;
    musicMiniDock.classList.toggle("music-mini-dock--playing", miniUserThinksPlaying);
}

/** Play / pause glyph beside the active track in the playlist (Music view). */
function syncTrackListTransportIcon() {
    if (!listEl) return;
    const playing = getMusicPlaybackPlaying();
    listEl.querySelectorAll(".music-player-track-btn.is-active").forEach((b) => {
        b.classList.toggle("is-playing", playing);
    });
}

function updateMiniBar() {
    try {
        if (!musicMiniDock) {
            syncMusicRailHint();
            updateMusicHero();
            syncTrackListTransportIcon();
            return;
        }
        const onMusic = document.body.dataset.primaryView === "music";
        const hasTrack = currentIndex >= 0 && currentIndex < tracks.length && tracks[currentIndex];
        const show = Boolean(hasTrack && !onMusic);
        musicMiniDock.hidden = !show;

        if (!show) {
            if (!hasTrack) {
                miniUserThinksPlaying = false;
                musicMiniDock.classList.remove("music-mini-dock--playing");
                if (miniTitleFadeTimeoutId !== null) {
                    window.clearTimeout(miniTitleFadeTimeoutId);
                    miniTitleFadeTimeoutId = null;
                }
                document.getElementById("musicMiniTitleWrap")?.classList.remove("music-mini-title-wrap--xfout");
            }
            syncMusicRailHint();
            updateMusicHero();
            syncTrackListTransportIcon();
            return;
        }

        const t = tracks[currentIndex];
        applyMiniBarTitleCrossfade(t);
        if (musicMiniPrevBtn) musicMiniPrevBtn.disabled = currentIndex <= 0;
        if (musicMiniNextBtn) musicMiniNextBtn.disabled = currentIndex >= tracks.length - 1;

        const canControl = Boolean(iframeEl?.getAttribute("src"));
        if (musicMiniPauseBtn) musicMiniPauseBtn.disabled = !canControl;
        if (musicMiniPlayBtn) musicMiniPlayBtn.disabled = !canControl;

        syncMiniPlayingAppearance();
        syncMusicRailHint();
        syncAllVolumeControlsEnabled();
        if (onMusic) updateMusicHero();
        syncTrackListTransportIcon();
    } finally {
        syncMusicMediaSessionPlaybackState();
    }
}

function updateNavButtons() {
    const disPrev = tracks.length === 0 || currentIndex <= 0;
    const disNext = tracks.length === 0 || currentIndex < 0 || currentIndex >= tracks.length - 1;
    if (prevBtn) prevBtn.disabled = disPrev;
    if (nextBtn) nextBtn.disabled = disNext;
    document.getElementById("musicHeroPrevBtn")?.toggleAttribute("disabled", disPrev);
    document.getElementById("musicHeroNextBtn")?.toggleAttribute("disabled", disNext);
}

function syncTrackListSelectionOnly() {
    if (!listEl) return;
    const cur = currentIndex >= 0 && tracks[currentIndex] ? Number(tracks[currentIndex].id) : NaN;
    listEl.querySelectorAll(".music-player-track-btn--thumb[data-music-track-id]").forEach((b) => {
        const id = Number(b.getAttribute("data-music-track-id"));
        const active = Number.isFinite(cur) && Number.isFinite(id) && id === cur;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-current", active ? "true" : "false");
    });
    updateNavButtons();
    syncTrackListTransportIcon();
}

let embedLayoutQueued = false;
let embedStageLayoutRetries = 0;

function scheduleLayoutMusicEmbed() {
    if (embedLayoutQueued) return;
    embedLayoutQueued = true;
    requestAnimationFrame(() => {
        embedLayoutQueued = false;
        layoutMusicEmbed();
    });
}

/**
 * Iframe stays under #musicEmbedDock forever — moving it in the DOM reloads YouTube and stops audio.
 * Music workspace uses background audio (no visible embed). Board view keeps the player off-screen.
 */
function layoutMusicEmbed() {
    const wrap = document.getElementById("musicPlayerIframeWrap");
    const musicWs = document.getElementById("musicPlayerWorkspace");
    if (!wrap || !musicWs) return;

    const isMusic = document.body.dataset.primaryView === "music";
    const wsVisible = musicWs && !musicWs.hidden;
    const onMusic = isMusic && wsVisible;
    const backgroundOnly = musicWs?.dataset?.youtubeLayout === "background";

    if (onMusic && backgroundOnly) {
        embedStageLayoutRetries = 0;
        /* Off-screen but non-trivial size — keeps background playback reliable across browsers */
        Object.assign(wrap.style, {
            position: "fixed",
            top: "0",
            left: "-420px",
            width: "200px",
            height: "112px",
            opacity: "0",
            pointerEvents: "none",
            zIndex: "50"
        });
        return;
    }

    const anchor = document.getElementById("musicPlayerEmbedAnchor");
    if (onMusic && anchor) {
        const r = anchor.getBoundingClientRect();
        if (r.width >= 8 && r.height >= 8) {
            embedStageLayoutRetries = 0;
            Object.assign(wrap.style, {
                position: "fixed",
                top: `${Math.round(r.top)}px`,
                left: `${Math.round(r.left)}px`,
                width: `${Math.round(r.width)}px`,
                height: `${Math.round(r.height)}px`,
                opacity: "1",
                pointerEvents: "auto",
                zIndex: "50"
            });
            return;
        }
        if (embedStageLayoutRetries < 24) {
            embedStageLayoutRetries += 1;
            requestAnimationFrame(() => scheduleLayoutMusicEmbed());
        }
        return;
    }

    embedStageLayoutRetries = 0;
    Object.assign(wrap.style, {
        position: "fixed",
        top: "0",
        left: "-480px",
        width: "320px",
        height: "200px",
        opacity: "0",
        pointerEvents: "none",
        zIndex: "0"
    });
}

function playAt(index) {
    if (index < 0 || index >= tracks.length) {
        currentIndex = -1;
        setPlayerVideo("");
        updateNavButtons();
        if (listEl) {
            listEl.querySelectorAll(".music-player-track-btn--thumb[data-music-track-id]").forEach((b) => {
                b.classList.remove("is-active");
                b.setAttribute("aria-current", "false");
            });
        }
        updateMiniBar();
        syncMusicMediaSessionMetadata();
        return;
    }
    currentIndex = index;
    const t = tracks[currentIndex];
    miniUserThinksPlaying = true;
    setPlayerVideo(t.videoId);
    updateNavButtons();
    if (listEl) {
        const cur = currentIndex >= 0 && tracks[currentIndex] ? Number(tracks[currentIndex].id) : NaN;
        listEl.querySelectorAll(".music-player-track-btn--thumb[data-music-track-id]").forEach((b) => {
            const id = Number(b.getAttribute("data-music-track-id"));
            const active = Number.isFinite(cur) && Number.isFinite(id) && id === cur;
            b.classList.toggle("is-active", active);
            b.setAttribute("aria-current", active ? "true" : "false");
        });
    }
    updateMiniBar();
    syncMusicMediaSessionMetadata();
}

function rebuildTagStrip() {
    const strip = document.getElementById("musicLibraryTagStrip");
    if (!strip) return;
    const set = new Set();
    tracks.forEach((t) => parseTagsFromTrack(t).forEach((tag) => set.add(tag)));
    const tagList = [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    if (tagList.length === 0) {
        strip.hidden = true;
        strip.innerHTML = "";
        return;
    }
    strip.hidden = false;
    const allActive = !libraryTagFilter;
    strip.innerHTML = `<button type="button" class="music-lib-tag-chip${allActive ? " is-active" : ""}" data-music-tag-filter="">All</button>${tagList
        .map(
            (tag) =>
                `<button type="button" class="music-lib-tag-chip${libraryTagFilter === tag ? " is-active" : ""}" data-music-tag-filter="${escapeAttr(tag)}">${escapeHtml(tag)}</button>`
        )
        .join("")}`;
    if (typeof lucide !== "undefined") lucide.createIcons({ node: strip });
}

function syncLibraryBulkBar() {
    const btn = document.getElementById("musicBulkDeleteBtn");
    const n = listEl ? listEl.querySelectorAll("[data-music-select]:checked").length : 0;
    if (btn) btn.disabled = n === 0;
    const selAll = document.getElementById("musicSelectAllRows");
    if (!selAll || !listEl) return;
    const boxes = [...listEl.querySelectorAll("[data-music-select]")];
    const checked = boxes.filter((x) => x instanceof HTMLInputElement && x.checked);
    selAll.checked = boxes.length > 0 && checked.length === boxes.length;
    selAll.indeterminate = checked.length > 0 && checked.length < boxes.length;
}

function destroyLibrarySortable() {
    if (librarySortable) {
        librarySortable.destroy();
        librarySortable = null;
    }
}

function initLibrarySortable() {
    destroyLibrarySortable();
    if (!listEl || typeof Sortable === "undefined") return;
    const filtered = Boolean(libraryFilterText.trim() || libraryTagFilter);
    if (musicSortMode !== "manual" || filtered) {
        listEl.removeAttribute("data-music-library-dnd");
        return;
    }
    listEl.setAttribute("data-music-library-dnd", "1");
    librarySortable = Sortable.create(listEl, {
        animation: 180,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        handle: ".music-library-drag-handle",
        draggable: "tr.music-library-track-row",
        ghostClass: "music-library-sortable-ghost",
        chosenClass: "music-library-sortable-chosen",
        dragClass: "music-library-sortable-drag",
        onEnd: async () => {
            const ids = [...listEl.querySelectorAll("tr.music-library-track-row[data-music-row-id]")].map((row) =>
                Number(row.getAttribute("data-music-row-id"))
            );
            try {
                const res = await fetch("/music/reorder", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ids })
                });
                if (!res.ok) throw new Error();
                await loadTracks();
                showToast("Library order saved", "success");
            } catch {
                showToast("Could not save order", "error");
                await loadTracks();
            }
        }
    });
}

function syncLibraryEditUi() {
    const w = document.getElementById("musicPlayerWorkspace");
    if (w) w.setAttribute("data-music-library-edit", libraryEditMode ? "true" : "false");
    const bulkTools = document.getElementById("musicLibraryBulkSelectTools");
    if (bulkTools) bulkTools.hidden = !libraryEditMode;
    if (!libraryEditMode) {
        const tagModal = document.getElementById("musicTagsModal");
        if (tagModal?.classList.contains("open")) closeMusicTagsModal();
        const selAll = document.getElementById("musicSelectAllRows");
        if (selAll instanceof HTMLInputElement) {
            selAll.checked = false;
            selAll.indeterminate = false;
        }
    }
    const thead = document.getElementById("musicLibraryThead");
    if (thead) thead.hidden = !libraryEditMode;
    const toggle = document.getElementById("musicLibraryEditToggle");
    if (toggle) {
        toggle.setAttribute("aria-pressed", libraryEditMode ? "true" : "false");
        toggle.textContent = libraryEditMode ? "Done" : "Edit list";
        toggle.title = libraryEditMode
            ? "Finish editing (browse and play only)"
            : "Edit titles, tags, bulk delete — drag to reorder works in Custom order with filters off, even without this mode";
    }
}

function renderList() {
    if (!listEl) return;
    destroyLibrarySortable();
    listEl.removeAttribute("data-music-library-dnd");
    const musicWs = document.getElementById("musicPlayerWorkspace");
    if (tracks.length === 0) {
        musicWs?.setAttribute("data-music-reorder-on", "0");
        listEl.innerHTML =
            '<tr><td colspan="5" class="music-player-track-empty" role="status">Paste a YouTube link above and tap <strong>Add</strong>.</td></tr>';
        rebuildTagStrip();
        syncLibraryBulkBar();
        syncLibraryEditUi();
        updateMiniBar();
        return;
    }
    const display = getDisplayTracks();
    if (display.length === 0) {
        musicWs?.setAttribute("data-music-reorder-on", "0");
        listEl.innerHTML =
            '<tr><td colspan="5" class="music-player-track-empty" role="status">No tracks match your filter. Clear the search or pick a different tag.</td></tr>';
        rebuildTagStrip();
        syncLibraryBulkBar();
        syncLibraryEditUi();
        updateMiniBar();
        return;
    }
    const curId = currentIndex >= 0 && tracks[currentIndex] ? Number(tracks[currentIndex].id) : NaN;
    const dndOn = musicSortMode === "manual" && !libraryFilterText.trim() && !libraryTagFilter;
    const showEditChrome = libraryEditMode;
    musicWs?.setAttribute("data-music-reorder-on", dndOn ? "1" : "0");
    listEl.innerHTML = display
        .map((t) => {
            const raw = t.title || "YouTube video";
            const { primary } = splitTrackDisplayTitle(raw);
            const thumbHtml = musicTrackThumbWrapHtml(t);
            const tags = parseTagsFromTrack(t);
            const tagsHtml = tags.length
                ? tags.map((x) => `<span class="music-lib-row-tag">${escapeHtml(x)}</span>`).join("")
                : `<span class="music-lib-row-tag music-lib-row-tag--empty">No tags</span>`;
            const active = Number.isFinite(curId) && Number(t.id) === curId;
            let dragBlock = "";
            if (dndOn) {
                dragBlock = `<button type="button" class="music-library-drag-handle" aria-label="Drag to reorder" title="Drag to reorder"><i data-lucide="grip-vertical" class="icon-sm" aria-hidden="true"></i></button>`;
            } else if (showEditChrome) {
                dragBlock = `<span class="music-library-drag-handle music-library-drag-handle--off" aria-hidden="true" title="Switch to &quot;Custom order&quot; and clear filters to drag"><i data-lucide="grip-vertical" class="icon-sm"></i></span>`;
            }
            const actionsHtml = showEditChrome
                ? `<div class="music-player-track-actions">
        <button type="button" class="music-player-track-tags" data-music-tags-edit="${t.id}" title="Edit tags" aria-label="Edit tags for ${escapeAttr(raw)}"><i data-lucide="tag" class="icon-sm" aria-hidden="true"></i></button>
      </div>`
                : "";
            const titleFull = t.title || "";
            const playLabel = escapeAttr(raw);
            const tagsCellBrowse =
                tags.length > 0
                    ? `<div class="music-library-tags-cell" aria-label="Tags">${tagsHtml}</div>`
                    : `<div class="music-library-tags-cell music-library-tags-cell--empty" aria-hidden="true"></div>`;
            const tagsCellEdit = `<div class="music-library-tags-cell" aria-label="Tags">${tagsHtml}</div>`;
            const mainBlock = showEditChrome
                ? `<div class="music-player-track-row-inner music-player-track-row-inner--thumb music-player-track-row-inner--edit">
      <button type="button" class="music-player-track-btn music-player-track-btn--thumb music-player-track-btn--thumb-only${active ? " is-active" : ""}" data-music-track-id="${t.id}" aria-current="${active ? "true" : "false"}" aria-label="Play ${playLabel}">
        <span class="music-player-track-thumb-with-transport">
          ${thumbHtml}
          <span class="music-player-track-now music-player-track-now--thumb" aria-hidden="true">
            <i data-lucide="play" class="icon-sm music-player-track-now-play"></i>
            <i data-lucide="pause" class="icon-sm music-player-track-now-pause"></i>
          </span>
        </span>
      </button>
      <div class="music-library-edit-col">
        <input type="text" class="music-library-title-field" data-music-title-id="${t.id}" data-music-title-initial="${escapeAttr(titleFull)}" value="${escapeAttr(titleFull)}" maxlength="240" spellcheck="true" aria-label="Title for ${playLabel}" />
      </div>
    </div>`
                : `<div class="music-player-track-row-inner music-player-track-row-inner--thumb">
      <button type="button" class="music-player-track-btn music-player-track-btn--thumb${active ? " is-active" : ""}" data-music-track-id="${t.id}" aria-current="${active ? "true" : "false"}" aria-label="Play ${playLabel}">
        <span class="music-player-track-thumb-with-transport">
          ${thumbHtml}
          <span class="music-player-track-now music-player-track-now--thumb" aria-hidden="true">
            <i data-lucide="play" class="icon-sm music-player-track-now-play"></i>
            <i data-lucide="pause" class="icon-sm music-player-track-now-pause"></i>
          </span>
        </span>
        <span class="music-library-track-text-col">
          <span class="music-player-queue-next-title">${escapeHtml(primary)}</span>
        </span>
      </button>
    </div>`;
            const dragCell = dragBlock;
            const checkCell = showEditChrome
                ? `<label class="music-library-row-check"><input type="checkbox" data-music-select="${t.id}" aria-label="Select ${escapeAttr(raw)}" /></label>`
                : "";
            const actionsCell = actionsHtml;
            const tagsCell = showEditChrome ? tagsCellEdit : tagsCellBrowse;
            return `<tr class="music-library-track-row music-player-track-row--thumb" data-music-row-id="${t.id}">
  <td class="music-lib-td music-lib-td--drag">${dragCell}</td>
  <td class="music-lib-td music-lib-td--check">${checkCell}</td>
  <td class="music-lib-td music-lib-td--main"><div class="music-player-track-row-main music-player-track-row-main--library">${mainBlock}</div></td>
  <td class="music-lib-td music-lib-td--tags">${tagsCell}</td>
  <td class="music-lib-td music-lib-td--actions">${actionsCell}</td>
</tr>`;
        })
        .join("");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: listEl });
    rebuildTagStrip();
    syncLibraryBulkBar();
    initLibrarySortable();
    syncLibraryEditUi();
    updateMiniBar();
}

async function loadTracks() {
    const resumeId =
        currentIndex >= 0 && tracks.length > 0 && tracks[currentIndex] ? tracks[currentIndex].id : null;
    try {
        const sortParam = encodeURIComponent(musicSortMode || "manual");
        const res = await fetch(`/music?sort=${sortParam}`, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const data = await res.json();
        tracks = Array.isArray(data) ? data : [];
    } catch {
        tracks = [];
        showToast("Could not load playlist", "error");
    }

    let idx = currentIndex;
    if (resumeId != null) {
        const ni = tracks.findIndex((x) => Number(x.id) === Number(resumeId));
        idx = ni >= 0 ? ni : -1;
    }
    if (tracks.length === 0) {
        idx = -1;
    } else if (idx >= tracks.length) {
        idx = tracks.length - 1;
    }

    currentIndex = idx;
    renderList();

    if (currentIndex >= 0 && tracks[currentIndex]) {
        setPlayerVideo(tracks[currentIndex].videoId);
    } else {
        setPlayerVideo("");
    }
    updateNavButtons();
    updateMiniBar();
}

const MUSIC_TITLE_MAX = 240;

/**
 * Resolve the video title via oEmbed in the browser. Server-side oEmbed often fails
 * behind TLS inspection / proxies; the browser can usually reach YouTube or noembed.
 */
async function fetchYoutubeTitleInBrowser(urlRaw) {
    const url = String(urlRaw || "").trim();
    if (!url) return null;
    const tryUrls = new Set([url]);
    const m = url.match(
        /(?:youtube\.com\/watch\?v=|youtube-nocookie\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube-nocookie\.com\/embed\/|youtube\.com\/shorts\/|youtube-nocookie\.com\/shorts\/)([\w-]{11})/
    );
    if (m) {
        const id = m[1];
        tryUrls.add(`https://www.youtube.com/watch?v=${id}`);
        tryUrls.add(`https://youtu.be/${id}`);
        tryUrls.add(`https://www.youtube.com/embed/${id}`);
        tryUrls.add(`https://www.youtube.com/shorts/${id}`);
    }
    for (const pageUrl of tryUrls) {
        try {
            const oep = `https://www.youtube.com/oembed?url=${encodeURIComponent(pageUrl)}&format=json`;
            const r = await fetch(oep);
            if (!r.ok) continue;
            const j = await r.json();
            const t = typeof j.title === "string" ? j.title.trim() : "";
            if (t) return t.slice(0, MUSIC_TITLE_MAX);
        } catch {
            /* try next */
        }
    }
    for (const pageUrl of tryUrls) {
        try {
            const r = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(pageUrl)}`);
            if (!r.ok) continue;
            const j = await r.json();
            if (j.error) continue;
            const t = typeof j.title === "string" ? j.title.trim() : "";
            if (t && !/^unknown$/i.test(t)) return t.slice(0, MUSIC_TITLE_MAX);
        } catch {
            /* try next */
        }
    }
    return null;
}

async function addTrack() {
    const url = urlInput?.value?.trim() || "";
    if (!url) {
        showToast("Paste a YouTube link first", "info");
        return;
    }
    if (addBtn) addBtn.disabled = true;
    try {
        let titleFromBrowser = null;
        try {
            titleFromBrowser = await fetchYoutubeTitleInBrowser(url);
        } catch {
            /* ignore */
        }
        const payload = { url };
        if (titleFromBrowser) payload.title = titleFromBrowser;
        const res = await fetch("/music/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not add track", "error");
            return;
        }
        if (urlInput) urlInput.value = "";
        await loadTracks();
        const idx = tracks.findIndex((x) => Number(x.id) === Number(data.id));
        if (idx >= 0) playAt(idx);
        showToast("Added to playlist", "success");
    } catch {
        showToast("Could not add track", "error");
    } finally {
        if (addBtn) addBtn.disabled = false;
    }
}

async function saveRenamedTitle(trackId, title) {
    try {
        const res = await fetch("/music/update-title", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: Number(trackId), title })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not save title", "error");
            return false;
        }
        const i = tracks.findIndex((x) => Number(x.id) === Number(trackId));
        if (i >= 0 && data.title) tracks[i].title = data.title;
        return true;
    } catch {
        showToast("Could not save title", "error");
        return false;
    }
}

async function commitMusicTitleField(inp, { revert }) {
    if (!listEl?.contains(inp)) return;
    const id = Number(inp.getAttribute("data-music-title-id"));
    if (!Number.isFinite(id)) return;
    const initial = inp.getAttribute("data-music-title-initial") ?? "";
    if (revert) {
        inp.value = initial;
        return;
    }
    const title = inp.value.trim();
    if (!title) {
        showToast("Title cannot be empty", "info");
        inp.value = initial;
        return;
    }
    if (title === initial.trim()) return;
    const ok = await saveRenamedTitle(id, title);
    if (!ok) {
        inp.value = initial;
        return;
    }
    const saved = tracks.find((x) => Number(x.id) === id)?.title ?? title;
    inp.setAttribute("data-music-title-initial", saved);
    inp.value = saved;
    updateMiniBar();
    updateMusicHero();
    syncTrackListSelectionOnly();
}

async function deleteBulkSelected() {
    if (!listEl) return;
    const ids = [...listEl.querySelectorAll("[data-music-select]:checked")]
        .map((el) => Number(el.getAttribute("data-music-select")))
        .filter((n) => Number.isFinite(n));
    if (ids.length === 0) return;
    if (!window.confirm(`Remove ${ids.length} track(s) from Library?`)) return;
    const prevCurrentId = currentIndex >= 0 && tracks[currentIndex] ? tracks[currentIndex].id : null;
    try {
        const res = await fetch("/music/delete-bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || "Could not delete tracks", "error");
            return;
        }
        await loadTracks();
        if (prevCurrentId != null) {
            const ni = tracks.findIndex((x) => Number(x.id) === Number(prevCurrentId));
            if (ni >= 0) playAt(ni);
            else if (tracks.length > 0) playAt(0);
            else playAt(-1);
        }
        showToast(`Removed ${data.deleted ?? ids.length} track(s)`, "success");
    } catch {
        showToast("Could not delete tracks", "error");
    }
}

export async function openMusicPlayer() {
    await closeDeskFiles();
    setPrimaryView("music");
    const sortSel = document.getElementById("musicLibrarySort");
    if (sortSel) musicSortMode = sortSel.value || "manual";
    await loadTracks();
    if (tracks.length > 0 && currentIndex < 0) {
        playAt(0);
    }
    if (typeof lucide !== "undefined") {
        const w = document.getElementById("musicPlayerWorkspace");
        if (w) lucide.createIcons({ node: w });
    }
    scheduleLayoutMusicEmbed();
    requestAnimationFrame(() => scheduleLayoutMusicEmbed());
    updateMiniBar();
    updateMusicHero();
}

export function closeMusicPlayer() {
    setPrimaryView("board");
}

export function initMusicPlayer() {
    window.addEventListener("kanban:music-view-visibility", () => {
        relocateMiniDock();
        scheduleLayoutMusicEmbed();
        updateMiniBar();
    });
    window.addEventListener("kanban:primary-view-changed", () => {
        relocateMiniDock();
        scheduleLayoutMusicEmbed();
        updateMiniBar();
    });

    listEl = document.getElementById("musicTrackList");
    urlInput = document.getElementById("musicUrlInput");
    addBtn = document.getElementById("musicAddBtn");
    iframeWrap = document.getElementById("musicPlayerIframeWrap");
    iframeEl = document.getElementById("musicPlayerIframe");
    prevBtn = document.getElementById("musicPrevBtn");
    nextBtn = document.getElementById("musicNextBtn");

    musicMiniDock = document.getElementById("musicMiniDock");
    musicMiniTitle = document.getElementById("musicMiniTitle");
    musicMiniPrevBtn = document.getElementById("musicMiniPrevBtn");
    musicMiniNextBtn = document.getElementById("musicMiniNextBtn");
    musicMiniPauseBtn = document.getElementById("musicMiniPauseBtn");
    musicMiniPlayBtn = document.getElementById("musicMiniPlayBtn");
    musicMiniExpandBtn = document.getElementById("musicMiniExpandBtn");

    const musicMain = document.querySelector(".music-player-main");
    if (musicMain && typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => scheduleLayoutMusicEmbed());
        ro.observe(musicMain);
    }
    const heroHost = document.getElementById("musicPlayerHero");
    if (heroHost && typeof ResizeObserver !== "undefined") {
        const ro2 = new ResizeObserver(() => scheduleLayoutMusicEmbed());
        ro2.observe(heroHost);
    }
    const onResizeLayout = () => {
        relocateMiniDock();
        scheduleLayoutMusicEmbed();
        requestAnimationFrame(() => syncMiniTitleMarquee());
    };
    window.addEventListener("resize", onResizeLayout);
    document.getElementById("sideNavToggle")?.addEventListener("click", () => {
        window.setTimeout(() => {
            relocateMiniDock();
            syncMiniTitleMarquee();
        }, 220);
    });

    relocateMiniDock();
    scheduleLayoutMusicEmbed();

    if (iframeWrap && iframeEl && !iframeEl.getAttribute("src")) {
        iframeWrap.classList.add("is-empty");
    }

    musicMiniPrevBtn?.addEventListener("click", () => {
        if (currentIndex > 0) playAt(currentIndex - 1);
    });
    musicMiniNextBtn?.addEventListener("click", () => {
        if (currentIndex >= 0 && currentIndex < tracks.length - 1) playAt(currentIndex + 1);
    });
    musicMiniPauseBtn?.addEventListener("click", () => {
        sendYoutubeCommand("pauseVideo");
        miniUserThinksPlaying = false;
        updateMiniBar();
    });
    musicMiniPlayBtn?.addEventListener("click", () => {
        sendYoutubeCommand("playVideo");
        miniUserThinksPlaying = true;
        updateMiniBar();
    });
    musicMiniExpandBtn?.addEventListener("click", () => void openMusicPlayer());

    document.getElementById("musicHeroPrevBtn")?.addEventListener("click", () => {
        if (currentIndex > 0) playAt(currentIndex - 1);
    });
    document.getElementById("musicHeroNextBtn")?.addEventListener("click", () => {
        if (currentIndex >= 0 && currentIndex < tracks.length - 1) playAt(currentIndex + 1);
    });
    document.getElementById("musicHeroPauseBtn")?.addEventListener("click", () => {
        sendYoutubeCommand("pauseVideo");
        miniUserThinksPlaying = false;
        updateMiniBar();
        updateMusicHero();
    });
    document.getElementById("musicHeroPlayBtn")?.addEventListener("click", () => {
        sendYoutubeCommand("playVideo");
        miniUserThinksPlaying = true;
        updateMiniBar();
        updateMusicHero();
    });

    const heroBar = document.getElementById("musicHeroProgressBar");
    if (heroBar instanceof HTMLElement) {
        const seekFromClientX = (clientX) => {
            const rect = heroBar.getBoundingClientRect();
            const ratio = rect.width ? (clientX - rect.left) / rect.width : 0;
            seekHeroFromRatio(Math.min(1, Math.max(0, ratio)));
        };
        heroBar.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            seekFromClientX(e.clientX);
            const move = (ev) => seekFromClientX(ev.clientX);
            const up = () => {
                window.removeEventListener("pointermove", move);
                window.removeEventListener("pointerup", up);
            };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up, { once: true });
        });
        heroBar.addEventListener("keydown", (e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const step = e.key === "ArrowRight" ? 5 : -5;
            if (!ytPlayer || typeof ytPlayer.getCurrentTime !== "function" || typeof ytPlayer.seekTo !== "function") {
                return;
            }
            try {
                const cur = ytPlayer.getCurrentTime() ?? 0;
                ytPlayer.seekTo(Math.max(0, cur + step), true);
                updateHeroProgressUi();
            } catch {
                /* ignore */
            }
        });
    }

    document.getElementById("musicPlayerBtn")?.addEventListener("click", () => void openMusicPlayer());
    document.getElementById("musicPlayerMobileBtn")?.addEventListener("click", () => void openMusicPlayer());
    document.getElementById("musicBreadcrumbBoard")?.addEventListener("click", () => closeMusicPlayer());

    bindMusicVolumeControls();

    const musicWs = document.getElementById("musicPlayerWorkspace");
    musicWs?.addEventListener("click", (e) => {
        const w = musicWs;
        if (!w) return;

        const chip = e.target.closest("[data-music-tag-filter]");
        if (chip instanceof HTMLButtonElement && chip.closest("#musicLibraryTagStrip") && w.contains(chip)) {
            e.preventDefault();
            libraryTagFilter = chip.getAttribute("data-music-tag-filter") || "";
            renderList();
            return;
        }

        const tagEdit = e.target.closest("[data-music-tags-edit]");
        if (tagEdit && listEl?.contains(tagEdit)) {
            if (!libraryEditMode) return;
            e.preventDefault();
            const id = Number(tagEdit.getAttribute("data-music-tags-edit"));
            if (!Number.isFinite(id)) return;
            void openMusicTagsModal(id, tagEdit instanceof HTMLElement ? tagEdit : null);
            return;
        }

        const playBtn = e.target.closest("[data-music-track-id]");
        if (
            playBtn instanceof HTMLButtonElement &&
            listEl?.contains(playBtn) &&
            playBtn.classList.contains("music-player-track-btn--thumb")
        ) {
            e.preventDefault();
            playTrackById(Number(playBtn.getAttribute("data-music-track-id")));
            return;
        }

        const qBtn = e.target.closest("[data-music-queue-index]");
        if (qBtn instanceof HTMLButtonElement && w.contains(qBtn)) {
            const raw = qBtn.getAttribute("data-music-queue-index");
            const idx = raw != null ? parseInt(raw, 10) : NaN;
            if (!Number.isFinite(idx)) return;
            e.preventDefault();
            playAt(idx);
        }
    });

    addBtn?.addEventListener("click", (e) => {
        e.preventDefault();
        void addTrack();
    });
    document.getElementById("musicAddForm")?.addEventListener("submit", (e) => {
        e.preventDefault();
        void addTrack();
    });

    prevBtn?.addEventListener("click", () => {
        if (currentIndex > 0) playAt(currentIndex - 1);
    });
    nextBtn?.addEventListener("click", () => {
        if (currentIndex >= 0 && currentIndex < tracks.length - 1) playAt(currentIndex + 1);
    });

    listEl?.addEventListener("keydown", (e) => {
        const inp = e.target;
        if (!(inp instanceof HTMLInputElement) || !inp.hasAttribute("data-music-title-id") || !listEl.contains(inp)) {
            return;
        }
        if (e.key === "Enter") {
            e.preventDefault();
            void commitMusicTitleField(inp, { revert: false });
            inp.blur();
        } else if (e.key === "Escape") {
            e.preventDefault();
            void commitMusicTitleField(inp, { revert: true });
            inp.blur();
        }
    });

    listEl?.addEventListener(
        "focusout",
        (e) => {
            const t = e.target;
            if (!(t instanceof HTMLInputElement) || !t.hasAttribute("data-music-title-id") || !listEl.contains(t)) {
                return;
            }
            void commitMusicTitleField(t, { revert: false });
        },
        true
    );

    listEl?.addEventListener("change", (e) => {
        const t = e.target;
        if (!(t instanceof HTMLInputElement) || !t.hasAttribute("data-music-select")) return;
        syncLibraryBulkBar();
    });

    const musicLibFilter = document.getElementById("musicLibraryFilter");
    let filterDebounce = 0;
    musicLibFilter?.addEventListener("input", () => {
        window.clearTimeout(filterDebounce);
        filterDebounce = window.setTimeout(() => {
            libraryFilterText = musicLibFilter.value || "";
            renderList();
        }, 200);
    });

    const sortSel = document.getElementById("musicLibrarySort");
    try {
        const s = localStorage.getItem(MUSIC_SORT_LS);
        if (s && sortSel && [...sortSel.options].some((o) => o.value === s)) sortSel.value = s;
    } catch {
        /* ignore */
    }
    musicSortMode = sortSel?.value || "manual";
    sortSel?.addEventListener("change", () => {
        musicSortMode = sortSel.value || "manual";
        try {
            localStorage.setItem(MUSIC_SORT_LS, musicSortMode);
        } catch {
            /* ignore */
        }
        void loadTracks();
    });

    try {
        libraryEditMode = localStorage.getItem(MUSIC_LIBRARY_EDIT_LS) === "1";
    } catch {
        libraryEditMode = false;
    }
    syncLibraryEditUi();

    document.getElementById("musicLibraryEditToggle")?.addEventListener("click", () => {
        void (async () => {
            if (libraryEditMode && listEl) {
                const fields = [...listEl.querySelectorAll("[data-music-title-id]")];
                for (const el of fields) {
                    if (el instanceof HTMLInputElement) await commitMusicTitleField(el, { revert: false });
                }
            }
            libraryEditMode = !libraryEditMode;
            try {
                localStorage.setItem(MUSIC_LIBRARY_EDIT_LS, libraryEditMode ? "1" : "0");
            } catch {
                /* ignore */
            }
            renderList();
        })();
    });

    document.getElementById("musicBulkDeleteBtn")?.addEventListener("click", () => void deleteBulkSelected());
    document.getElementById("musicSelectAllRows")?.addEventListener("change", (e) => {
        const el = e.target;
        if (!(el instanceof HTMLInputElement)) return;
        const on = el.checked;
        listEl?.querySelectorAll("[data-music-select]").forEach((box) => {
            if (box instanceof HTMLInputElement) box.checked = on;
        });
        syncLibraryBulkBar();
    });

    if (document.body.dataset.primaryView === "music") {
        musicSortMode = sortSel?.value || "manual";
        void loadTracks().then(() => {
            if (tracks.length > 0 && currentIndex < 0) playAt(0);
            if (typeof lucide !== "undefined") {
                const w = document.getElementById("musicPlayerWorkspace");
                if (w) lucide.createIcons({ node: w });
            }
            scheduleLayoutMusicEmbed();
            requestAnimationFrame(() => scheduleLayoutMusicEmbed());
        });
    }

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

    const musicOfflineBanner = document.getElementById("musicOfflineBanner");
    function syncMusicOfflineBanner() {
        if (!musicOfflineBanner) return;
        const onMusic = document.body.dataset.primaryView === "music";
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        musicOfflineBanner.hidden = !(onMusic && offline);
        if (!musicOfflineBanner.hidden && typeof lucide !== "undefined") {
            lucide.createIcons({ node: musicOfflineBanner });
        }
    }
    window.addEventListener("online", syncMusicOfflineBanner);
    window.addEventListener("offline", syncMusicOfflineBanner);
    window.addEventListener("kanban:primary-view-changed", syncMusicOfflineBanner);
    syncMusicOfflineBanner();

    setupMusicMediaSession();
    syncMusicMediaSessionMetadata();
    updateMiniBar();
}

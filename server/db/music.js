/** Music tracks and tag catalog. */
const {
    loadWorkbook,
    saveWorkbook,
    getSheet,
    setSheet,
    nextId
} = require('./workbook');

/** Parse YouTube watch / short / embed URLs to an 11-character video id, or null. */
function extractYoutubeVideoId(input) {
    const raw = String(input ?? "").trim();
    if (!raw) return null;
    if (/^[\w-]{11}$/.test(raw)) return raw;
    try {
        const u = new URL(raw);
        const host = u.hostname.replace(/^www\./, "");
        if (host === "youtu.be") {
            const id = u.pathname.replace(/^\//, "").split("/")[0];
            return /^[\w-]{11}$/.test(id) ? id : null;
        }
        if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
            if (u.pathname.startsWith("/watch")) {
                const v = u.searchParams.get("v");
                return v && /^[\w-]{11}$/.test(v) ? v : null;
            }
            if (u.pathname.startsWith("/embed/")) {
                const id = u.pathname.slice(7).split("/")[0];
                return /^[\w-]{11}$/.test(id) ? id : null;
            }
            if (u.pathname.startsWith("/shorts/")) {
                const id = u.pathname.slice(8).split("/")[0];
                return /^[\w-]{11}$/.test(id) ? id : null;
            }
        }
    } catch {
        /* ignore */
    }
    const m = raw.match(
        /(?:youtube\.com\/watch\?v=|youtube-nocookie\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube-nocookie\.com\/embed\/|youtube\.com\/shorts\/|youtube-nocookie\.com\/shorts\/)([\w-]{11})/
    );
    return m ? m[1] : null;
}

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

/** One catalog label: first segment if comma-separated, trimmed, max 48 chars (matches track tag rules). */
function normalizeMusicCatalogTagName(raw) {
    const parts = String(raw ?? "")
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    if (parts.length === 0) return "";
    return parts[0].slice(0, 48);
}

const MUSIC_TAG_CATALOG_MAX = 400;

const musicTagCatalogOps = {
    getAll() {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "MusicTagCatalog");
        const out = [];
        const seen = new Set();
        for (const r of rows) {
            const t = normalizeMusicCatalogTagName(r.Name ?? r.name ?? r.Tag ?? r.tag);
            if (!t) continue;
            const key = t.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(t);
        }
        out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
        return out;
    },
    add(raw) {
        const t = normalizeMusicCatalogTagName(raw);
        if (!t) return { error: "empty" };
        const wb = loadWorkbook();
        const rows = [...getSheet(wb, "MusicTagCatalog")];
        if (rows.length >= MUSIC_TAG_CATALOG_MAX) return { error: "limit" };
        const existing = new Set(
            rows
                .map((r) => normalizeMusicCatalogTagName(r.Name ?? r.name ?? r.Tag ?? r.tag))
                .filter(Boolean)
                .map((x) => x.toLowerCase())
        );
        if (existing.has(t.toLowerCase())) return { error: "duplicate" };
        rows.push({ Name: t });
        setSheet(wb, "MusicTagCatalog", rows);
        saveWorkbook(wb);
        return { ok: true, tag: t };
    },
    remove(raw) {
        const want = normalizeMusicCatalogTagName(raw).toLowerCase();
        if (!want) return { error: "empty" };
        const wb = loadWorkbook();
        const rows = [...getSheet(wb, "MusicTagCatalog")];
        const next = rows.filter(
            (r) => normalizeMusicCatalogTagName(r.Name ?? r.name ?? r.Tag ?? r.tag).toLowerCase() !== want
        );
        if (next.length === rows.length) return { error: "not_found" };
        setSheet(wb, "MusicTagCatalog", next);
        saveWorkbook(wb);
        return { ok: true };
    }
};

function compactMusicSortOrder(rows) {
    rows.forEach((r, i) => {
        r.SortOrder = i;
    });
}

// --- Saved YouTube links (playlist in workbook) ---
const musicOps = {
    getAll() {
        const wb = loadWorkbook();
        const rows = [...getSheet(wb, "MusicTracks")];
        let changed = false;
        for (const r of rows) {
            if (r.Tags == null && r.tags == null) {
                r.Tags = "";
                changed = true;
            } else if (r.Tags == null && r.tags != null) {
                r.Tags = String(r.tags);
                changed = true;
            }
            if (r.SortOrder == null && r.sortOrder == null) {
                changed = true;
            }
        }
        if (changed) {
            rows.sort((a, b) => new Date(b.CreatedAt || 0) - new Date(a.CreatedAt || 0));
            compactMusicSortOrder(rows);
            setSheet(wb, "MusicTracks", rows);
            saveWorkbook(wb);
        }
        return rows;
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID ?? r.id) === n) || null;
    },
    create({ url, videoId, title, tags }) {
        const wb = loadWorkbook();
        const rows = [...getSheet(wb, "MusicTracks")];
        const vid = String(videoId || "").trim();
        if (!vid || !/^[\w-]{11}$/.test(vid)) return { error: "invalid_video_id" };
        if (rows.some((r) => String(r.VideoId ?? r.videoId ?? "") === vid)) return { error: "duplicate" };
        rows.sort((a, b) => Number(a.SortOrder ?? 0) - Number(b.SortOrder ?? 0));
        const id = nextId(rows);
        const now = new Date().toISOString();
        rows.unshift({
            ID: id,
            Url: String(url || "").trim(),
            VideoId: vid,
            Title: String(title || "YouTube video").trim() || "YouTube video",
            CreatedAt: now,
            Tags: normalizeMusicTagsString(tags),
            SortOrder: 0
        });
        compactMusicSortOrder(rows);
        setSheet(wb, "MusicTracks", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return { changes: 0 };
        const wb = loadWorkbook();
        const rows = [...getSheet(wb, "MusicTracks")];
        const next = rows.filter((r) => Number(r.ID ?? r.id) !== n);
        if (next.length === rows.length) return { changes: 0 };
        next.sort((a, b) => Number(a.SortOrder ?? 0) - Number(b.SortOrder ?? 0));
        compactMusicSortOrder(next);
        setSheet(wb, "MusicTracks", next);
        saveWorkbook(wb);
        return { changes: 1 };
    },
    deleteMany(ids) {
        const want = new Set(
            (Array.isArray(ids) ? ids : [])
                .map((x) => Number(x))
                .filter((n) => Number.isFinite(n))
        );
        if (want.size === 0) return { changes: 0 };
        const wb = loadWorkbook();
        const rows = [...getSheet(wb, "MusicTracks")];
        const next = rows.filter((r) => !want.has(Number(r.ID ?? r.id)));
        const removed = rows.length - next.length;
        if (removed === 0) return { changes: 0 };
        next.sort((a, b) => Number(a.SortOrder ?? 0) - Number(b.SortOrder ?? 0));
        compactMusicSortOrder(next);
        setSheet(wb, "MusicTracks", next);
        saveWorkbook(wb);
        return { changes: removed };
    },
    setOrder(orderedIds) {
        const order = (Array.isArray(orderedIds) ? orderedIds : []).map((x) => Number(x)).filter((n) => Number.isFinite(n));
        const wb = loadWorkbook();
        const rows = [...getSheet(wb, "MusicTracks")];
        if (order.length !== rows.length) return { error: "bad_order" };
        const byId = new Map(rows.map((r) => [Number(r.ID ?? r.id), r]));
        const seen = new Set();
        const next = [];
        for (const id of order) {
            const r = byId.get(id);
            if (!r || seen.has(id)) return { error: "bad_order" };
            seen.add(id);
            next.push(r);
        }
        compactMusicSortOrder(next);
        setSheet(wb, "MusicTracks", next);
        saveWorkbook(wb);
        return { ok: true };
    },
    updateTitle(id, title) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "MusicTracks");
        const idx = rows.findIndex((r) => Number(r.ID ?? r.id) === n);
        if (idx === -1) return null;
        const nextTitle = String(title ?? "").trim();
        if (nextTitle) rows[idx].Title = nextTitle;
        setSheet(wb, "MusicTracks", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    updateTags(id, tags) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "MusicTracks");
        const idx = rows.findIndex((r) => Number(r.ID ?? r.id) === n);
        if (idx === -1) return null;
        rows[idx].Tags = normalizeMusicTagsString(tags);
        setSheet(wb, "MusicTracks", rows);
        saveWorkbook(wb);
        return rows[idx];
    }
};

module.exports = {
    extractYoutubeVideoId,
    musicTagCatalogOps,
    musicOps
};

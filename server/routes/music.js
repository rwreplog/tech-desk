/** Music library (saved YouTube tracks) and tag catalog. */
const express = require("express");
const { musicOps, musicTagCatalogOps, extractYoutubeVideoId, withUndo } = require("../db");

const router = express.Router();

function musicRowTitle(row) {
    const t = row.Title ?? row.title ?? row.TITLE;
    if (t != null && String(t).trim()) return String(t).trim();
    return "";
}

function musicRowUrl(row) {
    const u = row.Url ?? row.url ?? row.URL;
    return u != null ? String(u).trim() : "";
}

function musicRowVideoId(row) {
    const v = row.VideoId ?? row.videoId ?? row.VIDEOID;
    return v != null ? String(v).trim() : "";
}

function musicRowTags(row) {
    const t = row.Tags ?? row.tags ?? row.TAGS;
    return t != null ? String(t).trim() : "";
}

function musicRowSortOrder(row) {
    const s = row.SortOrder ?? row.sortOrder;
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
}

function musicTrackToJson(row) {
    const rowId = row.ID ?? row.id;
    if (!row || rowId == null) return null;
    const videoId = musicRowVideoId(row);
    let title = musicRowTitle(row);
    if (!title) title = "YouTube video";
    return {
        id: rowId,
        url: musicRowUrl(row),
        videoId,
        title,
        createdAt: row.CreatedAt || row.createdAt || "",
        tags: musicRowTags(row),
        sortOrder: musicRowSortOrder(row)
    };
}

function sortMusicJsonList(list, mode) {
    const out = [...list];
    const m = String(mode || "manual").toLowerCase();
    if (m === "added-desc") {
        out.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    } else if (m === "added-asc") {
        out.sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
    } else if (m === "title-asc") {
        out.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base" }));
    } else {
        out.sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0));
    }
    return out;
}

const YOUTUBE_OEMBED_HEADERS = {
    "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "application/json",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: "https://www.youtube.com/"
};

function oEmbedFetchOpts() {
    const signal =
        typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(12000) : undefined;
    return { headers: YOUTUBE_OEMBED_HEADERS, signal };
}

function pickTitleFromJson(j) {
    if (!j || typeof j !== "object") return null;
    const t = j.title;
    if (typeof t !== "string") return null;
    const s = t.trim();
    if (!s || /^unknown$/i.test(s)) return null;
    return s;
}

/** YouTube oEmbed (and noembed fallback) — no API key; used when saving a new Library track. */
async function fetchYoutubeOEmbedTitle(videoId, originalUrl) {
    const tryUrls = [];
    const push = (u) => {
        if (u && !tryUrls.includes(u)) tryUrls.push(u);
    };
    const trimmed = originalUrl != null ? String(originalUrl).trim() : "";
    if (trimmed) push(trimmed);
    push(`https://www.youtube.com/watch?v=${videoId}`);
    push(`https://youtu.be/${videoId}`);
    push(`https://www.youtube.com/shorts/${videoId}`);
    push(`https://www.youtube.com/embed/${videoId}`);
    push(`https://m.youtube.com/watch?v=${videoId}`);
    push(`https://music.youtube.com/watch?v=${videoId}`);

    const opts = oEmbedFetchOpts();
    for (const pageUrl of tryUrls) {
        try {
            const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(pageUrl)}&format=json`;
            const r = await fetch(oembed, opts);
            if (!r.ok) continue;
            const j = await r.json();
            const title = pickTitleFromJson(j);
            if (title) return title;
        } catch {
            /* try next URL */
        }
    }

    /* Public proxy — helps when direct YouTube oEmbed is blocked or flaky from the server. */
    for (const pageUrl of tryUrls) {
        try {
            const u = `https://noembed.com/embed?url=${encodeURIComponent(pageUrl)}`;
            const r = await fetch(u, opts);
            if (!r.ok) continue;
            const j = await r.json();
            if (j.error) continue;
            const title = pickTitleFromJson(j);
            if (title) return title;
        } catch {
            /* try next URL */
        }
    }
    return null;
}

router.get("/music", (req, res) => {
    const rows = musicOps.getAll();
    const list = [...rows].map((row) => musicTrackToJson(row)).filter(Boolean);
    const sort = req.query?.sort != null ? String(req.query.sort) : "manual";
    res.json(sortMusicJsonList(list, sort));
});

function sanitizeMusicTrackTitleFromClient(raw) {
    if (raw == null) return "";
    const s = String(raw)
        // eslint-disable-next-line no-control-regex -- stripping control characters is the point
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    return s.slice(0, 240);
}

router.post("/music/create", async (req, res) => {
    const urlRaw = req.body?.url;
    const url = urlRaw != null ? String(urlRaw).trim() : "";
    if (!url) {
        return res.status(400).json({ error: "Missing url" });
    }
    const videoId = extractYoutubeVideoId(url);
    if (!videoId) {
        return res.status(400).json({ error: "Not a valid YouTube URL" });
    }
    const fromClient = sanitizeMusicTrackTitleFromClient(req.body?.title);
    let title = fromClient || null;
    if (!title) {
        const resolved = await fetchYoutubeOEmbedTitle(videoId, url);
        title = resolved || "YouTube video";
    }
    const tagsRaw = req.body?.tags;
    const result = musicOps.create({ url, videoId, title, tags: tagsRaw });
    if (result.error === "duplicate") {
        return res.status(409).json({ error: "That video is already in your list" });
    }
    if (result.error === "invalid_video_id") {
        return res.status(400).json({ error: "Invalid video id" });
    }
    const row = musicOps.getById(result.lastInsertRowid);
    res.json(musicTrackToJson(row));
});

router.post("/music/delete", (req, res) => {
    const { id } = req.body;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const r = musicOps.delete(id);
    if (!r.changes) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json({ success: true });
});

router.post("/music/update-title", (req, res) => {
    const id = req.body?.id;
    const titleRaw = req.body?.title;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const title = titleRaw != null ? String(titleRaw).trim() : "";
    if (!title) {
        return res.status(400).json({ error: "Title cannot be empty" });
    }
    const row = musicOps.getById(id);
    if (!row) {
        return res.status(404).json({ error: "Not found" });
    }
    const updated = musicOps.updateTitle(id, title);
    if (!updated) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json(musicTrackToJson(updated));
});

router.post("/music/update-tags", (req, res) => {
    const id = req.body?.id;
    const tagsRaw = req.body?.tags;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const row = musicOps.getById(id);
    if (!row) {
        return res.status(404).json({ error: "Not found" });
    }
    const updated = musicOps.updateTags(id, tagsRaw != null ? String(tagsRaw) : "");
    if (!updated) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json(musicTrackToJson(updated));
});

router.get("/music/tag-catalog", (req, res) => {
    res.json({ tags: musicTagCatalogOps.getAll() });
});

router.post("/music/tag-catalog", (req, res) => {
    const tagRaw = req.body?.tag != null ? req.body.tag : req.body?.name;
    const result = musicTagCatalogOps.add(tagRaw != null ? String(tagRaw) : "");
    if (result.error === "empty") {
        return res.status(400).json({ error: "Tag cannot be empty" });
    }
    if (result.error === "duplicate") {
        return res.status(409).json({ error: "That tag is already in your list" });
    }
    if (result.error === "limit") {
        return res.status(400).json({ error: "Tag list is full" });
    }
    res.json({ tags: musicTagCatalogOps.getAll() });
});

router.post("/music/tag-catalog/remove", (req, res) => {
    const tagRaw = req.body?.tag != null ? req.body.tag : req.body?.name;
    const result = musicTagCatalogOps.remove(tagRaw != null ? String(tagRaw) : "");
    if (result.error === "empty") {
        return res.status(400).json({ error: "Missing tag" });
    }
    if (result.error === "not_found") {
        return res.status(404).json({ error: "Not found" });
    }
    res.json({ tags: musicTagCatalogOps.getAll() });
});

router.post("/music/reorder", (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: "Missing ids" });
    }
    const result = musicOps.setOrder(ids);
    if (result.error) {
        return res.status(400).json({ error: "Invalid order" });
    }
    res.json({ success: true });
});

router.post("/music/delete-bulk", (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: "Missing ids" });
    }
    const { result, undo } = withUndo("MusicTracks", () => musicOps.deleteMany(ids));
    if (!result.changes) {
        return res.status(404).json({ error: "Nothing deleted" });
    }
    res.json({ success: true, deleted: result.changes, undo });
});

module.exports = router;

/** Track titles, tags and times as text: no DOM and no player state. */

export function formatMusicTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, "0")}`;
}

export function splitTrackDisplayTitle(raw) {
    const t = (raw || "").trim() || "YouTube video";
    const m = t.match(/^(.+?)\s*[–—|]\s*(.+)$/);
    if (m) return { primary: m[1].trim(), secondary: m[2].trim() };
    const m2 = t.match(/^(.+?)\s+-\s+(.+)$/);
    if (m2) return { primary: m2[1].trim(), secondary: m2[2].trim() };
    return { primary: t, secondary: "" };
}

export function parseTagsFromTrack(t) {
    const raw = t.tags != null ? String(t.tags) : "";
    return raw
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
}

/** Matches server `db.js` normalizeMusicTagsString — use before save and for preview. */
export function normalizeMusicTagsString(raw) {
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
export function tagsFromNormalizedString(norm) {
    const n = String(norm ?? "").trim();
    if (!n) return [];
    return n.split(", ").filter(Boolean);
}

const MUSIC_TITLE_MAX = 240;

/**
 * Resolve the video title via oEmbed in the browser. Server-side oEmbed often fails
 * behind TLS inspection / proxies; the browser can usually reach YouTube or noembed.
 */
export async function fetchYoutubeTitleInBrowser(urlRaw) {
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

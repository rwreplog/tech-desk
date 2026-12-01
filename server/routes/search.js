/** One search across cards (including archived), Notebook notes and saved links, for the command palette. */
const express = require("express");
const { cardOps, deskFileOps, savedLinkOps } = require("../db");
const { normalizeCardStatus } = require("../lib/cards");

const router = express.Router();
const PER_KIND = 8;

/** Plain-text excerpt around the first match. */
function snippet(text, q) {
    const flat = String(text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const i = flat.toLowerCase().indexOf(q);
    if (i === -1) return flat.slice(0, 90);
    const from = Math.max(0, i - 30);
    return (from > 0 ? "…" : "") + flat.slice(from, from + 90) + (from + 90 < flat.length ? "…" : "");
}

/** Title hits rank above body hits; ties keep the most recent first. */
function rank(items, q, titleOf, bodyOf, recencyOf) {
    return items
        .map((it) => {
            const t = String(titleOf(it) || "").toLowerCase();
            const inTitle = t.includes(q);
            const inBody = !inTitle && String(bodyOf(it) || "").toLowerCase().includes(q);
            if (!inTitle && !inBody) return null;
            return { it, score: (t.startsWith(q) ? 3 : inTitle ? 2 : 1), at: String(recencyOf(it) || "") };
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score || b.at.localeCompare(a.at))
        .slice(0, PER_KIND);
}

router.get("/search", (req, res) => {
    const q = String(req.query.q || "").trim().toLowerCase().slice(0, 100);
    if (q.length < 2) return res.json({ cards: [], notes: [], links: [] });

    const cards = rank(
        cardOps.getAll(),
        q,
        (r) => r.Title,
        (r) => [r.Description, r.Notes, r.Labels, r.Links].join(" "),
        (r) => r.CompletedAt || r.CreatedAt
    ).map(({ it }) => ({
        id: Number(it.ID),
        title: String(it.Title || ""),
        status: normalizeCardStatus(it.Status),
        excerpt: snippet([it.Description, it.Notes].join(" "), q)
    }));

    const notes = rank(
        deskFileOps.getAll(),
        q,
        (r) => r.Title,
        (r) => r.Body,
        (r) => r.UpdatedAt
    ).map(({ it }) => ({
        id: Number(it.ID),
        title: String(it.Title || ""),
        folder: String(it.Folder || ""),
        excerpt: snippet(it.Body, q)
    }));

    const links = rank(
        savedLinkOps.getAll(),
        q,
        (r) => r.Title,
        (r) => [r.Url, r.Notes, r.Tags].join(" "),
        (r) => r.CreatedAt
    ).map(({ it }) => ({
        id: Number(it.ID),
        title: String(it.Title || it.Url || ""),
        url: String(it.Url || "")
    }));

    res.json({ cards, notes, links });
});

module.exports = router;

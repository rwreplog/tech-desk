/**
 * One search across cards (including archived), Notebook notes, saved links, calendar events and people,
 * for the command palette. Each query word must match a word in the item: exactly, as a prefix, as a
 * substring, or within a small edit distance (1 typo for 4+ letters, 2 for 8+).
 */
const express = require("express");
const { cardOps, deskFileOps, savedLinkOps, calendarEventOps, calendarTeamOps } = require("../db");
const { normalizeCardStatus } = require("../lib/cards");

const router = express.Router();
const PER_KIND = 8;

/** Plain-text excerpt around the first match. */
function snippet(text, q) {
    const flat = String(text || "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const i = flat.toLowerCase().indexOf(q);
    if (i === -1) return flat.slice(0, 90);
    const from = Math.max(0, i - 30);
    return (from > 0 ? "…" : "") + flat.slice(from, from + 90) + (from + 90 < flat.length ? "…" : "");
}

/** Optimal-string-alignment distance, giving up once it exceeds `max`. */
function editDistance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const prev2 = new Array(b.length + 1).fill(0);
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        let rowMin = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
            cur[j] = v;
            rowMin = Math.min(rowMin, v);
        }
        if (rowMin > max) return max + 1;
        prev2.splice(0, prev2.length, ...prev);
        prev = cur;
    }
    return prev[b.length];
}

const words = (text) =>
    String(text || "")
        .toLowerCase()
        .replace(/<[^>]+>/g, " ")
        .match(/[\p{L}\p{N}]+/gu) || [];

/** 0 = no match; higher is better. */
function wordScore(qw, textWords, text) {
    let best = 0;
    for (const w of textWords) {
        if (w === qw) return 4;
        if (w.startsWith(qw)) best = Math.max(best, 3);
        else if (qw.length >= 3 && w.includes(qw)) best = Math.max(best, 2);
        else if (qw.length >= 4) {
            const max = qw.length >= 8 ? 2 : 1;
            // compare against the word's same-length prefix too, so "meetng" finds "meetings"
            const d = Math.min(editDistance(qw, w, max), editDistance(qw, w.slice(0, qw.length + 1), max));
            if (d <= max) best = Math.max(best, 1);
        }
    }
    if (!best && text.includes(qw)) best = 2; // punctuation-spanning substrings ("v2.2")
    return best;
}

function matchScore(query, text) {
    const qws = words(query);
    if (!qws.length) return 0;
    const lower = String(text || "").toLowerCase();
    const tws = words(lower);
    let total = 0;
    for (const qw of qws) {
        const sc = wordScore(qw, tws, lower);
        if (!sc) return 0;
        total += sc;
    }
    return total;
}

/** Title matches rank above body matches; ties keep the most recent first. */
function rank(items, q, titleOf, bodyOf, recencyOf) {
    return items
        .map((it) => {
            const t = matchScore(q, titleOf(it));
            const score = t ? 100 + t * 10 : matchScore(q, `${titleOf(it) || ""} ${bodyOf(it) || ""}`);
            if (!score) return null;
            return { it, score, at: String(recencyOf(it) || "") };
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score || b.at.localeCompare(a.at))
        .slice(0, PER_KIND);
}

router.get("/search", (req, res) => {
    const q = String(req.query.q || "")
        .trim()
        .toLowerCase()
        .slice(0, 100);
    if (q.length < 2) return res.json({ cards: [], notes: [], links: [], events: [], people: [] });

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

    const events = rank(
        calendarEventOps.getAll(),
        q,
        (r) => r.Title || r.PersonName,
        (r) => [r.PersonName, r.EventType, r.Notes].join(" "),
        (r) => r.StartDate
    ).map(({ it }) => ({
        id: Number(it.ID),
        title:
            String(it.EventType) === "pto" && it.PersonName
                ? `${it.PersonName} — PTO`
                : String(it.Title || it.PersonName || "Event"),
        type: String(it.EventType || "event"),
        startDate: String(it.StartDate || ""),
        endDate: String(it.EndDate || it.StartDate || "")
    }));

    const people = rank(
        calendarTeamOps.getAll(),
        q,
        (r) => r.Name,
        (r) => [r.Role, r.Notes].join(" "),
        () => ""
    ).map(({ it }) => ({ id: Number(it.ID), name: String(it.Name || ""), role: String(it.Role || "") }));

    res.json({ cards, notes, links, events, people });
});

module.exports = router;

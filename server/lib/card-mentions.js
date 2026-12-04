"use strict";
/**
 * Which cards notes link to ([text](card:ID)): card ID → number of notes. The board shows a small
 * note mark on those cards; Edit card → Linked notes lists the notes (GET /card-mentions).
 */
const { deskFileOps } = require("../db");

const CARD_LINK = /\]\(card:(?:\/\/)?(\d+)\)/g;

/** @returns {Map<number, number>} */
function noteMentionCounts() {
    const counts = new Map();
    for (const row of deskFileOps.getAll()) {
        const ids = new Set();
        for (const m of String(row.Body || "").matchAll(CARD_LINK)) ids.add(Number(m[1]));
        for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
    }
    return counts;
}

module.exports = { noteMentionCounts };

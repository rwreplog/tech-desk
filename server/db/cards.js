/** Cards table. */
const { loadStore, saveStore, getRows, setRows, nextId } = require("./store");

function mergeCardLinkFields(linksField, ahaLink) {
    const seen = new Set();
    const urls = [];
    const add = (raw) => {
        const u = String(raw ?? "").trim();
        if (!u || seen.has(u)) return;
        seen.add(u);
        urls.push(u);
    };
    add(ahaLink);
    if (linksField) {
        String(linksField)
            .split("|")
            .forEach((part) => add(part));
    }
    return urls.join("|");
}

// --- Card Operations ---
function buildCardRow(id, card) {
    const pinned = card.pinned !== undefined ? (card.pinned ? 1 : 0) : 0;
    const isBlocker = card.is_blocker !== undefined ? (card.is_blocker ? 1 : 0) : 0;
    const completedAt = card.completed_at !== undefined ? String(card.completed_at || "") : "";
    const snoozeUntil = card.snooze_until !== undefined ? String(card.snooze_until || "") : "";
    const isParked = card.is_parked !== undefined ? (card.is_parked ? 1 : 0) : 0;
    const parkedAt = card.parked_at !== undefined ? String(card.parked_at || "") : "";
    const parkedMsAccum = card.parked_ms_accum !== undefined ? Math.max(0, Math.floor(Number(card.parked_ms_accum) || 0)) : 0;
    const mergedLinks = mergeCardLinkFields(card.links || "", card.aha_link || "");
    return {
        ID: id,
        Title: card.title,
        Description: card.description,
        Status: card.status,
        Priority: card.priority,
        DueDate: card.due_date,
        AhaLink: "",
        Notes: card.notes,
        Tags: card.tags,
        Subtasks: card.subtasks,
        Pinned: pinned,
        IsBlocker: isBlocker,
        TimeTracked: 0,
        Labels: card.labels || "",
        Links: mergedLinks,
        CreatedAt: card.created_at,
        CompletedAt: completedAt,
        SnoozeUntil: snoozeUntil,
        IsParked: isParked,
        ParkedAt: parkedAt,
        ParkedMsAccum: parkedMsAccum,
        AutoArchived: 0,
        StatusEnteredAt: card.status_entered_at || card.created_at || new Date().toISOString()
    };
}

const cardOps = {
    getAll() {
        const store = loadStore();
        return getRows(store, "Cards");
    },
    getByTitle(title) {
        return this.getAll().find((c) => c.Title === title) || null;
    },
    getById(id) {
        return this.getAll().find((c) => c.ID === id) || null;
    },
    /** Inserts many cards with one write (imports). Returns the new ids. */
    createMany(list) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const ids = [];
        for (const card of list) {
            const id = nextId(cards);
            cards.push(buildCardRow(id, card));
            ids.push(id);
        }
        setRows(store, "Cards", cards);
        saveStore(store);
        return ids;
    },
    create(card) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const id = nextId(cards);
        cards.push(buildCardRow(id, card));
        setRows(store, "Cards", cards);
        saveStore(store);
        return { lastInsertRowid: id };
    },
    update(card) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === card.id);
        if (idx === -1) return;
        cards[idx].Title = card.title;
        cards[idx].Description = card.description;
        cards[idx].Priority = card.priority;
        cards[idx].DueDate = card.due_date;
        const linksInput = card.links !== undefined ? card.links : cards[idx].Links;
        const legacyAha = card.aha_link !== undefined ? card.aha_link : cards[idx].AhaLink;
        cards[idx].Links = mergeCardLinkFields(linksInput, legacyAha);
        cards[idx].AhaLink = "";
        cards[idx].Notes = card.notes;
        cards[idx].Tags = card.tags;
        cards[idx].Subtasks = card.subtasks;
        cards[idx].Labels = card.labels !== undefined ? card.labels : cards[idx].Labels || "";
        if (card.snooze_until !== undefined) {
            cards[idx].SnoozeUntil = card.snooze_until || "";
        }
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    updateSnooze(id, snoozeUntil) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        cards[idx].SnoozeUntil = snoozeUntil || "";
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    updateStatus(id, status, completedAt, opts = {}) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return null;
        const prevStatus = cards[idx].Status;
        cards[idx].Status = status;
        cards[idx].CompletedAt = completedAt;
        if (prevStatus !== status) {
            cards[idx].StatusEnteredAt = new Date().toISOString();
        }
        if (status === "Done") {
            // Done cards drop workflow flags (pin, blocker, parked, snooze)
            cards[idx].Pinned = 0;
            cards[idx].IsBlocker = 0;
            cards[idx].IsParked = 0;
            cards[idx].ParkedAt = "";
            cards[idx].ParkedMsAccum = 0;
            cards[idx].SnoozeUntil = "";
        }
        if (status === "Archive") {
            cards[idx].AutoArchived = opts.autoArchived ? 1 : 0;
        } else {
            cards[idx].AutoArchived = 0;
        }
        setRows(store, "Cards", cards);
        saveStore(store);
        return cards[idx];
    },
    updateSubtasks(id, subtasks) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        cards[idx].Subtasks = subtasks;
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    /** Appends to the card's own history (Cards.History, JSON, newest last, capped). */
    appendHistory(id, event, max = 60) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        let list = [];
        try {
            list = JSON.parse(cards[idx].History || "[]");
        } catch {
            list = [];
        }
        if (!Array.isArray(list)) list = [];
        list.push(event);
        cards[idx].History = JSON.stringify(list.slice(-max));
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    /** TodaySlot = "start+length" in minutes (Review → Today's timeline); it only counts together with TodayDate. */
    updateTodaySlot(id, dateStr, slot) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        cards[idx].TodayDate = dateStr;
        cards[idx].TodaySlot = slot || "";
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    /** TodayDate = the YYYY-MM-DD the card was planned for (it counts only on that day); "" clears it. */
    updateToday(id, dateStr) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        if (cards[idx].TodayDate !== dateStr) cards[idx].TodaySlot = "";
        cards[idx].TodayDate = dateStr || "";
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    updatePin(id, pinned) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        cards[idx].Pinned = pinned;
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    updateBlocker(id, isBlocker) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        cards[idx].IsBlocker = isBlocker;
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    updateTitle(id, title) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        cards[idx].Title = title;
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    updateParked(id, { isParked, parkedAt, parkedMsAccum }) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        cards[idx].IsParked = isParked ? 1 : 0;
        cards[idx].ParkedAt = parkedAt != null ? String(parkedAt) : "";
        cards[idx].ParkedMsAccum = Math.max(0, Math.floor(Number(parkedMsAccum) || 0));
        setRows(store, "Cards", cards);
        saveStore(store);
    },
    delete(id) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const filtered = cards.filter((c) => c.ID !== id);
        setRows(store, "Cards", filtered);
        saveStore(store);
    },
    /** Remove every card with this exact title (handles duplicate-title edge cases). */
    deleteByTitle(title) {
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const before = cards.length;
        const filtered = cards.filter((c) => c.Title !== title);
        if (filtered.length === before) return 0;
        setRows(store, "Cards", filtered);
        saveStore(store);
        return before - filtered.length;
    },
    /**
     * Archive Done cards whose CompletedAt is at least thresholdDays in the past (calendar days at local midnight).
     * Keeps CompletedAt so archive/history still show when the task was completed.
     */
    autoArchiveStaleDone(thresholdDays) {
        if (!thresholdDays || thresholdDays < 1) {
            return { archivedTitles: [] };
        }
        const store = loadStore();
        const cards = getRows(store, "Cards");
        const archivedTitles = [];

        const startToday = new Date();
        startToday.setHours(0, 0, 0, 0);

        for (const card of cards) {
            if (card.Status !== "Done" || !card.CompletedAt) continue;
            const completed = new Date(card.CompletedAt);
            if (Number.isNaN(completed.getTime())) continue;
            const startDone = new Date(completed);
            startDone.setHours(0, 0, 0, 0);
            const daysDiff = Math.floor((startToday - startDone) / 86400000);
            if (daysDiff >= thresholdDays) {
                card.Status = "Archive";
                card.AutoArchived = 1;
                archivedTitles.push(card.Title);
                try {
                    const list = JSON.parse(card.History || "[]");
                    card.History = JSON.stringify(
                        [
                            ...(Array.isArray(list) ? list : []),
                            { at: new Date().toISOString(), type: "archived", detail: "auto" }
                        ].slice(-60)
                    );
                } catch {
                    card.History = JSON.stringify([{ at: new Date().toISOString(), type: "archived", detail: "auto" }]);
                }
            }
        }

        if (archivedTitles.length > 0) {
            setRows(store, "Cards", cards);
            saveStore(store);
        }

        return { archivedTitles };
    }
};

module.exports = {
    mergeCardLinkFields,
    cardOps
};

/** Board page and card CRUD / state changes. */
const log = require("../lib/log");
const express = require("express");
const { mergeCardLinkFields, cardOps, profileOps, recurringOps, withUndo } = require("../db");
const { runAutoArchiveStaleDone } = require("../lib/auto-archive");
const {
    getCardLinksModule,
    getCardRenderModule,
    isValidStatus,
    normalizeCardStatus,
    isBoardKanbanRow,
    normalizeSnoozeUntilValue,
    mergeSubtasksFromEditText,
    isSnoozeActiveOnCard,
    cardToFrontend,
    archiveRowRecencyMs,
    deskToday
} = require("../lib/cards");
const { parseLabelPalette, labelChipStyle, findPaletteColorForLabelName } = require("../lib/labels");
const { getColumns, columnLabels } = require("../lib/columns");
const { recordCardEvent, cardHistory } = require("../lib/card-history");
const { DAILY_TODO_TITLE, createDailyTodoCard } = require("../lib/daily-todo");
const { normalizeRuleInput, ruleToJson, runRecurringCards } = require("../lib/recurring");
const { zonedDateString } = require("../lib/time-zone");
const { noteMentionCounts } = require("../lib/card-mentions");

const { version } = require("../../package.json");

const router = express.Router();

/** Resolve the target card: prefer `id` (titles are not unique), fall back to a title field for older clients. */
function findCard(body, titleKey = "title") {
    if (body.id != null && String(body.id).trim() !== "") {
        return cardOps.getById(Number(body.id));
    }
    const title = body[titleKey];
    return title ? cardOps.getByTitle(title) : null;
}

router.get("/", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    runAutoArchiveStaleDone();
    try {
        runRecurringCards();
    } catch (e) {
        log.error("Recurring cards failed:", e.message);
    }

    const columns = getColumns();
    const board = {};
    columns.forEach((c) => (board[c.key] = []));

    const rows = cardOps.getAll();
    const mentions = noteMentionCounts();
    rows.forEach((row) => {
        const card = cardToFrontend(row);
        card.NoteMentions = mentions.get(Number(card.ID)) || 0;
        if (board[card.Status]) {
            board[card.Status].push(card);
        }
    });

    columns.forEach(({ key: col }) => {
        // Pinned first, then cards planned for today
        board[col].sort((a, b) => (b.Pinned ? 2 : 0) + (b.Today ? 1 : 0) - ((a.Pinned ? 2 : 0) + (a.Today ? 1 : 0)));
    });

    const boardVisibleCounts = {};
    let snoozedCount = 0;
    columns.forEach(({ key: col }) => {
        boardVisibleCounts[col] = board[col].filter((c) => !isSnoozeActiveOnCard(c)).length;
        snoozedCount += board[col].filter((c) => isSnoozeActiveOnCard(c)).length;
    });

    const profile = profileOps.get();
    const labelPalette = parseLabelPalette(profile.LabelPalette);
    const cardLinks = await getCardLinksModule();
    const { renderCardHtml } = await getCardRenderModule();
    const linkRules = cardLinks.normalizeLinkRules(profile.LinkRules);
    cardLinks.setLinkRules(linkRules);
    const name = String(profile.Name || "").trim();
    res.render("board", {
        appVersion: version,
        deskTitle: name ? `${name}'s Desk` : "Tech Desk",
        columns,
        columnLabels: columnLabels(columns),
        linkRules,
        board,
        boardVisibleCounts,
        snoozedCount,
        labelPalette,
        labelChipStyle,
        resolveLabelColor: (labelName) => findPaletteColorForLabelName(labelPalette, labelName),
        buildCardLinksHtml: cardLinks.buildCardLinksHtml,
        collectCardLinkUrls: cardLinks.collectCardLinkUrls,
        renderCard: (card, column, columnLabels) => renderCardHtml(card, { column, columnLabels, palette: labelPalette })
    });
});

router.post("/move", (req, res) => {
    const { newStatus } = req.body;
    if (!isValidStatus(newStatus)) {
        return res.status(400).json({ error: "Unknown column" });
    }

    const row = findCard(req.body);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    let completedAt = "";
    if (newStatus === "Done") {
        completedAt = new Date().toISOString();
    } else if (newStatus === "Archive") {
        completedAt = row.CompletedAt || "";
    }
    cardOps.updateStatus(row.ID, newStatus, completedAt, {
        autoArchived: newStatus === "Archive" ? false : undefined
    });
    if (String(row.Status) !== newStatus) {
        recordCardEvent(row.ID, newStatus === "Done" ? "completed" : newStatus === "Archive" ? "archived" : "moved", newStatus);
    }
    const updated = cardOps.getById(row.ID);

    res.json({
        completedAt: completedAt || null,
        statusEnteredAt: updated?.StatusEnteredAt || updated?.CreatedAt || null,
        clearedStatuses: newStatus === "Done"
    });
});

router.post("/create", (req, res) => {
    const {
        title,
        description,
        status,
        ahaLink,
        priority,
        dueDate,
        notes,
        tags,
        subtasks,
        labels,
        links,
        subtasksAsStored,
        createdAt: clientCreatedAt,
        completedAt,
        snoozeUntil,
        pinned,
        isBlocker,
        isParked,
        parkedAt,
        parkedMsAccum,
        repeat
    } = req.body;

    if (!title || !status) {
        return res.status(400).json({ error: "Missing required fields" });
    }

    const createdAt =
        clientCreatedAt != null && String(clientCreatedAt).trim() !== ""
            ? String(clientCreatedAt).trim()
            : new Date().toISOString();

    let subtasksFormatted = "";
    if (typeof subtasksAsStored === "string") {
        subtasksFormatted = subtasksAsStored;
    } else if (subtasks) {
        subtasksFormatted = subtasks
            .split("\n")
            .filter((s) => s.trim())
            .map((s) => `0:${s.trim()}`)
            .join("|");
    }

    const completedAtStr = completedAt != null ? String(completedAt) : "";
    const snoozeNorm = snoozeUntil !== undefined && snoozeUntil !== null ? normalizeSnoozeUntilValue(snoozeUntil) : "";

    const linksNorm = mergeCardLinkFields(links || "", ahaLink || "");

    const result = cardOps.create({
        title,
        description: description || "",
        status,
        priority: priority || "Medium",
        due_date: dueDate || "",
        aha_link: "",
        notes: notes || "",
        tags: tags || "",
        subtasks: subtasksFormatted,
        labels: labels || "",
        links: linksNorm,
        created_at: createdAt,
        completed_at: completedAtStr,
        snooze_until: snoozeNorm,
        pinned: Boolean(pinned),
        is_blocker: Boolean(isBlocker),
        is_parked: Boolean(isParked),
        parked_at: parkedAt != null ? String(parkedAt) : "",
        parked_ms_accum:
            parkedMsAccum !== undefined && parkedMsAccum !== null ? Math.max(0, Math.floor(Number(parkedMsAccum) || 0)) : 0
    });

    recordCardEvent(result.lastInsertRowid, "created", status || "To Do");

    // "Repeat" in the add form: this card is the first occurrence; the rule makes the next ones.
    let recurringRule = null;
    if (repeat && typeof repeat === "object" && repeat.schedule) {
        const today = zonedDateString();
        const { rule } = normalizeRuleInput({ title, description, priority, labels, ...repeat, startDate: today }, today);
        if (rule) {
            const ruleId = recurringOps.create({ ...rule, lastCreatedDate: today, lastCardId: result.lastInsertRowid });
            recurringRule = ruleToJson(recurringOps.getById(ruleId));
        }
    }

    res.json({
        id: result.lastInsertRowid,
        card: cardToFrontend(cardOps.getById(result.lastInsertRowid)),
        recurringRule,
        createdAt,
        statusEnteredAt: createdAt,
        ahaLink: "",
        priority: priority || "Medium",
        dueDate: dueDate || "",
        tags: tags || "",
        subtasks: subtasksFormatted,
        labels: labels || "",
        links: linksNorm
    });
});

router.post("/daily-todo/create", (req, res) => {
    try {
        const result = createDailyTodoCard();
        const card = result.card;
        res.json({
            created: result.created,
            reason: result.reason || null,
            renamed: result.renamed || [],
            id: card?.ID,
            title: card?.Title || DAILY_TODO_TITLE,
            createdAt: card?.CreatedAt || "",
            statusEnteredAt: card?.StatusEnteredAt || card?.CreatedAt || "",
            priority: card?.Priority || "Medium",
            dueDate: card?.DueDate || "",
            subtasks: card?.Subtasks || "",
            labels: card?.Labels || "",
            links: card?.Links || "",
            pinned: card?.Pinned === "1"
        });
    } catch (e) {
        log.error("[daily-todo/create]", e);
        res.status(500).json({ error: "Failed to create Today's TODO" });
    }
});

router.post("/update", (req, res) => {
    const {
        originalTitle,
        title,
        description,
        ahaLink,
        priority,
        dueDate,
        notes,
        tags,
        subtasks,
        subtasksAsStored,
        labels,
        links,
        snoozeUntil
    } = req.body;

    if (!originalTitle && req.body.id == null) {
        return res.status(400).json({ error: "Missing card id" });
    }

    const row = findCard(req.body, "originalTitle");
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    let subtasksFormatted = row.Subtasks || "";
    if (typeof subtasksAsStored === "string")
        subtasksFormatted = subtasksAsStored; // the checklist editor sends ticks too
    else if (subtasks !== undefined) subtasksFormatted = mergeSubtasksFromEditText(subtasks, row.Subtasks);

    const snoozeNorm = snoozeUntil !== undefined ? normalizeSnoozeUntilValue(snoozeUntil) : undefined;

    cardOps.update({
        id: row.ID,
        title: title || row.Title,
        description: description !== undefined ? description : row.Description || "",
        priority: priority || row.Priority,
        due_date: dueDate !== undefined ? dueDate : row.DueDate || "",
        aha_link: ahaLink !== undefined ? ahaLink : row.AhaLink || "",
        notes: notes !== undefined ? notes : row.Notes || "",
        tags: tags !== undefined ? tags : row.Tags || "",
        subtasks: subtasksFormatted,
        labels: labels !== undefined ? labels : row.Labels || "",
        links: links !== undefined ? links : row.Links || "",
        ...(snoozeNorm !== undefined ? { snooze_until: snoozeNorm } : {})
    });

    if (title && title !== row.Title) recordCardEvent(row.ID, "renamed", `${row.Title} → ${title}`);
    if (priority && priority !== (row.Priority || "Medium"))
        recordCardEvent(row.ID, "priority", `${row.Priority || "Medium"} → ${priority}`);
    if (dueDate !== undefined && String(dueDate || "") !== String(row.DueDate || ""))
        recordCardEvent(row.ID, "due", dueDate || "");

    const updated = cardOps.getById(row.ID);
    res.json({ success: true, card: cardToFrontend(updated) });
});

router.post("/subtask", (req, res) => {
    const { subtaskIndex, completed } = req.body;

    const row = findCard(req.body);
    if (!row || !row.Subtasks) {
        return res.status(404).json({ error: "Card or subtask not found" });
    }

    const subtasks = row.Subtasks.split("|");
    if (subtaskIndex >= subtasks.length) {
        return res.status(400).json({ error: "Invalid subtask index" });
    }

    const taskText = subtasks[subtaskIndex].split(":").slice(1).join(":"); // the text may contain colons
    subtasks[subtaskIndex] = `${completed ? "1" : "0"}:${taskText}`;

    cardOps.updateSubtasks(row.ID, subtasks.join("|"));

    res.json({ success: true });
});

router.post("/subtask-add", (req, res) => {
    const { title, text } = req.body;
    const trimmed = String(text || "").trim();
    if ((!title && req.body.id == null) || !trimmed) {
        return res.status(400).json({ error: "Card and subtask text required" });
    }

    const row = findCard(req.body);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    const parts = row.Subtasks ? row.Subtasks.split("|").filter(Boolean) : [];
    parts.push(`0:${trimmed}`);
    const joined = parts.join("|");
    cardOps.updateSubtasks(row.ID, joined);

    res.json({ success: true, subtasks: joined });
});

router.post("/delete", (req, res) => {
    const { title, id } = req.body;

    if (id != null && String(id).trim() !== "") {
        const numId = Number(id);
        const row = cardOps.getById(numId);
        if (!row) {
            return res.status(404).json({ error: "Card not found" });
        }
        const { undo } = withUndo("Cards", () => cardOps.delete(numId));
        return res.json({ success: true, undo });
    }

    if (!title) {
        return res.status(400).json({ error: "Missing title or id" });
    }

    const removed = cardOps.deleteByTitle(title);
    if (!removed) {
        return res.status(404).json({ error: "Card not found" });
    }

    res.sendStatus(200);
});

// Lightweight board snapshot for removing stale cached cards from the DOM after load.
router.get("/board-sync", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const mentions = req.query.full === "1" ? noteMentionCounts() : null;
    const cards = cardOps
        .getAll()
        .filter(isBoardKanbanRow) // every card the board renders (To Do, Doing, Done) — the client drops ids not listed
        .map((row) => ({
            id: row.ID,
            title: row.Title,
            status: normalizeCardStatus(row.Status),
            dueDate: row.DueDate ? String(row.DueDate) : "",
            snoozed: isSnoozeActiveOnCard(row),
            // ?full=1: the whole row, for live board updates (card-render.js draws it)
            ...(mentions ? { row: { ...cardToFrontend(row), NoteMentions: mentions.get(Number(row.ID)) || 0 } } : {})
        }));
    res.json({ cards });
});

// Archive: list archived cards (newest activity first)
router.get("/archive-cards", (req, res) => {
    const rows = cardOps.getAll();
    const archived = rows
        .filter((r) => r.Status === "Archive")
        .sort((a, b) => {
            const tb = archiveRowRecencyMs(b);
            const ta = archiveRowRecencyMs(a);
            if (tb !== ta) return tb - ta;
            const idb = Number(b.ID) || 0;
            const ida = Number(a.ID) || 0;
            return idb - ida;
        })
        .map((r) => cardToFrontend(r));
    res.json(archived);
});

// Restore from archive
router.post("/restore", (req, res) => {
    const { targetStatus } = req.body;
    const row = findCard(req.body);
    if (!row) return res.status(404).json({ error: "Card not found" });

    const status = targetStatus || "To Do";
    cardOps.updateStatus(row.ID, status, "");
    recordCardEvent(row.ID, "restored", status);
    res.json({ success: true, newStatus: status });
});

router.post("/snooze", (req, res) => {
    const { title, snoozeUntil } = req.body;
    if (!title && req.body.id == null) {
        return res.status(400).json({ error: "Missing card id" });
    }
    const row = findCard(req.body);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }
    const norm = snoozeUntil === "" || snoozeUntil == null ? "" : normalizeSnoozeUntilValue(snoozeUntil);
    cardOps.updateSnooze(row.ID, norm);
    if (norm !== String(row.SnoozeUntil || "")) recordCardEvent(row.ID, norm ? "snoozed" : "unsnoozed", norm);
    const updated = cardOps.getById(row.ID);
    res.json({ success: true, snoozeUntil: norm, card: cardToFrontend(updated) });
});

// Plan for today (star) / remove — the flag lapses on its own the next day
router.post("/today", (req, res) => {
    const row = findCard(req.body);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }
    cardOps.updateToday(row.ID, req.body.today ? deskToday() : "");
    if (req.body.today) recordCardEvent(row.ID, "planned", deskToday());
    res.json({ success: true, card: cardToFrontend(cardOps.getById(row.ID)) });
});

// Pin toggle
router.post("/pin", (req, res) => {
    const { pinned } = req.body;

    const row = findCard(req.body);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    cardOps.updatePin(row.ID, pinned ? 1 : 0);
    res.json({ success: true, pinned });
});

// Blocker toggle
router.post("/blocker", (req, res) => {
    const { isBlocker } = req.body;

    const row = findCard(req.body);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    cardOps.updateBlocker(row.ID, isBlocker ? 1 : 0);
    if (Boolean(isBlocker) !== (row.IsBlocker == 1)) recordCardEvent(row.ID, isBlocker ? "blocker" : "unblocked");
    res.json({ success: true, isBlocker });
});

// Parked toggle — pauses "days in column" aging while parked (accumulates excluded ms in ParkedMsAccum).
router.post("/parked", (req, res) => {
    const { isParked: wantParkedRaw } = req.body;

    const row = findCard(req.body);
    if (!row) {
        return res.status(404).json({ error: "Card not found" });
    }

    const wantParked = Boolean(wantParkedRaw);
    const wasParked = row.IsParked == 1;
    let accum = Math.max(0, Math.floor(parseInt(row.ParkedMsAccum, 10) || 0));
    let parkedAt = String(row.ParkedAt || "");

    if (wantParked === wasParked) {
        const updated = cardOps.getById(row.ID);
        return res.json({
            success: true,
            isParked: wasParked,
            parkedAt: updated.ParkedAt || "",
            parkedMsAccum: Math.max(0, Math.floor(parseInt(updated.ParkedMsAccum, 10) || 0)),
            card: cardToFrontend(updated)
        });
    }

    const now = Date.now();
    if (wantParked) {
        parkedAt = new Date(now).toISOString();
        cardOps.updateParked(row.ID, { isParked: 1, parkedAt, parkedMsAccum: accum });
        recordCardEvent(row.ID, "parked");
    } else {
        const p0 = row.ParkedAt ? new Date(row.ParkedAt).getTime() : NaN;
        if (Number.isFinite(p0)) accum += Math.max(0, now - p0);
        parkedAt = "";
        cardOps.updateParked(row.ID, { isParked: 0, parkedAt: "", parkedMsAccum: accum });
        recordCardEvent(row.ID, "unparked");
    }

    const updated = cardOps.getById(row.ID);
    res.json({
        success: true,
        isParked: updated.IsParked == 1,
        parkedAt: updated.ParkedAt || "",
        parkedMsAccum: Math.max(0, Math.floor(parseInt(updated.ParkedMsAccum, 10) || 0)),
        card: cardToFrontend(updated)
    });
});

// A card's history, newest first (stored events + older activity-log entries + created/completed dates)
router.get("/card-history", (req, res) => {
    const events = cardHistory(req.query.id);
    if (!events) return res.status(404).json({ error: "Card not found" });
    res.json({ events });
});

module.exports = router;

const xlsx = require('xlsx');
const path = require('path');
const fs = require('fs');

const EXCEL_FILE = path.join(__dirname, 'kanban.xlsx');

const DEFAULT_LABEL_PALETTE_JSON = JSON.stringify([
    { name: 'Frontend', color: '#5b8def' },
    { name: 'Backend', color: '#34c77e' },
    { name: 'Design', color: '#a855f7' },
    { name: 'Infra', color: '#e8a33e' },
    { name: 'Testing', color: '#ec4899' },
    { name: 'Docs', color: '#14b8a6' },
    { name: 'Spike', color: '#f97316' },
    { name: 'Debt', color: '#e05050' }
]);

function loadWorkbook() {
    if (!fs.existsSync(EXCEL_FILE)) {
        const wb = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'Cards');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'QuickWins');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'Templates');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{
            Streak: 0, XP: 0, Level: 1, LastCompletionDate: '', Achievements: '', TotalCompleted: 0
        }]), 'UserStats');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'ActivityLog');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'DeskFiles');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'MusicTracks');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'MusicTagCatalog');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'SavedLinks');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ ID: 1, Name: 'General', SortOrder: 0 }]), 'SavedLinkLists');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'CalendarEvents');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'CalendarTeam');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'Snippets');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'Habits');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'HabitLogs');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ ID: 1, Body: '', UpdatedAt: '' }]), 'Scratchpad');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{
            Name: '', EnableStandup: 1, EnableQuickWin: 1, EnableFocus: 1,
            EnableReview: 1, EnableXP: 1, EnableTheme: 1, EnableBreakReminder: 1,
            EnableBadges: 1, Theme: 'default', AutoArchiveDoneDays: 14,
            LabelPalette: DEFAULT_LABEL_PALETTE_JSON,
            EnableQuickCapture: 1, WipLimitDoing: 0, EnableEndOfDayPrompt: 0, EndOfDayPromptHour: 17,
            EnableWeeklyCsvExport: 1, WeeklyCsvExportHour: 17, WeeklyCsvExportMinute: 0,
            UIFontScalePct: 100
        }]), 'Profile');
        xlsx.writeFile(wb, EXCEL_FILE);
    }
    const wb = xlsx.readFile(EXCEL_FILE);
    if (!wb.SheetNames.includes("DeskFiles")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "DeskFiles");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("MusicTracks")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "MusicTracks");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("MusicTagCatalog")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "MusicTagCatalog");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("SavedLinks")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "SavedLinks");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("CalendarEvents")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "CalendarEvents");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("CalendarTeam")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "CalendarTeam");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("Snippets")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "Snippets");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("Habits")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "Habits");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("HabitLogs")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "HabitLogs");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("Scratchpad")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ ID: 1, Body: "", UpdatedAt: "" }]), "Scratchpad");
        saveWorkbook(wb);
    }
    ensureSavedLinkListInfrastructure(wb);
    return wb;
}

function ensureSavedLinkListInfrastructure(wb) {
    let disk = false;
    if (!wb.SheetNames.includes("SavedLinkLists")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ ID: 1, Name: "General", SortOrder: 0 }]), "SavedLinkLists");
        disk = true;
    }
    let lists = getSheet(wb, "SavedLinkLists");
    if (lists.length === 0) {
        setSheet(wb, "SavedLinkLists", [{ ID: 1, Name: "General", SortOrder: 0 }]);
        disk = true;
        lists = getSheet(wb, "SavedLinkLists");
    }
    const links = getSheet(wb, "SavedLinks");
    let linkDirty = false;
    const nextLinks = links.map((r) => {
        const o = { ...r };
        const lid = Number(o.ListId);
        if (!Number.isFinite(lid) || lid < 1) {
            o.ListId = 1;
            linkDirty = true;
        }
        return o;
    });
    if (linkDirty) {
        setSheet(wb, "SavedLinks", nextLinks);
        disk = true;
    }
    const linksForSort = getSheet(wb, "SavedLinks");
    const needsSortMigrate =
        linksForSort.length > 0 &&
        linksForSort.some((r) => {
            const s = Number(r.SortOrder);
            return !Number.isFinite(s);
        });
    if (needsSortMigrate) {
        const byList = new Map();
        for (const r of linksForSort) {
            const lid = Number(r.ListId) || 1;
            if (!byList.has(lid)) byList.set(lid, []);
            byList.get(lid).push({ ...r });
        }
        const idToSort = new Map();
        for (const [, arr] of byList) {
            arr.sort((a, b) => {
                const pa = a.Pinned === 1 || a.Pinned === "1" ? 1 : 0;
                const pb = b.Pinned === 1 || b.Pinned === "1" ? 1 : 0;
                if (pa !== pb) return pb - pa;
                return new Date(b.CreatedAt || 0) - new Date(a.CreatedAt || 0);
            });
            arr.forEach((row, idx) => {
                idToSort.set(Number(row.ID), idx);
            });
        }
        const migrated = linksForSort.map((r) => {
            const so = idToSort.get(Number(r.ID));
            return { ...r, SortOrder: so !== undefined ? so : 0 };
        });
        setSheet(wb, "SavedLinks", migrated);
        disk = true;
    }
    if (disk) saveWorkbook(wb);
}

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

/** One-time style migration: move legacy AhaLink into Links and clear AhaLink. Idempotent. */
function migrateAhaLinkIntoLinks(wb) {
    const cards = getSheet(wb, "Cards");
    if (cards.length === 0) return 0;
    let migratedCount = 0;
    let dirty = false;
    const next = cards.map((row) => {
        const aha = String(row.AhaLink ?? "").trim();
        if (!aha) return row;
        migratedCount += 1;
        dirty = true;
        return {
            ...row,
            Links: mergeCardLinkFields(row.Links, aha),
            AhaLink: ""
        };
    });
    if (dirty) {
        setSheet(wb, "Cards", next);
        saveWorkbook(wb);
    }
    return migratedCount;
}

/** Backfill StatusEnteredAt from CreatedAt for cards saved before column-aging tracking. Idempotent. */
function migrateStatusEnteredAt(wb) {
    const cards = getSheet(wb, "Cards");
    if (cards.length === 0) return 0;
    let count = 0;
    let dirty = false;
    const next = cards.map((row) => {
        if (row.StatusEnteredAt) return row;
        count += 1;
        dirty = true;
        return {
            ...row,
            StatusEnteredAt: row.CreatedAt || new Date().toISOString()
        };
    });
    if (dirty) {
        setSheet(wb, "Cards", next);
        saveWorkbook(wb);
    }
    return count;
}

/** Correct StatusEnteredAt from activity log when moves predated column-timer tracking. Idempotent. */
function repairStatusEnteredAtFromActivityLog(wb) {
    const cards = getSheet(wb, "Cards");
    const logs = getSheet(wb, "ActivityLog");
    if (cards.length === 0 || logs.length === 0) return 0;

    const activeStatuses = new Set(["To Do", "Doing", "Done"]);
    let repaired = 0;
    let dirty = false;

    const next = cards.map((row) => {
        const status = String(row.Status || "").trim();
        if (!activeStatuses.has(status)) return row;
        const title = String(row.Title || "").trim();
        if (!title) return row;

        let latestMoveMs = NaN;
        for (const log of logs) {
            if (String(log.Action || "") !== "Moved card") continue;
            if (String(log.CardTitle || "").trim() !== title) continue;
            if (String(log.Details || "").trim() !== `to ${status}`) continue;
            const t = new Date(log.Timestamp || 0).getTime();
            if (Number.isFinite(t) && (!Number.isFinite(latestMoveMs) || t > latestMoveMs)) {
                latestMoveMs = t;
            }
        }

        if (!Number.isFinite(latestMoveMs)) return row;

        const currentMs = new Date(row.StatusEnteredAt || 0).getTime();
        if (Number.isFinite(currentMs) && latestMoveMs <= currentMs + 1000) return row;

        repaired += 1;
        dirty = true;
        return { ...row, StatusEnteredAt: new Date(latestMoveMs).toISOString() };
    });

    if (dirty) {
        setSheet(wb, "Cards", next);
        saveWorkbook(wb);
    }
    return repaired;
}

function saveWorkbook(wb) {
    xlsx.writeFile(wb, EXCEL_FILE);
}

function getSheet(wb, name) {
    if (!wb.Sheets[name]) return [];
    return xlsx.utils.sheet_to_json(wb.Sheets[name]);
}

function setSheet(wb, name, data) {
    wb.Sheets[name] = xlsx.utils.json_to_sheet(data);
    if (!wb.SheetNames.includes(name)) {
        wb.SheetNames.push(name);
    }
}

function nextId(rows) {
    if (rows.length === 0) return 1;
    return Math.max(...rows.map(r => r.ID || 0)) + 1;
}

// --- Card Operations ---
const cardOps = {
    getAll() {
        const wb = loadWorkbook();
        return getSheet(wb, 'Cards');
    },
    getByTitle(title) {
        return this.getAll().find(c => c.Title === title) || null;
    },
    getById(id) {
        return this.getAll().find(c => c.ID === id) || null;
    },
    create(card) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const id = nextId(cards);
        const pinned = card.pinned !== undefined ? (card.pinned ? 1 : 0) : 0;
        const isBlocker = card.is_blocker !== undefined ? (card.is_blocker ? 1 : 0) : 0;
        const completedAt =
            card.completed_at !== undefined ? String(card.completed_at || "") : "";
        const snoozeUntil =
            card.snooze_until !== undefined ? String(card.snooze_until || "") : "";
        const isParked = card.is_parked !== undefined ? (card.is_parked ? 1 : 0) : 0;
        const parkedAt = card.parked_at !== undefined ? String(card.parked_at || "") : "";
        const parkedMsAccum =
            card.parked_ms_accum !== undefined ? Math.max(0, Math.floor(Number(card.parked_ms_accum) || 0)) : 0;
        const mergedLinks = mergeCardLinkFields(card.links || "", card.aha_link || "");
        cards.push({
            ID: id, Title: card.title, Description: card.description,
            Status: card.status, Priority: card.priority, DueDate: card.due_date,
            AhaLink: "", Notes: card.notes, Tags: card.tags,
            Subtasks: card.subtasks, Pinned: pinned, IsBlocker: isBlocker, TimeTracked: 0,
            Labels: card.labels || '', Links: mergedLinks,
            CreatedAt: card.created_at, CompletedAt: completedAt, SnoozeUntil: snoozeUntil,
            IsParked: isParked, ParkedAt: parkedAt, ParkedMsAccum: parkedMsAccum,
            AutoArchived: 0,
            StatusEnteredAt: card.status_entered_at || card.created_at || new Date().toISOString()
        });
        setSheet(wb, 'Cards', cards);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    update(card) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const idx = cards.findIndex(c => c.ID === card.id);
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
        cards[idx].Labels = card.labels !== undefined ? card.labels : (cards[idx].Labels || '');
        if (card.snooze_until !== undefined) {
            cards[idx].SnoozeUntil = card.snooze_until || '';
        }
        setSheet(wb, 'Cards', cards);
        saveWorkbook(wb);
    },
    updateSnooze(id, snoozeUntil) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const idx = cards.findIndex(c => c.ID === id);
        if (idx === -1) return;
        cards[idx].SnoozeUntil = snoozeUntil || '';
        setSheet(wb, 'Cards', cards);
        saveWorkbook(wb);
    },
    updateStatus(id, status, completedAt, opts = {}) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const idx = cards.findIndex(c => c.ID === id);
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
        setSheet(wb, 'Cards', cards);
        saveWorkbook(wb);
        return cards[idx];
    },
    updateSubtasks(id, subtasks) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const idx = cards.findIndex(c => c.ID === id);
        if (idx === -1) return;
        cards[idx].Subtasks = subtasks;
        setSheet(wb, 'Cards', cards);
        saveWorkbook(wb);
    },
    updatePin(id, pinned) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const idx = cards.findIndex(c => c.ID === id);
        if (idx === -1) return;
        cards[idx].Pinned = pinned;
        setSheet(wb, 'Cards', cards);
        saveWorkbook(wb);
    },
    updateBlocker(id, isBlocker) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const idx = cards.findIndex(c => c.ID === id);
        if (idx === -1) return;
        cards[idx].IsBlocker = isBlocker;
        setSheet(wb, 'Cards', cards);
        saveWorkbook(wb);
    },
    updateTitle(id, title) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        cards[idx].Title = title;
        setSheet(wb, 'Cards', cards);
        saveWorkbook(wb);
    },
    updateParked(id, { isParked, parkedAt, parkedMsAccum }) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, "Cards");
        const idx = cards.findIndex((c) => c.ID === id);
        if (idx === -1) return;
        cards[idx].IsParked = isParked ? 1 : 0;
        cards[idx].ParkedAt = parkedAt != null ? String(parkedAt) : "";
        cards[idx].ParkedMsAccum = Math.max(0, Math.floor(Number(parkedMsAccum) || 0));
        setSheet(wb, "Cards", cards);
        saveWorkbook(wb);
    },
    delete(id) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const filtered = cards.filter(c => c.ID !== id);
        setSheet(wb, 'Cards', filtered);
        saveWorkbook(wb);
    },
    /** Remove every card with this exact title (handles duplicate-title edge cases). */
    deleteByTitle(title) {
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const before = cards.length;
        const filtered = cards.filter((c) => c.Title !== title);
        if (filtered.length === before) return 0;
        setSheet(wb, 'Cards', filtered);
        saveWorkbook(wb);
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
        const wb = loadWorkbook();
        const cards = getSheet(wb, 'Cards');
        const archivedTitles = [];

        const startToday = new Date();
        startToday.setHours(0, 0, 0, 0);

        for (const card of cards) {
            if (card.Status !== "Done" || !card.CompletedAt) continue;
            const completed = new Date(card.CompletedAt);
            if (Number.isNaN(completed.getTime())) continue;
            const startDone = new Date(completed);
            startDone.setHours(0, 0, 0, 0);
            const daysDiff = Math.floor((startToday - startDone) / (86400000));
            if (daysDiff >= thresholdDays) {
                card.Status = "Archive";
                card.AutoArchived = 1;
                archivedTitles.push(card.Title);
            }
        }

        if (archivedTitles.length > 0) {
            setSheet(wb, 'Cards', cards);
            saveWorkbook(wb);
        }

        return { archivedTitles };
    }
};

// --- Notebook / desk files (saved text documents in workbook, same pattern as Cards) ---
const deskFileOps = {
    getAll() {
        const wb = loadWorkbook();
        return getSheet(wb, "DeskFiles");
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create({ title, body, folder }) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "DeskFiles");
        const id = nextId(rows);
        const now = new Date().toISOString();
        rows.push({
            ID: id,
            Title: String(title || "").trim() || "Untitled",
            Body: body != null ? String(body) : "",
            CreatedAt: now,
            UpdatedAt: now,
            Pinned: 0,
            Folder: folder != null ? String(folder).trim() : ""
        });
        setSheet(wb, "DeskFiles", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    update({ id, title, body, pinned, folder }) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "DeskFiles");
        const idx = rows.findIndex((r) => Number(r.ID) === id);
        if (idx === -1) return null;
        if (title !== undefined) {
            rows[idx].Title = String(title || "").trim() || "Untitled";
        }
        if (body !== undefined) {
            rows[idx].Body = body != null ? String(body) : "";
        }
        if (pinned !== undefined) {
            rows[idx].Pinned = pinned ? 1 : 0;
        }
        if (folder !== undefined) {
            rows[idx].Folder = folder != null ? String(folder).trim() : "";
        }
        rows[idx].UpdatedAt = new Date().toISOString();
        setSheet(wb, "DeskFiles", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return { changes: 0 };
        const wb = loadWorkbook();
        const rows = getSheet(wb, "DeskFiles");
        const next = rows.filter((r) => Number(r.ID) !== n);
        if (next.length === rows.length) return { changes: 0 };
        setSheet(wb, "DeskFiles", next);
        saveWorkbook(wb);
        return { changes: 1 };
    }
};

// --- Saved links (bookmark library, same workbook pattern as notebook / DeskFiles sheet) ---
const SAVED_LINK_LIST_NAME_MAX = 80;

const savedLinkListOps = {
    getAll() {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "SavedLinkLists");
        return [...rows].sort((a, b) => {
            const sa = Number(a.SortOrder) || 0;
            const sb = Number(b.SortOrder) || 0;
            if (sa !== sb) return sa - sb;
            return String(a.Name || "").localeCompare(String(b.Name || ""), undefined, { sensitivity: "base" });
        });
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create({ name }) {
        const trimmed = String(name || "")
            .trim()
            .slice(0, SAVED_LINK_LIST_NAME_MAX);
        if (!trimmed) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "SavedLinkLists");
        const newId = nextId(rows);
        const sortOrder =
            rows.length > 0 ? Math.max(...rows.map((r) => Number(r.SortOrder) || 0)) + 1 : 0;
        rows.push({ ID: newId, Name: trimmed, SortOrder: sortOrder });
        setSheet(wb, "SavedLinkLists", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: newId };
    },
    update({ id, name }) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "SavedLinkLists");
        const idx = rows.findIndex((r) => Number(r.ID) === n);
        if (idx === -1) return null;
        const trimmed = String(name != null ? name : "")
            .trim()
            .slice(0, SAVED_LINK_LIST_NAME_MAX);
        if (!trimmed) return null;
        rows[idx].Name = trimmed;
        setSheet(wb, "SavedLinkLists", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n) || n === 1) return { error: "cannot_delete_default", changes: 0 };
        const wb = loadWorkbook();
        const links = getSheet(wb, "SavedLinks");
        const nextLinks = links.map((r) => {
            if (Number(r.ListId) === n) {
                return { ...r, ListId: 1 };
            }
            return r;
        });
        setSheet(wb, "SavedLinks", nextLinks);
        const lists = getSheet(wb, "SavedLinkLists");
        const nextLists = lists.filter((r) => Number(r.ID) !== n);
        if (nextLists.length === lists.length) return { changes: 0 };
        setSheet(wb, "SavedLinkLists", nextLists);
        saveWorkbook(wb);
        return { changes: 1 };
    }
};

const savedLinkOps = {
    getAll() {
        const wb = loadWorkbook();
        return getSheet(wb, "SavedLinks");
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create({ title, url, notes, tags, listId }) {
        const wb = loadWorkbook();
        const listRows = getSheet(wb, "SavedLinkLists");
        let lid = listId != null ? parseInt(String(listId), 10) : 1;
        if (!Number.isFinite(lid) || lid < 1) lid = 1;
        if (!listRows.some((l) => Number(l.ID) === lid)) lid = 1;
        const rows = getSheet(wb, "SavedLinks");
        const id = nextId(rows);
        const now = new Date().toISOString();
        const sameList = rows.filter((r) => (Number(r.ListId) || 1) === lid);
        const maxSo = sameList.reduce((m, r) => Math.max(m, Number(r.SortOrder) || 0), -1);
        rows.push({
            ID: id,
            Title: String(title || "").trim() || "Untitled link",
            Url: String(url || "").trim(),
            Notes: notes != null ? String(notes) : "",
            Tags: tags != null ? String(tags).trim() : "",
            CreatedAt: now,
            Pinned: 0,
            ListId: lid,
            SortOrder: maxSo + 1
        });
        setSheet(wb, "SavedLinks", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    update({ id, title, url, notes, tags, pinned, listId }) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "SavedLinks");
        const idx = rows.findIndex((r) => Number(r.ID) === id);
        if (idx === -1) return null;
        const wasPinnedAtStart = rows[idx].Pinned === 1 || rows[idx].Pinned === "1";
        if (title !== undefined) {
            rows[idx].Title = String(title || "").trim() || "Untitled link";
        }
        if (url !== undefined) {
            rows[idx].Url = String(url || "").trim();
        }
        if (notes !== undefined) {
            rows[idx].Notes = notes != null ? String(notes) : "";
        }
        if (tags !== undefined) {
            rows[idx].Tags = tags != null ? String(tags).trim() : "";
        }
        if (listId !== undefined) {
            const listRows = getSheet(wb, "SavedLinkLists");
            let lid = parseInt(String(listId), 10);
            if (!Number.isFinite(lid) || lid < 1) lid = 1;
            if (!listRows.some((l) => Number(l.ID) === lid)) lid = 1;
            rows[idx].ListId = lid;
            const dest = rows.filter((r) => (Number(r.ListId) || 1) === lid && Number(r.ID) !== id);
            const maxDest = dest.reduce((m, r) => Math.max(m, Number(r.SortOrder) || 0), -1);
            rows[idx].SortOrder = maxDest + 1;
        }
        if (pinned !== undefined) {
            const wantPinned = Boolean(pinned);
            const myList = Number(rows[idx].ListId) || 1;
            rows[idx].Pinned = wantPinned ? 1 : 0;
            if (wantPinned && !wasPinnedAtStart) {
                const same = rows.filter((r) => (Number(r.ListId) || 1) === myList);
                const pinSorts = same
                    .filter((r) => (r.Pinned === 1 || r.Pinned === "1") && Number(r.ID) !== id)
                    .map((r) => Number(r.SortOrder) || 0);
                const minP = pinSorts.length ? Math.min(...pinSorts) : 0;
                rows[idx].SortOrder = minP - 1;
            } else if (!wantPinned && wasPinnedAtStart) {
                const same = rows.filter((r) => (Number(r.ListId) || 1) === myList);
                const allSorts = same.filter((r) => Number(r.ID) !== id).map((r) => Number(r.SortOrder) || 0);
                rows[idx].SortOrder = allSorts.length ? Math.max(...allSorts) + 1 : 0;
            }
        }
        setSheet(wb, "SavedLinks", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    reorderList({ listId, orderedIds }) {
        const lid = parseInt(String(listId), 10);
        if (!Number.isFinite(lid) || lid < 1) return { error: "invalid_list" };
        const wb = loadWorkbook();
        const rows = getSheet(wb, "SavedLinks");
        const inList = rows.filter((r) => (Number(r.ListId) || 1) === lid);
        const expected = new Set(inList.map((r) => Number(r.ID)));
        const ordered = (orderedIds || []).map((x) => parseInt(String(x), 10)).filter(Number.isFinite);
        if (ordered.length !== expected.size || ordered.length !== inList.length) {
            return { error: "length_mismatch" };
        }
        const seen = new Set();
        for (const oid of ordered) {
            if (!expected.has(oid) || seen.has(oid)) return { error: "invalid_ids" };
            seen.add(oid);
        }
        const orderMap = new Map();
        ordered.forEach((oid, i) => orderMap.set(oid, i));
        const next = rows.map((r) => {
            if ((Number(r.ListId) || 1) !== lid) return r;
            const newSo = orderMap.get(Number(r.ID));
            if (newSo === undefined) return r;
            return { ...r, SortOrder: newSo };
        });
        setSheet(wb, "SavedLinks", next);
        saveWorkbook(wb);
        return { success: true };
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return { changes: 0 };
        const wb = loadWorkbook();
        const rows = getSheet(wb, "SavedLinks");
        const next = rows.filter((r) => Number(r.ID) !== n);
        if (next.length === rows.length) return { changes: 0 };
        setSheet(wb, "SavedLinks", next);
        saveWorkbook(wb);
        return { changes: 1 };
    }
};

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
        let rows = [...getSheet(wb, "MusicTracks")];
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

// --- Quick Wins Operations ---
/** Local Monday 00:00:00 for the work week containing `d` (Sun counts with prior Mon–Sat week). */
function startOfWorkWeekLocal(d = new Date()) {
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const day = start.getDay(); // 0 Sun … 6 Sat
    const daysFromMonday = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - daysFromMonday);
    return start;
}

const quickWinOps = {
    getAll() {
        const wb = loadWorkbook();
        return getSheet(wb, 'QuickWins');
    },
    getThisWeek() {
        const weekStart = startOfWorkWeekLocal();
        return this.getAll().filter(w => {
            if (!w.CreatedAt) return false;
            return new Date(w.CreatedAt) >= weekStart;
        });
    },
    create(text, createdAt) {
        const wb = loadWorkbook();
        const wins = getSheet(wb, 'QuickWins');
        const id = nextId(wins);
        wins.push({ ID: id, Text: text, CreatedAt: createdAt });
        setSheet(wb, 'QuickWins', wins);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    delete(id) {
        const wb = loadWorkbook();
        const wins = getSheet(wb, 'QuickWins');
        const filtered = wins.filter(w => w.ID !== id);
        const changed = wins.length !== filtered.length;
        setSheet(wb, 'QuickWins', filtered);
        saveWorkbook(wb);
        return { changes: changed ? 1 : 0 };
    }
};

// --- Template Operations ---
const templateOps = {
    getAll() {
        const wb = loadWorkbook();
        return getSheet(wb, 'Templates');
    },
    create(t) {
        const wb = loadWorkbook();
        const templates = getSheet(wb, 'Templates');
        const id = nextId(templates);
        templates.push({
            ID: id, Name: t.name, Description: t.description,
            Priority: t.priority, Tags: t.tags || "", Labels: t.labels || "", Subtasks: t.subtasks
        });
        setSheet(wb, 'Templates', templates);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    delete(id) {
        const wb = loadWorkbook();
        const templates = getSheet(wb, 'Templates');
        const filtered = templates.filter(t => t.ID !== id);
        const changed = templates.length !== filtered.length;
        setSheet(wb, 'Templates', filtered);
        saveWorkbook(wb);
        return { changes: changed ? 1 : 0 };
    }
};

// --- User Stats Operations ---
const userStatsOps = {
    get() {
        const wb = loadWorkbook();
        const stats = getSheet(wb, 'UserStats');
        if (stats.length === 0) {
            return { Streak: 0, XP: 0, Level: 1, LastCompletionDate: '', Achievements: '', TotalCompleted: 0 };
        }
        return stats[0];
    },
    update(s) {
        const wb = loadWorkbook();
        setSheet(wb, 'UserStats', [{
            Streak: s.streak, XP: s.xp, Level: s.level,
            LastCompletionDate: s.last_completion_date,
            Achievements: s.achievements, TotalCompleted: s.total_completed
        }]);
        saveWorkbook(wb);
    }
};

// --- Activity Log Operations ---
const ACTIVITY_DEDUPE_WINDOW_MS = 120000;

function activityFingerprint(row) {
    return [row.Action, row.CardTitle, row.Details]
        .map((x) => String(x ?? '').trim())
        .join('\x01');
}

/** Newest-first: drop older rows that match a newer row within the time window (same action, card, details). */
function dedupeActivityLogsNewestFirst(sortedDesc) {
    const kept = [];
    const out = [];
    for (const log of sortedDesc) {
        const t = new Date(log.Timestamp || 0).getTime();
        const fp = activityFingerprint(log);
        if (Number.isNaN(t)) {
            out.push(log);
            continue;
        }
        const isDup = kept.some((e) => e.fp === fp && e.t - t < ACTIVITY_DEDUPE_WINDOW_MS && e.t >= t);
        if (isDup) continue;
        kept.push({ fp, t });
        out.push(log);
    }
    return out;
}

const activityOps = {
    getRecent() {
        const wb = loadWorkbook();
        const logs = getSheet(wb, 'ActivityLog');
        const sorted = [...logs].sort((a, b) => {
            const ta = new Date(a.Timestamp || 0).getTime();
            const tb = new Date(b.Timestamp || 0).getTime();
            return tb - ta;
        });
        return dedupeActivityLogsNewestFirst(sorted).slice(0, 50);
    },
    create(log) {
        const wb = loadWorkbook();
        const logs = getSheet(wb, 'ActivityLog');
        const newTs = new Date(log.timestamp || 0).getTime();
        const newFp = activityFingerprint({
            Action: log.action,
            CardTitle: log.card_title,
            Details: log.details
        });
        let latestT = -Infinity;
        let latestFp = '';
        for (const row of logs) {
            const t = new Date(row.Timestamp || 0).getTime();
            if (!Number.isNaN(t) && t >= latestT) {
                latestT = t;
                latestFp = activityFingerprint(row);
            }
        }
        if (
            latestFp === newFp &&
            !Number.isNaN(newTs) &&
            newTs >= latestT &&
            newTs - latestT < 8000
        ) {
            return;
        }
        const id = nextId(logs);
        logs.push({
            ID: id, Action: log.action, CardTitle: log.card_title,
            Details: log.details, Timestamp: log.timestamp
        });
        const trimmed = logs.slice(-200);
        setSheet(wb, 'ActivityLog', trimmed);
        saveWorkbook(wb);
    }
};

function clampAutoArchiveDays(v) {
    if (v === undefined || v === null || v === '') return 14;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 14;
    return Math.min(365, Math.max(0, n));
}

function clampWipLimit(v) {
    if (v === undefined || v === null || v === '') return 0;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 0;
    return Math.min(50, Math.max(0, n));
}

function clampPromptHour(v) {
    if (v === undefined || v === null || v === '') return 17;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 17;
    return Math.min(23, Math.max(0, n));
}

function clampWeeklyExportHour(v) {
    if (v === undefined || v === null || v === "") return 17;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 17;
    return Math.min(23, Math.max(0, n));
}

function clampWeeklyExportMinute(v) {
    if (v === undefined || v === null || v === "") return 0;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 0;
    return Math.min(59, Math.max(0, n));
}

/** Interface font size: 85–160 (% of default). */
function clampUIFontScalePct(v) {
    if (v === undefined || v === null || v === "") return 100;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 100;
    return Math.min(160, Math.max(85, n));
}

const DEFAULT_RECURRING_CHECKLIST_ITEMS_JSON = "[]";
const DEFAULT_RECURRING_CHECKLIST_DAYS_JSON = "[1,2,3,4,5]";

function clampRecurringChecklistHour(v) {
    if (v === undefined || v === null || v === "") return 9;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 9;
    return Math.min(23, Math.max(0, n));
}

function clampRecurringChecklistMinute(v) {
    if (v === undefined || v === null || v === "") return 0;
    const n = parseInt(String(v), 10);
    if (!Number.isFinite(n)) return 0;
    return Math.min(59, Math.max(0, n));
}

function normalizeRecurringChecklistSchedule(v) {
    return String(v || "").toLowerCase() === "weekly" ? "weekly" : "daily";
}

function normalizeRecurringChecklistDaysJson(raw) {
    let arr = raw;
    if (typeof raw === "string") {
        try {
            arr = JSON.parse(raw);
        } catch {
            arr = [];
        }
    }
    if (!Array.isArray(arr)) return DEFAULT_RECURRING_CHECKLIST_DAYS_JSON;
    const days = [...new Set(arr.map((d) => parseInt(String(d), 10)).filter((d) => d >= 0 && d <= 6))].sort(
        (a, b) => a - b
    );
    return JSON.stringify(days.length ? days : [1, 2, 3, 4, 5]);
}

function normalizeRecurringChecklistItemsJson(raw) {
    let arr = raw;
    if (typeof raw === "string") {
        try {
            arr = JSON.parse(raw);
        } catch {
            arr = [];
        }
    }
    if (!Array.isArray(arr)) return DEFAULT_RECURRING_CHECKLIST_ITEMS_JSON;
    const items = arr
        .map((entry) => {
            if (typeof entry === "string") return entry.trim();
            if (entry && typeof entry.text === "string") return entry.text.trim();
            return "";
        })
        .filter(Boolean)
        .slice(0, 40);
    return JSON.stringify(items);
}

// --- Profile Operations ---
const profileOps = {
    get() {
        const wb = loadWorkbook();
        const profiles = getSheet(wb, 'Profile');
        if (profiles.length === 0) {
            return {
                Name: '', EnableStandup: 1, EnableQuickWin: 1, EnableFocus: 1,
                EnableReview: 1, EnableXP: 1, EnableTheme: 1, EnableBreakReminder: 1,
                EnableBadges: 1, Theme: 'default', AutoArchiveDoneDays: 14,
                LabelPalette: DEFAULT_LABEL_PALETTE_JSON,
                EnableQuickCapture: 1, WipLimitDoing: 0, EnableEndOfDayPrompt: 0, EndOfDayPromptHour: 17,
                UIFontScalePct: 100,
                EnableRecurringChecklist: 0,
                RecurringChecklistTitle: "Routine check-in",
                RecurringChecklistSchedule: "daily",
                RecurringChecklistDays: DEFAULT_RECURRING_CHECKLIST_DAYS_JSON,
                RecurringChecklistHour: 9,
                RecurringChecklistMinute: 0,
                RecurringChecklistItems: DEFAULT_RECURRING_CHECKLIST_ITEMS_JSON
            };
        }
        return profiles[0];
    },
    update(p) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, 'Profile');
        const prev = rows[0] || {};
        const archiveDays =
            p.auto_archive_done_days !== undefined && p.auto_archive_done_days !== null && p.auto_archive_done_days !== ''
                ? clampAutoArchiveDays(p.auto_archive_done_days)
                : clampAutoArchiveDays(prev.AutoArchiveDoneDays);

        const labelPaletteJson =
            p.label_palette !== undefined && p.label_palette !== null
                ? (typeof p.label_palette === 'string' ? p.label_palette : JSON.stringify(p.label_palette))
                : (prev.LabelPalette || DEFAULT_LABEL_PALETTE_JSON);

        const enableQuickCapture =
            p.enable_quick_capture !== undefined && p.enable_quick_capture !== null
                ? (p.enable_quick_capture ? 1 : 0)
                : (prev.EnableQuickCapture ?? 1);
        const wipLimitDoing =
            p.wip_limit_doing !== undefined && p.wip_limit_doing !== null
                ? clampWipLimit(p.wip_limit_doing)
                : clampWipLimit(prev.WipLimitDoing ?? 0);
        const enableEndOfDayPrompt =
            p.enable_end_of_day_prompt !== undefined && p.enable_end_of_day_prompt !== null
                ? (p.enable_end_of_day_prompt ? 1 : 0)
                : (prev.EnableEndOfDayPrompt ?? 0);
        const endOfDayPromptHour =
            p.end_of_day_prompt_hour !== undefined && p.end_of_day_prompt_hour !== null
                ? clampPromptHour(p.end_of_day_prompt_hour)
                : clampPromptHour(prev.EndOfDayPromptHour ?? 17);

        const enableWeeklyCsvExport =
            p.enable_weekly_csv_export !== undefined && p.enable_weekly_csv_export !== null
                ? (p.enable_weekly_csv_export ? 1 : 0)
                : prev.EnableWeeklyCsvExport !== undefined && prev.EnableWeeklyCsvExport !== null
                  ? prev.EnableWeeklyCsvExport
                  : 1;
        const weeklyCsvExportHour =
            p.weekly_csv_export_hour !== undefined && p.weekly_csv_export_hour !== null
                ? clampWeeklyExportHour(p.weekly_csv_export_hour)
                : clampWeeklyExportHour(prev.WeeklyCsvExportHour ?? 17);
        const weeklyCsvExportMinute =
            p.weekly_csv_export_minute !== undefined && p.weekly_csv_export_minute !== null
                ? clampWeeklyExportMinute(p.weekly_csv_export_minute)
                : clampWeeklyExportMinute(prev.WeeklyCsvExportMinute ?? 0);

        const uiFontScalePct =
            p.ui_font_scale_pct !== undefined && p.ui_font_scale_pct !== null && p.ui_font_scale_pct !== ''
                ? clampUIFontScalePct(p.ui_font_scale_pct)
                : clampUIFontScalePct(prev.UIFontScalePct ?? 100);

        const enableRecurringChecklist =
            p.enable_recurring_checklist !== undefined && p.enable_recurring_checklist !== null
                ? (p.enable_recurring_checklist ? 1 : 0)
                : (prev.EnableRecurringChecklist ?? 0);
        const recurringChecklistTitle =
            p.recurring_checklist_title !== undefined && p.recurring_checklist_title !== null
                ? String(p.recurring_checklist_title).trim().slice(0, 80) || "Routine check-in"
                : (prev.RecurringChecklistTitle || "Routine check-in");
        const recurringChecklistSchedule =
            p.recurring_checklist_schedule !== undefined && p.recurring_checklist_schedule !== null
                ? normalizeRecurringChecklistSchedule(p.recurring_checklist_schedule)
                : normalizeRecurringChecklistSchedule(prev.RecurringChecklistSchedule ?? "daily");
        const recurringChecklistDays =
            p.recurring_checklist_days !== undefined && p.recurring_checklist_days !== null
                ? normalizeRecurringChecklistDaysJson(p.recurring_checklist_days)
                : normalizeRecurringChecklistDaysJson(
                      prev.RecurringChecklistDays ?? DEFAULT_RECURRING_CHECKLIST_DAYS_JSON
                  );
        const recurringChecklistHour =
            p.recurring_checklist_hour !== undefined && p.recurring_checklist_hour !== null
                ? clampRecurringChecklistHour(p.recurring_checklist_hour)
                : clampRecurringChecklistHour(prev.RecurringChecklistHour ?? 9);
        const recurringChecklistMinute =
            p.recurring_checklist_minute !== undefined && p.recurring_checklist_minute !== null
                ? clampRecurringChecklistMinute(p.recurring_checklist_minute)
                : clampRecurringChecklistMinute(prev.RecurringChecklistMinute ?? 0);
        const recurringChecklistItems =
            p.recurring_checklist_items !== undefined && p.recurring_checklist_items !== null
                ? normalizeRecurringChecklistItemsJson(p.recurring_checklist_items)
                : normalizeRecurringChecklistItemsJson(
                      prev.RecurringChecklistItems ?? DEFAULT_RECURRING_CHECKLIST_ITEMS_JSON
                  );

        setSheet(wb, 'Profile', [{
            Name: p.name, EnableStandup: p.enable_standup, EnableQuickWin: p.enable_quick_win,
            EnableFocus: p.enable_focus, EnableReview: p.enable_review, EnableXP: p.enable_xp,
            EnableTheme: p.enable_theme, EnableBreakReminder: p.enable_break_reminder,
            EnableBadges: p.enable_badges, Theme: p.theme,
            AutoArchiveDoneDays: archiveDays,
            LabelPalette: labelPaletteJson,
            EnableQuickCapture: enableQuickCapture,
            WipLimitDoing: wipLimitDoing,
            EnableEndOfDayPrompt: enableEndOfDayPrompt,
            EndOfDayPromptHour: endOfDayPromptHour,
            EnableWeeklyCsvExport: enableWeeklyCsvExport,
            WeeklyCsvExportHour: weeklyCsvExportHour,
            WeeklyCsvExportMinute: weeklyCsvExportMinute,
            UIFontScalePct: uiFontScalePct,
            EnableRecurringChecklist: enableRecurringChecklist,
            RecurringChecklistTitle: recurringChecklistTitle,
            RecurringChecklistSchedule: recurringChecklistSchedule,
            RecurringChecklistDays: recurringChecklistDays,
            RecurringChecklistHour: recurringChecklistHour,
            RecurringChecklistMinute: recurringChecklistMinute,
            RecurringChecklistItems: recurringChecklistItems
        }]);
        saveWorkbook(wb);
    }
};

function initializeDatabase() {
    const wb = loadWorkbook();
    const migrated = migrateAhaLinkIntoLinks(wb);
    if (migrated > 0) {
        console.log(`[kanban] Migrated legacy ClickUp link (AhaLink) into Links for ${migrated} card(s).`);
    }
    const entered = migrateStatusEnteredAt(loadWorkbook());
    if (entered > 0) {
        console.log(`[kanban] Backfilled StatusEnteredAt for ${entered} card(s).`);
    }
    const repaired = repairStatusEnteredAtFromActivityLog(loadWorkbook());
    if (repaired > 0) {
        console.log(`[kanban] Repaired StatusEnteredAt from activity log for ${repaired} card(s).`);
    }
}

function parseCalendarYmd(raw) {
    const s = String(raw || "").trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return s;
}

function normalizeCalendarEventType(raw) {
    const t = String(raw || "event").trim().toLowerCase();
    if (t === "pto" || t === "event" || t === "release" || t === "holiday" || t === "other") return t;
    return "event";
}

const calendarEventOps = {
    getAll() {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "CalendarEvents");
        return [...rows].sort((a, b) => {
            const sa = String(a.StartDate || "");
            const sb = String(b.StartDate || "");
            if (sa !== sb) return sa.localeCompare(sb);
            return String(a.PersonName || a.Title || "").localeCompare(String(b.PersonName || b.Title || ""), undefined, {
                sensitivity: "base"
            });
        });
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create({ title, personName, eventType, startDate, start, endDate, end, notes }) {
        const startYmd = parseCalendarYmd(startDate != null ? startDate : start);
        let endYmd = parseCalendarYmd(endDate != null ? endDate : end);
        if (!startYmd) return { error: "invalid_start" };
        if (!endYmd) endYmd = startYmd;
        if (endYmd < startYmd) return { error: "invalid_range" };
        const type = normalizeCalendarEventType(eventType);
        const person = String(personName != null ? personName : "").trim().slice(0, 120);
        let titleStr = String(title != null ? title : "").trim().slice(0, 200);
        if (type === "pto" && !person) return { error: "person_required" };
        if (type === "pto" && !titleStr) titleStr = `${person} — PTO`;
        if (!titleStr && type !== "pto") titleStr = "Event";
        const wb = loadWorkbook();
        const rows = getSheet(wb, "CalendarEvents");
        const id = nextId(rows);
        const now = new Date().toISOString();
        const row = {
            ID: id,
            Title: titleStr,
            PersonName: person,
            EventType: type,
            StartDate: startYmd,
            EndDate: endYmd,
            Notes: notes != null ? String(notes).slice(0, 2000) : "",
            CreatedAt: now,
            UpdatedAt: now
        };
        rows.push(row);
        setSheet(wb, "CalendarEvents", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id, row };
    },
    update({ id, title, personName, eventType, startDate, endDate, notes }) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "CalendarEvents");
        const idx = rows.findIndex((r) => Number(r.ID) === n);
        if (idx === -1) return null;
        const cur = { ...rows[idx] };
        if (title !== undefined) cur.Title = String(title).trim().slice(0, 200);
        if (personName !== undefined) cur.PersonName = String(personName).trim().slice(0, 120);
        if (eventType !== undefined) cur.EventType = normalizeCalendarEventType(eventType);
        if (startDate !== undefined) {
            const s = parseCalendarYmd(startDate);
            if (!s) return { error: "invalid_start" };
            cur.StartDate = s;
        }
        if (endDate !== undefined) {
            const e = parseCalendarYmd(endDate);
            if (!e) return { error: "invalid_end" };
            cur.EndDate = e;
        }
        if (cur.EndDate < cur.StartDate) return { error: "invalid_range" };
        if (cur.EventType === "pto" && !String(cur.PersonName || "").trim()) return { error: "person_required" };
        if (notes !== undefined) cur.Notes = String(notes).slice(0, 2000);
        cur.UpdatedAt = new Date().toISOString();
        rows[idx] = cur;
        setSheet(wb, "CalendarEvents", rows);
        saveWorkbook(wb);
        return cur;
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return { changes: 0 };
        const wb = loadWorkbook();
        const rows = getSheet(wb, "CalendarEvents");
        const next = rows.filter((r) => Number(r.ID) !== n);
        if (next.length === rows.length) return { changes: 0 };
        setSheet(wb, "CalendarEvents", next);
        saveWorkbook(wb);
        return { changes: 1 };
    },
    /** Active PTO + holidays for morning briefing and /calendar-summary */
    getSummary() {
        const today = parseCalendarYmd(formatCalendarTodayYmd());
        if (!today) {
            return {
                outToday: [],
                returningTomorrow: [],
                holidayToday: null,
                eventsToday: [],
                upcomingPto: [],
                upcomingEvents: []
            };
        }
        const all = this.getAll();
        const pto = all
            .filter((e) => String(e.EventType || "").toLowerCase() === "pto")
            .map((e) => {
                const startDate = parseCalendarYmd(e.StartDate) || String(e.StartDate || "").trim();
                const endDate =
                    parseCalendarYmd(e.EndDate) ||
                    parseCalendarYmd(e.StartDate) ||
                    String(e.EndDate || e.StartDate || "").trim();
                return { ...e, StartDate: startDate, EndDate: endDate };
            })
            .filter((e) => e.StartDate && e.EndDate);
        const nonPto = all.filter((e) => String(e.EventType || "").toLowerCase() !== "pto");

        const mapEventRow = (e) => ({
            id: Number(e.ID),
            title: String(e.Title || e.PersonName || "").trim(),
            eventType: String(e.EventType || "event").toLowerCase(),
            startDate: e.StartDate,
            endDate: e.EndDate || e.StartDate
        });
        const outToday = pto
            .filter((e) => {
                const end = e.EndDate || e.StartDate;
                return e.StartDate <= today && end >= today;
            })
            .map((e) => ({
                id: Number(e.ID),
                personName: String(e.PersonName || "").trim(),
                startDate: e.StartDate,
                endDate: e.EndDate || e.StartDate,
                notes: e.Notes != null ? String(e.Notes) : ""
            }))
            .sort((a, b) => a.personName.localeCompare(b.personName, undefined, { sensitivity: "base" }));

        const tomorrow = addCalendarDaysYmd(today, 1);
        const upcomingThrough = addCalendarDaysYmd(today, 14);
        const isUpcomingInWindow = (startDate) => startDate > today && startDate <= upcomingThrough;

        /** Inclusive date range: person is out on `ymd` for any PTO row. */
        const personOutOnDate = (personName, ymd) => {
            const key = String(personName || "")
                .trim()
                .toLowerCase();
            if (!key || !ymd) return false;
            return pto.some((e) => {
                if (
                    String(e.PersonName || "")
                        .trim()
                        .toLowerCase() !== key
                ) {
                    return false;
                }
                const end = e.EndDate || e.StartDate;
                return e.StartDate <= ymd && end >= ymd;
            });
        };

        // EndDate is inclusive (still out that day). Back tomorrow = last out day is today,
        // and no other PTO keeps them out tomorrow.
        const returningSeen = new Set();
        const returningTomorrow = pto
            .filter((e) => {
                const end = e.EndDate || e.StartDate;
                if (end !== today) return false;
                const name = String(e.PersonName || "").trim();
                if (!name) return false;
                if (personOutOnDate(name, tomorrow)) return false;
                const key = name.toLowerCase();
                if (returningSeen.has(key)) return false;
                returningSeen.add(key);
                return true;
            })
            .map((e) => ({
                id: Number(e.ID),
                personName: String(e.PersonName || "").trim()
            }))
            .sort((a, b) => a.personName.localeCompare(b.personName, undefined, { sensitivity: "base" }));

        const holidayRow = all.find((e) => {
            if (String(e.EventType || "").toLowerCase() !== "holiday") return false;
            const end = e.EndDate || e.StartDate;
            return e.StartDate <= today && end >= today;
        });
        const holidayToday = holidayRow
            ? { title: String(holidayRow.Title || "Holiday").trim(), startDate: holidayRow.StartDate }
            : null;

        const eventsToday = nonPto
            .filter((e) => {
                const type = String(e.EventType || "").toLowerCase();
                if (type === "holiday") return false;
                const end = e.EndDate || e.StartDate;
                return e.StartDate <= today && end >= today;
            })
            .map(mapEventRow)
            .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));

        const upcomingPto = pto
            .filter((e) => isUpcomingInWindow(e.StartDate))
            .sort(
                (a, b) =>
                    a.StartDate.localeCompare(b.StartDate) ||
                    a.PersonName.localeCompare(b.PersonName, undefined, { sensitivity: "base" })
            )
            .map((e) => ({
                id: Number(e.ID),
                personName: String(e.PersonName || "").trim(),
                startDate: e.StartDate,
                endDate: e.EndDate || e.StartDate
            }));

        const upcomingEvents = nonPto
            .filter((e) => isUpcomingInWindow(e.StartDate))
            .map(mapEventRow)
            .sort(
                (a, b) =>
                    a.startDate.localeCompare(b.startDate) ||
                    a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
            );

        return { outToday, returningTomorrow, holidayToday, eventsToday, upcomingPto, upcomingEvents };
    },
    seedUsFederalHolidays(year) {
        const y = Number(year);
        if (!Number.isFinite(y) || y < 1970 || y > 2100) return { error: "invalid_year" };
        const defs = buildUsFederalHolidayDefs(y);
        const existing = this.getAll();
        const seen = new Set(
            existing
                .filter((e) => String(e.EventType || "").toLowerCase() === "holiday")
                .map((e) => `${String(e.Title || "").trim().toLowerCase()}|${e.StartDate}`)
        );
        let added = 0;
        let skipped = 0;
        for (const def of defs) {
            const key = `${def.title.toLowerCase()}|${def.startDate}`;
            if (seen.has(key)) {
                skipped++;
                continue;
            }
            const result = this.create({
                title: def.title,
                eventType: "holiday",
                startDate: def.startDate,
                endDate: def.endDate,
                notes: def.notes || ""
            });
            if (!result?.error) {
                added++;
                seen.add(key);
            }
        }
        return { added, skipped, year: y };
    }
};

function formatCalendarTodayYmd() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addCalendarDaysYmd(ymd, days) {
    const p = parseCalendarYmd(ymd);
    if (!p) return ymd;
    const [y, mo, d] = p.split("-").map(Number);
    const dt = new Date(y, mo - 1, d + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function formatCalendarYmdFromParts(y, monthIndex, day) {
    return `${y}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function observedFederalDate(y, monthIndex, day) {
    const dt = new Date(y, monthIndex, day);
    const dow = dt.getDay();
    if (dow === 0) return formatCalendarYmdFromParts(y, monthIndex, day + 1);
    if (dow === 6) return formatCalendarYmdFromParts(y, monthIndex, day - 1);
    return formatCalendarYmdFromParts(y, monthIndex, day);
}

function nthWeekdayOfMonth(y, monthIndex, weekday, n) {
    if (n > 0) {
        const dim = new Date(y, monthIndex + 1, 0).getDate();
        let count = 0;
        for (let d = 1; d <= dim; d++) {
            if (new Date(y, monthIndex, d).getDay() === weekday) {
                count++;
                if (count === n) return formatCalendarYmdFromParts(y, monthIndex, d);
            }
        }
        return null;
    }
    const dim = new Date(y, monthIndex + 1, 0).getDate();
    let count = 0;
    for (let d = dim; d >= 1; d--) {
        if (new Date(y, monthIndex, d).getDay() === weekday) {
            count++;
            if (count === -n) return formatCalendarYmdFromParts(y, monthIndex, d);
        }
    }
    return null;
}

function buildUsFederalHolidayDefs(y) {
    const one = (title, startDate) => ({ title, startDate, endDate: startDate, notes: "US federal holiday" });
    return [
        one("New Year's Day", observedFederalDate(y, 0, 1)),
        one("Martin Luther King Jr. Day", nthWeekdayOfMonth(y, 0, 1, 3)),
        one("Washington's Birthday", nthWeekdayOfMonth(y, 1, 1, 3)),
        one("Memorial Day", nthWeekdayOfMonth(y, 4, 1, -1)),
        one("Juneteenth", observedFederalDate(y, 5, 19)),
        one("Independence Day", observedFederalDate(y, 6, 4)),
        one("Labor Day", nthWeekdayOfMonth(y, 8, 1, 1)),
        one("Columbus Day", nthWeekdayOfMonth(y, 9, 1, 2)),
        one("Veterans Day", observedFederalDate(y, 10, 11)),
        one("Thanksgiving Day", nthWeekdayOfMonth(y, 10, 4, 4)),
        one("Christmas Day", observedFederalDate(y, 11, 25))
    ].filter((h) => h.startDate);
}

const calendarTeamOps = {
    getAll() {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "CalendarTeam");
        return [...rows].sort((a, b) => {
            const sa = Number(a.SortOrder);
            const sb = Number(b.SortOrder);
            if (Number.isFinite(sa) && Number.isFinite(sb) && sa !== sb) return sa - sb;
            return String(a.Name || "").localeCompare(String(b.Name || ""), undefined, { sensitivity: "base" });
        });
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create({ name, role, notes, birthday }) {
        const n = String(name || "").trim().slice(0, 120);
        if (!n) return { error: "name_required" };
        const wb = loadWorkbook();
        const rows = getSheet(wb, "CalendarTeam");
        if (rows.some((r) => String(r.Name || "").trim().toLowerCase() === n.toLowerCase())) {
            return { error: "duplicate" };
        }
        const id = nextId(rows);
        const sortOrder = rows.length;
        const now = new Date().toISOString();
        const bday = normalizeOptionalYmd(birthday);
        rows.push({
            ID: id,
            Name: n,
            Role: String(role || "").trim().slice(0, 120),
            Notes: notes != null ? String(notes).slice(0, 2000) : "",
            Birthday: bday,
            SortOrder: sortOrder,
            CreatedAt: now
        });
        setSheet(wb, "CalendarTeam", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    update({ id, name, role, notes, birthday }) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "CalendarTeam");
        const idx = rows.findIndex((r) => Number(r.ID) === nid);
        if (idx === -1) return null;
        if (name !== undefined) {
            const n = String(name || "").trim().slice(0, 120);
            if (!n) return { error: "name_required" };
            if (rows.some((r, i) => i !== idx && String(r.Name || "").trim().toLowerCase() === n.toLowerCase())) {
                return { error: "duplicate" };
            }
            rows[idx].Name = n;
        }
        if (role !== undefined) rows[idx].Role = String(role || "").trim().slice(0, 120);
        if (notes !== undefined) rows[idx].Notes = notes != null ? String(notes).slice(0, 2000) : "";
        if (birthday !== undefined) rows[idx].Birthday = normalizeOptionalYmd(birthday);
        setSheet(wb, "CalendarTeam", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    delete(id) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return { changes: 0 };
        const wb = loadWorkbook();
        const rows = getSheet(wb, "CalendarTeam");
        const next = rows.filter((r) => Number(r.ID) !== nid);
        if (next.length === rows.length) return { changes: 0 };
        next.forEach((r, i) => {
            r.SortOrder = i;
        });
        setSheet(wb, "CalendarTeam", next);
        saveWorkbook(wb);
        return { changes: 1 };
    }
};

function normalizeOptionalYmd(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
    return s;
}

const snippetOps = {
    getAll() {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Snippets");
        return [...rows].sort((a, b) => {
            const ap = a.Pinned === 1 || a.Pinned === "1" ? 1 : 0;
            const bp = b.Pinned === 1 || b.Pinned === "1" ? 1 : 0;
            if (ap !== bp) return bp - ap;
            const sa = Number(a.SortOrder);
            const sb = Number(b.SortOrder);
            if (Number.isFinite(sa) && Number.isFinite(sb) && sa !== sb) return sa - sb;
            return String(b.UpdatedAt || b.CreatedAt || "").localeCompare(String(a.UpdatedAt || a.CreatedAt || ""));
        });
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        const wb = loadWorkbook();
        return getSheet(wb, "Snippets").find((r) => Number(r.ID) === n) || null;
    },
    create({ title, body, tags }) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Snippets");
        const id = nextId(rows);
        const now = new Date().toISOString();
        const maxSo = rows.reduce((m, r) => Math.max(m, Number(r.SortOrder) || 0), -1);
        rows.push({
            ID: id,
            Title: String(title || "").trim() || "Untitled snippet",
            Body: body != null ? String(body).slice(0, 20000) : "",
            Tags: tags != null ? String(tags).trim().slice(0, 500) : "",
            Pinned: 0,
            SortOrder: maxSo + 1,
            CreatedAt: now,
            UpdatedAt: now
        });
        setSheet(wb, "Snippets", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    update({ id, title, body, tags, pinned }) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Snippets");
        const idx = rows.findIndex((r) => Number(r.ID) === nid);
        if (idx === -1) return null;
        const now = new Date().toISOString();
        if (title !== undefined) rows[idx].Title = String(title || "").trim() || "Untitled snippet";
        if (body !== undefined) rows[idx].Body = body != null ? String(body).slice(0, 20000) : "";
        if (tags !== undefined) rows[idx].Tags = tags != null ? String(tags).trim().slice(0, 500) : "";
        if (pinned !== undefined) rows[idx].Pinned = pinned ? 1 : 0;
        rows[idx].UpdatedAt = now;
        setSheet(wb, "Snippets", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    delete(id) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return { changes: 0 };
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Snippets");
        const next = rows.filter((r) => Number(r.ID) !== nid);
        if (next.length === rows.length) return { changes: 0 };
        setSheet(wb, "Snippets", next);
        saveWorkbook(wb);
        return { changes: 1 };
    }
};

function todayYmdLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addDaysYmd(ymd, delta) {
    const p = String(ymd || "").split("-");
    if (p.length !== 3) return "";
    const dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (Number.isNaN(dt.getTime())) return "";
    dt.setDate(dt.getDate() + delta);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** Local calendar: Sat/Sun are non-habit days. */
function isWeekendYmd(ymd) {
    const p = String(ymd || "").split("-");
    if (p.length !== 3) return false;
    const dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (Number.isNaN(dt.getTime())) return false;
    const day = dt.getDay();
    return day === 0 || day === 6;
}

/** Last `count` weekdays on or before `fromYmd` (oldest → newest). */
function lastWeekdayYmds(fromYmd, count) {
    const n = Math.max(0, Number(count) || 0);
    const out = [];
    let cursor = fromYmd;
    let guard = 0;
    while (out.length < n && cursor && guard < 400) {
        if (!isWeekendYmd(cursor)) out.unshift(cursor);
        cursor = addDaysYmd(cursor, -1);
        guard += 1;
    }
    return out;
}

/** Streak of consecutive weekdays checked; weekends are skipped (do not break or count). */
function habitStreakFromDates(dateSet, fromYmd) {
    let streak = 0;
    let cursor = fromYmd;
    let guard = 0;
    while (cursor && guard < 400) {
        guard += 1;
        if (isWeekendYmd(cursor)) {
            cursor = addDaysYmd(cursor, -1);
            continue;
        }
        if (!dateSet.has(cursor)) break;
        streak += 1;
        cursor = addDaysYmd(cursor, -1);
    }
    return streak;
}

const habitOps = {
    getAll() {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Habits");
        return [...rows]
            .filter((r) => r.Active === undefined || r.Active === 1 || r.Active === "1" || r.Active === true)
            .sort((a, b) => {
                const sa = Number(a.SortOrder);
                const sb = Number(b.SortOrder);
                if (Number.isFinite(sa) && Number.isFinite(sb) && sa !== sb) return sa - sb;
                return Number(a.ID) - Number(b.ID);
            });
    },
    getAllIncludingInactive() {
        const wb = loadWorkbook();
        return [...getSheet(wb, "Habits")].sort((a, b) => Number(a.ID) - Number(b.ID));
    },
    create({ title }) {
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Habits");
        const id = nextId(rows);
        const now = new Date().toISOString();
        const maxSo = rows.reduce((m, r) => Math.max(m, Number(r.SortOrder) || 0), -1);
        rows.push({
            ID: id,
            Title: String(title || "").trim() || "New habit",
            Active: 1,
            SortOrder: maxSo + 1,
            CreatedAt: now
        });
        setSheet(wb, "Habits", rows);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    update({ id, title, active }) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return null;
        const wb = loadWorkbook();
        const rows = getSheet(wb, "Habits");
        const idx = rows.findIndex((r) => Number(r.ID) === nid);
        if (idx === -1) return null;
        if (title !== undefined) rows[idx].Title = String(title || "").trim() || "Untitled habit";
        if (active !== undefined) rows[idx].Active = active ? 1 : 0;
        setSheet(wb, "Habits", rows);
        saveWorkbook(wb);
        return rows[idx];
    },
    delete(id) {
        const nid = parseInt(String(id), 10);
        if (!Number.isFinite(nid)) return { changes: 0 };
        const wb = loadWorkbook();
        const habits = getSheet(wb, "Habits");
        const nextHabits = habits.filter((r) => Number(r.ID) !== nid);
        if (nextHabits.length === habits.length) return { changes: 0 };
        const logs = getSheet(wb, "HabitLogs").filter((r) => Number(r.HabitId) !== nid);
        setSheet(wb, "Habits", nextHabits);
        setSheet(wb, "HabitLogs", logs);
        saveWorkbook(wb);
        return { changes: 1 };
    },
    /** Last `days` weekdays inclusive of today (Sat/Sun omitted). Streaks skip weekends. */
    getDashboard(days = 14) {
        const n = Math.min(60, Math.max(7, Number(days) || 14));
        const today = todayYmdLocal();
        const dayKeys = lastWeekdayYmds(today, n);
        const start = dayKeys[0] || today;
        const habits = this.getAll();
        const wb = loadWorkbook();
        const logs = getSheet(wb, "HabitLogs").filter((r) => {
            const d = String(r.Date || "");
            return d >= start && d <= today;
        });
        const byHabit = new Map();
        for (const log of logs) {
            const hid = Number(log.HabitId);
            if (!byHabit.has(hid)) byHabit.set(hid, new Set());
            byHabit.get(hid).add(String(log.Date));
        }
        return {
            today,
            days: dayKeys,
            weekdaysOnly: true,
            habits: habits.map((h) => {
                const id = Number(h.ID);
                const dates = byHabit.get(id) || new Set();
                return {
                    id,
                    title: h.Title || "Untitled",
                    streak: habitStreakFromDates(dates, today),
                    checked: dayKeys.map((d) => dates.has(d))
                };
            })
        };
    },
    toggle(habitId, dateYmd) {
        const hid = parseInt(String(habitId), 10);
        const day = String(dateYmd || "").trim();
        if (!Number.isFinite(hid) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
        if (isWeekendYmd(day)) return { error: "Weekends are skipped for habits", done: false, date: day, habitId: hid };
        const wb = loadWorkbook();
        const habits = getSheet(wb, "Habits");
        if (!habits.some((r) => Number(r.ID) === hid)) return null;
        const logs = getSheet(wb, "HabitLogs");
        const idx = logs.findIndex((r) => Number(r.HabitId) === hid && String(r.Date) === day);
        let done;
        if (idx >= 0) {
            logs.splice(idx, 1);
            done = false;
        } else {
            logs.push({ ID: nextId(logs), HabitId: hid, Date: day });
            done = true;
        }
        setSheet(wb, "HabitLogs", logs);
        saveWorkbook(wb);
        return { done, date: day, habitId: hid };
    }
};

const SCRATCH_MAX = 100000;
const SCRATCH_STALE_MS = 7 * 24 * 60 * 60 * 1000;

const scratchOps = {
    _row(wb) {
        const rows = getSheet(wb, "Scratchpad");
        if (!rows.length) {
            const row = { ID: 1, Body: "", UpdatedAt: "" };
            setSheet(wb, "Scratchpad", [row]);
            return row;
        }
        return rows[0];
    },
    get({ autoClear = true } = {}) {
        const wb = loadWorkbook();
        let row = this._row(wb);
        let autoCleared = false;
        if (autoClear && row.UpdatedAt && row.Body) {
            const t = new Date(row.UpdatedAt).getTime();
            if (Number.isFinite(t) && Date.now() - t > SCRATCH_STALE_MS) {
                row = { ID: 1, Body: "", UpdatedAt: new Date().toISOString() };
                setSheet(wb, "Scratchpad", [row]);
                saveWorkbook(wb);
                autoCleared = true;
            }
        }
        return {
            body: row.Body != null ? String(row.Body) : "",
            updatedAt: row.UpdatedAt || "",
            autoCleared
        };
    },
    save(body) {
        const wb = loadWorkbook();
        const text = body != null ? String(body).slice(0, SCRATCH_MAX) : "";
        const row = { ID: 1, Body: text, UpdatedAt: new Date().toISOString() };
        setSheet(wb, "Scratchpad", [row]);
        saveWorkbook(wb);
        return { body: row.Body, updatedAt: row.UpdatedAt };
    },
    clear() {
        return this.save("");
    }
};

module.exports = {
    initializeDatabase,
    mergeCardLinkFields,
    cardOps,
    deskFileOps,
    savedLinkOps,
    savedLinkListOps,
    musicOps,
    musicTagCatalogOps,
    calendarEventOps,
    calendarTeamOps,
    snippetOps,
    habitOps,
    scratchOps,
    extractYoutubeVideoId,
    startOfWorkWeekLocal,
    quickWinOps,
    templateOps,
    userStatsOps,
    activityOps,
    profileOps
};
